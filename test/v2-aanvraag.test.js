// Portaal v2, stap 2: het aanvraagformulier en de statuspagina (src/routes/aanvraag.js), via de echte app.
// Toegang (concept en token als enige sleutel, klant alleen uit de sessie), de hoofdstroom, de grenzen en het lokveld.
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg. Geen internet nodig:
// de adressen staan vooraf in het geheugen van de route (onthoudAdres).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
delete process.env.PORTAAL_BRON;
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.WHATSAPP_WEBHOOK_URL;
delete process.env.WATI_API_URL;
delete process.env.WATI_TOKEN;
delete process.env.OSRM_URL;
for (const d of ['WILMAR', 'MONEYBIRD', 'PAYNL', 'PLUGANDPAY', 'AIRCALL', 'GA4']) delete process.env[`INTEGRATIE_${d}`];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-aanvraag-'));
process.env.UPLOAD_MAP = UPLOADS;

let server, basis, db, tijd, route, auth;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const CONCEPT = 'conceptvoordetest1234567890';

async function roep(pad, { method, body, ruw, cookie, kop = {} } = {}) {
  const headers = { ...kop };
  if (body && !ruw) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(basis + pad, { method: method || (body || ruw ? 'POST' : 'GET'), headers, body: ruw ?? (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), kop: res.headers };
}
const formulier = (over = {}) => ({
  soort: 'op_locatie', taal: 'nl', concept: CONCEPT, akkoord: true, whatsapp_toestemming: true, website: '',
  klant: { naam: 'Jasper de Vries', email: 'jasper@example.com', telefoon: '06 12345678', zakelijk: false },
  adres: { postcode: '1095 CJ', huisnummer: '21', straat: 'Javaplein', plaats: 'Amsterdam' },
  fietsen: [{ merk: 'Gazelle', model: 'Orange', type: 'e-bike', klacht: 'Motor valt uit', bijlagen: [] }],
  ...over,
});
/** Een klantcookie zoals logIn het zet (src/accounts.js), zonder dat de accountroutes nodig zijn. */
async function klantCookie(id) {
  const { logIn } = await import('../src/accounts.js');
  let cookie = null;
  await logIn({ secure: false }, { append: (_n, v) => { cookie = v.split(';')[0]; } }, 'klant', id);
  return cookie;
}

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS dynamiek_rondes, integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-11-16T10:00');
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
  route = await import('../src/routes/aanvraag.js');
  auth = await import('../src/auth.js');
  await db.q(`INSERT INTO regios (organisatie_id, naam, postcodes, voorrijkosten_cent, fast_lane, zichtbaar_voor_klant) VALUES (1, 'Oost', '1090-1109', 2495, true, true)`);
  await db.q(`INSERT INTO kortingscodes (organisatie_id, code, soort, waarde, actief) VALUES (1, 'WELKOM10', 'procent', 10, true)`);
  route.onthoudAdres('1095CJ', '21', { straat: 'Javaplein', plaats: 'Amsterdam', lat: 52.3635, lon: 4.9399 });
  route.onthoudAdres('3511AB', '1', { straat: 'Oudegracht', plaats: 'Utrecht', lat: 52.0907, lon: 5.1214 });
});
after(async () => {
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('formulier: postcode controleren en prijsindicatie met Fast Lane en kortingscode', { skip: !heeftDb }, async () => {
  let r = await roep('/api/aanvraag/adres', { body: { soort: 'op_locatie', postcode: '1095 cj', huisnummer: '21', fast_lane: true } });
  assert.equal(r.status, 200);
  assert.equal(r.data.gevonden, true);
  assert.equal(r.data.straat, 'Javaplein');
  assert.equal(r.data.indicatie.in_gebied, true);
  assert.deepEqual(r.data.indicatie.regels.map(x => x.code), ['voorrijkosten', 'fast_lane']);
  assert.equal(r.data.indicatie.regio, 'Oost');
  r = await roep('/api/aanvraag/adres', { body: { soort: 'op_locatie', postcode: '3511AB', huisnummer: '1' } });
  assert.equal(r.data.indicatie.in_gebied, false);
  r = await roep('/api/aanvraag/adres', { body: { soort: 'op_locatie', postcode: '12', huisnummer: '1' } });
  assert.equal(r.status, 400);
  r = await roep('/api/aanvraag/prijs', { body: { soort: 'ophalen_brengen', postcode: '1095CJ', huisnummer: '21', kortingscode: 'welkom10' } });
  assert.equal(r.data.kortingscode.geldig, true);
  assert.ok(r.data.korting_cent > 0);
  r = await roep('/api/aanvraag/prijs', { body: { soort: 'werkplaats', kortingscode: 'BESTAATNIET' } });
  assert.equal(r.data.kortingscode.geldig, false);
});

test('formulier: concept-bestanden zijn alleen met het eigen concept te zien en weg te halen', { skip: !heeftDb }, async () => {
  const r = await roep(`/api/aanvraag/upload?concept=${CONCEPT}`, { ruw: PNG, kop: { 'Content-Type': 'image/png', 'X-Bestandsnaam': 'fiets.png' } });
  assert.equal(r.status, 201);
  assert.equal(r.data.soort, 'foto');
  assert.equal((await roep(`/api/aanvraag/upload/${r.data.id}?concept=andersconcept1234567`)).status, 404);
  assert.equal((await roep(`/api/aanvraag/upload/${r.data.id}?concept=andersconcept1234567`, { method: 'DELETE' })).status, 404);
  const terug = await roep(`/api/aanvraag/upload/${r.data.id}?concept=${CONCEPT}`);
  assert.equal(terug.status, 200);
  assert.equal(terug.kop.get('content-type'), 'image/png');
  assert.equal(terug.kop.get('x-content-type-options'), 'nosniff');
  assert.equal((await roep(`/api/aanvraag/upload?concept=kort`, { ruw: PNG, kop: { 'Content-Type': 'image/png' } })).status, 400);
  const weg = await roep(`/api/aanvraag/upload?concept=${CONCEPT}`, { ruw: PNG, kop: { 'Content-Type': 'image/png' } });
  assert.equal((await roep(`/api/aanvraag/upload/${weg.data.id}?concept=${CONCEPT}`, { method: 'DELETE' })).status, 200);
  assert.equal((await roep(`/api/aanvraag/upload/${weg.data.id}?concept=${CONCEPT}`)).status, 404);
});

let token, nummer;
test('formulier: indienen (hoofdstroom), met foto bij de fiets en kortingscode', { skip: !heeftDb }, async () => {
  const [b] = await db.q('SELECT id FROM bijlagen WHERE concept=$1', [CONCEPT]);
  const r = await roep('/api/aanvraag/indienen', { body: formulier({ kortingscode: 'welkom10', fast_lane: true, fietsen: [{ merk: 'Gazelle', type: 'e-bike', klacht: 'Motor valt uit', bijlagen: [b.id] }] }) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.match(r.data.nummer, /^A-\d+$/);
  assert.match(r.data.token, /^[a-f0-9]{32}$/);
  ({ token, nummer } = r.data);
  const [a] = await db.q('SELECT * FROM aanvragen WHERE token=$1', [token]);
  assert.equal(a.bron, 'klant');
  assert.equal(a.status, 'nieuw');
  assert.equal(a.fast_lane, true);
  assert.equal(a.kortingscode, 'WELKOM10');
  assert.equal(a.whatsapp_toestemming, true);
  assert.ok(a.lat > 52 && a.lon > 4, 'de coördinaten komen van de server');
  const [bijlage] = await db.q('SELECT b.aanvraag_id, b.aanvraag_fiets_id, af.aanvraag_id AS van FROM bijlagen b JOIN aanvraag_fietsen af ON af.id=b.aanvraag_fiets_id WHERE b.id=$1', [b.id]);
  assert.equal(bijlage.aanvraag_id, a.id);
  assert.equal(bijlage.van, a.id);
});

test('formulier: lokveld, grenzen en controles op de server', { skip: !heeftDb }, async () => {
  const [{ voor }] = await db.q('SELECT count(*)::int AS voor FROM aanvragen');
  let r = await roep('/api/aanvraag/indienen', { body: formulier({ website: 'http://spam.example' }) });
  assert.equal(r.status, 400);
  r = await roep('/api/aanvraag/indienen', { body: formulier({ akkoord: false }) });
  assert.equal(r.status, 400);
  r = await roep('/api/aanvraag/indienen', { body: formulier({ fietsen: Array.from({ length: 11 }, () => ({ type: 'stadsfiets', klacht: 'lek' })) }) });
  assert.equal(r.status, 400);
  r = await roep('/api/aanvraag/indienen', { body: formulier({ fietsen: [{ type: 'stadsfiets', klacht: 'x'.repeat(2001) }] }) });
  assert.equal(r.status, 400);
  assert.match(r.data.fout, /te lang/);
  r = await roep('/api/aanvraag/indienen', { body: formulier({ klant: { naam: 'A', email: 'geen-adres', telefoon: '0612345678' } }) });
  assert.equal(r.status, 400);
  r = await roep('/api/aanvraag/indienen', { body: formulier({ adres: { postcode: '3511AB', huisnummer: '1', straat: 'Oudegracht', plaats: 'Utrecht' } }) });
  assert.equal(r.status, 400, 'buiten het servicegebied');
  r = await roep('/api/aanvraag/indienen', { body: formulier({ kortingscode: 'BESTAATNIET' }) });
  assert.equal(r.status, 400);
  const [{ na }] = await db.q('SELECT count(*)::int AS na FROM aanvragen');
  assert.equal(na, voor, 'geen enkele aanvraag erbij');
});

test('formulier: ingelogde klant krijgt zijn gegevens; klant en fiets komen alleen uit de sessie', { skip: !heeftDb }, async () => {
  const { vindOfMaakKlant, maakFiets } = await import('../src/klanten.js');
  const sanne = await vindOfMaakKlant({ email: 'sanne@example.com', naam: 'Sanne', telefoon: '0611111111', postcode: '1095CJ', huisnummer: '21' });
  const ander = await vindOfMaakKlant({ email: 'ander@example.com', naam: 'Ander' });
  const { zetWachtwoord } = await import('../src/accounts.js');
  await zetWachtwoord('klant', sanne.id, 'een-goed-wachtwoord');
  const eigen = await maakFiets(sanne.id, { merk: 'Cortina', model: 'U4', type: 'stadsfiets' });
  const vreemd = await maakFiets(ander.id, { merk: 'Batavus', type: 'stadsfiets' });
  const cookie = await klantCookie(sanne.id);

  assert.deepEqual((await roep('/api/aanvraag/ik')).data, { klant: null, fietsen: [] }, 'niet ingelogd');
  assert.deepEqual((await roep('/api/aanvraag/ik', { cookie: 'klant=nep.nep' })).data, { klant: null, fietsen: [] }, 'vals cookie');
  const ik = await roep('/api/aanvraag/ik', { cookie });
  assert.equal(ik.data.klant.email, 'sanne@example.com');
  assert.deepEqual(ik.data.fietsen.map(f => f.id), [eigen.id]);

  // Een ander e-mailadres in het formulier en de fiets van een ander: de sessie wint, de vreemde fiets wordt niet gekoppeld.
  const r = await roep('/api/aanvraag/indienen', { cookie, body: formulier({ concept: undefined, klant: { email: 'ander@example.com', telefoon: '0611111111' },
    fietsen: [{ fiets_id: eigen.id, klacht: 'Licht stuk' }, { fiets_id: vreemd.id, merk: 'Batavus', klacht: 'Band lek' }] }) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const [a] = await db.q('SELECT * FROM aanvragen WHERE token=$1', [r.data.token]);
  assert.equal(a.klant_id, sanne.id);
  assert.equal(a.email, 'sanne@example.com');
  const fietsen = await db.q('SELECT fiets_id FROM aanvraag_fietsen WHERE aanvraag_id=$1 ORDER BY volgorde', [a.id]);
  assert.deepEqual(fietsen.map(f => f.fiets_id), [eigen.id, null]);

  // Bij een eigen fiets telt het merk van die fiets; bij de fiets van een ander niet (dan moet het merk erbij).
  const zonderMerk = await roep('/api/aanvraag/indienen', { cookie, kop: { 'X-Forwarded-For': '10.0.0.5' }, body: formulier({ concept: undefined, fietsen: [{ fiets_id: eigen.id, klacht: 'Rem piept' }, { fiets_id: vreemd.id, klacht: 'Band lek' }] }) });
  assert.equal(zonderMerk.status, 400);
  assert.equal(zonderMerk.data.veld, 'merk');
  assert.equal(zonderMerk.data.fiets, 1);
});

test('formulier: aanbod komt uit de instelling aanvraag_soorten en wordt bij indienen afgedwongen', { skip: !heeftDb }, async () => {
  const indien = body => roep('/api/aanvraag/indienen', { body, kop: { 'X-Forwarded-For': '10.0.0.6' } });   // eigen adres: de rem telt per adres
  let r = await roep('/api/aanvraag/formulier');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.soorten, ['op_locatie', 'werkplaats'], 'standaard alleen op locatie en werkplaats');
  assert.ok('werkplaats' in r.data && 'adres' in r.data.werkplaats);
  // Het prijskaartje op de keuzekaarten: de laagste voorrijkosten (regio Oost: 24,95), ophalen daarbovenop, werkplaats niets.
  assert.deepEqual(r.data.vanaf, { op_locatie: 2495, ophalen_brengen: 2495 + 1500, werkplaats: 0 });

  r = await indien(formulier({ soort: 'ophalen_brengen' }));
  assert.equal(r.status, 400);
  assert.equal(r.data.veld, 'soort');
  r = await indien(formulier({ soort: 'ophalen_brengen', taal: 'en' }));
  assert.doesNotMatch(r.data.fout, /\b(je|niet)\b/, 'de melding is in het Engels');

  // Staat ophalen en brengen in de instelling, dan mag het weer (onbekende waarden worden genegeerd).
  await db.q(`UPDATE organisaties SET instellingen = instellingen || '{"aanvraag_soorten":["ophalen_brengen","onzin","werkplaats"]}' WHERE id=1`);
  try {
    assert.deepEqual((await roep('/api/aanvraag/formulier')).data.soorten, ['ophalen_brengen', 'werkplaats']);
    r = await indien(formulier({ soort: 'ophalen_brengen' }));
    assert.equal(r.status, 201, JSON.stringify(r.data));
    r = await indien(formulier());
    assert.equal(r.status, 400, 'op locatie staat nu uit');
  } finally {
    await db.q(`UPDATE organisaties SET instellingen = instellingen - 'aanvraag_soorten' WHERE id=1`);
  }
});

test('formulier: merk is verplicht, met "Weet ik niet" als uitweg; geen links in merk of model', { skip: !heeftDb }, async () => {
  const indien = body => roep('/api/aanvraag/indienen', { body, kop: { 'X-Forwarded-For': '10.0.0.7' } });
  let r = await indien(formulier({ fietsen: [{ merk: 'Gazelle', klacht: 'Lek' }, { type: 'stadsfiets', klacht: 'Remmen' }] }));
  assert.equal(r.status, 400);
  assert.equal(r.data.veld, 'merk');
  assert.equal(r.data.fiets, 1);
  r = await indien(formulier({ fietsen: [{ merk: '   ', klacht: 'Lek' }] }));
  assert.equal(r.data.veld, 'merk', 'alleen spaties telt niet');

  r = await indien(formulier({ fietsen: [{ merk_onbekend: true, type: 'stadsfiets', klacht: 'Lek' }] }));
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const [f] = await db.q('SELECT af.merk FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id WHERE a.token=$1', [r.data.token]);
  assert.equal(f.merk, null, '"Weet ik niet" komt niet als tekst in de gegevens');

  r = await indien(formulier({ fietsen: [{ merk: 'https://spam.example', klacht: 'Lek' }] }));
  assert.equal(r.status, 400);
  assert.equal(r.data.veld, 'merk');
  r = await indien(formulier({ fietsen: [{ merk: 'Gazelle', model: 'kijk op www.spam.example/x', klacht: 'Lek' }] }));
  assert.equal(r.status, 400);
  r = await indien(formulier({ fietsen: [{ merk: 'Bakfiets.nl', klacht: 'Lek' }] }));
  assert.equal(r.status, 201, 'een merknaam met een punt erin mag');
});

test('statuspagina: zonder persoonsgegevens, met opmerking, foto en annuleren', { skip: !heeftDb }, async () => {
  assert.equal((await roep('/api/aanvraag/status/' + '0'.repeat(32))).status, 404);
  assert.equal((await roep('/api/aanvraag/status/niet-geldig')).status, 404);
  let r = await roep(`/api/aanvraag/status/${token}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.nummer, nummer);
  assert.equal(r.data.klant_status.code, 'aangemeld');
  assert.equal(r.data.voornaam, 'Jasper');
  const tekst = JSON.stringify(r.data);
  for (const geheim of ['12345678', 'jasper@example.com', 'Javaplein', '"token"', '"instructies"']) assert.ok(!tekst.includes(geheim), `geen ${geheim}`);
  assert.equal(r.data.email, 'j•••@example.com');
  assert.deepEqual(r.data.mag, { annuleren: true, opmerking: true, upload: true });
  assert.equal(r.data.bijlagen.length, 1);
  assert.equal(r.data.bijlagen[0].aanvraag_fiets_id, r.data.fietsen[0].id);

  // Een bestand van deze aanvraag wel, een bestand van een andere aanvraag niet.
  assert.equal((await roep(`/api/aanvraag/status/${token}/bijlage/${r.data.bijlagen[0].id}`)).status, 200);
  const vreemd = await roep(`/api/aanvraag/upload?concept=nogeenanderconcept99`, { ruw: PNG, kop: { 'Content-Type': 'image/png' } });
  assert.equal((await roep(`/api/aanvraag/status/${token}/bijlage/${vreemd.data.id}`)).status, 404);

  r = await roep(`/api/aanvraag/status/${token}/opmerking`, { body: { opmerking: 'Bel aan bij de achterdeur' } });
  assert.equal(r.data.klant_opmerking, 'Bel aan bij de achterdeur');
  r = await roep(`/api/aanvraag/status/${token}/upload`, { ruw: PNG, kop: { 'Content-Type': 'image/png' } });
  assert.equal(r.status, 201);
  r = await roep(`/api/aanvraag/status/${token}?taal=en`);
  assert.equal(r.data.bijlagen.length, 2);
  assert.equal(r.data.klant_status.tekst, 'Received');

  r = await roep(`/api/aanvraag/status/${token}/annuleren`, { body: {} });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'geannuleerd');
  assert.deepEqual(r.data.mag, { annuleren: false, opmerking: false, upload: false });
  assert.equal((await roep(`/api/aanvraag/status/${token}/annuleren`, { body: {} })).status, 409);
  assert.equal((await roep(`/api/aanvraag/status/${token}/upload`, { ruw: PNG, kop: { 'Content-Type': 'image/png' } })).status, 409);
  assert.equal((await roep(`/api/aanvraag/status/${token}/opmerking`, { body: { opmerking: 'toch' } })).status, 409);
});

test('statuspagina: annuleren kan niet meer als de fiets al in de werkplaats staat', { skip: !heeftDb }, async () => {
  const aanvragen = await import('../src/aanvragen.js');
  const a = await aanvragen.maakAanvraag({ soort: 'werkplaats', klant: { naam: 'Wim', email: 'wim@example.com', telefoon: '0612121212' }, fietsen: [{ type: 'stadsfiets', klacht: 'Rem' }] }, { bron: 'klant' });
  await aanvragen.zetStatus(a.id, 'goedgekeurd', { door: 'test' });
  let r = await roep(`/api/aanvraag/status/${a.token}`);
  assert.equal(r.data.mag.annuleren, true, 'goedgekeurd, fiets nog niet binnen');
  const [af] = await db.q('SELECT id FROM aanvraag_fietsen WHERE aanvraag_id=$1', [a.id]);
  await aanvragen.zetFase(af.id, 'ingenomen', { door: 'test' });
  r = await roep(`/api/aanvraag/status/${a.token}`);
  assert.equal(r.data.mag.annuleren, false, 'de fiets staat in de werkplaats');
  assert.equal(r.data.fietsen[0].fase, 'ingenomen');
  assert.equal((await roep(`/api/aanvraag/status/${a.token}/annuleren`, { body: {} })).status, 409);
});

test('alle routes van /api/aanvraag zijn bewust openbaar, met een reden', { skip: !heeftDb }, async () => {
  const lagen = route.aanvraag.stack.filter(l => l.route);
  assert.ok(lagen.length >= 12);
  for (const l of lagen) assert.ok(l.route.stack.some(s => s.handle[Symbol.for('imjf.openbaar')]), `${Object.keys(l.route.methods)} ${l.route.path} zonder openbaar()`);
  void auth;
});
