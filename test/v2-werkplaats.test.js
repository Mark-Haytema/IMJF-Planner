// Portaal v2, het werkplaatsbord (/api/werkplaats): toegang, het bord, alle fase-overgangen (ook de verboden), innemen met
// foto, memo's, ophalen en brengen (de bus) en zoeken op sticker-code. Draait tegen een echte PostgreSQL-database.
// Let op: de test maakt de opgegeven database leeg.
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
for (const k of ['SMTP_URL', 'PORTAL_WEBHOOK_URL', 'WHATSAPP_WEBHOOK_URL', 'WATI_API_URL', 'WATI_TOKEN', 'OSRM_URL']) delete process.env[k];
for (const d of ['WILMAR', 'MONEYBIRD', 'PAYNL', 'PLUGANDPAY', 'AIRCALL', 'GA4']) delete process.env[`INTEGRATIE_${d}`];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-wp-uploads-'));
process.env.UPLOAD_MAP = UPLOADS;

let server, basis, db, tijd, aanvragen, accounts, auth;
const cookies = {};
async function roep(pad, { method, body, als, ruw, kop = {} } = {}) {
  const headers = { ...kop };
  if (body && !ruw) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  const res = await fetch(basis + pad, { method: method || (body || ruw ? 'POST' : 'GET'), headers, body: ruw ?? (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), cookie: res.headers.get('set-cookie')?.split(';')[0], kop: res.headers };
}
const post = (pad, body, als = 'wim') => roep(pad, { als, method: 'POST', body: body || {} });
const haal = (pad, als = 'wim') => roep(pad, { als });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n% nep\n');
const ADRES = { straat: 'Bijlmerdreef', huisnummer: '100', postcode: '1102 CT', plaats: 'Amsterdam', lat: 52.3186, lon: 4.9545 };
const KANTOOR = { door: 'Test', rol: 'kantoor' };

async function nieuweAanvraag(soort, over = {}) {
  const a = await aanvragen.maakAanvraag({
    soort, klant: { naam: 'Joris de Graaf', email: `joris${Math.random().toString(36).slice(2, 7)}@example.com`, telefoon: '06-11122233' },
    adres: soort === 'werkplaats' ? {} : ADRES, fietsen: [{ merk: 'Gazelle', model: 'Paris', type: 'stadsfiets', klacht: 'Trapper afgebroken' }], ...over,
  }, { bron: 'kantoor', rol: 'kantoor', door: 'Test' });
  await aanvragen.zetStatus(a.id, 'goedgekeurd', KANTOOR);
  return aanvragen.aanvraagDetails(a.id);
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
  [aanvragen, accounts, auth] = await Promise.all(['aanvragen', 'accounts', 'auth'].map(m => import(`../src/${m}.js`)));
  // Kantoorgebruikers: de werkplaats en een planner.
  for (const [naam, email, rol] of [['Wim Werkplaats', 'wim@example.com', 'werkplaats'], ['Karin Kantoor', 'karin@example.com', 'planner']]) {
    await db.q('INSERT INTO gebruikers (organisatie_id, naam, email, wachtwoord_hash, rol) VALUES (1,$1,$2,$3,$4)', [naam, email, auth.hashWachtwoord('een-lang-wachtwoord'), rol]);
  }
  cookies.wim = (await roep('/api/beheer/login', { body: { email: 'wim@example.com', wachtwoord: 'een-lang-wachtwoord' } })).cookie;
  cookies.karin = (await roep('/api/beheer/login', { body: { email: 'karin@example.com', wachtwoord: 'een-lang-wachtwoord' } })).cookie;
  for (const [code, soort] of [['ophalen', 'ophalen'], ['afleveren', 'afleveren']]) await roep('/api/beheer/werksoorten', { als: 'karin', body: { code, naam: code, soort, duur_min: 15 } });
  // Een klant en een partner met een eigen inlog: die komen hier niet in.
  const k = await (await import('../src/klanten.js')).vindOfMaakKlant({ email: 'sanne@example.com', naam: 'Sanne' });
  await accounts.zetWachtwoord('klant', k.id, 'een-lang-wachtwoord');
  await db.q('UPDATE klanten SET email_bevestigd_op=now() WHERE id=$1', [k.id]);
  cookies.klant = (await roep('/api/account/inloggen', { body: { email: 'sanne@example.com', wachtwoord: 'een-lang-wachtwoord' } })).cookie;
  const [p] = await db.q(`INSERT INTO partners (naam, status) VALUES ('De Ketting', 'actief') RETURNING id`);
  const [pg] = await db.q(`INSERT INTO partner_gebruikers (partner_id, naam, email) VALUES ($1, 'Petra', 'petra@example.com') RETURNING id`, [p.id]);
  await accounts.zetWachtwoord('partner', pg.id, 'een-lang-wachtwoord');
  cookies.partner = (await roep('/api/partner/inloggen', { body: { email: 'petra@example.com', wachtwoord: 'een-lang-wachtwoord' } })).cookie;
});
after(async () => {
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('werkplaats: toegang', { skip: !heeftDb }, async () => {
  assert.deepEqual(['wim', 'karin', 'klant', 'partner'].filter(k => !cookies[k]), [], 'alle vier ingelogd');
  assert.equal((await roep('/api/werkplaats/bord')).status, 401, 'niet ingelogd');
  assert.equal((await roep('/api/werkplaats/fiets/1/fase', { body: { fase: 'diagnose' } })).status, 401);
  assert.equal((await haal('/api/werkplaats/bord', 'klant')).status, 401, 'een klantcookie komt er niet in');
  assert.equal((await haal('/api/werkplaats/bord', 'partner')).status, 401, 'een partnercookie komt er niet in');
  assert.equal((await haal('/api/werkplaats/bord', 'wim')).status, 200, 'de rol werkplaats wel');
  assert.equal((await haal('/api/werkplaats/bord', 'karin')).status, 200, 'een planner ook');
  assert.equal((await haal('/api/beheer/werkorders', 'wim')).status, 403, 'de rol werkplaats komt niet in /api/beheer');
  assert.equal((await haal('/api/beheer/gebruikers', 'wim')).status, 403);
  const ik = await haal('/api/werkplaats/ik');
  assert.deepEqual(ik.data, { naam: 'Wim Werkplaats', rol: 'werkplaats' });
  // Uitloggen werkt ook voor de werkplaats (de route staat vóór eisBeheer).
  const uit = await roep('/api/beheer/uitloggen', { body: {}, als: 'wim' });
  assert.equal(uit.status, 200);
  assert.match(uit.cookie, /^beheer=$/);
});

test('werkplaats: het bord toont alleen fietsen voor de werkplaats, zonder prijzen', { skip: !heeftDb }, async () => {
  const w = await nieuweAanvraag('werkplaats', { fast_lane: true });
  const opLocatie = await nieuweAanvraag('op_locatie');
  const nieuw = await aanvragen.maakAanvraag({ soort: 'werkplaats', klant: { naam: 'Nog Nieuw', email: 'nieuw@example.com' }, fietsen: [{ merk: 'Sparta', klacht: 'x' }] }, { bron: 'kantoor', rol: 'kantoor', door: 'Test' });
  const r = await haal('/api/werkplaats/bord');
  assert.equal(r.status, 200);
  const ids = r.data.fietsen.map(f => f.aanvraag_id);
  assert.ok(ids.includes(w.id), 'goedgekeurde werkplaatsaanvraag staat erop');
  assert.ok(!ids.includes(opLocatie.id), 'op locatie niet');
  assert.ok(!ids.includes(nieuw.id), 'nog niet goedgekeurd niet');
  const f = r.data.fietsen.find(x => x.aanvraag_id === w.id);
  assert.equal(f.fase, 'verwacht');
  assert.equal(f.fast_lane, true);
  assert.equal(f.naam, 'Joris de Graaf');
  assert.ok(!JSON.stringify(r.data).includes('_cent'), 'geen bedragen op het bord');
  assert.ok(r.data.vandaag.binnen.some(v => v.id === f.id), 'verwacht staat onder Vandaag');
  // Een fiets op locatie of van een aanvraag die niet goedgekeurd is: 404.
  assert.equal((await haal(`/api/werkplaats/fiets/${opLocatie.fietsen[0].id}`)).status, 404);
  assert.equal((await haal(`/api/werkplaats/fiets/${nieuw.fietsen[0].id}`)).status, 404);
  assert.equal((await haal('/api/werkplaats/fiets/abc')).status, 404);
  const d = await haal(`/api/werkplaats/fiets/${f.id}`);
  assert.equal(d.status, 200);
  assert.ok(!JSON.stringify(d.data).includes('_cent') && !('kortingscode' in d.data), 'geen prijzen in het detail');
  assert.equal(d.data.klant.telefoon, '06-11122233', 'telefoon in het detail');
});

test('werkplaats: innemen met foto en notitie, sticker-code en zoeken', { skip: !heeftDb }, async () => {
  const a = await nieuweAanvraag('werkplaats');
  const id = a.fietsen[0].id;
  // Foto: alleen beelden, via de werkplaats.
  const foto = await roep(`/api/werkplaats/fiets/${id}/foto`, { als: 'wim', ruw: PNG, kop: { 'Content-Type': 'image/png', 'X-Bestandsnaam': 'binnen.png' } });
  assert.equal(foto.status, 201);
  assert.equal((await roep(`/api/werkplaats/fiets/${id}/foto`, { als: 'wim', ruw: PDF, kop: { 'Content-Type': 'application/pdf' } })).status, 415, 'geen pdf');
  const [b] = await db.q('SELECT rol, aanvraag_fiets_id, door FROM bijlagen WHERE id=$1', [foto.data.id]);
  assert.deepEqual(b, { rol: 'werkplaats', aanvraag_fiets_id: id, door: 'Wim Werkplaats' });
  const beeld = await haal(foto.data.url);
  assert.equal(beeld.status, 200);
  assert.equal(beeld.kop.get('content-type'), 'image/png');
  assert.equal(beeld.kop.get('x-content-type-options'), 'nosniff');
  assert.equal((await haal(foto.data.url, 'klant')).status, 401);
  // Innemen.
  const r = await post(`/api/werkplaats/fiets/${id}/innemen`, { notitie: 'Kras op het spatbord' });
  assert.equal(r.status, 200);
  assert.match(r.data.sticker, /^[A-Za-z0-9_-]{8,}$/);
  assert.equal((await post(`/api/werkplaats/fiets/${id}/innemen`, {})).status, 409, 'twee keer innemen kan niet');
  const d = (await haal(`/api/werkplaats/fiets/${id}`)).data;
  assert.equal(d.fiets.fase, 'ingenomen');
  assert.equal(d.fiets.qr_token, r.data.sticker);
  assert.ok(d.memos.some(m => /Kras op het spatbord/.test(m.tekst)), 'schade als memo');
  assert.ok(d.fotos.some(x => x.rol === 'werkplaats'));
  assert.ok(d.tijdlijn.some(l => l.soort === 'fase' && /ingenomen/.test(l.tekst)));
  // Zoeken op sticker-code en op nummer (ook zonder "A-").
  assert.deepEqual((await haal(`/api/werkplaats/zoek?q=${r.data.sticker}`)).data.fietsen.map(x => x.id), [id]);
  assert.deepEqual((await haal(`/api/werkplaats/zoek?q=${a.nummer.replace('A-', '')}`)).data.fietsen.map(x => x.id), [id]);
  assert.deepEqual((await haal('/api/werkplaats/zoek?q=bestaatniet')).data.fietsen, []);
});

test('werkplaats: alle fase-overgangen, ook de verboden', { skip: !heeftDb }, async () => {
  const a = await nieuweAanvraag('werkplaats');
  const id = a.fietsen[0].id;
  const fase = (f, extra = {}) => post(`/api/werkplaats/fiets/${id}/fase`, { fase: f, ...extra });
  assert.equal((await fase('onzin')).status, 400);
  assert.equal((await fase('diagnose')).status, 409, 'verwacht -> diagnose mag niet');
  assert.equal((await fase('ingenomen')).status, 200);
  assert.equal((await fase('klaar')).status, 409, 'ingenomen -> klaar mag niet');
  assert.equal((await fase('verwacht')).status, 409, 'terug naar verwacht mag niet');
  assert.equal((await fase('diagnose')).status, 200);
  // Wacht op onderdelen eist een notitie.
  assert.equal((await fase('wacht_op_onderdelen')).status, 400);
  assert.equal((await fase('wacht_op_onderdelen', { notitie: 'ab' })).status, 400);
  assert.equal((await fase('wacht_op_onderdelen', { notitie: 'Ketting', datum: 'morgen' })).status, 400);
  assert.equal((await fase('wacht_op_onderdelen', { notitie: 'Ketting KMC X9', datum: '2026-11-18' })).status, 200);
  let bord = (await haal('/api/werkplaats/bord')).data.fietsen.find(f => f.id === id);
  assert.equal(bord.fase, 'wacht_op_onderdelen');
  assert.match(bord.onderdelen, /Ketting KMC X9.*woensdag 18 november/);
  assert.equal((await fase('klaar')).status, 409, 'wacht op onderdelen -> klaar mag niet');
  assert.equal((await fase('in_reparatie')).status, 200);
  assert.equal((await fase('wacht_op_onderdelen', { notitie: 'Toch nog een kabel' })).status, 200, 'in reparatie -> wacht op onderdelen');
  assert.equal((await fase('in_reparatie')).status, 200);
  // Klaar: de kern mailt de klant dat de fiets klaarstaat (src/aanvraagberichten.js). In de test is er geen mailserver,
  // dus er gaat niets uit, en het scherm zegt dat eerlijk: vooraf en achteraf.
  const vooraf = (await haal(`/api/werkplaats/fiets/${id}`)).data.bij_klaar;
  assert.equal(vooraf.klant_bericht, false);
  assert.match(vooraf.tekst, /geen mailserver|geen e-mailadres|niet klaar/);
  const klaar = await fase('klaar');
  assert.equal(klaar.status, 200);
  assert.equal(klaar.data.bericht.klant_bericht, false);
  assert.match(klaar.data.bericht.tekst, /kreeg geen e-mail|niet klaar/);
  // Terugzetten: klaar -> in reparatie, en weer klaar.
  assert.equal((await fase('in_reparatie')).status, 200);
  assert.equal((await fase('klaar')).status, 200);
  assert.equal((await fase('opgehaald')).status, 200);
  assert.equal((await aanvragen.haalAanvraag(a.id)).status, 'afgerond', 'alle fietsen opgehaald: afgerond');
  assert.equal((await fase('klaar')).status, 409, 'na afronden kan er niets meer');
  // Opgehaald blijft kort op het bord, en met terugkijken langer.
  bord = (await haal('/api/werkplaats/bord')).data.fietsen.find(f => f.id === id);
  assert.equal(bord?.fase, 'opgehaald');
  tijd.zetKlok('2026-11-16T13:00');
  assert.equal((await haal('/api/werkplaats/bord')).data.fietsen.find(f => f.id === id), undefined, 'na twee uur weg');
  assert.ok((await haal('/api/werkplaats/bord?terug=1')).data.fietsen.find(f => f.id === id), 'terugkijken');
  tijd.zetKlok('2026-11-16T10:00');
  // Het logboek: wie het deed, met de rol werkplaats.
  const log = await db.q(`SELECT door, rol FROM aanvraag_logboek WHERE aanvraag_id=$1 AND soort='fase'`, [a.id]);
  assert.ok(log.length >= 8 && log.every(l => l.rol === 'werkplaats' && l.door === 'Wim Werkplaats'));
});

test('werkplaats: memo voor kantoor', { skip: !heeftDb }, async () => {
  const a = await nieuweAanvraag('werkplaats');
  const id = a.fietsen[0].id;
  assert.equal((await post(`/api/werkplaats/fiets/${id}/memo`, { tekst: '   ' })).status, 400);
  const m = await post(`/api/werkplaats/fiets/${id}/memo`, { tekst: 'Klant belde: graag ook de bel vervangen' });
  assert.equal(m.status, 201);
  assert.equal(m.data.door, 'Wim Werkplaats');
  const memos = await aanvragen.memosVan(a.id);
  assert.equal(memos.at(-1).tekst, 'Klant belde: graag ook de bel vervangen');
  await aanvragen.voegMemoToe(a.id, 'Van kantoor: klant is al gebeld', { door: 'Karin' });
  const d = (await haal(`/api/werkplaats/fiets/${id}`)).data;
  assert.equal(d.memos.length, 2);
  // Memo's zijn intern: de klant ziet ze niet.
  assert.equal((await aanvragen.aanvraagDetails(a.id, { voor: 'klant' })).memos, undefined);
});

test('werkplaats: ophalen en brengen gaat terug met de bus', { skip: !heeftDb }, async () => {
  const a = await nieuweAanvraag('ophalen_brengen');
  const id = a.fietsen[0].id;
  for (const f of ['ingenomen', 'diagnose', 'in_reparatie']) assert.equal((await post(`/api/werkplaats/fiets/${id}/fase`, { fase: f })).status, 200, f);
  assert.equal((await post(`/api/werkplaats/fiets/${id}/bus`)).status, 409, 'eerst klaar');
  const vooraf = (await haal(`/api/werkplaats/fiets/${id}`)).data.bij_klaar;
  assert.match(vooraf.tekst, /terug te brengen/);
  const klaar = await post(`/api/werkplaats/fiets/${id}/fase`, { fase: 'klaar' });
  assert.equal(klaar.status, 200);
  assert.match(klaar.data.bericht.tekst, /-T om terug te brengen staat in de planner/);
  assert.equal(klaar.data.bericht.klant_bericht, false, 'zonder mailserver geen mail, en dat staat er');
  assert.equal((await post(`/api/werkplaats/fiets/${id}/fase`, { fase: 'opgehaald' })).status, 409, 'opgehaald gaat via de monteur');
  const bus = await post(`/api/werkplaats/fiets/${id}/bus`);
  assert.equal(bus.status, 200);
  const f = (await haal('/api/werkplaats/bord')).data.fietsen.find(x => x.id === id);
  assert.ok(f.bus.meegegeven, 'meegegeven aan de bus');
  assert.equal(f.bus.terug.ref, `${a.nummer}-T`);
  // Een werkplaatsfiets gaat niet met de bus.
  const w = await nieuweAanvraag('werkplaats');
  assert.equal((await post(`/api/werkplaats/fiets/${w.fietsen[0].id}/bus`)).status, 409);
});
