// v2: kantoor, klanten. Gemount op /api/beheer (src/server.js), na de bestaande beheerroutes.
//
//   GET  /klanten?zoek=&filter=&sorteer=&vanaf=&limiet=   zoeken en bladeren (naam, e-mail, telefoon, postcode, bedrijfsnaam, aanvraagnummer)
//   POST /klanten                                       nieuwe klant (e-mailadres verplicht; bestaat het al: 409 met het id)
//   GET  /klanten/:id                                   de klantkaart: gegevens, fietsen, aanvragen, abonnementen, garantie, mogelijke dubbelen
//   PUT  /klanten/:id                                   gegevens wijzigen (wijzigKlant; het e-mailadres hier, zie onder)
//   POST /klanten/:id/fietsen, PUT /klanten/:id/fietsen/:fid, POST /klanten/:id/fietsen/:fid/qr
//   POST /klanten/:id/wachtwoordlink                    mail met een link om een wachtwoord in te stellen (src/accounts.js)
//   GET  /klanten/:id/samenvoegen/:wegId                wat samenvoegen precies doet (alleen lezen)
//   POST /klanten/:id/samenvoegen { weg_id }             :wegId gaat op in :id (alleen een beheerder; niet terug te draaien)
//   GET  /klanten/:id/inzage                            AVG: alles wat we van de klant hebben, als JSON-download
//   POST /klanten/:id/aanvraag                          een aanvraag namens deze klant (maakAanvraag, bron kantoor)
//
// Eigen SQL waar de kern niets biedt (te verhuizen naar src/klanten.js): zoeken en bladeren, mogelijke dubbelen, het
// e-mailadres wijzigen (wijzigKlant kent geen e-mail) en samenvoegen (staat nog niet in de kern).
//
// TOEGANG: kantoor met de rol beheerder of planner (eisBeheer); samenvoegen alleen een beheerder (eisBeheerder).
import { Router } from 'express';
import { q, tx } from '../db.js';
import { eisBeheer, eisBeheerder, veilig, Fout, beperk } from '../auth.js';
import { klantBijEmail, vindOfMaakKlant, wijzigKlant, fietsenVan, maakFiets, wijzigFiets, qrTokenVoor, geldigEmail, schoonEmail, schoonPostcode } from '../klanten.js';
import { maakCode, stuurAccountMail, vervalCodes } from '../accounts.js';
import { lijstAanvragen, maakAanvraag, schrijfLog, SOORTEN } from '../aanvragen.js';
import { basisUrl, voornaam } from '../berichten.js';
import { nuMoment, nu } from '../tijd.js';

export const kantoorKlanten = Router();
kantoorKlanten.use(eisBeheer);

const zoekRem = beperk(600);      // zoeken: ruim, maar niet onbeperkt
const schrijfRem = beperk(200);   // wijzigen, aanmaken, mails
const mailRem = beperk(30);       // links per mail

const tekst = (v, max = 200) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const isId = v => /^\d{1,9}$/.test(String(v ?? ''));
const idVan = v => { if (!isId(v)) throw new Fout(404, 'Klant niet gevonden'); return Number(v); };
// Wat kantoor van een klant ziet: nooit de wachtwoordhash.
const KLANTVELDEN = `k.id, k.naam, k.email, k.telefoon, k.zakelijk, k.bedrijfsnaam, k.straat, k.huisnummer, k.postcode, k.plaats, k.lat, k.lon, k.taal,
  k.email_bevestigd_op, k.whatsapp_toestemming, k.marketing_toestemming, k.actief, k.laatst_ingelogd, k.aangemaakt_op, k.bijgewerkt_op,
  (k.wachtwoord_hash IS NOT NULL) AS heeft_account`;
/** Laatste negen cijfers van een telefoonnummer, zonder landcode of 0 vooraan; zo vindt 06-1234 5678 ook +31 6 12345678. */
function telKern(v) {
  let c = String(v || '').replace(/\D/g, '');
  if (c.startsWith('0031')) c = c.slice(4); else if (c.startsWith('31') && c.length >= 11) c = c.slice(2);
  return c.replace(/^0+/, '');
}

async function haalKlant(id, vraag = q) {
  const [k] = await vraag(`SELECT ${KLANTVELDEN} FROM klanten k WHERE k.id=$1 AND k.organisatie_id=1`, [id]);
  if (!k) throw new Fout(404, 'Klant niet gevonden');
  return k;
}

// ---- Zoeken en bladeren ------------------------------------------------------------------------------
kantoorKlanten.get('/klanten', zoekRem, veilig(async (req, res) => {
  const waar = ['k.organisatie_id=1'], w = [];
  const zet = (sql, ...waarden) => { let s = sql; for (const v of waarden) { w.push(v); s = s.replace('$?', `$${w.length}`); } waar.push(s); };
  const zoek = String(req.query.zoek || '').trim().slice(0, 100);
  if (zoek) {
    const pc = zoek.replace(/\s/g, '').toUpperCase();
    const kern = telKern(zoek);
    const delen = [];
    w.push(`%${zoek.replace(/[%_\\]/g, m => `\\${m}`)}%`);
    const z = `$${w.length}`;
    delen.push(`k.naam ILIKE ${z}`, `k.email ILIKE ${z}`, `k.bedrijfsnaam ILIKE ${z}`);
    if (/^\d{4}([A-Z]{0,2})$/.test(pc)) { w.push(`${pc}%`); delen.push(`k.postcode LIKE $${w.length}`); }
    if (/^\+?[\d\s()-]{6,}$/.test(zoek) && kern.length >= 5) { w.push(`%${kern}%`); delen.push(`regexp_replace(coalesce(k.telefoon,''), '\\D', '', 'g') LIKE $${w.length}`); }
    if (/^A-?\d{3,}$/i.test(zoek)) { w.push(zoek.toUpperCase().replace(/^A-?/, 'A-')); delen.push(`EXISTS (SELECT 1 FROM aanvragen a WHERE a.klant_id=k.id AND a.nummer=$${w.length})`); }
    if (/^#?\d{1,9}$/.test(zoek)) { w.push(Number(zoek.replace('#', ''))); delen.push(`k.id=$${w.length}`); }
    waar.push(`(${delen.join(' OR ')})`);
  }
  const filter = String(req.query.filter || '');
  if (filter === 'zakelijk') waar.push('k.zakelijk');
  else if (filter === 'particulier') waar.push('NOT k.zakelijk');
  else if (filter === 'account') waar.push('k.wachtwoord_hash IS NOT NULL');
  else if (filter === 'abonnement') waar.push(`EXISTS (SELECT 1 FROM abonnementen b WHERE b.klant_id=k.id AND b.status='actief')`);
  else if (filter === 'garantie') waar.push(`EXISTS (SELECT 1 FROM garantieaanvragen g WHERE g.klant_id=k.id AND g.status IN ('nieuw','in_behandeling'))`);
  const volgorde = { naam: 'lower(k.naam) ASC, k.id ASC', nieuwste: 'k.aangemaakt_op DESC, k.id DESC' }[req.query.sorteer]
    || 'laatste_aanvraag DESC NULLS LAST, k.id DESC';
  const limiet = Math.min(100, Math.max(1, Number(req.query.limiet) || 25));
  const vanaf = Math.max(0, Math.min(1e6, Number(req.query.vanaf) || 0));
  const [{ totaal }] = await q(`SELECT count(*)::int AS totaal FROM klanten k WHERE ${waar.join(' AND ')}`, w);
  const klanten = await q(
    `SELECT k.id, k.naam, k.email, k.telefoon, k.zakelijk, k.bedrijfsnaam, k.postcode, k.plaats, k.taal, k.actief, k.laatst_ingelogd, k.aangemaakt_op,
            (k.wachtwoord_hash IS NOT NULL) AS heeft_account,
            (SELECT count(*)::int FROM aanvragen a WHERE a.klant_id=k.id) AS aantal_aanvragen,
            (SELECT max(a.aangemaakt_op) FROM aanvragen a WHERE a.klant_id=k.id) AS laatste_aanvraag,
            (SELECT count(*)::int FROM aanvragen a WHERE a.klant_id=k.id AND a.status IN ('nieuw','afwachting','goedgekeurd')) AS lopend,
            EXISTS (SELECT 1 FROM abonnementen b WHERE b.klant_id=k.id AND b.status='actief') AS abonnement
       FROM klanten k WHERE ${waar.join(' AND ')} ORDER BY ${volgorde} LIMIT ${limiet} OFFSET ${vanaf}`, w);
  res.json({ totaal, vanaf, limiet, klanten });
}));

// ---- Invoer controleren --------------------------------------------------------------------------------
/** Controleert en schoont de velden die kantoor mag zetten. Geeft { velden, email } (email alleen als meegegeven). */
function schoneInvoer(b = {}, { nieuw = false } = {}) {
  const velden = {};
  const fout = (veld, bericht) => { const e = new Fout(400, bericht); e.veld = veld; throw e; };
  if (b.naam !== undefined || nieuw) {
    const n = tekst(b.naam, 200);
    if (!n) fout('naam', 'Vul een naam in.');
    velden.naam = n;
  }
  if (b.telefoon !== undefined) {
    const t = tekst(b.telefoon, 40);
    if (t && !/^\+?[\d\s()./-]{6,40}$/.test(t)) fout('telefoon', 'Vul een geldig telefoonnummer in, bijvoorbeeld 06 12345678.');
    velden.telefoon = t;
  }
  if (b.postcode !== undefined) {
    const p = schoonPostcode(b.postcode);
    if (p && !/^\d{4}[A-Z]{2}$/.test(p)) fout('postcode', 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.');
    velden.postcode = p;
  }
  for (const [k, max] of [['bedrijfsnaam', 200], ['straat', 200], ['huisnummer', 20], ['plaats', 120]]) if (b[k] !== undefined) velden[k] = tekst(b[k], max);
  if (b.taal !== undefined) { if (!['nl', 'en'].includes(b.taal)) fout('taal', 'Kies Nederlands of Engels.'); velden.taal = b.taal; }
  for (const k of ['zakelijk', 'whatsapp_toestemming', 'marketing_toestemming']) if (b[k] !== undefined) velden[k] = b[k] === true;
  if (velden.zakelijk && b.bedrijfsnaam !== undefined && !velden.bedrijfsnaam) fout('bedrijfsnaam', 'Vul de bedrijfsnaam in bij een zakelijke klant.');
  let email;
  if (b.email !== undefined || nieuw) {
    email = schoonEmail(b.email);
    if (!geldigEmail(email)) fout('email', 'Vul een geldig e-mailadres in.');
  }
  return { velden, email };
}
// Een Fout met `veld` gaat als { fout, veld } naar het scherm, zodat de melding bij het juiste veld komt.
function metVeld(fn) {
  return veilig(async (req, res, next) => {
    try { await fn(req, res, next); } catch (e) {
      if (e.veld && e.status >= 400 && e.status < 500) return res.status(e.status).json({ fout: e.message, veld: e.veld, ...(e.klant_id ? { klant_id: e.klant_id } : {}) });
      throw e;
    }
  });
}

kantoorKlanten.post('/klanten', schrijfRem, metVeld(async (req, res) => {
  const { velden, email } = schoneInvoer(req.body, { nieuw: true });
  const bestaand = await klantBijEmail(email);
  if (bestaand) { const e = new Fout(409, 'Er is al een klant met dit e-mailadres.'); e.veld = 'email'; e.klant_id = bestaand.id; throw e; }
  const k = await vindOfMaakKlant({ ...velden, email });
  // vindOfMaakKlant legt alleen een gegeven toestemming vast; zakelijk en toestemmingen zet kantoor hier expliciet.
  await wijzigKlant(k.id, Object.fromEntries(['zakelijk', 'whatsapp_toestemming', 'marketing_toestemming', 'taal'].filter(x => velden[x] !== undefined).map(x => [x, velden[x]])));
  res.status(201).json(await haalKlant(k.id));
}));

// ---- De klantkaart -------------------------------------------------------------------------------------
kantoorKlanten.get('/klanten/:id', veilig(async (req, res) => {
  const k = await haalKlant(idVan(req.params.id));
  const kern = telKern(k.telefoon);
  const [fietsen, aanvragen, abonnementen, garantie, dubbelen, berichten, aanvraagberichten] = await Promise.all([
    fietsenVan(k.id, { ookInactief: true }),
    lijstAanvragen({ klant_id: k.id, limiet: 200 }),
    q('SELECT id, plan, status, bron, extern_id, sinds, tot FROM abonnementen WHERE klant_id=$1 ORDER BY (status=\'actief\') DESC, sinds DESC NULLS LAST, id DESC', [k.id]),
    q(`SELECT g.id, g.status, g.omschrijving, g.besluit, g.aangemaakt_op, g.beslist_op, a.nummer AS aanvraag_nummer, g.aanvraag_id, n.nummer AS nieuwe_aanvraag_nummer, g.nieuwe_aanvraag_id
         FROM garantieaanvragen g LEFT JOIN aanvragen a ON a.id=g.aanvraag_id LEFT JOIN aanvragen n ON n.id=g.nieuwe_aanvraag_id
        WHERE g.klant_id=$1 ORDER BY g.id DESC`, [k.id]),
    // Mogelijke dubbelen: hetzelfde telefoonnummer, of dezelfde naam op dezelfde postcode, of dezelfde naam met een ander adres-deel.
    q(`SELECT k2.id, k2.naam, k2.email, k2.telefoon, k2.postcode, (k2.wachtwoord_hash IS NOT NULL) AS heeft_account,
              (SELECT count(*)::int FROM aanvragen a WHERE a.klant_id=k2.id) AS aantal_aanvragen
         FROM klanten k2
        WHERE k2.organisatie_id=1 AND k2.id <> $1 AND (
              ($2::text <> '' AND length($2::text) >= 8 AND regexp_replace(coalesce(k2.telefoon,''), '\\D', '', 'g') LIKE '%' || $2::text)
           OR (lower(k2.naam) = lower($3) AND $3 LIKE '% %')
           OR (lower(k2.naam) = lower($3) AND k2.postcode IS NOT NULL AND k2.postcode = $4))
        ORDER BY k2.id LIMIT 5`, [k.id, kern, k.naam, k.postcode]),
    q(`SELECT aangemaakt_op AS op, onderwerp, status FROM berichten WHERE soort='account' AND lower(aan)=lower($1) ORDER BY id DESC LIMIT 5`, [k.email || '']),
    // Berichten rond zijn aanvragen (src/aanvraagberichten.js: soort 'aanvraag_<moment>'); alleen onderwerp en status, niet de tekst.
    // Ook wat de planner over de afspraken van die aanvragen stuurde (planlink, bevestiging, onderweg ...): die berichten
    // hangen aan de werkorder. Meldingen aan het portaal (webhook) zijn geen bericht aan de klant.
    q(`SELECT b.id, b.aangemaakt_op AS op, b.soort, b.onderwerp, b.status, a.nummer AS aanvraag_nummer, a.id AS aanvraag_id
         FROM berichten b LEFT JOIN werkorders w ON w.id=b.werkorder_id
         JOIN aanvragen a ON a.id=COALESCE(b.aanvraag_id, w.aanvraag_id)
        WHERE a.klant_id=$1 AND b.soort <> 'webhook' ORDER BY b.id DESC LIMIT 20`, [k.id]),
  ]);
  res.json({ klant: k, fietsen, aanvragen: aanvragen.aanvragen, aantal_aanvragen: aanvragen.totaal, abonnementen, garantie, dubbelen, accountmails: berichten, aanvraagberichten });
}));

kantoorKlanten.put('/klanten/:id', schrijfRem, metVeld(async (req, res) => {
  const id = idVan(req.params.id);
  const oud = await haalKlant(id);
  const { velden, email } = schoneInvoer(req.body);
  // Een ander adres: de oude coördinaten kloppen niet meer (de kern zoekt ze opnieuw op bij een volgende aanvraag).
  if (['straat', 'huisnummer', 'postcode', 'plaats'].some(x => velden[x] !== undefined && velden[x] !== oud[x])) { velden.lat = null; velden.lon = null; }
  await tx(async vraag => {
    if (email !== undefined && email !== oud.email) {
      const [ander] = await vraag('SELECT id FROM klanten WHERE organisatie_id=1 AND email=$1 AND id<>$2', [email, id]);
      if (ander) { const e = new Fout(409, 'Er is al een andere klant met dit e-mailadres. Voeg de twee samen als het dezelfde klant is.'); e.veld = 'email'; e.klant_id = ander.id; throw e; }
      // Een nieuw adres is nog niet bevestigd. Het wachtwoord blijft; de klant logt voortaan in met het nieuwe adres.
      await vraag('UPDATE klanten SET email=$2, email_bevestigd_op=NULL, bijgewerkt_op=$3 WHERE id=$1', [id, email, nuMoment()]);
      await vervalCodes('klant', id, vraag); // links die nog naar het oude adres zijn gestuurd werken niet meer
    }
    if (Object.keys(velden).length) await wijzigKlant(id, velden, vraag);
  });
  res.json(await haalKlant(id));
}));

// ---- Fietsen -------------------------------------------------------------------------------------------
const FIETSVELDEN = ['merk', 'model', 'type', 'framenummer', 'kleur', 'notitie'];
const fietsInvoer = b => Object.fromEntries(FIETSVELDEN.filter(k => b?.[k] !== undefined).map(k => [k, b[k]]));

kantoorKlanten.post('/klanten/:id/fietsen', schrijfRem, veilig(async (req, res) => {
  const k = await haalKlant(idVan(req.params.id));
  res.status(201).json(await maakFiets(k.id, fietsInvoer(req.body)));
}));
kantoorKlanten.put('/klanten/:id/fietsen/:fid', schrijfRem, veilig(async (req, res) => {
  const k = await haalKlant(idVan(req.params.id));
  if (!isId(req.params.fid)) throw new Fout(404, 'Fiets niet gevonden');
  const velden = fietsInvoer(req.body);
  if (req.body?.actief !== undefined) velden.actief = req.body.actief === true;
  res.json(await wijzigFiets(k.id, Number(req.params.fid), velden));
}));
kantoorKlanten.post('/klanten/:id/fietsen/:fid/qr', schrijfRem, veilig(async (req, res) => {
  const k = await haalKlant(idVan(req.params.id));
  const [f] = isId(req.params.fid) ? await q('SELECT id FROM fietsen WHERE id=$1 AND klant_id=$2', [req.params.fid, k.id]) : [];
  if (!f) throw new Fout(404, 'Fiets niet gevonden');
  res.json({ qr_token: await qrTokenVoor(f.id) });
}));

// ---- Account: een link om een wachtwoord in te stellen -------------------------------------------------
// Doel 'wachtwoord_vergeten', maar 72 uur geldig: wie van kantoor een link krijgt, leest de mail niet altijd binnen het uur.
// De link zelf komt nooit in een antwoord of logregel (wie hem heeft, kan als de klant inloggen).
export const LINK_UREN = 72;
kantoorKlanten.post('/klanten/:id/wachtwoordlink', mailRem, veilig(async (req, res) => {
  const k = await haalKlant(idVan(req.params.id));
  if (!k.actief) throw new Fout(409, 'Dit klantaccount staat uit.');
  const code = await maakCode('klant', k.id, 'wachtwoord_vergeten', { minuten: LINK_UREN * 60 });
  const en = k.taal === 'en';
  const status = await stuurAccountMail({
    aan: k.email, taal: k.taal,
    onderwerp: en ? 'Set a password for your IkMaakJeFiets account' : (k.heeft_account ? 'Kies een nieuw wachtwoord' : 'Maak je account bij IkMaakJeFiets af'),
    tekst: en
      ? `Hi${voornaam(k.naam) ? ` ${voornaam(k.naam)}` : ''},\n\nWith this link you can set a password and log in to see your repairs and bikes:\n\n${basisUrl()}/account/nieuw-wachtwoord?code=${code}&taal=${en ? 'en' : 'nl'}${k.heeft_account ? '' : '&nieuw=1'}\n\nThe link works once and is valid for ${LINK_UREN} hours. Didn't ask for this? Then you can ignore this email.`
      : `Hoi${voornaam(k.naam) ? ` ${voornaam(k.naam)}` : ''},\n\nMet deze link kies je een wachtwoord. Daarna zie je in je account je reparaties en fietsen:\n\n${basisUrl()}/account/nieuw-wachtwoord?code=${code}&taal=${en ? 'en' : 'nl'}${k.heeft_account ? '' : '&nieuw=1'}\n\nDe link werkt één keer en is ${LINK_UREN} uur geldig. Niet om gevraagd? Dan kun je deze mail negeren.`,
  });
  res.json({ ok: true, status, geldig_uren: LINK_UREN });
}));

// ---- Samenvoegen ---------------------------------------------------------------------------------------
const AANVULLEN = [['naam', 'Naam'], ['telefoon', 'Telefoon'], ['bedrijfsnaam', 'Bedrijfsnaam']];
const ADRESVELDEN = ['straat', 'huisnummer', 'postcode', 'plaats', 'lat', 'lon'];
const TOESTEMMING = [['zakelijk', 'Zakelijk'], ['whatsapp_toestemming', 'Toestemming voor WhatsApp'], ['marketing_toestemming', 'Toestemming voor nieuwsbrief']];
const adresTekst = k => [[k.straat, k.huisnummer].filter(Boolean).join(' '), [k.postcode, k.plaats].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** Wat er gebeurt als `weg` opgaat in `blijft`. Precies wat POST daarna uitvoert. */
async function samenvoegPlan(blijftId, wegId, vraag = q, slot = '') {
  if (blijftId === wegId) throw new Fout(400, 'Kies een andere klant om mee samen te voegen.');
  const rijen = await vraag(`SELECT * FROM klanten WHERE id = ANY($1) AND organisatie_id=1 ORDER BY id ${slot}`, [[blijftId, wegId]]);
  const blijft = rijen.find(r => r.id === blijftId), weg = rijen.find(r => r.id === wegId);
  if (!blijft || !weg) throw new Fout(404, 'Klant niet gevonden');
  const [tel] = await vraag(`SELECT (SELECT count(*)::int FROM aanvragen WHERE klant_id=$1) AS aanvragen, (SELECT count(*)::int FROM fietsen WHERE klant_id=$1) AS fietsen,
                                    (SELECT count(*)::int FROM garantieaanvragen WHERE klant_id=$1) AS garantieaanvragen, (SELECT count(*)::int FROM abonnementen WHERE klant_id=$1) AS abonnementen`, [wegId]);
  const aanvullen = AANVULLEN.filter(([k]) => !tekst(blijft[k]) && tekst(weg[k])).map(([veld, label]) => ({ veld, label, waarde: weg[veld] }));
  const adres = !blijft.postcode && weg.postcode ? { label: 'Adres', waarde: adresTekst(weg) } : null;
  const toestemmingen = TOESTEMMING.filter(([k]) => !blijft[k] && weg[k]).map(([veld, label]) => ({ veld, label }));
  const waarschuwingen = [];
  if (weg.wachtwoord_hash) waarschuwingen.push(`${weg.email} heeft een account met een wachtwoord. Dat account vervalt; de klant logt daarna in met ${blijft.email}${blijft.wachtwoord_hash ? '' : ' (stuur dan een link om een wachtwoord in te stellen)'}.`);
  if (blijft.taal !== weg.taal) waarschuwingen.push(`De taal blijft ${blijft.taal === 'en' ? 'Engels' : 'Nederlands'}.`);
  const schoon = k => ({ id: k.id, naam: k.naam, email: k.email, telefoon: k.telefoon, adres: adresTekst(k), heeft_account: !!k.wachtwoord_hash, aangemaakt_op: k.aangemaakt_op });
  return { blijft: schoon(blijft), vervalt: schoon(weg), verplaatsen: tel, aanvullen, adres, toestemmingen, waarschuwingen, ruw: { blijft, weg } };
}
const zonderRuw = ({ ruw, ...rest }) => rest;

kantoorKlanten.get('/klanten/:id/samenvoegen/:wegId', veilig(async (req, res) => {
  res.json(zonderRuw(await samenvoegPlan(idVan(req.params.id), idVan(req.params.wegId))));
}));

kantoorKlanten.post('/klanten/:id/samenvoegen', eisBeheerder, schrijfRem, veilig(async (req, res) => {
  const blijftId = idVan(req.params.id), wegId = idVan(req.body?.weg_id);
  const door = req.gebruiker.naam;
  const plan = await tx(async vraag => {
    const p = await samenvoegPlan(blijftId, wegId, vraag, 'FOR UPDATE');
    const { blijft, weg } = p.ruw;
    const ids = (await vraag('UPDATE aanvragen SET klant_id=$1 WHERE klant_id=$2 RETURNING id', [blijftId, wegId])).map(r => r.id);
    await vraag('UPDATE fietsen SET klant_id=$1 WHERE klant_id=$2', [blijftId, wegId]);
    await vraag('UPDATE garantieaanvragen SET klant_id=$1 WHERE klant_id=$2', [blijftId, wegId]);
    await vraag('UPDATE abonnementen SET klant_id=$1 WHERE klant_id=$2', [blijftId, wegId]);
    const zet = {};
    for (const a of p.aanvullen) zet[a.veld] = weg[a.veld];
    if (p.adres) for (const k of ADRESVELDEN) zet[k] = weg[k];
    for (const t of p.toestemmingen) zet[t.veld] = true;
    const kolommen = Object.keys(zet);
    // Eerst de klant die vervalt weg (de eenmalige codes en sessies vervallen mee), daarna de blijver aanvullen.
    await vraag('DELETE FROM klanten WHERE id=$1', [wegId]);
    await vraag(`UPDATE klanten SET ${[...kolommen.map((k, i) => `${k}=$${i + 2}`), `laatst_ingelogd=GREATEST(laatst_ingelogd, $${kolommen.length + 2}::timestamptz)`, `bijgewerkt_op=$${kolommen.length + 3}`].join(', ')} WHERE id=$1`,
      [blijftId, ...kolommen.map(k => zet[k]), weg.laatst_ingelogd, nuMoment()]);
    for (const aid of ids) await schrijfLog(aid, `Klant samengevoegd: klant #${wegId} is opgegaan in klant #${blijftId}`, { door, rol: 'kantoor', soort: 'wijziging' }, vraag);
    return { ...zonderRuw(p), verplaatste_aanvragen: ids.length, blijft_email: blijft.email };
  });
  res.json({ ok: true, ...plan, klant: await haalKlant(blijftId) });
}));

// ---- AVG: inzage ---------------------------------------------------------------------------------------
// Alleen inzage (een download). Wissen op verzoek is bewust niet gebouwd: dat raakt facturen en bewaartermijnen.
kantoorKlanten.get('/klanten/:id/inzage', veilig(async (req, res) => {
  const k = await haalKlant(idVan(req.params.id));
  const [fietsen, aanvragen, fietsenInAanvragen, logboek, bijlagen, garantie, abonnementen, berichten] = await Promise.all([
    q('SELECT merk, model, type, framenummer, kleur, notitie, actief, aangemaakt_op FROM fietsen WHERE klant_id=$1 ORDER BY id', [k.id]),
    q(`SELECT id, nummer, soort, status, naam, email, telefoon, zakelijk, bedrijfsnaam, straat, huisnummer, postcode, plaats, klant_opmerking,
              prijsindicatie_cent, voorrijkosten_cent, korting_cent, kortingscode, fast_lane, garantie, whatsapp_toestemming, taal, reden, aangemaakt_op, afgerond_op
         FROM aanvragen WHERE klant_id=$1 ORDER BY id`, [k.id]),
    q('SELECT af.aanvraag_id, af.merk, af.model, af.type, af.klacht, af.werkplaats_fase FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id WHERE a.klant_id=$1 ORDER BY af.id', [k.id]),
    q('SELECT l.aanvraag_id, l.op, l.tekst FROM aanvraag_logboek l JOIN aanvragen a ON a.id=l.aanvraag_id WHERE a.klant_id=$1 AND l.voor_klant ORDER BY l.id', [k.id]),
    q(`SELECT b.aanvraag_id, b.garantieaanvraag_id, b.soort, b.mime, b.grootte, b.naam, b.aangemaakt_op FROM bijlagen b
        LEFT JOIN aanvragen a ON a.id=b.aanvraag_id LEFT JOIN garantieaanvragen g ON g.id=b.garantieaanvraag_id WHERE a.klant_id=$1 OR g.klant_id=$1 ORDER BY b.id`, [k.id]),
    q('SELECT omschrijving, status, besluit, aangemaakt_op, beslist_op FROM garantieaanvragen WHERE klant_id=$1 ORDER BY id', [k.id]),
    q('SELECT plan, status, bron, sinds, tot FROM abonnementen WHERE klant_id=$1 ORDER BY id', [k.id]),
    // Berichten aan zijn e-mailadres en berichten rond zijn aanvragen (src/aanvraagberichten.js), met onderwerp en status.
    q(`SELECT b.aangemaakt_op AS op, b.soort, b.onderwerp, b.status FROM berichten b
        WHERE (b.aan IS NOT NULL AND lower(b.aan)=lower($1)) OR b.aanvraag_id IN (SELECT id FROM aanvragen WHERE klant_id=$2) ORDER BY b.id`, [k.email || '', k.id]),
  ]);
  const { id, heeft_account, ...gegevens } = k;
  const uit = {
    uitgegeven_op: nuMoment().toISOString(), uitgegeven_door: req.gebruiker.naam,
    toelichting: 'Alle gegevens die IkMaakJeFiets van deze klant bewaart in het klantenbestand. Interne notities van kantoor staan er niet in; facturen staan in de boekhouding.',
    klant: { ...gegevens, account: heeft_account },
    fietsen,
    aanvragen: aanvragen.map(({ id: aid, ...a }) => ({ ...a, fietsen: fietsenInAanvragen.filter(f => f.aanvraag_id === aid).map(({ aanvraag_id, ...f }) => f),
      logboek: logboek.filter(l => l.aanvraag_id === aid).map(({ aanvraag_id, ...l }) => l), bijlagen: bijlagen.filter(b => b.aanvraag_id === aid).map(({ aanvraag_id, garantieaanvraag_id, ...b }) => b) })),
    garantieaanvragen: garantie, abonnementen, berichten,
  };
  res.set('Content-Disposition', `attachment; filename="klant-${k.id}-inzage-${nu().datum}.json"`);
  res.type('application/json').send(JSON.stringify(uit, null, 2));
}));

// ---- Een aanvraag namens deze klant --------------------------------------------------------------------
// Voor als het aanvraagscherm van kantoor (deel A) er (nog) geen eigen weg voor heeft. Kantoor mag buiten het servicegebied.
kantoorKlanten.post('/klanten/:id/aanvraag', schrijfRem, veilig(async (req, res) => {
  const k = await haalKlant(idVan(req.params.id));
  const b = req.body || {};
  if (!SOORTEN.includes(b.soort)) throw new Fout(400, 'Kies op locatie, ophalen en brengen of werkplaats.');
  const a = b.adres && typeof b.adres === 'object' ? b.adres : {};
  const adres = b.soort === 'werkplaats' ? {} : {
    straat: a.straat ?? k.straat, huisnummer: a.huisnummer ?? k.huisnummer, postcode: a.postcode ?? k.postcode, plaats: a.plaats ?? k.plaats,
    ...(a.postcode == null && k.lat != null ? { lat: k.lat, lon: k.lon } : {}),
  };
  const fietsen = (Array.isArray(b.fietsen) ? b.fietsen : []).slice(0, 10).map(f => ({ fiets_id: isId(f?.fiets_id) ? Number(f.fiets_id) : null, merk: f?.merk, model: f?.model, type: f?.type, klacht: f?.klacht }));
  // Een fiets uit de lijst van de klant: merk en model komen uit de fiets zelf.
  for (const f of fietsen) {
    if (!f.fiets_id) continue;
    const [fiets] = await q('SELECT merk, model, type FROM fietsen WHERE id=$1 AND klant_id=$2', [f.fiets_id, k.id]);
    if (!fiets) throw new Fout(404, 'Fiets niet gevonden');
    Object.assign(f, { merk: f.merk || fiets.merk, model: f.model || fiets.model, type: f.type || fiets.type });
  }
  const uit = await maakAanvraag({
    soort: b.soort, klant: { naam: k.naam, email: k.email, telefoon: k.telefoon, zakelijk: k.zakelijk, bedrijfsnaam: k.bedrijfsnaam },
    adres, fietsen, klant_opmerking: b.klant_opmerking, instructies: b.instructies, duur_min: b.duur_min, fast_lane: b.fast_lane === true,
    whatsapp_toestemming: k.whatsapp_toestemming, taal: k.taal,
  }, { bron: 'kantoor', rol: 'kantoor', door: req.gebruiker.naam });
  res.status(201).json({ id: uit.id, nummer: uit.nummer, status: uit.status });
}));

