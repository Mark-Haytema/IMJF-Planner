// v2: kantoor, aanvragen. Gemount op /api/beheer (src/server.js), na de bestaande beheerroutes. Het scherm staat in
// public/beheer/aanvragen.js (lijst), public/beheer/aanvraag.js (één aanvraag) en public/beheer/aanvraag-nieuw.js
// (aanmaken door kantoor). Nieuw binnen (src/routes/beheer5.js) blijft het startscherm voor wat binnenkomt; dit is het
// overzicht van alles. Alle besluiten lopen via dezelfde kernfuncties als Nieuw binnen (src/aanvragen.js): één waarheid.
//
//   GET  /aanvragen                       lijst: filters van lijstAanvragen + tellers per status (met dezelfde filters)
//   GET  /aanvragen/keuzes                partners, redenen voor afwachting, statussen en overgangen (voor de filters)
//   GET  /aanvragen/klanten?zoek=         klant zoeken op naam, e-mail of telefoon (met fietsen), voor aanmaken
//   POST /aanvragen/upload?concept=       bijlage bij een aanvraag die kantoor nog aan het invullen is
//   POST /aanvragen                       aanmaken namens de klant (bron kantoor)
//   GET  /aanvragen/:sleutel              één aanvraag, op id of nummer (A-10012)
//   GET  /aanvragen/:id/bijlagen/:bid     het bestand zelf (met Content-Type en nosniff)
//   POST /aanvragen/:id/bijlagen          bijlage toevoegen
//   POST /aanvragen/:id/status            { status, reden, afwachting_reden }
//   PUT  /aanvragen/:id                   gegevens wijzigen (wijzigAanvraag)
//   POST /aanvragen/:id/memos             { tekst }
//   POST /aanvragen/:id/werkorder         { soort?, werksoort?, duur_min?, stuur_planlink? } (maakWerkorderVoorAanvraag)
//   GET  /aanvragen/:id/werkorders-zoek?zoek=   werkorders zonder aanvraag, om te koppelen
//   POST /aanvragen/:id/koppel            { werkorder_id } (koppelWerkorder)
//
// TOEGANG: ingelogd als kantoor met de rol beheerder of planner (eisBeheer, hieronder voor alle routes); de rol werkplaats
// komt hier niet in.
import { Router } from 'express';
import { q } from '../db.js';
import { eisBeheer, veilig, Fout, beperk } from '../auth.js';
import { nuMoment, datumTekst, minTekst } from '../tijd.js';
import {
  lijstAanvragen, aanvraagDetails, zetStatus, wijzigAanvraag, voegMemoToe, maakAanvraag, maakWerkorderVoorAanvraag,
  koppelWerkorder, werkordersVan, klantStatus, STATUSSEN, OVERGANGEN, AFWACHTING_REDENEN, FASE_TEKST, SOORTEN,
} from '../aanvragen.js';
import { haalBijlage, bewaarBijlage, ontvangUpload } from '../opslag.js';
import { berichtenVanAanvraag } from '../aanvraagberichten.js';

export const kantoorAanvragen = Router();
kantoorAanvragen.use(eisBeheer);

const isId = v => /^\d{1,9}$/.test(String(v ?? ''));
const ACTIEF = ['adres_onbekend', 'planbaar', 'dag_gekozen', 'ingepland', 'onderweg', 'aangekomen'];
const FILTERS = ['status', 'soort', 'bron', 'partner_id', 'fast_lane', 'fase', 'zoek', 'van', 'tot', 'sorteer', 'limiet', 'vanaf'];
const wie = req => ({ door: req.gebruiker.naam, rol: 'kantoor' });
// Remmen per IP-adres: ruim voor een drukke kantoordag, maar een script dat los gaat wordt afgeremd.
const lijstRem = beperk(1500, 10 * 60_000);
const schrijfRem = beperk(400, 10 * 60_000);

/** Alleen de filters die lijstAanvragen kent, als tekst; klant_id laat kantoor hier niet filteren (dat doet Klanten). */
function filtersUit(query) {
  const f = {};
  for (const k of FILTERS) {
    const v = query[k];
    if (v == null || v === '') continue;
    f[k] = String(Array.isArray(v) ? v.join(',') : v).slice(0, 200);
  }
  if (f.partner_id && !isId(f.partner_id)) delete f.partner_id;
  if (f.soort) f.soort = f.soort.split(',').filter(s => SOORTEN.includes(s)).join(',') || undefined;
  if (f.bron) f.bron = f.bron.split(',').filter(s => ['klant', 'partner', 'kantoor'].includes(s)).join(',') || undefined;
  if (f.status) f.status = f.status.split(',').filter(s => STATUSSEN.includes(s)).join(',') || undefined;
  return f;
}

/** Per regel in één oogopslag: de afspraak (eerste lopende werkorder met een dag) en de fases in de werkplaats. */
async function verrijk(rijen) {
  const ids = rijen.map(r => r.id);
  if (!ids.length) return rijen;
  const [wos, fietsen] = await Promise.all([
    werkordersVan(ids),
    q('SELECT aanvraag_id, merk, model, werkplaats_fase FROM aanvraag_fietsen WHERE aanvraag_id = ANY($1) ORDER BY aanvraag_id, volgorde, id', [ids]),
  ]);
  return rijen.map(r => {
    const eigen = wos.filter(w => w.aanvraag_id === r.id);
    const lopend = eigen.filter(w => ACTIEF.includes(w.status));
    const metDag = lopend.find(w => w.datum);
    const fases = {};
    for (const f of fietsen.filter(x => x.aanvraag_id === r.id && x.werkplaats_fase)) fases[f.werkplaats_fase] = (fases[f.werkplaats_fase] || 0) + 1;
    const merken = [...new Set(fietsen.filter(x => x.aanvraag_id === r.id).map(x => [x.merk, x.model].filter(Boolean).join(' ')).filter(Boolean))];
    return {
      ...r,
      fietsen_tekst: merken.join(', ') || null,
      afspraak: metDag ? { datum: metDag.datum, datum_tekst: datumTekst(metDag.datum), van: metDag.venster_van != null ? minTekst(metDag.venster_van) : null, tot: metDag.venster_tot != null ? minTekst(metDag.venster_tot) : null, extern_ref: metDag.extern_ref } : null,
      werkorders: eigen.map(w => ({ id: w.id, extern_ref: w.extern_ref, status: w.status, soort: w.soort })),
      fases: Object.entries(fases).map(([fase, n]) => ({ fase, tekst: FASE_TEKST[fase], aantal: n })),
    };
  });
}

/**
 * Zoeken op merk of model staat (nog) niet in lijstAanvragen. Vindt de kern niets, dan zoekt dit op het merk of model
 * van de fietsen, met dezelfde filters op status, soort, bron, partner en Fast Lane. Zie het eindverslag: dit hoort in de kern.
 */
async function zoekOpMerk(f) {
  const zoek = String(f.zoek || '').trim().slice(0, 100);
  if (zoek.length < 2) return null;
  const w = [`%${zoek.replace(/[%_\\]/g, m => `\\${m}`)}%`];
  const waar = ['a.organisatie_id=1', `EXISTS (SELECT 1 FROM aanvraag_fietsen x WHERE x.aanvraag_id=a.id AND (x.merk ILIKE $1 OR x.model ILIKE $1 OR (coalesce(x.merk,'') || ' ' || coalesce(x.model,'')) ILIKE $1))`];
  const lijst = v => String(v).split(',').filter(Boolean);
  if (f.status) { w.push(lijst(f.status)); waar.push(`a.status = ANY($${w.length})`); }
  if (f.soort) { w.push(lijst(f.soort)); waar.push(`a.soort = ANY($${w.length})`); }
  if (f.bron) { w.push(lijst(f.bron)); waar.push(`a.bron = ANY($${w.length})`); }
  if (f.partner_id) { w.push(Number(f.partner_id)); waar.push(`a.partner_id = $${w.length}`); }
  if (['true', '1'].includes(String(f.fast_lane))) waar.push('a.fast_lane');
  const volgorde = { oudste: 'a.aangemaakt_op ASC, a.id ASC', wachtend: 'a.fast_lane DESC, a.aangemaakt_op ASC, a.id ASC' }[f.sorteer] || 'a.aangemaakt_op DESC, a.id DESC';
  const limiet = Math.min(200, Math.max(1, Number(f.limiet) || 50)), vanaf = Math.max(0, Number(f.vanaf) || 0);
  const [{ totaal }] = await q(`SELECT count(*)::int AS totaal FROM aanvragen a WHERE ${waar.join(' AND ')}`, w);
  if (!totaal) return null;
  const rijen = await q(
    `SELECT a.id, a.nummer, a.status, a.soort, a.bron, a.naam, a.email, a.telefoon, a.zakelijk, a.bedrijfsnaam, a.postcode, a.plaats, a.straat, a.huisnummer,
            a.fast_lane, a.garantie, a.prijsindicatie_cent, a.klant_id, a.partner_id, p.naam AS partner_naam, a.afwachting_reden, a.aangemaakt_op, a.bijgewerkt_op, a.taal,
            (SELECT count(*)::int FROM aanvraag_fietsen x WHERE x.aanvraag_id=a.id) AS aantal_fietsen,
            (SELECT count(*)::int FROM bijlagen b WHERE b.aanvraag_id=a.id) AS aantal_bijlagen
       FROM aanvragen a LEFT JOIN partners p ON p.id=a.partner_id WHERE ${waar.join(' AND ')} ORDER BY ${volgorde} LIMIT ${limiet} OFFSET ${vanaf}`, w);
  const ids = rijen.map(r => r.id);
  const [wos, fts] = await Promise.all([werkordersVan(ids), q('SELECT * FROM aanvraag_fietsen WHERE aanvraag_id = ANY($1)', [ids])]);
  return { totaal, op_merk: true, aanvragen: rijen.map(r => {
    const ks = klantStatus(r, { werkorders: wos.filter(x => x.aanvraag_id === r.id), fietsen: fts.filter(x => x.aanvraag_id === r.id) });
    return { ...r, klant_status: { code: ks.code, tekst: ks.tekst } };
  }) };
}

kantoorAanvragen.get('/aanvragen', lijstRem, veilig(async (req, res) => {
  const f = filtersUit(req.query);
  let uit = await lijstAanvragen(f);
  if (!uit.totaal && f.zoek) uit = (await zoekOpMerk(f)) || uit;
  // Tellers per status met dezelfde filters (behalve de status zelf), zodat de knoppen laten zien wat er achter zit.
  // Met ?tellers=0 (Zoek overal) blijven ze weg.
  const zonderStatus = { ...f, status: undefined, limiet: 1, vanaf: 0 };
  const tellers = req.query.tellers === '0' ? null
    : Object.fromEntries(await Promise.all(STATUSSEN.map(async s => [s, (await lijstAanvragen({ ...zonderStatus, status: s })).totaal])));
  res.json({ totaal: uit.totaal, op_merk: !!uit.op_merk, aanvragen: await verrijk(uit.aanvragen), tellers, nu: nuMoment() });
}));

kantoorAanvragen.get('/aanvragen/keuzes', veilig(async (_req, res) => {
  const [partners, werksoorten] = await Promise.all([
    q('SELECT id, naam, status FROM partners WHERE organisatie_id=1 ORDER BY naam'),
    q("SELECT code, naam, COALESCE(soort, 'stop') AS soort, duur_min FROM werksoorten WHERE organisatie_id=1 ORDER BY naam"),
  ]);
  res.json({ partners, werksoorten, statussen: STATUSSEN, overgangen: OVERGANGEN, afwachting_redenen: AFWACHTING_REDENEN, soorten: SOORTEN, fases: FASE_TEKST });
}));

// Klant zoeken voor "aanvraag aanmaken" (telefoontje): naam, e-mail of telefoon. Hooguit acht, met de fietsen erbij.
const zoekRem = beperk(600, 10 * 60_000);
kantoorAanvragen.get('/aanvragen/klanten', zoekRem, veilig(async (req, res) => {
  const zoek = String(req.query.zoek || '').trim().slice(0, 100);
  if (zoek.length < 2) return res.json([]);
  const tekst = `%${zoek.replace(/[%_\\]/g, m => `\\${m}`)}%`, cijfers = zoek.replace(/\D/g, '');
  const klanten = await q(
    `SELECT id, naam, email, telefoon, zakelijk, bedrijfsnaam, straat, huisnummer, postcode, plaats, taal, whatsapp_toestemming
       FROM klanten WHERE naam ILIKE $1 OR email ILIKE $1 OR bedrijfsnaam ILIKE $1
          OR ($2::text IS NOT NULL AND regexp_replace(coalesce(telefoon,''), '\\D', '', 'g') LIKE $2)
      ORDER BY naam LIMIT 8`, [tekst, cijfers.length >= 6 ? `%${cijfers.slice(-9)}%` : null]);
  const fietsen = klanten.length ? await q('SELECT id, klant_id, merk, model, type, kleur FROM fietsen WHERE klant_id = ANY($1) AND actief IS NOT FALSE ORDER BY id', [klanten.map(k => k.id)]) : [];
  res.json(klanten.map(k => ({ ...k, fietsen: fietsen.filter(f => f.klant_id === k.id).map(({ klant_id, ...f }) => f) })));
}));

const uploadRem = beperk(200, 10 * 60_000);
const bestandsnaam = req => { try { return decodeURIComponent(req.get('X-Bestandsnaam') || '').slice(0, 200); } catch { return ''; } };
kantoorAanvragen.post('/aanvragen/upload', uploadRem, ontvangUpload(), veilig(async (req, res) => {
  const concept = String(req.query.concept || '');
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(concept)) throw new Fout(400, 'Ongeldig formulier');
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Fout(400, 'Geen bestand ontvangen');
  res.status(201).json(await bewaarBijlage(req.body, { concept, naam: bestandsnaam(req), door: req.gebruiker.naam, rol: 'kantoor' }));
}));

/** Aanmaken door kantoor: een telefoontje van een klant. Mag buiten het servicegebied en zonder e-mail. */
const maakRem = beperk(120, 10 * 60_000);
kantoorAanvragen.post('/aanvragen', maakRem, veilig(async (req, res) => {
  const b = req.body || {};
  const invoer = {
    soort: b.soort, klant: b.klant, adres: b.adres, fietsen: b.fietsen, klant_opmerking: b.klant_opmerking, instructies: b.instructies,
    duur_min: b.duur_min, fast_lane: b.fast_lane === true, garantie: b.garantie === true, kortingscode: b.kortingscode,
    whatsapp_toestemming: b.whatsapp_toestemming === true, taal: b.taal, concept: b.concept || undefined,
  };
  if (invoer.concept && !/^[A-Za-z0-9_-]{16,64}$/.test(String(invoer.concept))) throw new Fout(400, 'Ongeldig formulier');
  const a = await maakAanvraag(invoer, { bron: 'kantoor', rol: 'kantoor', door: req.gebruiker.naam });
  // maakAanvraag geeft de status van de bevestiging niet terug; die staat in `berichten` (gefilterd op soort).
  const bevestiging = (await berichtenVanAanvraag(a.id)).find(b => b.soort === 'aanvraag_ingediend');
  res.status(201).json({ ...a, klant_bericht: bevestiging?.status ?? null });
}));

/** Eén aanvraag op id of op nummer (A-10012), voor kantoor: alles, met de overgangen die nu mogen. */
async function vind(sleutel) {
  let id = null;
  if (isId(sleutel)) id = Number(sleutel);
  else if (/^A-\d{1,9}$/i.test(String(sleutel))) {
    const [r] = await q('SELECT id FROM aanvragen WHERE upper(nummer)=$1 AND organisatie_id=1', [String(sleutel).toUpperCase()]);
    id = r?.id ?? null;
  }
  const a = id ? await aanvraagDetails(id, { voor: 'kantoor' }) : null;
  if (!a || a.organisatie_id !== 1) throw new Fout(404, 'Aanvraag niet gevonden');
  // Wat de kern aan de klant of partner heeft gestuurd (src/aanvraagberichten.js), nieuwste eerst.
  a.berichten = await berichtenVanAanvraag(a.id);
  return a;
}
const metKeuzes = a => ({ ...a, mag_naar: OVERGANGEN[a.status] || [], nu: nuMoment() });

kantoorAanvragen.get('/aanvragen/:sleutel', veilig(async (req, res) => res.json(metKeuzes(await vind(req.params.sleutel)))));

kantoorAanvragen.get('/aanvragen/:id/bijlagen/:bid', veilig(async (req, res) => {
  if (!isId(req.params.id) || !isId(req.params.bid)) throw new Fout(404, 'Bijlage niet gevonden');
  const [rij] = await q('SELECT id FROM bijlagen WHERE id=$1 AND aanvraag_id=$2', [Number(req.params.bid), Number(req.params.id)]);
  const b = rij ? await haalBijlage(rij.id) : null;
  if (!b) throw new Fout(404, 'Bijlage niet gevonden');
  const naam = String(b.naam || `bijlage-${rij.id}`).replace(/[^\w.\- ]/g, '_').slice(0, 120);
  res.set({ 'Content-Type': b.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=300',
    'Content-Disposition': `${b.mime === 'application/pdf' || req.query.download ? 'attachment' : 'inline'}; filename="${naam}"` }).send(b.data);
}));

kantoorAanvragen.post('/aanvragen/:id/bijlagen', uploadRem, ontvangUpload(), veilig(async (req, res) => {
  const a = await vind(req.params.id);
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Fout(400, 'Geen bestand ontvangen');
  const fietsId = isId(req.query.fiets) && a.fietsen.some(f => f.id === Number(req.query.fiets)) ? Number(req.query.fiets) : null;
  const uit = await bewaarBijlage(req.body, { aanvraagId: a.id, aanvraagFietsId: fietsId, naam: bestandsnaam(req), door: req.gebruiker.naam, rol: 'kantoor' });
  res.status(201).json(uit);
}));

kantoorAanvragen.post('/aanvragen/:id/status', schrijfRem, veilig(async (req, res) => {
  const a = await vind(req.params.id);
  const b = req.body || {};
  const uit = await zetStatus(a.id, String(b.status || ''), { ...wie(req), reden: b.reden, afwachting_reden: b.afwachting_reden });
  // klant_bericht: 'verzonden', 'niet verzonden (...)', 'mislukt: ...' of null (geen bericht bij dit besluit). Het scherm meldt het eerlijk.
  res.json({ ...metKeuzes(await vind(a.id)), klant_bericht: uit?.klant_bericht ?? null });
}));

kantoorAanvragen.put('/aanvragen/:id', schrijfRem, veilig(async (req, res) => {
  const a = await vind(req.params.id);
  const b = req.body || {};
  if (b.email != null && String(b.email).length > 200) throw new Fout(400, 'Dat e-mailadres is te lang.');
  if (b.postcode != null && b.postcode !== '' && !/^\d{4}\s?[A-Za-z]{2}$/.test(String(b.postcode).trim())) throw new Fout(400, 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.');
  // Een nieuw adres zonder coördinaten: de oude plek klopt dan niet meer (de planner zoekt hem opnieuw bij een werkorder).
  const adresAnders = ['straat', 'huisnummer', 'postcode', 'plaats'].some(k => b[k] !== undefined && String(b[k] ?? '').replace(/\s/g, '').toUpperCase() !== String(a[k] ?? '').replace(/\s/g, '').toUpperCase());
  const velden = { ...b };
  if (adresAnders && b.lat === undefined) { velden.lat = null; velden.lon = null; }
  delete velden.extra;
  await wijzigAanvraag(a.id, velden, wie(req));
  res.json(metKeuzes(await vind(a.id)));
}));

kantoorAanvragen.post('/aanvragen/:id/memos', schrijfRem, veilig(async (req, res) => {
  const a = await vind(req.params.id);
  const m = await voegMemoToe(a.id, req.body?.tekst, { door: req.gebruiker.naam });
  res.status(201).json(m);
}));

kantoorAanvragen.post('/aanvragen/:id/werkorder', schrijfRem, veilig(async (req, res) => {
  const a = await vind(req.params.id);
  const b = req.body || {};
  const soort = b.soort ? String(b.soort) : null;
  if (soort && !['stop', 'ophalen', 'afleveren'].includes(soort)) throw new Fout(400, 'Onbekend soort werkorder');
  const duur = b.duur_min == null || b.duur_min === '' ? null : Math.round(Number(b.duur_min));
  if (duur != null && !(duur >= 5 && duur <= 600)) throw new Fout(400, 'De duur moet tussen 5 en 600 minuten liggen.');
  const wo = await maakWerkorderVoorAanvraag(a.id, { soort, werksoort: b.werksoort ? String(b.werksoort).slice(0, 80) : null, duur_min: duur, stuur_planlink: b.stuur_planlink !== false }, req.gebruiker.naam);
  res.status(201).json({ werkorder: { id: wo.id, extern_ref: wo.extern_ref, status: wo.status }, aanvraag: metKeuzes(await vind(a.id)) });
}));

kantoorAanvragen.get('/aanvragen/:id/werkorders-zoek', zoekRem, veilig(async (req, res) => {
  await vind(req.params.id);
  const zoek = String(req.query.zoek || '').trim().toLowerCase().slice(0, 100);
  const rijen = await q(
    `SELECT w.id, w.extern_ref, w.klant_naam, w.status, w.postcode, w.huisnummer, r.datum FROM werkorders w LEFT JOIN ritten r ON r.id=w.rit_id
      WHERE w.organisatie_id=1 AND w.aanvraag_id IS NULL AND w.status <> 'geannuleerd'
        AND ($1 = '' OR lower(coalesce(w.klant_naam,'') || ' ' || coalesce(w.extern_ref,'') || ' ' || coalesce(w.postcode,'')) LIKE $2)
      ORDER BY w.aangemaakt_op DESC LIMIT 10`, [zoek, `%${zoek.replace(/[%_\\]/g, m => `\\${m}`)}%`]);
  res.json(rijen);
}));

kantoorAanvragen.post('/aanvragen/:id/koppel', schrijfRem, veilig(async (req, res) => {
  const a = await vind(req.params.id);
  const id = req.body?.werkorder_id;
  if (!isId(id)) throw new Fout(400, 'Kies een werkorder');
  const [w] = await q('SELECT aanvraag_id FROM werkorders WHERE id=$1 AND organisatie_id=1', [Number(id)]);
  if (!w) throw new Fout(404, 'Werkorder niet gevonden');
  if (w.aanvraag_id && w.aanvraag_id !== a.id) throw new Fout(409, 'Deze werkorder hoort al bij een andere aanvraag.');
  await koppelWerkorder(a.id, Number(id), { door: req.gebruiker.naam });
  res.json(metKeuzes(await vind(a.id)));
}));
