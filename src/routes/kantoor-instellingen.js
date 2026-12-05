// v2: kantoor, instellingen: kortingscodes, garantie en servicegebied. Gemount op /api/beheer (src/server.js).
//
//   GET    /kortingscodes                      lijst met gebruik, geldigheid en stand (geldig, nog niet, verlopen, op, uit)
//   POST   /kortingscodes                      aanmaken (beheerder)
//   PUT    /kortingscodes/:id                  wijzigen of uitzetten/aanzetten (beheerder); de code zelf alleen zolang hij ongebruikt is
//   DELETE /kortingscodes/:id                  alleen een code die nooit is gebruikt (beheerder); anders: uitzetten
//   GET    /garantie?status=                   garantieaanvragen op stand
//   GET    /garantie/:id                       detail: klant, de oorspronkelijke aanvraag, de fiets, de bestanden van de klant
//   GET    /garantie/:id/bijlagen/:bid         een bestand van de klant (met het opgeslagen mime-type en nosniff)
//   POST   /garantie/:id/in-behandeling        oppakken
//   POST   /garantie/:id/besluit { besluit: 'toekennen'|'afwijzen', uitleg, soort, mail_klant }
//          toekennen maakt via de kern een nieuwe aanvraag (maakAanvraag, bron kantoor, garantie: true) en legt die vast in
//          garantieaanvragen.nieuwe_aanvraag_id; de foto's van de klant hangen dan ook aan die aanvraag.
//   GET    /servicegebied                      regio's met voorrijkosten, Fast Lane en zichtbaarheid; de algemene bedragen
//   PUT    /servicegebied/regios/:id           per regio (beheerder)
//   PUT    /servicegebied/bedragen             voorrijkosten_cent, ophalen_brengen_cent, fast_lane_cent (beheerder)
//   GET    /servicegebied/proef?postcode=&fast_lane=&kortingscode=   wat de klant ziet (src/prijs.js: berekenIndicatie)
//
// Eigen SQL: kortingscodes en garantieaanvragen hebben nog geen kernmodule; de bedragen schrijven als samenvoeging in de
// jsonb-kolom (zodat andere instellingen die tegelijk worden opgeslagen blijven staan), met dezelfde sleutels als src/db.js.
//
// TOEGANG: kantoor met de rol beheerder of planner (eisBeheer); wijzigen van kortingscodes en servicegebied alleen een
// beheerder (eisBeheerder). Een garantiebesluit mag ook een planner (zoals goedkeuren in Nieuw binnen).
import { Router } from 'express';
import { q, tx, organisatie, STANDAARD_INSTELLINGEN } from '../db.js';
import { eisBeheer, eisBeheerder, veilig, Fout, beperk } from '../auth.js';
import { berekenIndicatie, servicegebied, schoonCode, SOORTEN } from '../prijs.js';
import { maakAanvraag, haalAanvraag, schrijfLog } from '../aanvragen.js';
import { voornaam, basisUrl } from '../berichten.js';
import { haalBijlage, stuurBestand } from '../opslag.js';
import { stuurAccountMail } from '../accounts.js';
import { zoekAdres } from '../geocode.js';
import { nu, nuMoment } from '../tijd.js';

export const kantoorInstellingen = Router();
kantoorInstellingen.use(eisBeheer);

const zoekRem = beperk(600);
const schrijfRem = beperk(200);
const proefRem = beperk(120);

const tekst = (v, max = 200) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const isId = v => /^\d{1,9}$/.test(String(v ?? ''));
const isDatum = v => /^\d{4}-\d\d-\d\d$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const veldFout = (veld, bericht, status = 400) => Object.assign(new Fout(status, bericht), { veld });
const metVeld = fn => veilig(async (req, res, next) => {
  try { await fn(req, res, next); } catch (e) { if (e.veld && e.status < 500) return res.status(e.status).json({ fout: e.message, veld: e.veld }); throw e; }
});
const MAX_BEDRAG = 100000; // € 1000: meer is vrijwel zeker een tikfout (centen en euro's door elkaar)

// ==== Kortingscodes ==========================================================================================
/** De stand van een code vandaag, in dezelfde volgorde als controleerKortingscode (src/prijs.js). */
function standVan(k, vandaag = nu().datum) {
  if (!k.actief) return 'uit';
  if (k.geldig_van && vandaag < k.geldig_van) return 'nog_niet';
  if (k.geldig_tot && vandaag > k.geldig_tot) return 'verlopen';
  if (k.maximum != null && k.gebruikt >= k.maximum) return 'op';
  return 'geldig';
}
const metStand = k => ({ ...k, stand: standVan(k) });

kantoorInstellingen.get('/kortingscodes', veilig(async (_req, res) => {
  const rijen = await q(`SELECT k.*, (SELECT count(*)::int FROM aanvragen a WHERE a.organisatie_id=1 AND a.kortingscode=k.code) AS aanvragen
                           FROM kortingscodes k WHERE k.organisatie_id=1 ORDER BY k.actief DESC, k.aangemaakt_op DESC, k.id DESC`);
  res.json({ vandaag: nu().datum, kortingscodes: rijen.map(metStand) });
}));

function codeInvoer(b = {}, { nieuw = false, oud = null } = {}) {
  const v = {};
  if (b.code !== undefined || nieuw) {
    v.code = schoonCode(b.code);
    if (!/^[A-Z0-9_-]{3,40}$/.test(v.code)) throw veldFout('code', 'Een code is 3 tot 40 tekens: letters, cijfers, - of _ (zonder spaties).');
  }
  if (b.omschrijving !== undefined) v.omschrijving = tekst(b.omschrijving, 300);
  if (b.soort !== undefined || nieuw) { if (!['procent', 'bedrag'].includes(b.soort)) throw veldFout('soort', 'Kies procent of bedrag.'); v.soort = b.soort; }
  if (b.waarde !== undefined || nieuw) {
    const n = Number(b.waarde), soort = v.soort || oud?.soort;
    if (!Number.isInteger(n) || n <= 0) throw veldFout('waarde', soort === 'procent' ? 'Vul een heel percentage in, groter dan 0.' : 'Vul een bedrag in, groter dan € 0.');
    if (soort === 'procent' && n > 100) throw veldFout('waarde', 'Hooguit 100 procent.');
    if (soort === 'bedrag' && n > MAX_BEDRAG) throw veldFout('waarde', 'Hooguit € 1.000 korting.');
    v.waarde = n;
  } else if (v.soort === 'procent' && oud?.waarde > 100) throw veldFout('waarde', 'Hooguit 100 procent.');
  for (const k of ['geldig_van', 'geldig_tot']) if (b[k] !== undefined) { v[k] = b[k] || null; if (v[k] && !isDatum(v[k])) throw veldFout(k, 'Kies een geldige datum.'); }
  const van = v.geldig_van !== undefined ? v.geldig_van : oud?.geldig_van, tot = v.geldig_tot !== undefined ? v.geldig_tot : oud?.geldig_tot;
  if (van && tot && tot < van) throw veldFout('geldig_tot', 'De einddatum ligt vóór de begindatum.');
  if (b.maximum !== undefined) {
    v.maximum = b.maximum === null || b.maximum === '' ? null : Number(b.maximum);
    if (v.maximum != null && (!Number.isInteger(v.maximum) || v.maximum <= 0 || v.maximum > 1e6)) throw veldFout('maximum', 'Vul een heel aantal in (of laat leeg voor onbeperkt).');
    if (v.maximum != null && oud && v.maximum < oud.gebruikt) throw veldFout('maximum', `Hij is al ${oud.gebruikt} keer gebruikt; het maximum kan niet lager.`);
  }
  if (b.actief !== undefined) v.actief = b.actief === true;
  return v;
}

kantoorInstellingen.post('/kortingscodes', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const v = codeInvoer(req.body, { nieuw: true });
  const kol = Object.keys(v);
  const [rij] = await q(`INSERT INTO kortingscodes (organisatie_id, ${kol.join(', ')}) VALUES (1, ${kol.map((_, i) => `$${i + 1}`).join(', ')})
                         ON CONFLICT (organisatie_id, code) DO NOTHING RETURNING *`, kol.map(k => v[k]));
  if (!rij) throw veldFout('code', 'Deze code bestaat al.', 409);
  res.status(201).json(metStand(rij));
}));

kantoorInstellingen.put('/kortingscodes/:id', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const rij = await tx(async vraag => {
    const [oud] = isId(req.params.id) ? await vraag('SELECT * FROM kortingscodes WHERE id=$1 AND organisatie_id=1 FOR UPDATE', [req.params.id]) : [];
    if (!oud) throw new Fout(404, 'Kortingscode niet gevonden');
    const v = codeInvoer(req.body, { oud });
    if (v.code !== undefined && v.code !== oud.code) {
      // Aanvragen bewaren de code als tekst: een gebruikte code hernoemen zou die geschiedenis breken.
      if (oud.gebruikt > 0) throw veldFout('code', 'Deze code is al gebruikt en kan geen andere naam krijgen. Maak een nieuwe code en zet deze uit.', 409);
      const [dubbel] = await vraag('SELECT 1 FROM kortingscodes WHERE organisatie_id=1 AND code=$1 AND id<>$2', [v.code, oud.id]);
      if (dubbel) throw veldFout('code', 'Deze code bestaat al.', 409);
    } else delete v.code;
    const kol = Object.keys(v);
    if (!kol.length) return oud;
    const [nieuw] = await vraag(`UPDATE kortingscodes SET ${kol.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1 RETURNING *`, [oud.id, ...kol.map(k => v[k])]);
    return nieuw;
  });
  res.json(metStand(rij));
}));

kantoorInstellingen.delete('/kortingscodes/:id', eisBeheerder, schrijfRem, veilig(async (req, res) => {
  const [k] = isId(req.params.id) ? await q('SELECT * FROM kortingscodes WHERE id=$1 AND organisatie_id=1', [req.params.id]) : [];
  if (!k) throw new Fout(404, 'Kortingscode niet gevonden');
  const [{ n }] = await q('SELECT count(*)::int AS n FROM aanvragen WHERE organisatie_id=1 AND kortingscode=$1', [k.code]);
  if (k.gebruikt > 0 || n > 0) throw new Fout(409, 'Deze code is al gebruikt en blijft daarom bewaard. Zet hem uit, dan kan niemand hem meer gebruiken.');
  await q('DELETE FROM kortingscodes WHERE id=$1 AND gebruikt=0', [k.id]);
  res.json({ ok: true });
}));

// ==== Garantie ===============================================================================================
const GARANTIE_STANDEN = ['nieuw', 'in_behandeling', 'goedgekeurd', 'afgewezen'];

kantoorInstellingen.get('/garantie', zoekRem, veilig(async (req, res) => {
  const w = [], waar = ['g.organisatie_id=1'];
  const standen = String(req.query.status || '').split(',').filter(s => GARANTIE_STANDEN.includes(s));
  if (standen.length) { w.push(standen); waar.push(`g.status = ANY($${w.length})`); }
  const rijen = await q(
    `SELECT g.id, g.status, g.omschrijving, g.besluit, g.aangemaakt_op, g.beslist_op, g.beslist_door, g.klant_id, k.naam AS klant_naam, k.email AS klant_email,
            g.aanvraag_id, a.nummer AS aanvraag_nummer, a.afgerond_op AS aanvraag_afgerond_op, g.nieuwe_aanvraag_id, n.nummer AS nieuwe_aanvraag_nummer,
            f.merk AS fiets_merk, f.model AS fiets_model,
            (SELECT count(*)::int FROM bijlagen b WHERE b.garantieaanvraag_id=g.id) AS aantal_bijlagen
       FROM garantieaanvragen g JOIN klanten k ON k.id=g.klant_id LEFT JOIN aanvragen a ON a.id=g.aanvraag_id
       LEFT JOIN aanvragen n ON n.id=g.nieuwe_aanvraag_id LEFT JOIN fietsen f ON f.id=g.fiets_id
      WHERE ${waar.join(' AND ')}
      ORDER BY (g.status IN ('nieuw','in_behandeling')) DESC, g.aangemaakt_op ${standen.every(s => ['goedgekeurd', 'afgewezen'].includes(s)) && standen.length ? 'DESC' : 'ASC'}, g.id LIMIT 300`, w);
  const tellers = Object.fromEntries((await q('SELECT status, count(*)::int AS n FROM garantieaanvragen WHERE organisatie_id=1 GROUP BY status')).map(r => [r.status, r.n]));
  res.json({ garantie: rijen, tellers: Object.fromEntries(GARANTIE_STANDEN.map(s => [s, tellers[s] || 0])) });
}));

async function haalGarantie(id, vraag = q, slot = '') {
  const [g] = isId(id) ? await vraag(`SELECT * FROM garantieaanvragen WHERE id=$1 AND organisatie_id=1 ${slot}`, [id]) : [];
  if (!g) throw new Fout(404, 'Garantieaanvraag niet gevonden');
  return g;
}

kantoorInstellingen.get('/garantie/:id', veilig(async (req, res) => {
  const g = await haalGarantie(req.params.id);
  const [[klant], aanvraag, [fiets], bijlagen, nieuwe] = await Promise.all([
    q(`SELECT id, naam, email, telefoon, taal, straat, huisnummer, postcode, plaats, zakelijk, bedrijfsnaam FROM klanten WHERE id=$1`, [g.klant_id]),
    g.aanvraag_id ? haalAanvraag(g.aanvraag_id) : null,
    g.fiets_id ? q('SELECT id, merk, model, type, framenummer, kleur FROM fietsen WHERE id=$1', [g.fiets_id]) : [],
    q('SELECT id, soort, mime, grootte, naam, aangemaakt_op FROM bijlagen WHERE garantieaanvraag_id=$1 ORDER BY id', [g.id]),
    g.nieuwe_aanvraag_id ? q('SELECT id, nummer, status, soort FROM aanvragen WHERE id=$1', [g.nieuwe_aanvraag_id]).then(r => r[0] || null) : null,
  ]);
  let oorspronkelijk = null;
  if (aanvraag) {
    const [fietsen, werkorders] = await Promise.all([
      q('SELECT merk, model, type, klacht, werkplaats_fase FROM aanvraag_fietsen WHERE aanvraag_id=$1 ORDER BY volgorde, id', [aanvraag.id]),
      q(`SELECT w.status, r.datum, m.naam AS monteur FROM werkorders w LEFT JOIN ritten r ON r.id=w.rit_id LEFT JOIN monteurs m ON m.id=r.monteur_id WHERE w.aanvraag_id=$1 ORDER BY w.id`, [aanvraag.id]),
    ]);
    const { id, nummer, soort, status, straat, huisnummer, postcode, plaats, aangemaakt_op, afgerond_op, garantie, prijsindicatie_cent } = aanvraag;
    oorspronkelijk = { id, nummer, soort, status, straat, huisnummer, postcode, plaats, aangemaakt_op, afgerond_op, garantie, prijsindicatie_cent, fietsen, werkorders,
      dagen_sinds_afronden: afgerond_op ? Math.floor((nuMoment() - new Date(afgerond_op)) / 864e5) : null };
  }
  res.json({ garantie: g, klant: klant || null, oorspronkelijk, fiets: fiets || null, bijlagen, nieuwe_aanvraag: nieuwe });
}));

kantoorInstellingen.get('/garantie/:id/bijlagen/:bid', veilig(async (req, res) => {
  const g = await haalGarantie(req.params.id);
  const [b] = isId(req.params.bid) ? await q('SELECT id FROM bijlagen WHERE id=$1 AND garantieaanvraag_id=$2', [req.params.bid, g.id]) : [];
  const best = b ? await haalBijlage(b.id) : null;
  if (!best) throw new Fout(404, 'Bestand niet gevonden');
  stuurBestand(res, { ...best, naam: best.naam || `bijlage-${b.id}` });
}));

kantoorInstellingen.post('/garantie/:id/in-behandeling', schrijfRem, veilig(async (req, res) => {
  const [g] = isId(req.params.id) ? await q(`UPDATE garantieaanvragen SET status='in_behandeling' WHERE id=$1 AND organisatie_id=1 AND status='nieuw' RETURNING *`, [req.params.id]) : [];
  if (!g) { await haalGarantie(req.params.id); throw new Fout(409, 'Deze garantieaanvraag is al opgepakt of besloten.'); }
  res.json(g);
}));

kantoorInstellingen.post('/garantie/:id/besluit', schrijfRem, metVeld(async (req, res) => {
  const b = req.body || {};
  if (!['toekennen', 'afwijzen'].includes(b.besluit)) throw new Fout(400, 'Kies toekennen of afwijzen.');
  const uitleg = tekst(b.uitleg, 2000);
  if (b.besluit === 'afwijzen' && !uitleg) throw veldFout('uitleg', 'Leg uit waarom: de klant krijgt dit te lezen.');
  if (b.besluit === 'toekennen' && b.soort !== undefined && !SOORTEN.includes(b.soort)) throw veldFout('soort', 'Kies op locatie, ophalen en brengen of werkplaats.');
  const door = req.gebruiker.naam;
  const naar = b.besluit === 'toekennen' ? 'goedgekeurd' : 'afgewezen';
  // Eerst het besluit vastleggen (één keer: twee keer tegelijk klikken maakt geen twee aanvragen), daarna de aanvraag.
  const [g] = isId(req.params.id) ? await q(
    `UPDATE garantieaanvragen SET status=$2, besluit=$3, beslist_op=$4, beslist_door=$5
      WHERE id=$1 AND organisatie_id=1 AND status IN ('nieuw','in_behandeling') RETURNING *, (SELECT status FROM garantieaanvragen x WHERE x.id=$1) AS was`,
    [req.params.id, naar, uitleg, nuMoment(), door]) : [];
  if (!g) { await haalGarantie(req.params.id); throw new Fout(409, 'Over deze garantieaanvraag is al besloten.'); }
  const [klant] = await q('SELECT * FROM klanten WHERE id=$1', [g.klant_id]);
  let nieuw = null;
  if (naar === 'goedgekeurd' && b.maak_aanvraag !== false) {
    try {
      const orig = g.aanvraag_id ? await haalAanvraag(g.aanvraag_id) : null;
      const [origFiets] = orig ? await q('SELECT fiets_id, merk, model, type FROM aanvraag_fietsen WHERE aanvraag_id=$1 ORDER BY volgorde, id LIMIT 1', [orig.id]) : [];
      const [fiets] = g.fiets_id ? await q('SELECT id, merk, model, type FROM fietsen WHERE id=$1 AND klant_id=$2', [g.fiets_id, klant.id]) : [];
      const soort = b.soort || orig?.soort || 'werkplaats';
      const bron = orig?.postcode ? orig : klant;
      const adres = soort === 'werkplaats' ? {} : { straat: bron.straat, huisnummer: bron.huisnummer, postcode: bron.postcode, plaats: bron.plaats, lat: bron.lat, lon: bron.lon };
      nieuw = await maakAanvraag({
        soort, garantie: true,
        klant: { naam: klant.naam || orig?.naam, email: klant.email, telefoon: klant.telefoon || orig?.telefoon, zakelijk: klant.zakelijk, bedrijfsnaam: klant.bedrijfsnaam },
        adres,
        fietsen: [{ fiets_id: fiets?.id ?? origFiets?.fiets_id ?? null, merk: fiets?.merk ?? origFiets?.merk, model: fiets?.model ?? origFiets?.model, type: fiets?.type ?? origFiets?.type, klacht: `Garantie: ${g.omschrijving}`.slice(0, 2000) }],
        instructies: [`Garantie${orig ? ` op ${orig.nummer}` : ''} (garantieaanvraag ${g.id}), toegekend door ${door}.`, uitleg].filter(Boolean).join(' '),
        taal: klant.taal, whatsapp_toestemming: klant.whatsapp_toestemming,
        extra: { garantieaanvraag_id: g.id, oorspronkelijke_aanvraag: orig?.nummer ?? null },
      }, { bron: 'kantoor', rol: 'kantoor', door, zonderBericht: true });
      await q('UPDATE garantieaanvragen SET nieuwe_aanvraag_id=$2 WHERE id=$1', [g.id, nieuw.id]);
      // De foto's van de klant ook bij de nieuwe aanvraag, zodat werkplaats en monteur ze zien (zelfde bestand, geen kopie).
      await q('UPDATE bijlagen SET aanvraag_id=$2 WHERE garantieaanvraag_id=$1 AND aanvraag_id IS NULL', [g.id, nieuw.id]);
      if (orig) await schrijfLog(orig.id, `Garantie toegekend; nieuwe aanvraag ${nieuw.nummer}`, { door, rol: 'kantoor', soort: 'notitie' });
    } catch (e) {
      // Zonder aanvraag geen half besluit: terug naar de stand van daarvoor, en de reden naar het scherm.
      await q('UPDATE garantieaanvragen SET status=$2, besluit=NULL, beslist_op=NULL, beslist_door=NULL WHERE id=$1', [g.id, g.was]);
      throw e;
    }
  } else if (g.aanvraag_id) {
    await schrijfLog(g.aanvraag_id, `Garantie ${naar === 'goedgekeurd' ? 'toegekend (zonder nieuwe aanvraag)' : 'afgewezen'}`, { door, rol: 'kantoor', soort: 'notitie' });
  }
  let mail = null;
  if (b.mail_klant !== false && klant?.email) {
    const en = klant.taal === 'en';
    const toe = naar === 'goedgekeurd';
    // De nieuwe aanvraag stuurt zelf geen ontvangstmail (zonderBericht): deze ene mail zegt het besluit én geeft de link.
    const volgLink = nieuw?.token ? `${basisUrl()}/status/${nieuw.token}` : null;
    mail = await stuurAccountMail({
      aan: klant.email, taal: klant.taal,
      onderwerp: en ? `Your warranty request: ${toe ? 'approved' : 'not approved'}` : `Je garantieaanvraag is ${toe ? 'toegekend' : 'niet toegekend'}`,
      tekst: en
        ? `Hi ${voornaam(klant.naam)},\n\n${toe ? `We'll fix this under warranty, at no cost to you.${nieuw ? ` Your repair number is ${nieuw.nummer}; we'll get in touch to schedule it.${volgLink ? `\n\nYou can follow the repair here:\n\n${volgLink}` : ''}` : ''}` : 'We have looked at your warranty request and unfortunately cannot approve it.'}${uitleg ? `\n\n${uitleg}` : ''}\n\nKind regards,\nIkMaakJeFiets`
        : `Hoi ${voornaam(klant.naam)},\n\n${toe ? `We lossen dit onder garantie op, zonder kosten voor jou.${nieuw ? ` Je reparatienummer is ${nieuw.nummer}; we nemen contact met je op om het in te plannen.${volgLink ? `\n\nJe kunt de reparatie hier volgen:\n\n${volgLink}` : ''}` : ''}` : 'We hebben je garantieaanvraag bekeken en kunnen hem helaas niet toekennen.'}${uitleg ? `\n\n${uitleg}` : ''}\n\nGroet,\nIkMaakJeFiets`,
    });
  }
  const { was, ...rij } = g;
  res.json({ garantie: { ...rij, nieuwe_aanvraag_id: nieuw?.id ?? null }, nieuwe_aanvraag: nieuw ? { id: nieuw.id, nummer: nieuw.nummer } : null, mail });
}));

// ==== Servicegebied en bedragen ==============================================================================
const BEDRAGEN = ['voorrijkosten_cent', 'ophalen_brengen_cent', 'fast_lane_cent'];
const centen = (v, veld) => {
  const n = Number(v);
  if (v === '' || v == null || !Number.isInteger(n) || n < 0) throw veldFout(veld, 'Vul een bedrag in, bijvoorbeeld 29,95.');
  if (n > MAX_BEDRAG) throw veldFout(veld, 'Hooguit € 1.000.');
  return n;
};

async function bedragen() {
  const [{ instellingen: ruw }] = await q('SELECT instellingen FROM organisaties WHERE id=1');
  const inst = (await organisatie(1)).instellingen;
  return {
    bedragen: Object.fromEntries(BEDRAGEN.map(k => [k, inst[k]])),
    // Of kantoor de bedragen hier al eens heeft vastgesteld. Een nieuwe installatie krijgt bij het starten de voorbeeldbedragen
    // uit src/db.js in de database; aan de sleutels is dus niet te zien of iemand ze heeft ingevuld. Daarom dit merkteken.
    vastgesteld: ruw?.bedragen_vastgesteld || null,
    voorbeeld: Object.fromEntries(BEDRAGEN.map(k => [k, STANDAARD_INSTELLINGEN[k]])),
    // Werkplaats: adres en openingstijden die in de e-mail "je kunt je fiets brengen/ophalen" komen (src/aanvraagberichten.js).
    werkplaats: { adres: inst.werkplaats_adres || '', open: inst.werkplaats_open || '', depot_adres: (await organisatie(1)).depot_adres || '' },
  };
}

kantoorInstellingen.get('/servicegebied', veilig(async (_req, res) => {
  const regios = await q(`SELECT r.id, r.naam, r.postcodes, (r.grens IS NOT NULL) AS heeft_grens, r.voorrijkosten_cent, r.fast_lane, r.zichtbaar_voor_klant,
                                 (SELECT count(*)::int FROM ritten t WHERE t.regio_id=r.id AND t.datum >= $1) AS ritten_vooruit
                            FROM regios r WHERE r.organisatie_id=1 ORDER BY r.naam`, [nu().datum]);
  res.json({ regios, ...(await bedragen()) });
}));

kantoorInstellingen.put('/servicegebied/regios/:id', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const b = req.body || {}, zet = [], w = [req.params.id];
  if (b.voorrijkosten_cent !== undefined) { w.push(b.voorrijkosten_cent === null || b.voorrijkosten_cent === '' ? null : centen(b.voorrijkosten_cent, 'voorrijkosten_cent')); zet.push(`voorrijkosten_cent=$${w.length}`); }
  for (const k of ['fast_lane', 'zichtbaar_voor_klant']) if (b[k] !== undefined) { w.push(b[k] === true); zet.push(`${k}=$${w.length}`); }
  if (!zet.length) throw new Fout(400, 'Er is niets om te wijzigen.');
  const [r] = isId(req.params.id) ? await q(`UPDATE regios SET ${zet.join(', ')} WHERE id=$1 AND organisatie_id=1 RETURNING id, naam, postcodes, (grens IS NOT NULL) AS heeft_grens, voorrijkosten_cent, fast_lane, zichtbaar_voor_klant`, w) : [];
  if (!r) throw new Fout(404, 'Regio niet gevonden');
  res.json(r);
}));

kantoorInstellingen.put('/servicegebied/bedragen', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const nieuw = {};
  for (const k of BEDRAGEN) if (req.body?.[k] !== undefined) nieuw[k] = centen(req.body[k], k);
  if (!Object.keys(nieuw).length) throw new Fout(400, 'Er is niets om te wijzigen.');
  nieuw.bedragen_vastgesteld = { op: nuMoment().toISOString(), door: req.gebruiker.naam };
  await q(`UPDATE organisaties SET instellingen = instellingen || $2::jsonb WHERE id=$1`, [1, JSON.stringify(nieuw)]);
  res.json(await bedragen());
}));

kantoorInstellingen.put('/servicegebied/werkplaats', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const b = req.body || {}, nieuw = {};
  if (b.adres !== undefined) { if (String(b.adres ?? '').length > 300) throw veldFout('adres', 'Hooguit 300 tekens.'); nieuw.werkplaats_adres = tekst(b.adres, 300) || ''; }
  if (b.open !== undefined) { if (String(b.open ?? '').length > 300) throw veldFout('open', 'Hooguit 300 tekens.'); nieuw.werkplaats_open = tekst(b.open, 300) || ''; }
  if (!Object.keys(nieuw).length) throw new Fout(400, 'Er is niets om te wijzigen.');
  await q(`UPDATE organisaties SET instellingen = instellingen || $2::jsonb WHERE id=$1`, [1, JSON.stringify(nieuw)]);
  res.json((await bedragen()).werkplaats);
}));

kantoorInstellingen.get('/servicegebied/proef', proefRem, metVeld(async (req, res) => {
  const pc = String(req.query.postcode || '').replace(/\s/g, '').toUpperCase();
  if (!/^\d{4}[A-Z]{2}$/.test(pc)) throw veldFout('postcode', 'Vul een postcode in, bijvoorbeeld 1102 CT.');
  const fast = req.query.fast_lane === '1' || req.query.fast_lane === 'true';
  const code = schoonCode(req.query.kortingscode).slice(0, 40) || null;
  // Eerst op postcode; alleen als er regio's met een getekende grens zijn en de postcode nergens in valt, het punt opzoeken (PDOK).
  let punt = {};
  let gebied = await servicegebied({ postcode: pc });
  if (!gebied.in_gebied) {
    const [{ n }] = await q('SELECT count(*)::int AS n FROM regios WHERE organisatie_id=1 AND zichtbaar_voor_klant AND grens IS NOT NULL');
    if (n) { const p = await zoekAdres({ postcode: pc }); if (p) { punt = { lat: p.lat, lon: p.lon }; gebied = await servicegebied({ postcode: pc, ...punt }); } }
  }
  const uitkomsten = {};
  for (const soort of SOORTEN) uitkomsten[soort] = await berekenIndicatie({ soort, postcode: pc, ...punt, fast_lane: fast, kortingscode: code });
  res.json({ postcode: pc, in_gebied: gebied.in_gebied, regio: gebied.regio, uitkomsten });
}));
