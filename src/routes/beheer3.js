// Beheer, derde deel: rit overdragen en uitval, de aandachtslijst, notitie van kantoor, berichten opnieuw sturen,
// meldingen uit het team en de systeempagina.
import { Router } from 'express';
import fs from 'node:fs';
import { q, organisatie } from '../db.js';
import { veilig, Fout, eisBeheer, eisBeheerder } from '../auth.js';
import { log } from '../logboek.js';
import { draagRitOver, monteurValtUit, aandacht } from '../operatie.js';
import { stuurKlantbericht, meldKantoor } from '../berichten.js';
import { motorStatus } from '../rekenmotor.js';
import { nu } from '../tijd.js';
import { schoonRegels } from '../regels.js';
import { watiAan, stuurWati } from '../wati.js';
import { waNummer, sjabloonVariabelen } from '../berichten.js';

export const beheer3 = Router();
beheer3.use(eisBeheer);
const ORG = 1;
const VERSIE = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

beheer3.get('/aandacht', veilig(async (_req, res) => res.json(await aandacht(ORG))));

beheer3.post('/ritten/:id/overdragen', veilig(async (req, res) => res.json(await draagRitOver(Number(req.params.id), Number(req.body.monteur_id), req.gebruiker.naam))));
beheer3.post('/ritten/:id/uitval', veilig(async (req, res) => res.json(await monteurValtUit(Number(req.params.id), req.gebruiker.naam, req.body.reden))));

/** Notitie die alleen kantoor ziet ("klant belt terug", "sleutel bij de buren ophalen"). */
beheer3.put('/werkorders/:id/notitie', veilig(async (req, res) => {
  const tekst = String(req.body.tekst || '').trim().slice(0, 2000) || null;
  const [wo] = await q('UPDATE werkorders SET kantoor_notitie=$2 WHERE id=$1 AND organisatie_id=$3 RETURNING id', [req.params.id, tekst, ORG]);
  if (!wo) throw new Fout(404, 'Werkorder niet gevonden');
  await log(wo.id, tekst ? 'Notitie van kantoor bijgewerkt' : 'Notitie van kantoor gewist', req.gebruiker.naam);
  res.json({ ok: true });
}));

/** Het bericht dat bij de huidige stand hoort opnieuw sturen (planlink, bevestiging of het uur). */
beheer3.post('/werkorders/:id/stuur-opnieuw', veilig(async (req, res) => {
  const [wo] = await q('SELECT w.*, r.datum FROM werkorders w LEFT JOIN ritten r ON r.id=w.rit_id WHERE w.id=$1 AND w.organisatie_id=$2', [req.params.id, ORG]);
  if (!wo) throw new Fout(404, 'Werkorder niet gevonden');
  if (!wo.email) throw new Fout(409, 'Bij deze werkorder staat geen e-mailadres.');
  const soort = { planbaar: 'planlink', dag_gekozen: 'bevestiging', ingepland: 'tijdvak', onderweg: 'onderweg' }[wo.status];
  if (!soort) throw new Fout(409, 'Bij deze status is er geen bericht om opnieuw te sturen.');
  await stuurKlantbericht(wo, soort, { datum: wo.datum });
  await log(wo.id, `Bericht opnieuw gestuurd (${soort})`, req.gebruiker.naam);
  const [laatste] = await q('SELECT status FROM berichten WHERE werkorder_id=$1 ORDER BY id DESC LIMIT 1', [wo.id]);
  res.json({ soort, status: laatste?.status });
}));

// ---- Meldingen uit het team ("dit klopt niet", "dit mis ik") -----------------------------------
beheer3.get('/meldingen', veilig(async (_req, res) => {
  res.json(await q(`SELECT m.*, w.extern_ref, w.klant_naam FROM meldingen m LEFT JOIN werkorders w ON w.id=m.werkorder_id
                     WHERE m.organisatie_id=$1 AND (m.afgehandeld_op IS NULL OR m.afgehandeld_op > now() - interval '30 days') ORDER BY (m.afgehandeld_op IS NOT NULL), m.id DESC LIMIT 200`, [ORG]));
}));
beheer3.post('/meldingen', veilig(async (req, res) => {
  const tekst = String(req.body.tekst || '').trim().slice(0, 2000);
  if (!tekst) throw new Fout(400, 'Schrijf kort op wat er aan de hand is.');
  const [m] = await q('INSERT INTO meldingen (organisatie_id, van, rol, tekst) VALUES ($1,$2,$3,$4) RETURNING id', [ORG, req.gebruiker.naam, 'kantoor', tekst]);
  res.status(201).json(m);
}));
beheer3.post('/meldingen/:id/afhandelen', veilig(async (req, res) => {
  const [m] = await q('UPDATE meldingen SET afgehandeld_op=now(), afgehandeld_door=$2, antwoord=$3 WHERE id=$1 AND organisatie_id=$4 RETURNING id',
    [req.params.id, req.gebruiker.naam, String(req.body.antwoord || '').trim().slice(0, 1000) || null, ORG]);
  if (!m) throw new Fout(404, 'Melding niet gevonden');
  res.json({ ok: true });
}));
beheer3.get('/meldingen.csv', veilig(async (_req, res) => {
  const rijen = await q('SELECT aangemaakt_op, van, rol, tekst, afgehandeld_op, afgehandeld_door, antwoord FROM meldingen WHERE organisatie_id=$1 ORDER BY id', [ORG]);
  const cel = v => `"${String(v instanceof Date ? v.toISOString() : v ?? '').replace(/"/g, '""')}"`;
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="meldingen.csv"' });
  res.send('﻿' + ['Datum;Van;Rol;Melding;Afgehandeld op;Door;Antwoord', ...rijen.map(r => Object.values(r).map(cel).join(';'))].join('\r\n'));
}));

// ---- Systeem: draait alles, en wat ging er mis? (alleen een beheerder) --------------------------
beheer3.get('/systeem', eisBeheerder, veilig(async (_req, res) => {
  const o = await organisatie(ORG);
  const [db] = await q(`SELECT pg_size_pretty(pg_database_size(current_database())) AS grootte,
      (SELECT count(*) FROM werkorders)::int AS werkorders, (SELECT count(*) FROM fotos)::int AS fotos,
      (SELECT count(*) FROM berichten WHERE aangemaakt_op > now() - interval '24 hours' AND soort NOT IN ('webhook','kantoor') AND status='verzonden')::int AS mails_24u,
      (SELECT count(*) FROM berichten WHERE aangemaakt_op > now() - interval '24 hours' AND status LIKE 'mislukt%')::int AS mislukt_24u`);
  const veilig_ingericht = [
    [!!process.env.SMTP_URL, 'E-mail (SMTP_URL) is ingesteld', 'Zonder SMTP gaan er geen e-mails naar klanten.'],
    [/^https:\/\//.test(process.env.BASE_URL || ''), 'De planner draait op een https-adres (BASE_URL)', 'Zonder https werkt locatie delen op de iPhone niet en zijn klantlinks niet beveiligd.'],
    [(process.env.SESSION_SECRET || '').length >= 24, 'SESSION_SECRET is lang genoeg', 'Kies een willekeurige waarde van minstens 24 tekens.'],
    [(process.env.ADMIN_PASSWORD || '').length >= 12, 'Het algemene wachtwoord is minstens 12 tekens', 'Kies een langer ADMIN_PASSWORD.'],
    [(process.env.PORTAL_API_KEY || '').length >= 24, 'De API-sleutel voor het portaal is lang genoeg', 'Kies een PORTAL_API_KEY van minstens 24 tekens.'],
    [!!process.env.PORTAL_WEBHOOK_URL, 'Statusmeldingen naar het portaal staan aan (PORTAL_WEBHOOK_URL)', 'Het portaal hoort nu niets terug; het kan de status wel zelf opvragen.'],
    [watiAan() && Object.keys(o.instellingen.whatsapp_sjablonen || {}).length > 0, 'WhatsApp via WATI staat aan en er zijn sjablonen gekozen', watiAan() ? 'Kies bij Instellingen per soort bericht het WATI-sjabloon.' : 'Vul bij Instellingen > Koppelingen de gegevens van WATI in als klanten ook via WhatsApp bericht moeten krijgen.'],
    [!!o.instellingen.kantoor_email, 'Er is een e-mailadres voor kantoor ingesteld', 'Vul bij Instellingen een adres in voor meldingen aan kantoor.'],
  ].map(([ok, tekst, advies]) => ({ ok, tekst, advies: ok ? null : advies }));
  res.json({
    versie: VERSIE, tijd: nu(), gestart: new Date(Date.now() - process.uptime() * 1000), rekenmotor: await motorStatus(), database: db,
    inrichting: veilig_ingericht, fouten: await q('SELECT id, op, plek, tekst FROM fouten ORDER BY id DESC LIMIT 50'),
  });
}));
beheer3.post('/systeem/testmail', eisBeheerder, veilig(async (req, res) => {
  const ok = await meldKantoor('Testbericht', `Dit is een testbericht, verstuurd door ${req.gebruiker.naam}. Komt het aan, dan werkt de e-mail van de planner.`, ORG);
  if (!ok) throw new Fout(409, 'Vul eerst bij Instellingen een e-mailadres voor kantoor in.');
  const [laatste] = await q(`SELECT status FROM berichten WHERE soort='kantoor' ORDER BY id DESC LIMIT 1`);
  res.json({ status: laatste.status });
}));
beheer3.delete('/systeem/fouten', eisBeheerder, veilig(async (_req, res) => { await q('DELETE FROM fouten'); res.json({ ok: true }); }));

/** Eigen boekregels voor een werksoort (tijdvakken en sluittijd per weekdag); null = de standaardregels. */
beheer3.put('/werksoorten/:id/regels', veilig(async (req, res) => {
  const o = await organisatie(ORG);
  let regels;
  try { regels = schoonRegels(req.body.regels, o.instellingen); } catch (e) { throw new Fout(400, e.message); }
  const [rij] = await q('UPDATE werksoorten SET regels=$2 WHERE id=$1 AND organisatie_id=$3 RETURNING *', [req.params.id, regels ? JSON.stringify(regels) : null, ORG]);
  if (!rij) throw new Fout(404, 'Werksoort niet gevonden');
  res.json(rij);
}));

/** Stuurt één WATI-sjabloon met voorbeeldwaarden naar een nummer dat de beheerder opgeeft (zijn eigen telefoon). */
beheer3.post('/systeem/testwhatsapp', eisBeheerder, veilig(async (req, res) => {
  const o = await organisatie(ORG), naar = waNummer(req.body.nummer), soort = String(req.body.soort || 'planlink');
  const sjabloon = o.instellingen.whatsapp_sjablonen?.[soort];
  if (!watiAan()) throw new Fout(409, 'WATI is nog niet ingesteld: vul de gegevens in bij Instellingen > Koppelingen.');
  if (!naar) throw new Fout(400, 'Vul een geldig telefoonnummer in.');
  if (!sjabloon) throw new Fout(409, 'Voor dit soort bericht is bij Instellingen nog geen sjabloon gekozen.');
  const voorbeeld = { id: 0, organisatie_id: ORG, klant_naam: req.gebruiker.naam, extern_ref: 'TEST', token: 'voorbeeld', tijdvak_code: o.instellingen.tijdvakken[0]?.code, gepland_aankomst_min: 630, eta_min: 655, venster_van: 0, soort: 'stop' };
  res.json(await stuurWati(naar, sjabloon, sjabloonVariabelen(soort, voorbeeld, o, { datum: nu().datum }), 'planner_test'));
}));

/** De grens van een regio op de kaart (een of meer vlakken) en de kleur. Een lege grens haalt hem weg. */
const KLEUREN = ['#F18C25', '#2F6FDE', '#1E9E6A', '#B4479A', '#D0483C', '#7A5AE0', '#0E9AA7', '#8A6D1F'];
function schoonGrens(grens) {
  if (!Array.isArray(grens)) return null;
  const vlakken = grens.map(v => (Array.isArray(v) ? v.map(p => [Number(p?.[0]), Number(p?.[1])]) : [])).filter(v => v.length >= 3);
  for (const v of vlakken) {
    if (v.length > 400) throw new Fout(400, 'Een vlak mag hooguit 400 punten hebben');
    if (v.some(([lat, lon]) => !(lat > 50 && lat < 54.5 && lon > 2.5 && lon < 8))) throw new Fout(400, 'De grens ligt buiten Nederland');
  }
  return vlakken.length ? vlakken.slice(0, 12) : null;
}
beheer3.post('/regios/getekend', veilig(async (req, res) => {
  const naam = String(req.body.naam || '').trim(), grens = schoonGrens(req.body.grens);
  if (!naam) throw new Fout(400, 'Geef de regio een naam');
  if (!grens) throw new Fout(400, 'Teken eerst een vlak met minstens drie punten');
  const [{ n }] = await q('SELECT count(*)::int AS n FROM regios WHERE organisatie_id=$1', [ORG]);
  const [rij] = await q('INSERT INTO regios (organisatie_id, naam, postcodes, grens, kleur) VALUES ($1,$2,$3,$4,$5) RETURNING *', [ORG, naam, '', JSON.stringify(grens), KLEUREN[n % KLEUREN.length]]);
  res.status(201).json(rij);
}));
beheer3.put('/regios/:id/grens', veilig(async (req, res) => {
  const grens = schoonGrens(req.body.grens), kleur = /^#[0-9a-fA-F]{6}$/.test(req.body.kleur || '') ? req.body.kleur : null;
  const [rij] = await q('UPDATE regios SET grens=$2, kleur=COALESCE($3, kleur) WHERE id=$1 AND organisatie_id=$4 RETURNING *', [req.params.id, grens ? JSON.stringify(grens) : null, kleur, ORG]);
  if (!rij) throw new Fout(404, 'Regio niet gevonden');
  res.json(rij);
}));
/** Waar zitten de klanten? Adressen van het laatste halfjaar als stippen, als houvast bij het tekenen van regio's. */
beheer3.get('/kaartpunten', veilig(async (_req, res) => {
  res.json(await q(`SELECT round(lat::numeric, 4)::float AS lat, round(lon::numeric, 4)::float AS lon, postcode FROM werkorders
                     WHERE organisatie_id=$1 AND lat IS NOT NULL AND aangemaakt_op > now() - interval '180 days' ORDER BY id DESC LIMIT 1500`, [ORG]));
}));
/** Valt dit adres in een regio? Voor het portaal en voor de controle op het scherm. */
beheer3.get('/regios/zoek', veilig(async (req, res) => {
  const { inGrens, postcodeInRegio } = await import('../planning.js');
  const punt = { lat: Number(req.query.lat), lon: Number(req.query.lon) }, pc = String(req.query.postcode || '');
  const regios = await q('SELECT id, naam, postcodes, grens FROM regios WHERE organisatie_id=$1 ORDER BY naam', [ORG]);
  res.json(regios.filter(r => (pc && postcodeInRegio(pc, r.postcodes)) || inGrens(punt, r.grens)).map(r => ({ id: r.id, naam: r.naam })));
}));
