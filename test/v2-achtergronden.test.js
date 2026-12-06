// Instellingen > Achtergronden: per scherm een achtergrond kiezen, eigen foto's en video's toevoegen, en wat de schermen
// daarvan te zien krijgen via /api/merk. Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven
// database leeg. Geen internet nodig.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim-voor-de-sessies';
process.env.BASE_URL = 'https://planner.example';
delete process.env.PORTAAL_BRON;
delete process.env.SMTP_URL;
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-achtergronden-'));
process.env.UPLOAD_MAP = UPLOADS;

let server, basis, db;
const cookies = {};

// Kleine bestanden die alleen aan hun eerste bytes te herkennen zijn (meer kijkt de server ook niet na).
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 3)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251))]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(100, 1)]);
const HTML = Buffer.from('<html><script>alert(1)</script></html>'.padEnd(64, ' '));

async function roep(pad, { method, body, als, bestand, soort, range } = {}) {
  const headers = {};
  if (bestand) headers['Content-Type'] = soort || 'application/octet-stream';
  else if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  if (range) headers.Range = range;
  const res = await fetch(basis + pad, { method: method || (body || bestand ? 'POST' : 'GET'), headers, body: bestand || (body ? JSON.stringify(body) : undefined) });
  const ruw = Buffer.from(await res.arrayBuffer());
  let data = null;
  try { data = JSON.parse(ruw.toString('utf8')); } catch { /* geen JSON */ }
  return { status: res.status, data, ruw, koppen: res.headers, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const merk = async () => (await roep('/api/merk')).data;
const kies = (scherm, achtergrond, als = 'baas') => roep('/api/beheer/achtergronden/keuze', { method: 'PUT', body: { scherm, achtergrond }, als });

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  await db.db().query(`DROP TABLE IF EXISTS dynamiek_rondes, achtergronden, koppelingen, koppeling_wijzigingen, integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
  cookies.baas = (await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).cookie;
  const g = await roep('/api/beheer/gebruikers', { body: { naam: 'Karin Kantoor', email: 'karin@example.com', wachtwoord: 'karin-wachtwoord-1', rol: 'planner' }, als: 'baas' });
  assert.equal(g.status, 201, JSON.stringify(g.data));
  cookies.karin = (await roep('/api/beheer/login', { body: { email: 'karin@example.com', wachtwoord: 'karin-wachtwoord-1' } })).cookie;
});
after(async () => {
  if (!heeftDb) return;
  await db.q('DROP TABLE IF EXISTS achtergronden').catch(() => {});
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('zonder instelling krijgt elk scherm de meegeleverde achtergrond', { skip: !heeftDb }, async () => {
  const m = await merk();
  assert.deepEqual(Object.keys(m.achtergronden), ['aanvraag', 'klant', 'partner', 'kantoor', 'werkplaats', 'monteur']);
  assert.deepEqual(m.achtergronden.aanvraag, { foto: '/achtergrond/monteur.jpg', video: '/achtergrond/monteur.mp4', plek: 52, waas: 1 });
  assert.equal(m.achtergronden.partner.foto, '/achtergrond/fietsenrij.jpg');
  assert.equal(m.achtergronden.monteur.video, '/achtergrond/standaard.mp4');
  // De meegeleverde bestanden bestaan ook echt.
  for (const naam of ['monteur', 'fietsenrij', 'standaard']) for (const ext of ['jpg', 'mp4']) assert.equal((await roep(`/achtergrond/${naam}.${ext}`)).status, 200, `${naam}.${ext}`);
});

test('kantoor ziet de schermen, de achtergronden en de grenzen; zonder inloggen niet', { skip: !heeftDb }, async () => {
  assert.equal((await roep('/api/beheer/achtergronden')).status, 401);
  const r = await roep('/api/beheer/achtergronden', { als: 'karin' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.schermen.map(s => s.code), ['aanvraag', 'klant', 'partner', 'kantoor', 'werkplaats', 'monteur']);
  assert.equal(r.data.schermen.find(s => s.code === 'partner').achtergrond, 'fietsenrij');
  assert.deepEqual(r.data.achtergronden.map(a => a.code), ['monteur', 'fietsenrij', 'standaard']);
  assert.ok(r.data.achtergronden.every(a => a.eigen === false && a.naam));
  assert.deepEqual(r.data.grenzen, { foto_mb: 3, video_mb: 6, max_eigen: 12 });
});

test('alleen een beheerder kiest; een onbekend scherm of een onbekende achtergrond wordt geweigerd', { skip: !heeftDb }, async () => {
  assert.equal((await kies('klant', 'standaard', 'karin')).status, 403);
  assert.equal((await kies('status', 'monteur')).status, 400);
  assert.equal((await kies('__proto__', 'monteur')).status, 400);
  assert.equal((await kies('klant', 'bestaat-niet')).status, 400);
  assert.equal((await kies('klant', 'eigen:999')).status, 400);
  assert.equal((await kies('klant', 'constructor')).status, 400);
  assert.equal((await merk()).achtergronden.klant.foto, '/achtergrond/monteur.jpg', 'niets gewijzigd');

  const r = await kies('klant', 'standaard');
  assert.equal(r.status, 200);
  assert.equal(r.data.schermen.find(s => s.code === 'klant').achtergrond, 'standaard');
  assert.equal((await merk()).achtergronden.klant.foto, '/achtergrond/standaard.jpg');
  assert.equal((await merk()).achtergronden.aanvraag.foto, '/achtergrond/monteur.jpg', 'de andere schermen blijven zoals ze waren');
});

test('geen achtergrond: het scherm krijgt null', { skip: !heeftDb }, async () => {
  assert.equal((await kies('monteur', '')).status, 200);
  const m = await merk();
  assert.equal(m.achtergronden.monteur, null);
  assert.ok(m.achtergronden.kantoor, 'kantoor heeft de zijne nog');
});

test('de gewone instellingen opslaan laat de keuze staan', { skip: !heeftDb }, async () => {
  const r = await roep('/api/beheer/instellingen', { method: 'PUT', body: { instellingen: { merkkleur: '#112233', achtergronden: { klant: 'monteur' } } }, als: 'baas' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const m = await merk();
  assert.equal(m.kleur, '#112233');
  assert.equal(m.achtergronden.klant.foto, '/achtergrond/standaard.jpg');
  assert.equal(m.achtergronden.monteur, null);
});

let eigen;
test('een eigen achtergrond toevoegen: alleen een beheerder, alleen een foto, met een naam', { skip: !heeftDb }, async () => {
  const pad = '/api/beheer/achtergronden?naam=' + encodeURIComponent('Bus voor de deur');
  assert.equal((await roep(pad, { bestand: JPG, soort: 'image/jpeg' })).status, 401);
  assert.equal((await roep(pad, { bestand: JPG, soort: 'image/jpeg', als: 'karin' })).status, 403);
  assert.equal((await roep('/api/beheer/achtergronden', { bestand: JPG, soort: 'image/jpeg', als: 'baas' })).status, 400, 'zonder naam');
  assert.equal((await roep('/api/beheer/achtergronden?naam=' + 'x'.repeat(61), { bestand: JPG, soort: 'image/jpeg', als: 'baas' })).status, 400, 'te lange naam');
  // Het soort bestand telt, niet wat de browser erbij zegt.
  for (const [naam, b] of [['pdf', PDF], ['html', HTML], ['mp4', MP4]]) {
    const r = await roep(pad, { bestand: b, soort: 'image/jpeg', als: 'baas' });
    assert.equal(r.status, 415, naam);
  }
  assert.equal((await roep(pad, { bestand: Buffer.concat([JPG, Buffer.alloc(3 * 1024 * 1024)]), soort: 'image/jpeg', als: 'baas' })).status, 413);
  assert.equal((await roep('/api/beheer/achtergronden', { als: 'baas' })).data.achtergronden.length, 3, 'er is nog niets bijgekomen');

  const r = await roep(pad, { bestand: JPG, soort: 'text/html', als: 'baas' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  eigen = r.data.nieuw;
  assert.equal(eigen.naam, 'Bus voor de deur');
  assert.equal(eigen.code, `eigen:${eigen.id}`);
  assert.equal(eigen.video, null);
  assert.deepEqual([eigen.plek, eigen.waas], [50, 1]);
  assert.equal(r.data.achtergronden.length, 4);
  assert.ok(!JSON.stringify(r.data).includes('sleutel'), 'de sleutel van de opslag gaat niet naar de browser');
});

test('het bestand is voor iedereen op te halen, als wat het is', { skip: !heeftDb }, async () => {
  const r = await roep(eigen.foto);
  assert.equal(r.status, 200);
  assert.equal(r.koppen.get('content-type'), 'image/jpeg');
  assert.equal(r.koppen.get('x-content-type-options'), 'nosniff');
  assert.match(r.koppen.get('content-security-policy'), /sandbox/);
  assert.match(r.koppen.get('cache-control'), /public/);
  assert.ok(r.ruw.equals(JPG));
  assert.equal((await roep(`/api/achtergrond/${eigen.id}/video`)).status, 404, 'nog geen video');
  assert.equal((await roep('/api/achtergrond/999/foto')).status, 404);
  assert.equal((await roep(`/api/achtergrond/${eigen.id}/sleutel`)).status, 404);
  assert.equal((await roep('/api/achtergrond/abc/foto')).status, 404);
});

test('een video als lus: alleen mp4, ook in stukken op te halen', { skip: !heeftDb }, async () => {
  const pad = `/api/beheer/achtergronden/${eigen.id}/video`;
  assert.equal((await roep(pad, { method: 'PUT', bestand: MP4, soort: 'video/mp4', als: 'karin' })).status, 403);
  assert.equal((await roep(pad, { method: 'PUT', bestand: JPG, soort: 'video/mp4', als: 'baas' })).status, 415);
  assert.equal((await roep('/api/beheer/achtergronden/999/video', { method: 'PUT', bestand: MP4, soort: 'video/mp4', als: 'baas' })).status, 404);
  const r = await roep(pad, { method: 'PUT', bestand: MP4, soort: 'video/mp4', als: 'baas' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const a = r.data.achtergronden.find(x => x.id === eigen.id);
  assert.match(a.video, new RegExp(`^/api/achtergrond/${eigen.id}/video\\?v=\\d+$`));
  assert.notEqual(a.foto, eigen.foto, 'een nieuw adres, zodat de browser niet het oude bewaart');
  eigen = a;

  const heel = await roep(a.video);
  assert.equal(heel.status, 200);
  assert.equal(heel.koppen.get('content-type'), 'video/mp4');
  assert.equal(heel.koppen.get('accept-ranges'), 'bytes');
  assert.ok(heel.ruw.equals(MP4));
  const stuk = await roep(a.video, { range: 'bytes=10-109' });
  assert.equal(stuk.status, 206);
  assert.equal(stuk.koppen.get('content-range'), `bytes 10-109/${MP4.length}`);
  assert.ok(stuk.ruw.equals(MP4.subarray(10, 110)));
  const staart = await roep(a.video, { range: 'bytes=-50' });
  assert.equal(staart.status, 206);
  assert.ok(staart.ruw.equals(MP4.subarray(MP4.length - 50)));
  const open = await roep(a.video, { range: `bytes=${MP4.length - 5}-` });
  assert.equal(open.ruw.length, 5);
  assert.equal((await roep(a.video, { range: `bytes=${MP4.length}-` })).status, 416);
});

test('een eigen achtergrond achter een scherm zetten, hernoemen en bijstellen', { skip: !heeftDb }, async () => {
  assert.equal((await kies('aanvraag', eigen.code)).status, 200);
  assert.equal((await kies('partner', eigen.code)).status, 200);
  let m = await merk();
  assert.deepEqual(m.achtergronden.aanvraag, { foto: eigen.foto, video: eigen.video, plek: 50, waas: 1 });

  const pad = `/api/beheer/achtergronden/${eigen.id}`;
  assert.equal((await roep(pad, { method: 'PUT', body: { naam: 'Anders' }, als: 'karin' })).status, 403);
  for (const fout of [{ plek: 101 }, { plek: -1 }, { plek: 'links' }, { waas: 0 }, { waas: 4 }, { naam: '   ' }]) {
    assert.equal((await roep(pad, { method: 'PUT', body: fout, als: 'baas' })).status, 400, JSON.stringify(fout));
  }
  const r = await roep(pad, { method: 'PUT', body: { naam: '  De bus  ', plek: 25, waas: 3 }, als: 'baas' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const a = r.data.achtergronden.find(x => x.id === eigen.id);
  assert.deepEqual([a.naam, a.plek, a.waas], ['De bus', 25, 3]);
  m = await merk();
  assert.deepEqual([m.achtergronden.partner.plek, m.achtergronden.partner.waas], [25, 3]);
});

test('de video weghalen: de foto blijft', { skip: !heeftDb }, async () => {
  const r = await roep(`/api/beheer/achtergronden/${eigen.id}/video`, { method: 'DELETE', als: 'baas' });
  assert.equal(r.status, 200);
  assert.equal(r.data.achtergronden.find(x => x.id === eigen.id).video, null);
  assert.equal((await roep(`/api/achtergrond/${eigen.id}/video`)).status, 404);
  assert.equal((await roep(`/api/achtergrond/${eigen.id}/foto`)).status, 200);
  assert.equal((await merk()).achtergronden.aanvraag.video, null);
});

test('verwijderen: de bestanden zijn weg en de schermen die hem gebruikten hebben geen achtergrond meer', { skip: !heeftDb }, async () => {
  assert.equal((await roep(`/api/beheer/achtergronden/${eigen.id}`, { method: 'DELETE', als: 'karin' })).status, 403);
  const r = await roep(`/api/beheer/achtergronden/${eigen.id}`, { method: 'DELETE', als: 'baas' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.leeggemaakt.sort(), ['aanvraag', 'partner']);
  assert.equal(r.data.achtergronden.length, 3);
  assert.equal((await roep(`/api/achtergrond/${eigen.id}/foto`)).status, 404);
  const m = await merk();
  assert.equal(m.achtergronden.aanvraag, null);
  assert.equal(m.achtergronden.partner, null);
  assert.equal(m.achtergronden.klant.foto, '/achtergrond/standaard.jpg');
  assert.equal((await roep(`/api/beheer/achtergronden/${eigen.id}`, { method: 'DELETE', als: 'baas' })).status, 404);
  // Er staat niets meer op de opslagplek.
  const over = fs.readdirSync(UPLOADS, { recursive: true }).filter(f => fs.statSync(path.join(UPLOADS, f)).isFile());
  assert.deepEqual(over, []);
});

test('er is een grens aan het aantal eigen achtergronden', { skip: !heeftDb }, async () => {
  for (let n = 1; n <= 12; n++) {
    const r = await roep(`/api/beheer/achtergronden?naam=Foto%20${n}`, { bestand: n % 2 ? PNG : JPG, soort: 'image/png', als: 'baas' });
    assert.equal(r.status, 201, `foto ${n}: ${JSON.stringify(r.data)}`);
  }
  assert.equal((await roep('/api/beheer/achtergronden?naam=Een%20te%20veel', { bestand: JPG, soort: 'image/jpeg', als: 'baas' })).status, 409);
  const lijst = (await roep('/api/beheer/achtergronden', { als: 'baas' })).data.achtergronden;
  assert.equal(lijst.length, 15);
  assert.equal((await roep(lijst[3].foto)).koppen.get('content-type'), 'image/png');
});
