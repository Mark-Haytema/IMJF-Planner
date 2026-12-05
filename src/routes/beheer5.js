// Beheer, vijfde deel (versie 0.16): Nieuw binnen. Werkorders die in het portaal zijn aangemaakt staan op het
// startscherm van kantoor; kantoor beoordeelt ze daar en plant ze in dezelfde beweging in.
// Waar de tickets vandaan komen en waar het besluit wordt vastgelegd regelt src/portaalbron.js (PORTAAL_BRON:
// uit, nagebootst of portaal). Staat de bron uit, dan is de lijst leeg en bestaat de rest van deze routes niet.
import { Router } from 'express';
import { q, organisatie } from '../db.js';
import { veilig, Fout, eisBeheer } from '../auth.js';
import { bronNaam, nieuweTickets, ticket as haalTicket, keurGoed, wijsAf, foto as haalFoto, AFWACHTING_REDENEN, BUITEN } from '../portaalbron.js';
import { zoekAdres } from '../geocode.js';
import { optiesVoorKantoor, beschikbareOpties, boekOptie, postcodeInRegio, inGrens } from '../planning.js';
import { slaWerkorderOp } from './portaal.js';
import { planUrl, stuurKlantbericht, meldPortaal } from '../berichten.js';
import { nuMoment, datumTekst, minTekst } from '../tijd.js';
import { log } from '../logboek.js';

export const beheer5 = Router();
beheer5.use(eisBeheer);
const ORG = 1;

// Het soort werk van de planner bij het soort ticket van het portaal. Werkplaats plant de planner niet.
const PLANSOORT = { op_locatie: 'stop', ophalen: 'ophalen', afleveren: 'afleveren' };
const isDatum = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

/** Het ticket dat nog op een besluit wacht; anders een duidelijke fout. `wie` is de ingelogde gebruiker. */
async function vindNieuw(id, wie) {
  if (bronNaam() === 'uit') throw new Fout(404, 'Nieuw binnen staat uit.');
  const t = await haalTicket(id, wie);
  if (!t) throw new Fout(404, 'Ticket niet gevonden');
  if (t.status !== 'nieuw') throw new Fout(409, 'Dit ticket is al beoordeeld.');
  return t;
}

// De plek van een adres: de coördinaten van het ticket zelf, anders de gewone geocodering (PDOK). Gevonden adressen
// worden onthouden zolang de planner draait, zodat bladeren door de lijst niet telkens opnieuw opzoekt.
const gevonden = new Map();
async function plekVan(t) {
  const a = t.adres;
  if (a.lat != null && a.lon != null) return { lat: a.lat, lon: a.lon };
  const sleutel = [a.postcode, a.huisnummer, a.straat, a.plaats].map(x => String(x || '').toLowerCase().replace(/\s/g, '')).join('|');
  if (gevonden.has(sleutel)) return gevonden.get(sleutel);
  const p = await zoekAdres(a);
  if (!p) return null;
  if (gevonden.size > 2000) gevonden.clear();
  gevonden.set(sleutel, { lat: p.lat, lon: p.lon });
  return gevonden.get(sleutel);
}

/**
 * De klus zoals hij in de planner komt: de werksoort (wat kantoor koos, anders de eerste werksoort van dit soort werk)
 * en de duur (wat kantoor koos, anders die van het ticket, anders die van de werksoort).
 * `mist` is gevuld als het ticket niet te plannen is: werkplaats, of er is nog geen werksoort voor ophalen of afleveren.
 */
async function klusVan(t, keuze = {}) {
  const o = await organisatie(ORG);
  const soort = PLANSOORT[t.soort] || null;
  let ws = null;
  if (keuze.werksoort) {
    [ws] = await q('SELECT * FROM werksoorten WHERE organisatie_id=$1 AND code=$2', [ORG, String(keuze.werksoort)]);
    if (!ws) throw new Fout(400, `Onbekende werksoort: ${keuze.werksoort}`);
  } else if (soort) {
    [ws] = await q('SELECT * FROM werksoorten WHERE organisatie_id=$1 AND soort=$2 ORDER BY id LIMIT 1', [ORG, soort]);
  }
  const gekozen = keuze.duur_min === undefined || keuze.duur_min === '' || keuze.duur_min === null ? null : Math.round(Number(keuze.duur_min));
  if (gekozen != null && !(gekozen >= 5 && gekozen <= 600)) throw new Fout(400, 'duur_min moet tussen 5 en 600 liggen');
  const duur = gekozen ?? (t.duur_min >= 5 && t.duur_min <= 600 ? t.duur_min : null) ?? ws?.duur_min ?? o.instellingen.standaard_duur_min;
  const mist = !soort ? 'De planner plant geen werkplaatsafspraken; dit ticket kan alleen worden goedgekeurd of afgewezen.'
    : !ws && soort !== 'stop' ? `Er is in de planner nog geen werksoort voor ${soort}. Maak die eerst aan onder Werksoorten.` : null;
  return { ws, duur, soort, mist, o };
}

/** De werkorder die nog niet bestaat: genoeg om de planlogica mee te laten rekenen. */
const denkbeeldig = (t, punt, klus) => ({
  organisatie_id: ORG, lat: punt.lat, lon: punt.lon, postcode: t.adres.postcode, klanttype: t.klant.zakelijk ? 'zakelijk' : 'particulier',
  vaardigheden: klus.ws?.vaardigheden || [], duur_min: klus.duur, werksoort_id: klus.ws?.id ?? null,
});

/** In welke regio valt het adres? Een regio is een lijst postcodes, een grens op de kaart, of allebei. */
async function gebiedVan(t, punt) {
  const regios = await q('SELECT naam, postcodes, grens FROM regios WHERE organisatie_id=$1 ORDER BY id', [ORG]);
  const regio = regios.find(r => postcodeInRegio(t.adres.postcode, r.postcodes) || (punt && r.grens && inGrens(punt, r.grens)));
  // Zonder regio's is er geen grens aan het werkgebied.
  return { regio: regio?.naam ?? null, in_gebied: !regios.length || !!regio };
}

// ---- De lijst -------------------------------------------------------------------------------------
/** Wat er op beoordeling wacht: Fast Lane bovenaan, daarna wie het langst wacht. */
beheer5.get('/nieuw', veilig(async (req, res) => {
  const bron = bronNaam();
  if (bron === 'uit') return res.json({ bron, tickets: [], afwachting_redenen: [] });
  // Antwoordt de bron niet (het portaal is even weg, of de koppeling staat daar uit), dan blijft de rest van het startscherm
  // gewoon werken: een lege lijst met de reden erbij, geen fout.
  let ruw;
  try { ruw = await nieuweTickets(req.gebruiker); await rondOnzekerAf(req.gebruiker); } catch (e) { return res.json({ bron, tickets: [], afwachting_redenen: AFWACHTING_REDENEN, fout: e.status && e.status !== 500 ? e.message : 'De tickets konden niet worden opgehaald.' }); }
  const nu = nuMoment().getTime();
  const tickets = ruw
    .map(t => ({ ...t, wachtend_min: t.binnen ? Math.max(0, Math.round((nu - new Date(t.binnen).getTime()) / 60000)) : null }))
    .sort((a, b) => Number(b.fast_lane) - Number(a.fast_lane) || (b.wachtend_min ?? -1) - (a.wachtend_min ?? -1) || String(a.nummer).localeCompare(String(b.nummer)));
  res.json({ bron, tickets, afwachting_redenen: AFWACHTING_REDENEN });
}));

// ---- Eén ticket, met de eerste mogelijkheden om het in te plannen ------------------------------------
/** ?vanaf=JJJJ-MM-DD geeft de mogelijkheden vanaf die dag ("Meer dagen"); ?werksoort= en ?duur_min= rekenen met wat kantoor koos. */
/** Een foto van een ticket. De planner haalt hem bij de bron op en geeft hem door: de sleutel van het portaal blijft op de server. */
beheer5.get('/nieuw/:id/foto/:nr', veilig(async (req, res) => {
  if (bronNaam() === 'uit') throw new Fout(404, 'Nieuw binnen staat uit.');
  const f = await haalFoto(req.params.id, req.params.nr, req.gebruiker);
  if (!f) throw new Fout(404, 'Foto niet gevonden');
  res.set({ 'Content-Type': f.type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' });
  res.send(f.data);
}));

beheer5.get('/nieuw/:id', veilig(async (req, res) => {
  const t = await vindNieuw(req.params.id, req.gebruiker);
  const klus = await klusVan(t, { werksoort: req.query.werksoort, duur_min: req.query.duur_min });
  const punt = await plekVan(t);
  const gebied = await gebiedVan(t, punt);
  const waarschuwingen = [];
  let mogelijkheden = [], meerVanaf = null;
  if (klus.mist) waarschuwingen.push(klus.mist);
  if (!punt) waarschuwingen.push('Het adres is niet gevonden. Controleer postcode en huisnummer in het portaal.');
  else if (!gebied.in_gebied) waarschuwingen.push("Dit adres valt buiten de regio's van de planner (buiten het werkgebied).");
  if (klus.ws?.vaardigheden?.length) {
    const monteurs = await q('SELECT vaardigheden FROM monteurs WHERE organisatie_id=$1 AND actief', [ORG]);
    const ontbreekt = klus.ws.vaardigheden.filter(v => !monteurs.some(m => m.vaardigheden.includes(v)));
    if (ontbreekt.length || !monteurs.some(m => klus.ws.vaardigheden.every(v => m.vaardigheden.includes(v)))) waarschuwingen.push(`Geen monteur heeft de vaardigheid die bij deze klus hoort (${(ontbreekt.length ? ontbreekt : klus.ws.vaardigheden).join(', ')}).`);
  }
  if (punt && !klus.mist) {
    const uit = await optiesVoorKantoor(denkbeeldig(t, punt, klus), { vanaf: isDatum(req.query.vanaf) ? req.query.vanaf : null, max: 6 });
    meerVanaf = uit.meer_vanaf;
    mogelijkheden = uit.opties.map(x => ({ datum: x.datum, datum_tekst: datumTekst(x.datum), tijdvak: x.tijdvak, tijdvak_label: x.label, rit_id: x.rit_id, monteur: x.monteur, stops: x.stops, extra_min: x.extra_min, past: true }));
    if (!mogelijkheden.length && waarschuwingen.length === 0) waarschuwingen.push(isDatum(req.query.vanaf) ? 'Vanaf deze dag is er geen rit meer met ruimte voor dit adres.' : 'Er is de komende dagen geen rit met ruimte voor dit adres en deze klus.');
  }
  if (PLANSOORT[t.soort] && !t.klant.email) waarschuwingen.push('Er is geen e-mailadres: de klant krijgt geen uitnodiging of bevestiging per e-mail.');
  res.json({ ticket: t, punt, in_gebied: gebied.in_gebied, regio: gebied.regio, werksoort: klus.ws?.code ?? null, duur_min: klus.duur, mogelijkheden, meer_vanaf: meerVanaf, waarschuwingen });
}));

// ---- Beslissen ------------------------------------------------------------------------------------
// Eén ticket wordt niet door twee aanroepen tegelijk behandeld (twee mensen, of twee keer klikken).
const bezig = new Set();
async function alleen(id, fn) {
  const sleutel = String(id);
  if (bezig.has(sleutel)) throw new Fout(409, 'Dit ticket wordt op dit moment al beoordeeld.');
  bezig.add(sleutel);
  try { return await fn(); } finally { bezig.delete(sleutel); }
}

const fietsRegel = f => { const wat = [[f.merk, f.model].filter(Boolean).join(' '), f.type ? `(${f.type})` : ''].filter(Boolean).join(' '); return [wat, f.klacht].filter(Boolean).join(': '); };

/**
 * Goedkeuren. wijze:
 *   inplannen        werkorder aanmaken en direct het gekozen moment boeken (datum en tijdvak); de klant krijgt de bevestiging
 *   klant_kiest      werkorder aanmaken; de klant krijgt de uitnodiging met de planlink
 *   afwachting       alleen het besluit vastleggen bij de bron, met een reden; er komt geen werkorder in de planner
 *   zonder_planning  alleen voor werkplaats-tickets: goedkeuren zonder dat de planner iets plant
 * Volgorde bij een werkorder: eerst aanmaken en boeken (nog zonder bericht), dan het besluit bij de bron vastleggen, dan pas
 * het bericht aan de klant. Gaat het boeken of het vastleggen mis, dan verdwijnt de werkorder weer en blijft het ticket onbeslist.
 */
beheer5.post('/nieuw/:id/goedkeuren', veilig(async (req, res) => {
  // `door` is de naam voor het logboek van de planner; `wie` (naam en e-mailadres) gaat naar de bron, voor het logboek daar.
  const b = req.body || {}, wie = req.gebruiker, door = wie.naam, wijze = String(b.wijze || '');
  if (!['inplannen', 'klant_kiest', 'afwachting', 'zonder_planning'].includes(wijze)) throw new Fout(400, 'wijze moet inplannen, klant_kiest, afwachting of zonder_planning zijn');
  res.json(await alleen(req.params.id, async () => {
    const t = await vindNieuw(req.params.id, wie);

    if (wijze === 'afwachting') {
      const reden = AFWACHTING_REDENEN.find(r => r.code === b.reden);
      if (!reden) throw new Fout(400, 'Kies een reden voor het wachten.');
      const toelichting = String(b.toelichting || '').trim().slice(0, 1000) || null;
      if (reden.code === 'anders' && !toelichting) throw new Fout(400, 'Geef bij "Anders" een toelichting.');
      await keurGoed(t.id, { wijze, reden: reden.code, toelichting }, wie);
      return { ok: true, werkorder: null };
    }

    const werkplaats = !PLANSOORT[t.soort];
    if (wijze === 'zonder_planning') {
      if (!werkplaats) throw new Fout(400, 'Goedkeuren zonder planning is alleen voor werkplaats-tickets.');
      await keurGoed(t.id, { wijze }, wie);
      return { ok: true, werkorder: null };
    }
    if (werkplaats) throw new Fout(400, 'De planner plant geen werkplaatsafspraken. Keur dit ticket goed zonder planning.');

    const klus = await klusVan(t, { werksoort: b.werksoort, duur_min: b.duur_min });
    if (klus.mist) throw new Fout(409, klus.mist);
    const punt = await plekVan(t);
    if (!punt) throw new Fout(409, 'Het adres is niet gevonden. Laat het adres in het portaal corrigeren, of zet het ticket in afwachting.');
    const [dubbel] = await q('SELECT id, portaal_onzeker FROM werkorders WHERE organisatie_id=$1 AND extern_ref=$2', [ORG, t.nummer]);
    // Een werkorder van een eerdere poging waarvan het portaal het besluit niet heeft bevestigd: het ticket is nog nieuw
    // (dat is hierboven net nagegaan), dus dat besluit is niet aangekomen. Die werkorder gaat weg; deze poging begint opnieuw.
    if (dubbel?.portaal_onzeker) await q('DELETE FROM werkorders WHERE id=$1 AND portaal_onzeker', [dubbel.id]);
    else if (dubbel) throw new Fout(409, `Er staat al een werkorder met nummer ${t.nummer} in de planner.`);
    const datum = String(b.datum || ''), tijdvak = String(b.tijdvak || '');
    if (wijze === 'inplannen') {
      if (!isDatum(datum) || !tijdvak) throw new Fout(400, 'Kies een dag en een tijdvak om in te plannen.');
      // Eerst kijken of het moment er nog is, zodat er bij "net vol" helemaal niets wordt aangemaakt.
      const vrij = await beschikbareOpties({ id: 0, ...denkbeeldig(t, punt, klus) }, q, { datum, tijdvak });
      if (!vrij.some(x => x.datum === datum && x.tijdvak === tijdvak)) throw new Fout(409, 'Dit moment is intussen niet meer beschikbaar. Kies een ander moment.');
    }

    let wo = await slaWerkorderOp({
      referentie: t.nummer, klant: { naam: t.klant.naam, email: t.klant.email, telefoon: t.klant.telefoon },
      adres: { ...t.adres, lat: punt.lat, lon: punt.lon }, werksoort: klus.ws?.code, duur_min: klus.duur,
      omschrijving: t.fietsen.map(fietsRegel).filter(Boolean).join('\n').slice(0, 4000) || null,
      klanttype: t.klant.zakelijk ? 'zakelijk' : 'particulier', taal: t.taal, prioriteit: t.fast_lane ? 'hoog' : undefined,
      stuur_planlink: false, // het bericht aan de klant gaat pas uit als het besluit bij de bron is vastgelegd
    }, ORG, door);
    const ongedaan = () => q('DELETE FROM werkorders WHERE id=$1', [wo.id]);
    try {
      // De toestemming voor WhatsApp uit het portaal, en wat alleen voor intern gebruik is (de klant ziet de omschrijving, deze notitie niet).
      const notitie = [t.instructies ? `Instructies uit het portaal: ${t.instructies}` : null, t.partner ? `Via partner ${t.partner}.` : null, t.abonnement ? `Abonnement: ${t.abonnement}.` : null].filter(Boolean).join('\n').slice(0, 2000) || null;
      await q('UPDATE werkorders SET whatsapp_toestemming=$2, kantoor_notitie=$3 WHERE id=$1', [wo.id, t.whatsapp_toestemming, notitie]);
      if (wijze === 'inplannen') await boekOptie(wo.id, datum, tijdvak);
      [wo] = await q('SELECT * FROM werkorders WHERE id=$1', [wo.id]);
      const geboekt = wijze === 'inplannen';
      await keurGoed(t.id, { wijze, datum: geboekt ? datum : null, tijdvak: geboekt ? tijdvak : null,
        tijdvak_van: geboekt && wo.venster_van != null ? minTekst(wo.venster_van) : null, tijdvak_tot: geboekt && wo.venster_tot != null ? minTekst(wo.venster_tot) : null,
        werksoort: klus.ws?.code ?? null, duur_min: klus.duur,
        werkorder: { id: wo.id, extern_ref: wo.extern_ref, plan_url: planUrl(wo) } }, wie);
    } catch (e) {
      // Geen antwoord van de bron en ook niet na te gaan of het besluit is aangekomen: de werkorder blijft staan, gemerkt,
      // zonder bericht aan de klant. Bij de eerstvolgende keer dat de lijst wordt opgehaald wordt het uitgezocht (rondOnzekerAf).
      if (e.onzeker) {
        await q('UPDATE werkorders SET portaal_onzeker=true WHERE id=$1', [wo.id]);
        await log(wo.id, 'Het portaal gaf geen antwoord op de goedkeuring; nog niet bekend of die is vastgelegd (Nieuw binnen)', door);
        throw new Fout(BUITEN, `${e.message.replace(/ Probeer het zo opnieuw\.$/, '')} Het is niet bekend of de goedkeuring van werkorder ${t.nummer} is vastgelegd; de klant heeft nog geen bericht gekregen. Dit wordt vanzelf uitgezocht zodra het portaal weer antwoordt.`);
      }
      await ongedaan();
      throw e;
    }
    await werkAf(wo, door);
    return { ok: true, werkorder: { id: wo.id, extern_ref: wo.extern_ref, plan_url: planUrl(wo), status: wo.status } };
  }));
}));

/** Na een vastgelegde goedkeuring: het logboek, het bericht aan de klant en de statusmelding aan het portaal. */
async function werkAf(wo, door) {
  if (wo.status === 'dag_gekozen') {
    const [rit] = await q('SELECT datum FROM ritten WHERE id=$1', [wo.rit_id]);
    const tv = (await organisatie(wo.organisatie_id || 1)).instellingen.tijdvakken?.find(t => t.code === wo.tijdvak_code);
    await log(wo.id, `Goedgekeurd en ingepland op ${datumTekst(rit.datum)}, ${tv?.label || wo.tijdvak_code} (Nieuw binnen)`, door);
    await stuurKlantbericht(wo, 'bevestiging', { datum: rit.datum });
    meldPortaal(wo.id);
  } else {
    await log(wo.id, 'Goedgekeurd; de klant kiest zelf een moment (Nieuw binnen)', door);
    await stuurKlantbericht(wo, 'planlink');
  }
}

/**
 * Werkorders waarvan het portaal de goedkeuring niet heeft bevestigd (geen antwoord gekregen). Zodra het portaal weer
 * antwoordt wordt per werkorder nagegaan hoe het ticket er daar bij staat: goedgekeurd, dan wordt de goedkeuring alsnog
 * afgewerkt (bericht aan de klant); anders is het besluit niet aangekomen en gaat de werkorder weg, zodat het ticket
 * opnieuw beoordeeld kan worden. Geeft het portaal nog geen uitsluitsel, dan blijft alles staan tot de volgende keer.
 */
async function rondOnzekerAf(wie) {
  if (bronNaam() !== 'portaal') return; // alleen bij het echte portaal kan een antwoord uitblijven
  const open = await q('SELECT * FROM werkorders WHERE organisatie_id=$1 AND portaal_onzeker ORDER BY id', [ORG]);
  for (const wo of open) {
    await alleen(`onzeker-${wo.id}`, async () => {
      let stand;
      try { stand = (await haalTicket(wo.extern_ref, wie))?.status ?? 'weg'; } catch { return; }
      if (stand === 'goedgekeurd') {
        const [nu] = await q('UPDATE werkorders SET portaal_onzeker=false WHERE id=$1 AND portaal_onzeker RETURNING *', [wo.id]);
        if (nu) await werkAf(nu, 'planner');
      } else {
        const [weg] = await q('DELETE FROM werkorders WHERE id=$1 AND portaal_onzeker RETURNING id', [wo.id]);
        if (weg) await q('INSERT INTO fouten (plek, tekst, detail) VALUES ($1,$2,$3)', ['Nieuw binnen',
          `De goedkeuring van werkorder ${wo.extern_ref} is niet bij het portaal aangekomen; de voorlopige afspraak in de planner is verwijderd.`, `Stand in het portaal: ${stand}`]);
      }
    }).catch(() => {});
  }
}

beheer5.post('/nieuw/:id/afwijzen', veilig(async (req, res) => {
  const reden = String(req.body?.reden || '').trim().slice(0, 1000);
  if (!reden) throw new Fout(400, 'Geef een reden voor het afwijzen.');
  res.json(await alleen(req.params.id, async () => {
    const t = await vindNieuw(req.params.id, req.gebruiker);
    await wijsAf(t.id, reden, req.gebruiker);
    return { ok: true };
  }));
}));
