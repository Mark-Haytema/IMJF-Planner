// v2: het werkplaatsbord. Gemount op /api/werkplaats (src/server.js). Het scherm staat in public/werkplaats.html en
// public/werkplaats/; inloggen en uitloggen gaan via POST /api/beheer/login (en /login/code bij de tweede stap) en
// POST /api/beheer/uitloggen.
//
//   GET  /ik                         wie is er ingelogd
//   GET  /bord?terug=1               alle fietsen in de werkplaats per fase, plus de strook "Vandaag";
//                                    "opgehaald" alleen de laatste twee uur van vandaag (met terug=1: de laatste 7 dagen)
//   GET  /zoek?q=                    een fiets vinden op sticker-code (qr_token) of aanvraagnummer (voor een losse scanner)
//   GET  /fiets/:id                  alles wat de monteur over één fiets moet weten (zonder prijzen of betaalgegevens)
//   POST /fiets/:id/fase             { fase, notitie?, datum? }   via zetFase; wacht op onderdelen eist een notitie
//   POST /fiets/:id/innemen          { notitie? }                 fase ingenomen, schade-notitie als memo, sticker-code
//   POST /fiets/:id/sticker          sticker-code maken (de fiets wordt dan een fiets van de klant)
//   POST /fiets/:id/foto             ruw bestand (foto) via bewaarBijlage, rol werkplaats
//   POST /fiets/:id/memo             { tekst }                    memo voor of van kantoor
//   POST /fiets/:id/bus              ophalen en brengen: de fiets is meegegeven aan de bus (alleen een logregel)
//   GET  /bijlage/:id                een foto bij een werkplaatsfiets
//
// TOEGANG: ingelogd als kantoorgebruiker (cookie `beheer`, ook met de tweede stap) met de rol beheerder, planner of
// werkplaats. De rol werkplaats komt NIET in /api/beheer (eisBeheer weigert die); alles voor de werkplaats staat dus hier.
// Alleen fietsen van aanvragen voor de werkplaats of voor ophalen en brengen; een andere fiets geeft 404.
//
// Per fiets bewaren we een paar dingen in het logboek van de aanvraag, met het id van de fiets in `soort` (er is geen kolom
// voor de fiets in aanvraag_logboek): 'onderdelen:<id>' (waarop de fiets wacht), 'bus:<id>' (meegegeven aan de bus),
// 'innemen:<id>' (schade bij binnenkomst). Die regels zijn intern (voor_klant = false).
import { Router } from 'express';
import { q, organisatie } from '../db.js';
import { eisKantoor, eisRol, veilig, Fout, beperk } from '../auth.js';
import { FASES, FASE_TEKST, FASE_OVERGANGEN, zetFase, voegMemoToe, memosVan, schrijfLog, werkordersVan } from '../aanvragen.js';
import { hangFietsAanKlant, qrTokenVoor } from '../klanten.js';
import { bewaarBijlage, haalBijlage, herkenSoort, SOORTEN as BESTANDSSOORTEN, ontvangUpload } from '../opslag.js';
import { nu, nuMoment, vanLokaal, datumTekst } from '../tijd.js';

export const werkplaats = Router();
werkplaats.use(eisKantoor, eisRol('beheerder', 'planner', 'werkplaats'));

const WERKPLAATS_SOORTEN = ['werkplaats', 'ophalen_brengen'];
const isId = v => /^\d{1,9}$/.test(String(v ?? ''));
const tekst = (v, max) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || f.type || 'Fiets';
const wie = req => ({ door: req.gebruiker.naam, rol: 'werkplaats' });
const ACTIEF = ['adres_onbekend', 'planbaar', 'dag_gekozen', 'ingepland', 'onderweg', 'aangekomen'];

// Een royale rem: een tablet in de werkplaats tikt veel, maar een script dat op hol slaat moet stoppen.
const remSchrijf = beperk(600, 10 * 60_000);
const remZoek = beperk(300, 10 * 60_000);
const remFoto = beperk(120, 10 * 60_000);

/** De fiets met zijn aanvraag; 404 als hij niet (meer) in de werkplaats thuishoort. */
async function haalFiets(id) {
  if (!isId(id)) throw new Fout(404, 'Fiets niet gevonden');
  const [f] = await q(`SELECT af.*, a.nummer, a.soort, a.status, a.klant_id, a.naam AS klant_naam
                         FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id
                        WHERE af.id=$1 AND a.organisatie_id=1 AND a.soort = ANY($2) AND a.status IN ('goedgekeurd','afgerond')`, [Number(id), WERKPLAATS_SOORTEN]);
  if (!f) throw new Fout(404, 'Fiets niet gevonden');
  return f;
}

/**
 * Werkplaats: de kern (src/aanvraagberichten.js) mailt de klant, of de contactpersoon van de partner, zodra ALLE fietsen
 * van de aanvraag klaar zijn. Vooraf zeggen we wat er gaat gebeuren; achteraf wat er echt is gebeurd (uit `berichten`).
 */
async function berichtBijKlaarWerkplaats(f, achteraf) {
  const [a] = await q('SELECT id, bron, email, partner_gebruiker_id FROM aanvragen WHERE id=$1', [f.aanvraag_id]);
  const wie = a?.bron === 'partner' ? 'de partner' : 'de klant';
  const fietsen = await q('SELECT id, werkplaats_fase FROM aanvraag_fietsen WHERE aanvraag_id=$1', [f.aanvraag_id]);
  const anderen = fietsen.filter(x => x.id !== f.id && !['klaar', 'opgehaald'].includes(x.werkplaats_fase));
  if (anderen.length) {
    return { klant_bericht: false, tekst: `Nog ${anderen.length === 1 ? 'één fiets' : `${anderen.length} fietsen`} van deze aanvraag ${anderen.length === 1 ? 'is' : 'zijn'} niet klaar; ${wie} krijgt pas bericht als alles klaar is.` };
  }
  const bel = 'Bel of app zelf als dat nodig is.';
  if (!achteraf) {
    const o = await organisatie(1);
    if (!Number(o.instellingen.aanvraag_berichten ?? 1)) return { klant_bericht: false, tekst: `Berichten bij aanvragen staan uit; ${wie} krijgt geen bericht. ${bel}` };
    if (a?.bron === 'partner' ? !a.partner_gebruiker_id : !a?.email) return { klant_bericht: false, tekst: `Er is geen e-mailadres bekend; ${wie} krijgt geen bericht. ${bel}` };
    if (!process.env.SMTP_URL) return { klant_bericht: false, tekst: `Er is geen mailserver ingesteld; ${wie} krijgt nu geen mail. ${bel}` };
    return { klant_bericht: true, tekst: `${wie[0].toUpperCase()}${wie.slice(1)} krijgt een e-mail dat de fiets klaarstaat.` };
  }
  const [b] = await q(`SELECT status FROM berichten WHERE aanvraag_id=$1 AND soort='aanvraag_klaar' ORDER BY id DESC LIMIT 1`, [f.aanvraag_id]);
  if (b?.status === 'verzonden') return { klant_bericht: true, tekst: `${wie[0].toUpperCase()}${wie.slice(1)} heeft een e-mail gekregen dat de fiets klaarstaat.` };
  return { klant_bericht: false, tekst: `${wie[0].toUpperCase()}${wie.slice(1)} kreeg geen e-mail (${b ? b.status : 'geen e-mailadres, of berichten staan uit'}). ${bel}` };
}

/** Wat er gebeurt als deze fiets op klaar gaat (vooraf, voor de bevestiging) of is gegaan (achteraf). */
async function berichtBijKlaar(f, { achteraf = false, werkordersVoor = [] } = {}) {
  if (f.soort === 'werkplaats') return berichtBijKlaarWerkplaats(f, achteraf);
  const fietsen = await q('SELECT id, werkplaats_fase FROM aanvraag_fietsen WHERE aanvraag_id=$1', [f.aanvraag_id]);
  const anderen = fietsen.filter(x => x.id !== f.id && !['klaar', 'opgehaald'].includes(x.werkplaats_fase));
  if (anderen.length) {
    return { klant_bericht: false, tekst: `Nog ${anderen.length === 1 ? 'één fiets' : `${anderen.length} fietsen`} van deze aanvraag ${anderen.length === 1 ? 'is' : 'zijn'} niet klaar. De bus brengt pas terug als alles klaar is; de klant krijgt nu nog geen bericht.` };
  }
  const [a] = await q('SELECT email FROM aanvragen WHERE id=$1', [f.aanvraag_id]);
  if (!achteraf) {
    const terugAl = (await werkordersVan(f.aanvraag_id)).some(w => w.soort === 'afleveren' && w.status !== 'geannuleerd');
    if (terugAl) return { klant_bericht: false, tekst: 'Er staat al een afspraak om terug te brengen in de planner; de klant krijgt geen nieuw bericht.' };
    if (!a?.email) return { klant_bericht: false, tekst: 'De planner maakt een afspraak om terug te brengen. De klant heeft geen e-mailadres, dus kantoor moet de klant zelf bellen.' };
    if (!process.env.SMTP_URL) return { klant_bericht: false, tekst: 'De planner maakt een afspraak om terug te brengen. Er is geen mailserver ingesteld, dus de klant krijgt nu geen mail; kantoor moet de klant de link sturen.' };
    return { klant_bericht: true, tekst: 'De planner maakt een afspraak om terug te brengen en de klant krijgt een mail met een link om een moment te kiezen.' };
  }
  // Achteraf: kijk wat er echt is gebeurd.
  const oud = new Set(werkordersVoor.map(w => w.id));
  const nieuw = (await werkordersVan(f.aanvraag_id)).find(w => w.soort === 'afleveren' && !oud.has(w.id));
  if (!nieuw) return { klant_bericht: false, tekst: 'Er is geen nieuwe afspraak om terug te brengen gemaakt (er stond er al een, of het lukte niet: kijk in het logboek). De klant krijgt geen nieuw bericht.' };
  const [b] = await q(`SELECT status FROM berichten WHERE werkorder_id=$1 AND soort='planlink' ORDER BY id DESC LIMIT 1`, [nieuw.id]);
  if (b?.status === 'verzonden') return { klant_bericht: true, tekst: `Afspraak ${nieuw.extern_ref} om terug te brengen staat in de planner. De klant heeft een mail gekregen met een link om een moment te kiezen.` };
  return { klant_bericht: false, tekst: `Afspraak ${nieuw.extern_ref} om terug te brengen staat in de planner, maar de klant kreeg geen mail (${b ? b.status : 'niet verstuurd'}). Laat kantoor de klant de link sturen.` };
}

/** De laatste logregel per fiets met dit voorvoegsel in `soort` (onderdelen:, bus:, innemen:). */
async function laatsteRegels(aanvraagIds, voorvoegsel) {
  if (!aanvraagIds.length) return new Map();
  const rijen = await q(`SELECT DISTINCT ON (soort) soort, tekst, op, door FROM aanvraag_logboek
                          WHERE aanvraag_id = ANY($1) AND soort LIKE $2 ORDER BY soort, id DESC`, [aanvraagIds, `${voorvoegsel}:%`]);
  return new Map(rijen.map(r => [Number(r.soort.split(':')[1]), r]));
}

// ---- Wie ---------------------------------------------------------------------------------------------
werkplaats.get('/ik', (req, res) => res.json({ naam: req.gebruiker.naam, rol: req.gebruiker.rol }));

// ---- Het bord ----------------------------------------------------------------------------------------
werkplaats.get('/bord', remZoek, veilig(async (req, res) => {
  const terug = req.query.terug === '1';
  const n = nu(), moment = nuMoment();
  const begin = vanLokaal(n.datum, 0);
  const grens = terug ? new Date(moment.getTime() - 7 * 864e5) : new Date(Math.max(begin.getTime(), moment.getTime() - 2 * 3600e3));
  const rijen = await q(
    `SELECT af.id, af.aanvraag_id, af.fiets_id, af.merk, af.model, af.type, af.klacht, af.werkplaats_fase AS fase, af.fase_sinds, af.volgorde,
            a.nummer, a.soort, a.status, a.naam, a.bedrijfsnaam, a.telefoon, a.fast_lane, a.garantie, p.naam AS partner_naam,
            (SELECT count(*)::int FROM aanvraag_fietsen x WHERE x.aanvraag_id=a.id) AS aantal,
            (SELECT count(*)::int FROM bijlagen b WHERE b.aanvraag_fiets_id=af.id) AS fotos,
            (SELECT count(*)::int FROM memos m WHERE m.aanvraag_id=a.id) AS memos,
            fi.qr_token
       FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id
       LEFT JOIN partners p ON p.id=a.partner_id LEFT JOIN fietsen fi ON fi.id=af.fiets_id
      WHERE a.organisatie_id=1 AND a.soort = ANY($1)
        AND ((a.status='goedgekeurd' AND af.werkplaats_fase IS DISTINCT FROM 'opgehaald')
             OR (a.status IN ('goedgekeurd','afgerond') AND af.werkplaats_fase='opgehaald' AND af.fase_sinds >= $2))
      ORDER BY a.fast_lane DESC, af.fase_sinds ASC NULLS FIRST, af.id`, [WERKPLAATS_SOORTEN, grens]);
  const ids = [...new Set(rijen.map(r => r.aanvraag_id))];
  const [wos, onderdelen, bus] = await Promise.all([ids.length ? werkordersVan(ids) : [], laatsteRegels(ids, 'onderdelen'), laatsteRegels(ids, 'bus')]);

  const fietsen = rijen.map(r => {
    const eigen = wos.filter(w => w.aanvraag_id === r.aanvraag_id && w.status !== 'geannuleerd');
    const ophalen = eigen.filter(w => w.soort === 'ophalen').at(-1) || null;
    const terugbreng = eigen.filter(w => w.soort === 'afleveren').at(-1) || null;
    const wo = w => (w ? { ref: w.extern_ref, status: w.status, datum: w.datum, datum_tekst: w.datum ? datumTekst(w.datum, 'nl') : null } : null);
    return {
      id: r.id, aanvraag_id: r.aanvraag_id, nummer: r.nummer, soort: r.soort, naam: r.naam, bedrijfsnaam: r.bedrijfsnaam,
      telefoon: r.telefoon, // alleen voor het zoeken; het bord toont hem niet
      merk: r.merk, model: r.model, type: r.type, klacht: r.klacht, fase: r.fase || 'verwacht', fase_sinds: r.fase_sinds,
      fast_lane: r.fast_lane, garantie: r.garantie, partner_naam: r.partner_naam, aantal: r.aantal, volgnr: r.volgorde + 1,
      fotos: r.fotos, memos: r.memos, qr_token: r.qr_token,
      onderdelen: onderdelen.get(r.id)?.tekst || null,
      bus: r.soort === 'ophalen_brengen' ? { ophalen: wo(ophalen), terug: wo(terugbreng), meegegeven: bus.get(r.id)?.op || null } : null,
    };
  });

  // Vandaag: wat er binnenkomt en wat er af moet.
  const vandaag = { binnen: [], af: [] };
  for (const f of fietsen) {
    if (f.fase === 'verwacht') {
      if (f.soort === 'werkplaats') vandaag.binnen.push({ id: f.id, reden: 'Brengt de fiets zelf' });
      else if (f.bus?.ophalen?.status === 'afgerond') vandaag.binnen.push({ id: f.id, reden: 'Opgehaald door de bus' });
      else if (f.bus?.ophalen?.datum === n.datum && ACTIEF.includes(f.bus.ophalen.status)) vandaag.binnen.push({ id: f.id, reden: 'De bus haalt hem vandaag op' });
    } else if (f.fase !== 'opgehaald') {
      if (f.bus?.terug?.datum === n.datum && ACTIEF.includes(f.bus.terug.status)) vandaag.af.push({ id: f.id, reden: f.fase === 'klaar' ? 'Gaat vandaag terug met de bus' : 'Gaat vandaag terug met de bus, nog niet klaar' });
      else if (f.fast_lane && f.fase !== 'klaar') vandaag.af.push({ id: f.id, reden: 'Fast Lane' });
    }
  }
  res.json({ nu: moment, datum: n.datum, datum_tekst: datumTekst(n.datum, 'nl'), terug, fases: FASES, fase_tekst: FASE_TEKST, overgangen: FASE_OVERGANGEN, fietsen, vandaag });
}));

// ---- Zoeken op sticker-code of nummer (een losse scanner typt gewoon in het zoekveld) -------------------
werkplaats.get('/zoek', remZoek, veilig(async (req, res) => {
  const z = String(req.query.q || '').trim().slice(0, 80);
  if (z.length < 3) return res.json({ fietsen: [] });
  const nummer = /^(a-?)?\d{4,9}$/i.test(z) ? `A-${z.replace(/^a-?/i, '')}` : null;
  const rijen = await q(
    `SELECT af.id, a.nummer FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id LEFT JOIN fietsen fi ON fi.id=af.fiets_id
      WHERE a.organisatie_id=1 AND a.soort = ANY($1) AND a.status IN ('goedgekeurd','afgerond')
        AND (fi.qr_token = $2 OR a.nummer = $3)
      ORDER BY (a.status='goedgekeurd') DESC, a.id DESC, af.volgorde, af.id LIMIT 10`, [WERKPLAATS_SOORTEN, z, nummer]);
  res.json({ fietsen: rijen });
}));

// ---- Eén fiets ---------------------------------------------------------------------------------------
async function details(f) {
  const [[a], fietsen, bijlagen, logboek, memos, wos] = await Promise.all([
    q(`SELECT a.id, a.nummer, a.soort, a.status, a.bron, a.naam, a.bedrijfsnaam, a.telefoon, a.email, a.zakelijk, a.straat, a.huisnummer, a.postcode, a.plaats,
              a.klant_opmerking, a.instructies, a.fast_lane, a.garantie, a.taal, a.aangemaakt_op, p.naam AS partner_naam
         FROM aanvragen a LEFT JOIN partners p ON p.id=a.partner_id WHERE a.id=$1`, [f.aanvraag_id]),
    q(`SELECT af.id, af.merk, af.model, af.type, af.klacht, af.werkplaats_fase AS fase, af.fase_sinds, af.volgorde, fi.qr_token
         FROM aanvraag_fietsen af LEFT JOIN fietsen fi ON fi.id=af.fiets_id WHERE af.aanvraag_id=$1 ORDER BY af.volgorde, af.id`, [f.aanvraag_id]),
    q(`SELECT id, aanvraag_fiets_id, soort, mime, naam, rol, door, aangemaakt_op FROM bijlagen WHERE aanvraag_id=$1 AND soort='foto' ORDER BY id`, [f.aanvraag_id]),
    q(`SELECT id, op, door, rol, soort, tekst FROM aanvraag_logboek WHERE aanvraag_id=$1 ORDER BY id`, [f.aanvraag_id]),
    memosVan(f.aanvraag_id),
    werkordersVan(f.aanvraag_id),
  ]);
  const deze = fietsen.find(x => x.id === f.id);
  const fase = deze.fase || 'verwacht';
  const vanDeze = s => s.includes(':') && Number(s.split(':')[1]) === f.id;
  return {
    id: f.id, aanvraag_id: f.aanvraag_id, nummer: a.nummer, soort: a.soort, status: a.status, bron: a.bron,
    klant: { naam: a.naam, bedrijfsnaam: a.bedrijfsnaam, telefoon: a.telefoon, email: a.email, zakelijk: a.zakelijk, taal: a.taal },
    adres: a.soort === 'ophalen_brengen' ? { straat: a.straat, huisnummer: a.huisnummer, postcode: a.postcode, plaats: a.plaats } : null,
    klant_opmerking: a.klant_opmerking, instructies: a.instructies, fast_lane: a.fast_lane, garantie: a.garantie, partner_naam: a.partner_naam,
    aangemaakt_op: a.aangemaakt_op,
    fiets: { ...deze, fase, fase_tekst: FASE_TEKST[fase] },
    andere_fietsen: fietsen.filter(x => x.id !== f.id).map(x => ({ id: x.id, merk: x.merk, model: x.model, type: x.type, fase: x.fase || 'verwacht', fase_tekst: FASE_TEKST[x.fase || 'verwacht'] })),
    volgende: FASE_OVERGANGEN[fase],
    // Foto's van de klant (bij de aanvraag of bij deze fiets) en van de werkplaats bij deze fiets.
    fotos: bijlagen.filter(b => b.aanvraag_fiets_id == null || b.aanvraag_fiets_id === f.id).map(b => ({ ...b, url: `/api/werkplaats/bijlage/${b.id}` })),
    // De tijdlijn: fases en wat de werkplaats per fiets vastlegde; plus wat er met de aanvraag gebeurde.
    tijdlijn: logboek.filter(l => ['fase', 'aangemaakt', 'status', 'werkorder', 'bijlage'].includes(l.soort) || vanDeze(l.soort))
      .map(l => ({ op: l.op, door: l.door, rol: l.rol, soort: l.soort.split(':')[0], tekst: l.tekst })),
    onderdelen: [...logboek].reverse().find(l => l.soort === `onderdelen:${f.id}`)?.tekst || null,
    meegegeven: [...logboek].reverse().find(l => l.soort === `bus:${f.id}`)?.op || null,
    memos: memos.map(m => ({ id: m.id, door: m.door, tekst: m.tekst, op: m.aangemaakt_op })),
    werkorders: wos.filter(w => w.status !== 'geannuleerd').map(w => ({ ref: w.extern_ref, soort: w.soort, status: w.status, datum: w.datum, datum_tekst: w.datum ? datumTekst(w.datum, 'nl') : null })),
    bij_klaar: FASE_OVERGANGEN[fase].includes('klaar') ? await berichtBijKlaar({ ...f, soort: a.soort }) : null,
  };
}

werkplaats.get('/fiets/:id', veilig(async (req, res) => res.json(await details(await haalFiets(req.params.id)))));

werkplaats.post('/fiets/:id/fase', remSchrijf, veilig(async (req, res) => {
  const f = await haalFiets(req.params.id);
  const fase = String(req.body?.fase || '');
  if (!FASES.includes(fase)) throw new Fout(400, 'Onbekende fase.');
  if (fase === 'opgehaald' && f.soort === 'ophalen_brengen') throw new Fout(409, 'Deze fiets gaat terug met de bus. Hij staat vanzelf op opgehaald als de monteur het terugbrengen afmeldt.');
  let notitie = null;
  if (fase === 'wacht_op_onderdelen') {
    notitie = tekst(req.body?.notitie, 300);
    if (!notitie || notitie.length < 3) throw new Fout(400, 'Schrijf op welk onderdeel er nodig is en wanneer het komt.');
    const datum = String(req.body?.datum || '');
    if (datum && !/^\d{4}-\d\d-\d\d$/.test(datum)) throw new Fout(400, 'Ongeldige datum.');
    if (datum) notitie = `${notitie} (verwacht ${datumTekst(datum, 'nl')})`;
  }
  const werkordersVoor = fase === 'klaar' ? await werkordersVan(f.aanvraag_id) : [];
  const fiets = await zetFase(f.id, fase, wie(req));
  if (notitie) {
    await schrijfLog(f.aanvraag_id, `${fietsNaam(f)}: wacht op ${notitie}`, { ...wie(req), soort: `onderdelen:${f.id}` });
    await voegMemoToe(f.aanvraag_id, `Wacht op onderdelen (${fietsNaam(f)}): ${notitie}`, wie(req));
  }
  const bericht = fase === 'klaar' ? await berichtBijKlaar(f, { achteraf: true, werkordersVoor }) : null;
  res.json({ fiets: { id: fiets.id, fase: fiets.werkplaats_fase, fase_tekst: fiets.fase_tekst }, bericht });
}));

werkplaats.post('/fiets/:id/innemen', remSchrijf, veilig(async (req, res) => {
  const f = await haalFiets(req.params.id);
  const notitie = tekst(req.body?.notitie, 1000);
  if ((f.werkplaats_fase || 'verwacht') !== 'verwacht') throw new Fout(409, 'Deze fiets is al ingenomen.');
  await zetFase(f.id, 'ingenomen', wie(req));
  if (notitie) {
    await schrijfLog(f.aanvraag_id, `${fietsNaam(f)}: bij binnenkomst: ${notitie}`, { ...wie(req), soort: `innemen:${f.id}` });
    await voegMemoToe(f.aanvraag_id, `Bij innemen (${fietsNaam(f)}): ${notitie}`, wie(req));
  }
  const sticker = await stickerVoor(f).catch(() => null);
  res.json({ ok: true, sticker });
}));

/** De sticker-code: de fiets uit de aanvraag wordt een fiets van de klant (als er een klant is) en krijgt een code. */
async function stickerVoor(f) {
  if (!f.klant_id) return null;
  const fiets = await hangFietsAanKlant(f.id);
  return qrTokenVoor(fiets.id);
}

werkplaats.post('/fiets/:id/sticker', remSchrijf, veilig(async (req, res) => {
  const f = await haalFiets(req.params.id);
  if (!f.klant_id) throw new Fout(409, 'Deze aanvraag hoort niet bij een klant (geen e-mailadres); een sticker-code kan dan niet.');
  res.json({ sticker: await stickerVoor(f) });
}));

werkplaats.post('/fiets/:id/foto', remFoto, ontvangUpload(15 * 1024 * 1024), veilig(async (req, res) => {
  const f = await haalFiets(req.params.id);
  const mime = herkenSoort(req.body);
  if (Buffer.isBuffer(req.body) && req.body.length && (!mime || BESTANDSSOORTEN[mime].soort !== 'foto')) throw new Fout(415, 'Alleen foto\'s (jpg, png, webp of heic).');
  const b = await bewaarBijlage(req.body, { aanvraagId: f.aanvraag_id, aanvraagFietsId: f.id, naam: decodeURIComponent(String(req.get('X-Bestandsnaam') || '')).slice(0, 200) || 'foto werkplaats', door: req.gebruiker.naam, rol: 'werkplaats' });
  await schrijfLog(f.aanvraag_id, `${fietsNaam(f)}: foto toegevoegd door de werkplaats`, { ...wie(req), soort: 'bijlage' });
  res.status(201).json({ ...b, rol: 'werkplaats', url: `/api/werkplaats/bijlage/${b.id}` });
}));

werkplaats.post('/fiets/:id/memo', remSchrijf, veilig(async (req, res) => {
  const f = await haalFiets(req.params.id);
  const t = tekst(req.body?.tekst, 2000);
  if (!t) throw new Fout(400, 'Een memo mag niet leeg zijn.');
  const m = await voegMemoToe(f.aanvraag_id, t, wie(req));
  res.status(201).json({ id: m.id, door: m.door, tekst: m.tekst, op: m.aangemaakt_op });
}));

werkplaats.post('/fiets/:id/bus', remSchrijf, veilig(async (req, res) => {
  const f = await haalFiets(req.params.id);
  if (f.soort !== 'ophalen_brengen') throw new Fout(409, 'Deze fiets gaat niet met de bus terug.');
  if (f.werkplaats_fase !== 'klaar') throw new Fout(409, 'Zet de fiets eerst op klaar.');
  const terug = (await werkordersVan(f.aanvraag_id)).find(w => w.soort === 'afleveren' && ACTIEF.includes(w.status));
  if (!terug) throw new Fout(409, 'Er staat nog geen afspraak om terug te brengen.');
  await schrijfLog(f.aanvraag_id, `${fietsNaam(f)}: meegegeven aan de bus (${terug.extern_ref})`, { ...wie(req), soort: `bus:${f.id}` });
  res.json({ ok: true });
}));

// ---- Foto's ------------------------------------------------------------------------------------------
werkplaats.get('/bijlage/:id', veilig(async (req, res) => {
  if (!isId(req.params.id)) throw new Fout(404, 'Niet gevonden');
  const [b] = await q(`SELECT b.id FROM bijlagen b JOIN aanvragen a ON a.id=b.aanvraag_id
                        WHERE b.id=$1 AND a.organisatie_id=1 AND a.soort = ANY($2) AND a.status IN ('goedgekeurd','afgerond') AND b.soort='foto'`, [Number(req.params.id), WERKPLAATS_SOORTEN]);
  const best = b ? await haalBijlage(b.id) : null;
  if (!best) throw new Fout(404, 'Niet gevonden');
  res.set({ 'Content-Type': best.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=300', 'Content-Disposition': 'inline' }).send(best.data);
}));
