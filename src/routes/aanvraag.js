// v2: het openbare deel achter het aanvraagformulier (/) en de statuspagina (/status/<token>). Gemount op /api/aanvraag.
//
//   GET    /formulier                  de instellingen van het formulier: welke soorten het aanbiedt, waar de werkplaats is
//   GET    /ik                         de ingelogde klant (cookie `klant`, optioneel): gegevens en fietsen om voor te stellen
//   POST   /adres                      postcode en huisnummer: adres (PDOK), servicegebied en de prijsindicatie
//   POST   /prijs                      de prijsindicatie met Fast Lane en kortingscode
//   POST   /upload?concept=...         een bestand bij een formulier dat nog niet is ingediend
//   GET    /upload/:id?concept=...     dat bestand weer tonen (voorvertoning na verversen)
//   DELETE /upload/:id?concept=...     en weghalen
//   POST   /indienen                   de aanvraag indienen (maakAanvraag, bron klant)
//   GET    /status/:token              de status zonder account, zonder persoonsgegevens die de link niet nodig heeft
//   GET    /status/:token/bijlage/:id  een bestand van die aanvraag
//   POST   /status/:token/opmerking    de opmerking bij de aanvraag wijzigen (zolang de kern dat toelaat)
//   POST   /status/:token/upload       een extra foto of video
//   POST   /status/:token/annuleren    de aanvraag annuleren (zolang er nog niets in gang is gezet)
//
// TOEGANG: alles hier is openbaar (openbaar('reden') per route) met een rem per bezoeker (beperk). De klant komt alleen uit
// de sessie (req.klant); de statuspagina alleen op het geheime token. Een bijlage die niet bij het concept of het token hoort
// geeft 404. Er gaat hier zelf geen e-mail uit: wat maakAanvraag aan berichten doet, is van de kern.
//
// Alleen voor dit formulier (bron `klant`; kantoor en partners hebben eigen routes en houden alles):
// - de soort moet in de instelling `aanvraag_soorten` staan (standaard op locatie en werkplaats);
// - elke fiets heeft een merk: ingevuld, of het merk van de eigen fiets uit het account (fiets_id), of bewust
//   `merk_onbekend: true` ("Weet ik niet"; dan blijft het merk leeg). Een fout bij een veld komt terug als
//   { fout, veld, fiets } zodat het scherm de melding bij het goede veld zet.
import { Router } from 'express';
import { openbaar, beperk, veilig, Fout } from '../auth.js';
import { eisKlant } from '../accounts.js';
import { maakAanvraag, aanvraagBijToken, wijzigAanvraag, zetStatus, schrijfLog } from '../aanvragen.js';
import { berekenIndicatie, schoonCode, SOORTEN, vanafPrijzen } from '../prijs.js';
import { ontvangUpload, bewaarBijlage, haalBijlage, verwijderBijlage, MAX_UPLOAD, stuurBestand, bestandsnaamUit } from '../opslag.js';
import { klantBijId, fietsenVan, geldigEmail, schoonEmail, schoonPostcode, bevatLink } from '../klanten.js';
import { zoekAdres } from '../geocode.js';
import { q, organisatie } from '../db.js';

export const aanvraag = Router();

// ---- Grenzen voor wat een bezoeker mag sturen (de kern controleert daarnaast zelf) ----------------------------------
export const GRENZEN = { fietsen: 10, naam: 200, email: 200, telefoon: 40, bedrijfsnaam: 200, straat: 200, plaats: 120, huisnummer: 20,
  merk: 80, model: 80, klacht: 2000, opmerking: 2000, kortingscode: 40 };
/** De soorten die het openbare formulier aanbiedt, uit de instelling `aanvraag_soorten` (onzin of leeg: de standaard). */
export const STANDAARD_FORMULIER_SOORTEN = ['op_locatie', 'werkplaats'];
export function formulierSoorten(instellingen) {
  const lijst = Array.isArray(instellingen?.aanvraag_soorten) ? instellingen.aanvraag_soorten.filter(s => SOORTEN.includes(s)) : [];
  return lijst.length ? [...new Set(lijst)] : [...STANDAARD_FORMULIER_SOORTEN];
}
const SOORT_NAAM = { nl: { op_locatie: 'bij jou op locatie', werkplaats: 'in onze werkplaats', ophalen_brengen: 'ophalen en terugbrengen' },
  en: { op_locatie: 'at your location', werkplaats: 'at our workshop', ophalen_brengen: 'pick-up and return' } };
/** Een fout bij één veld van het formulier: het scherm zet de melding daar neer. */
function veldFout(bericht, veld, fiets = null) {
  const f = new Fout(400, bericht);
  f.veld = veld;
  if (fiets != null) f.fiets = fiets;
  return f;
}
const FIETSTYPES = ['stadsfiets', 'e-bike', 'bakfiets', 'racefiets', 'mountainbike', 'kinderfiets', 'vouwfiets', 'speed pedelec', 'anders'];

/** Tekst inkorten en controleren; te lang is een fout (niet stilletjes afknippen, dan verdwijnt er iets van de klant). */
function tekst(waarde, max, wat) {
  if (waarde == null) return '';
  if (typeof waarde !== 'string' && typeof waarde !== 'number') throw new Fout(400, `Ongeldige invoer bij ${wat}.`);
  const t = String(waarde).trim();
  if (t.length > max) throw new Fout(400, `${wat[0].toUpperCase()}${wat.slice(1)} is te lang (hooguit ${max} tekens).`);
  return t;
}
const geldigePostcode = pc => /^\d{4}[A-Z]{2}$/.test(pc || '');
const geldigHuisnummer = nr => /^\d{1,5}(\s?[-/]?\s?[A-Za-z0-9]{1,6})?$/.test(nr || '');
const geldigTelefoon = t => { const c = String(t || '').replace(/[\s().-]/g, ''); return /^\+?\d{8,15}$/.test(c); };
const geldigConcept = c => /^[A-Za-z0-9_-]{16,64}$/.test(String(c || ''));
const geldigToken = t => /^[a-f0-9]{32}$/.test(String(t || ''));
const isId = v => /^\d{1,9}$/.test(String(v ?? ''));

// ---- De ingelogde klant, als die er is (zonder het te eisen) ----------------------------------------------------------
/** Zet req.klant als het cookie `klant` een geldige sessie is; anders req.klant = null. Een databasefout gaat wel door. */
function misschienKlant(req, res, next) {
  req.klant = null;
  if (!req.cookies?.klant) return next();
  eisKlant(req, res, fout => {
    if (fout && fout.status !== 401) return next(fout);
    if (fout) req.klant = null;
    next();
  });
}

// ---- Adressen opzoeken (PDOK via de kern), met een kort geheugen zodat terugkijken en indienen niet steeds opnieuw zoeken
const adresGeheugen = new Map();
async function vindAdres(postcode, huisnummer) {
  const sleutel = `${postcode}|${String(huisnummer).toUpperCase().replace(/\s/g, '')}`;
  const bewaard = adresGeheugen.get(sleutel);
  if (bewaard && Date.now() - bewaard.op < 30 * 60_000) return bewaard.adres;
  const p = await zoekAdres({ postcode, huisnummer });
  let adres = null;
  if (p) {
    // weergave: "Javaplein 21, 1095CJ Amsterdam" (of met toevoeging: "Javaplein 21-2, ...")
    const m = /^(.*?)\s+(\d+\S*),\s*\d{4}\s?[A-Z]{2}\s+(.+)$/.exec(p.weergave || '');
    adres = { straat: m ? m[1] : null, plaats: m ? m[3] : null, lat: p.lat, lon: p.lon };
  }
  if (adresGeheugen.size > 2000) adresGeheugen.clear();
  adresGeheugen.set(sleutel, { op: Date.now(), adres });
  return adres;
}

/** Alleen voor tests: een adres vooraf in het geheugen zetten, zodat er geen PDOK nodig is. */
export function onthoudAdres(postcode, huisnummer, adres) {
  adresGeheugen.set(`${postcode}|${String(huisnummer).toUpperCase().replace(/\s/g, '')}`, { op: Date.now(), adres });
}

/** Wat het scherm van de prijsindicatie nodig heeft (zonder de interne regio-id). */
const toonIndicatie = p => ({
  in_gebied: p.in_gebied, uitkomst: p.uitkomst, regio: p.regio?.naam ?? null, regels: p.regels, subtotaal_cent: p.subtotaal_cent,
  korting_cent: p.korting_cent, totaal_cent: p.totaal_cent, fast_lane_mogelijk: p.fast_lane_mogelijk, kortingscode: p.kortingscode, melding: p.melding,
});

function leesSoort(v) {
  const soort = String(v || '');
  if (!SOORTEN.includes(soort)) throw new Fout(400, 'Kies hoe we je kunnen helpen: op locatie, ophalen en brengen, of in de werkplaats.');
  return soort;
}
function leesAdres(body) {
  const postcode = schoonPostcode(tekst(body.postcode, 10, 'de postcode'));
  const huisnummer = tekst(body.huisnummer, GRENZEN.huisnummer, 'het huisnummer');
  if (!geldigePostcode(postcode)) throw new Fout(400, 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.');
  if (!geldigHuisnummer(huisnummer)) throw new Fout(400, 'Vul een geldig huisnummer in, bijvoorbeeld 21 of 21-2.');
  return { postcode, huisnummer };
}

// ---- Routes: het formulier ------------------------------------------------------------------------------------------
aanvraag.get('/formulier', openbaar('formulier: welke soorten het aanbiedt, de laagste vaste kosten per soort en waar de werkplaats is (geen persoonsgegevens)'), beperk(120), veilig(async (_req, res) => {
  const o = await organisatie(1);
  res.set('Cache-Control', 'no-cache');
  res.json({
    soorten: formulierSoorten(o.instellingen),
    vanaf: await vanafPrijzen(),
    werkplaats: { adres: String(o.instellingen.werkplaats_adres || o.depot_adres || '').trim() || null, open: String(o.instellingen.werkplaats_open || '').trim() || null },
  });
}));

aanvraag.get('/ik', openbaar('formulier: gegevens van de ingelogde klant voorstellen (alleen uit de eigen sessie)'), beperk(120), misschienKlant, veilig(async (req, res) => {
  if (!req.klant) return res.json({ klant: null, fietsen: [] });
  const k = await klantBijId(req.klant.id);
  if (!k) return res.json({ klant: null, fietsen: [] });
  const fietsen = await fietsenVan(k.id);
  res.json({
    klant: { naam: k.naam, email: k.email, telefoon: k.telefoon, zakelijk: !!k.zakelijk, bedrijfsnaam: k.bedrijfsnaam, straat: k.straat,
      huisnummer: k.huisnummer, postcode: k.postcode, plaats: k.plaats, taal: k.taal, whatsapp_toestemming: !!k.whatsapp_toestemming },
    fietsen: fietsen.map(f => ({ id: f.id, merk: f.merk, model: f.model, type: f.type, kleur: f.kleur })),
  });
}));

aanvraag.post('/adres', openbaar('formulier: postcode en huisnummer controleren (servicegebied en voorrijkosten)'), beperk(60), veilig(async (req, res) => {
  const soort = leesSoort(req.body?.soort);
  const { postcode, huisnummer } = leesAdres(req.body || {});
  const adres = await vindAdres(postcode, huisnummer);
  const p = await berekenIndicatie({ soort, postcode, lat: adres?.lat, lon: adres?.lon, fast_lane: req.body.fast_lane === true });
  res.json({ gevonden: !!adres?.straat, straat: adres?.straat ?? null, plaats: adres?.plaats ?? null, indicatie: toonIndicatie(p) });
}));

// Kortingscodes raden: een strengere rem zodra er een code meegaat.
const remKortingscode = beperk(20);
aanvraag.post('/prijs', openbaar('formulier: prijsindicatie met Fast Lane en kortingscode'), beperk(120),
  (req, res, next) => (req.body?.kortingscode ? remKortingscode(req, res, next) : next()),
  veilig(async (req, res) => {
    const soort = leesSoort(req.body?.soort);
    const kortingscode = schoonCode(tekst(req.body.kortingscode, GRENZEN.kortingscode, 'de kortingscode')) || null;
    let postcode = null, adres = null;
    if (soort !== 'werkplaats') {
      const a = leesAdres(req.body);
      postcode = a.postcode;
      adres = await vindAdres(a.postcode, a.huisnummer);
    }
    const p = await berekenIndicatie({ soort, postcode, lat: adres?.lat, lon: adres?.lon, fast_lane: req.body.fast_lane === true, kortingscode });
    res.json(toonIndicatie(p));
  }));

aanvraag.post('/upload', openbaar('formulier: bestand bij een aanvraag die nog niet is ingediend'), beperk(60), ontvangUpload(MAX_UPLOAD), veilig(async (req, res) => {
  if (!geldigConcept(req.query.concept)) throw new Fout(400, 'Ongeldig formulier. Ververs de pagina en probeer het opnieuw.');
  let naam = '';
  naam = bestandsnaamUit(req);
  res.status(201).json(await bewaarBijlage(req.body, { concept: String(req.query.concept), naam, door: 'klant', rol: 'klant' }));
}));

/** Een bijlage van een formulier dat nog niet is ingediend, alleen met het goede concept. */
async function conceptBijlage(req) {
  if (!isId(req.params.id) || !geldigConcept(req.query.concept)) throw new Fout(404, 'Bestand niet gevonden');
  const [b] = await q('SELECT id FROM bijlagen WHERE id=$1 AND concept=$2 AND aanvraag_id IS NULL', [Number(req.params.id), String(req.query.concept)]);
  if (!b) throw new Fout(404, 'Bestand niet gevonden');
  return b.id;
}
aanvraag.get('/upload/:id', openbaar('formulier: eigen bestand terugzien (alleen met het concept van het formulier)'), beperk(200), veilig(async (req, res) => {
  const b = await haalBijlage(await conceptBijlage(req));
  if (!b) throw new Fout(404, 'Bestand niet gevonden');
  stuurBestand(res, b);
}));

aanvraag.delete('/upload/:id', openbaar('formulier: eigen bestand weghalen (alleen met het concept van het formulier)'), beperk(60), veilig(async (req, res) => {
  await verwijderBijlage(await conceptBijlage(req));
  res.json({ ok: true });
}));

/** Controleert het hele formulier en maakt er de invoer voor maakAanvraag van. Gooit een Fout met een klanttekst. */
export function leesFormulier(body, { ingelogd = false, soorten = SOORTEN, eigenMerk = new Map() } = {}) {
  if (!body || typeof body !== 'object') throw new Fout(400, 'Er is geen formulier ontvangen.');
  const en = body.taal === 'en';
  const soort = String(body.soort || '');
  if (!soorten.includes(soort)) {
    const namen = soorten.map(s => SOORT_NAAM[en ? 'en' : 'nl'][s]);
    const opsomming = namen.length > 1 ? `${namen.slice(0, -1).join(', ')} ${en ? 'or' : 'of'} ${namen.at(-1)}` : namen[0];
    throw veldFout(en ? `Choose how we can help you: ${opsomming}.` : `Kies hoe we je kunnen helpen: ${opsomming}.`, 'soort');
  }
  const k = body.klant || {};
  const naam = tekst(k.naam, GRENZEN.naam, 'je naam');
  const email = schoonEmail(tekst(k.email, GRENZEN.email, 'je e-mailadres'));
  const telefoon = tekst(k.telefoon, GRENZEN.telefoon, 'je telefoonnummer');
  const zakelijk = k.zakelijk === true;
  const bedrijfsnaam = zakelijk ? tekst(k.bedrijfsnaam, GRENZEN.bedrijfsnaam, 'de bedrijfsnaam') : '';
  if (!naam && !ingelogd) throw new Fout(400, 'Vul je naam in.');
  if (!ingelogd && !geldigEmail(email)) throw new Fout(400, 'Vul een geldig e-mailadres in.');
  if (telefoon && !geldigTelefoon(telefoon)) throw new Fout(400, 'Vul een geldig telefoonnummer in, bijvoorbeeld 06 12345678.');
  if (!telefoon && !ingelogd) throw new Fout(400, 'Vul je telefoonnummer in, zodat de monteur je kan bereiken.');
  if (zakelijk && !bedrijfsnaam) throw new Fout(400, 'Vul de naam van je bedrijf in.');
  if (body.akkoord !== true) throw new Fout(400, 'Ga akkoord met de voorwaarden om je aanvraag te versturen.');

  let adres;
  if (soort !== 'werkplaats') {
    const a = body.adres || {};
    const { postcode, huisnummer } = leesAdres(a);
    const straat = tekst(a.straat, GRENZEN.straat, 'de straat');
    const plaats = tekst(a.plaats, GRENZEN.plaats, 'de plaats');
    if (!straat || !plaats) throw new Fout(400, 'Vul je straat en plaats in.');
    adres = { postcode, huisnummer, straat, plaats }; // lat/lon NIET van buiten: de server zoekt ze zelf op (servicegebied)
  }

  if (!Array.isArray(body.fietsen) || !body.fietsen.length) throw new Fout(400, 'Vertel welke fiets het is en wat eraan mankeert.');
  if (body.fietsen.length > GRENZEN.fietsen) throw new Fout(400, `Hooguit ${GRENZEN.fietsen} fietsen per aanvraag. Heb je er meer? Neem contact met ons op.`);
  const fietsen = body.fietsen.map((f, i) => {
    const type = tekst(f?.type, 40, 'het soort fiets').toLowerCase();
    if (type && !FIETSTYPES.includes(type)) throw new Fout(400, `Kies het soort fiets bij fiets ${i + 1}.`);
    const klacht = tekst(f?.klacht, GRENZEN.klacht, `het probleem bij fiets ${i + 1}`);
    if (!klacht) throw new Fout(400, `Vertel wat er mis is met fiets ${i + 1}.`);
    const bijlagen = (Array.isArray(f?.bijlagen) ? f.bijlagen : []).filter(isId).map(Number).slice(0, 12);
    const fietsId = isId(f?.fiets_id) ? Number(f.fiets_id) : null;
    const onbekend = f?.merk_onbekend === true;
    const merk = onbekend ? '' : tekst(f?.merk, GRENZEN.merk, 'het merk');
    const model = tekst(f?.model, GRENZEN.model, 'het model');
    // Merk en model komen in mails aan de klant: geen webadres (een merk als "Bakfiets.nl" mag wel).
    if (bevatLink(merk, { domeinMag: true }) || bevatLink(model, { domeinMag: true })) {
      throw veldFout(en ? `Enter the brand of bike ${i + 1} without a web address.` : `Vul bij het merk van fiets ${i + 1} geen webadres in.`, 'merk', i);
    }
    // Het merk is verplicht: ingevuld, van de eigen fiets uit het account, of bewust "weet ik niet".
    const merkUitAccount = fietsId != null && eigenMerk.get(fietsId);
    if (!onbekend && !merkUitAccount && !/[\p{L}\p{N}]/u.test(merk)) {
      throw veldFout(en ? `Enter the brand of bike ${i + 1}. Not sure? Choose "I don't know".` : `Vul het merk van fiets ${i + 1} in. Weet je het niet? Kies dan "Weet ik niet".`, 'merk', i);
    }
    return { fiets_id: fietsId, merk: merk || null, model: model || null, type: type || null, klacht, bijlagen };
  });

  return {
    soort, adres, fietsen,
    klant: { naam: naam || null, email: email || null, telefoon: telefoon || null, zakelijk, bedrijfsnaam: bedrijfsnaam || null },
    klant_opmerking: tekst(body.opmerking, GRENZEN.opmerking, 'de opmerking') || null,
    fast_lane: body.fast_lane === true,
    kortingscode: schoonCode(tekst(body.kortingscode, GRENZEN.kortingscode, 'de kortingscode')) || null,
    whatsapp_toestemming: body.whatsapp_toestemming === true,
    taal: body.taal === 'en' ? 'en' : 'nl',
    concept: geldigConcept(body.concept) ? String(body.concept) : null,
  };
}

aanvraag.post('/indienen', openbaar('formulier: de aanvraag indienen'), beperk(10), misschienKlant, veilig(async (req, res) => {
  // Het lokveld: onzichtbaar voor mensen, bots vullen het in. Dan doen we niets, met een nietszeggende melding.
  if (String(req.body?.website ?? '').trim()) throw new Fout(400, 'Je aanvraag kon niet worden verstuurd. Ververs de pagina en probeer het opnieuw.');
  const soorten = formulierSoorten((await organisatie(1)).instellingen);
  // Het merk van een eigen fiets telt (alleen fietsen van de ingelogde klant; een fiets_id van een ander telt niet).
  const eigenMerk = new Map();
  if (req.klant) for (const fiets of await fietsenVan(req.klant.id)) if (String(fiets.merk || '').trim()) eigenMerk.set(fiets.id, fiets.merk);
  let f;
  try {
    f = leesFormulier(req.body, { ingelogd: !!req.klant, soorten, eigenMerk });
  } catch (e) {
    if (e.veld) return res.status(e.status).json({ fout: e.message, veld: e.veld, ...(e.fiets != null ? { fiets: e.fiets } : {}) });
    throw e;
  }
  if (f.adres) {
    // De coördinaten zoekt de server zelf op (nooit van buiten, anders is het servicegebied te omzeilen).
    const gevonden = await vindAdres(f.adres.postcode, f.adres.huisnummer);
    if (gevonden) Object.assign(f.adres, { lat: gevonden.lat, lon: gevonden.lon });
  }
  const a = await maakAanvraag({
    soort: f.soort, klant: f.klant, adres: f.adres, klant_opmerking: f.klant_opmerking, fast_lane: f.fast_lane, kortingscode: f.kortingscode,
    whatsapp_toestemming: f.whatsapp_toestemming, taal: f.taal, concept: f.concept,
    fietsen: f.fietsen.map(({ bijlagen, ...rest }) => rest),
  }, { bron: 'klant', klantId: req.klant?.id ?? null });
  // De bijlagen per fiets: het concept hangt ze aan de aanvraag; hier komt erbij bij welke fiets ze horen.
  // (Alleen bijlagen die nu bij déze aanvraag horen, dus die met dit concept zijn geüpload.)
  for (const [i, fiets] of f.fietsen.entries()) {
    const af = a.fietsen.find(x => x.volgorde === i);
    if (af && fiets.bijlagen.length) await q('UPDATE bijlagen SET aanvraag_fiets_id=$1 WHERE aanvraag_id=$2 AND id = ANY($3)', [af.id, a.id, fiets.bijlagen]);
  }
  res.status(201).json({ nummer: a.nummer, token: a.token, soort: a.soort, status_url: `/status/${a.token}`, ingelogd: !!req.klant });
}));

// ---- Routes: de statuspagina ----------------------------------------------------------------------------------------
const maskeerEmail = e => { const [wie, waar] = String(e || '').split('@'); return wie && waar ? `${wie[0]}•••@${waar}` : null; };
const voornaam = n => String(n || '').trim().split(/\s+/)[0] || null;
const LOPEND = ['onderweg', 'aangekomen', 'afgerond'];

async function aanvraagOpToken(req) {
  if (!geldigToken(req.params.token)) throw new Fout(404, 'Deze link werkt niet (meer).');
  const taal = req.query.taal === 'en' ? 'en' : req.query.taal === 'nl' ? 'nl' : null;
  const a = await aanvraagBijToken(req.params.token, taal);
  if (!a) throw new Fout(404, 'Deze link werkt niet (meer).');
  return a;
}

/** Mag de klant nog zelf annuleren: zolang er niets in gang is gezet (geen monteur onderweg, geen fiets in de werkplaats). */
function magAnnuleren(a) {
  if (['nieuw', 'afwachting'].includes(a.status)) return true;
  if (a.status !== 'goedgekeurd') return false;
  if (a.werkorders.some(w => LOPEND.includes(w.status))) return false;
  return a.fietsen.every(f => !f.werkplaats_fase || f.werkplaats_fase === 'verwacht');
}

/** Wat iemand met alleen de link mag zien: geen telefoon, geen straat, geen volledig e-mailadres. */
function voorDeLink(a) {
  const open = ['nieuw', 'afwachting'].includes(a.status);
  const werkorders = a.werkorders.filter(w => w.status !== 'geannuleerd');
  // De link om te plannen of te volgen: van de werkorder die nu loopt (de laatste die niet klaar of geannuleerd is).
  const actief = [...werkorders].reverse().find(w => !['afgerond', 'niet_gelukt'].includes(w.status)) || null;
  return {
    nummer: a.nummer, soort: a.soort, status: a.status, taal: a.taal, aangemaakt_op: a.aangemaakt_op,
    voornaam: voornaam(a.naam), email: maskeerEmail(a.email), plaats: a.soort === 'werkplaats' ? null : a.plaats,
    postcode: a.postcode ? a.postcode.slice(0, 4) : null,
    fast_lane: !!a.fast_lane, kortingscode: a.kortingscode, prijsindicatie_cent: a.prijsindicatie_cent,
    klant_opmerking: a.klant_opmerking, reden: a.status === 'afgewezen' ? a.reden : null,
    klant_status: a.klant_status,
    fietsen: a.fietsen.map(f => ({ id: f.id, merk: f.merk, model: f.model, type: f.type, klacht: f.klacht, fase: f.werkplaats_fase, fase_tekst: f.fase_tekst })),
    bijlagen: a.bijlagen.map(b => ({ id: b.id, soort: b.soort, mime: b.mime, naam: b.naam, aanvraag_fiets_id: b.aanvraag_fiets_id })),
    logboek: a.logboek.filter(r => r.voor_klant).map(r => ({ op: r.op, tekst: r.tekst })),
    afspraak: actief ? {
      soort: actief.soort, status: actief.status, datum_tekst: actief.datum_tekst,
      plan_url: ['planbaar', 'dag_gekozen', 'ingepland'].includes(actief.status) ? actief.plan_url : null,
      volg_url: ['dag_gekozen', 'ingepland', 'onderweg', 'aangekomen'].includes(actief.status) ? actief.volg_url : null,
    } : null,
    mag: { annuleren: magAnnuleren(a), opmerking: open, upload: ['nieuw', 'afwachting', 'goedgekeurd'].includes(a.status) },
  };
}

aanvraag.get('/status/:token', openbaar('statuspagina zonder account (geheim token in de link)'), beperk(120), veilig(async (req, res) => {
  res.json(voorDeLink(await aanvraagOpToken(req)));
}));

aanvraag.get('/status/:token/bijlage/:id', openbaar('statuspagina: een bestand van de eigen aanvraag (geheim token in de link)'), beperk(300), veilig(async (req, res) => {
  const a = await aanvraagOpToken(req);
  if (!isId(req.params.id) || !a.bijlagen.some(b => b.id === Number(req.params.id))) throw new Fout(404, 'Bestand niet gevonden');
  const b = await haalBijlage(req.params.id);
  if (!b) throw new Fout(404, 'Bestand niet gevonden');
  stuurBestand(res, b);
}));

aanvraag.post('/status/:token/opmerking', openbaar('statuspagina: opmerking bij de eigen aanvraag (geheim token in de link)'), beperk(20), veilig(async (req, res) => {
  const a = await aanvraagOpToken(req);
  const opmerking = tekst(req.body?.opmerking, GRENZEN.opmerking, 'de opmerking');
  await wijzigAanvraag(a.id, { klant_opmerking: opmerking }, { door: a.naam || 'klant', rol: 'klant' });
  res.json(voorDeLink(await aanvraagOpToken(req)));
}));

aanvraag.post('/status/:token/upload', openbaar('statuspagina: extra foto of video bij de eigen aanvraag (geheim token in de link)'), beperk(30), ontvangUpload(MAX_UPLOAD), veilig(async (req, res) => {
  const a = await aanvraagOpToken(req);
  if (!['nieuw', 'afwachting', 'goedgekeurd'].includes(a.status)) throw new Fout(409, 'Bij deze aanvraag kun je geen bestanden meer toevoegen.');
  let naam = '';
  naam = bestandsnaamUit(req);
  const b = await bewaarBijlage(req.body, { aanvraagId: a.id, naam, door: a.naam || 'klant', rol: 'klant' });
  await schrijfLog(a.id, b.soort === 'video' ? 'Je hebt een video toegevoegd' : b.soort === 'foto' ? 'Je hebt een foto toegevoegd' : 'Je hebt een bestand toegevoegd',
    { door: a.naam || 'klant', rol: 'klant', soort: 'bijlage', voor_klant: true });
  res.status(201).json(b);
}));

aanvraag.post('/status/:token/annuleren', openbaar('statuspagina: de eigen aanvraag annuleren (geheim token in de link)'), beperk(10), veilig(async (req, res) => {
  const a = await aanvraagOpToken(req);
  if (!magAnnuleren(a)) throw new Fout(409, 'Annuleren kan nu niet meer online. Neem contact met ons op.');
  const reden = tekst(req.body?.reden, 500, 'de reden') || null;
  await zetStatus(a.id, 'geannuleerd', { door: a.naam || 'klant', rol: 'klant', reden });
  res.json(voorDeLink(await aanvraagOpToken(req)));
}));
