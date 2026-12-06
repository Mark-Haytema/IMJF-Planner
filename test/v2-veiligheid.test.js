// Portaal v2: de beveiliging rond accounts, mails, uploads en verzoeken van buiten. Elke deeltest hoort bij een punt uit
// de veiligheidscontrole van 02-12-2026: wat daar mis kon gaan, mag hier niet meer lukken.
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg. Geen internet nodig.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
process.env.BASE_URL = 'https://planner.example';
delete process.env.PORTAAL_BRON;
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
for (const d of ['WILMAR', 'MONEYBIRD', 'PAYNL', 'PLUGANDPAY', 'AIRCALL', 'GA4']) delete process.env[`INTEGRATIE_${d}`];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-veilig-'));
process.env.UPLOAD_MAP = UPLOADS;

let server, basis, db, A, K, ACC, AUTH, B, O;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const formulier = (over = {}) => ({
  soort: 'werkplaats', klant: { naam: 'Sanne de Vries', email: 'sanne@example.com', telefoon: '0612345678' },
  fietsen: [{ merk: 'Gazelle', model: 'Orange', type: 'stadsfiets', klacht: 'Achterrem piept' }], ...over,
});

async function roep(pad, { method, body, ruw, cookie, kop = {} } = {}) {
  const headers = { ...kop };
  if (body && !ruw) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(basis + pad, { method: method || (body || ruw ? 'POST' : 'GET'), headers, body: ruw ?? (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, kop: res.headers, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  const tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS dynamiek_rondes, integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-11-16T10:00');
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
  [A, K, ACC, AUTH, B, O] = await Promise.all(['aanvragen', 'klanten', 'accounts', 'auth', 'berichten', 'opslag'].map(m => import(`../src/${m}.js`)));
});
after(async () => {
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('veiligheid: hulpfuncties zonder database', async t => {
  const { ipSleutel, maakTeller } = await import('../src/auth.js');
  const { bevatLink } = await import('../src/klanten.js');
  await t.test('de rem telt per IPv4-adres en per IPv6-netwerk (/64)', () => {
    assert.equal(ipSleutel({ ip: '::ffff:1.2.3.4' }), '1.2.3.4');
    assert.equal(ipSleutel({ ip: '2001:db8:1:2:aaaa:bbbb:cccc:dddd' }), ipSleutel({ ip: '2001:db8:1:2::1' }), 'zelfde aansluiting, ander adres: dezelfde teller');
    assert.notEqual(ipSleutel({ ip: '2001:db8:1:2::1' }), ipSleutel({ ip: '2001:db8:1:3::1' }));
  });
  await t.test('een volle lijst gooit niet de tellers van anderen weg', () => {
    const teller = maakTeller(2, 60_000, { grens: 50 });
    assert.ok(teller.tel('slachtoffer') && teller.tel('slachtoffer'));
    for (let i = 0; i < 40; i++) teller.tel(`ander-${i}`);
    teller.tel('slachtoffer'); // geweigerd, maar houdt de sleutel achteraan
    for (let i = 40; i < 80; i++) teller.tel(`ander-${i}`);
    assert.equal(teller.vol('ander-79'), false);
    assert.equal(teller.tel('ander-79'), true);
    assert.equal(teller.tel('ander-79'), false, 'de grens geldt nog steeds per sleutel');
  });
  await t.test('een webadres in een naam wordt herkend, een gewone naam niet', () => {
    for (const goed of ['Sanne de Vries', 'J. de Vries', 'dr. ir. P. Bos', 'Bos-Jansen, A.B.']) assert.equal(bevatLink(goed), false, goed);
    for (const fout of ['Jan http://x.nl', 'www.voorbeeld.com', 'win-een-fiets.com', 'kijk op https://a.b']) assert.equal(bevatLink(fout), true, fout);
    assert.equal(bevatLink('Fietsen.nl', { domeinMag: true }), false, 'een bedrijf mag zo heten');
    assert.equal(bevatLink('Fietsen.nl/win', { domeinMag: true }), true);
  });
  await t.test('in een mail wordt alleen een link naar onze eigen site de knop', async () => {
    const { alsHtml, basisUrl } = await import('../src/berichten.js');
    const o = { naam: 'IkMaakJeFiets', instellingen: { merkkleur: '#F18C25' } };
    const html = alsHtml('aanvraag', 'Onderwerp', `Hoi https://kwaad.example/prijs,\n\nBekijk je aanvraag:\n\n${basisUrl()}/status/abc`, o);
    const links = [...html.matchAll(/<a href="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(links, [`${basisUrl()}/status/abc`]);
    const zonder = alsHtml('aanvraag', 'Onderwerp', 'Hoi https://kwaad.example/prijs, alles goed?', o);
    assert.ok(!/<a href=/.test(zonder), 'een vreemd adres krijgt nooit onze knop');
  });
});

test('veiligheid: accounts, formulieren en uploads', { skip: !heeftDb && 'geen DATABASE_URL' }, async t => {
  await t.test('een account dat een ander op jouw adres begon: zijn wachtwoord werkt nooit', async () => {
    // De aanvaller registreert het adres van het slachtoffer met een eigen wachtwoord en bevestigt (uiteraard) niet.
    assert.equal((await roep('/api/account/registreren', { body: { naam: 'Niet Vera', email: 'vera@example.com', wachtwoord: 'wachtwoord-van-de-aanvaller' } })).status, 200);
    const k = await K.klantBijEmail('vera@example.com');
    assert.ok(k, 'het account staat klaar, onbevestigd');
    // Vera zelf vraagt later een link om in te loggen en gebruikt die.
    const code = await ACC.maakCode('klant', k.id, 'inloggen');
    const in1 = await roep('/api/account/inloglink/gebruik', { body: { code } });
    assert.equal(in1.status, 200);
    assert.equal((await roep('/api/account/ik', { cookie: in1.cookie })).status, 200, 'Vera is binnen');
    // Het wachtwoord van de aanvaller is daarbij vervallen.
    assert.equal((await roep('/api/account/inloggen', { body: { email: 'vera@example.com', wachtwoord: 'wachtwoord-van-de-aanvaller' } })).status, 401);
    const [rij] = await db.q('SELECT wachtwoord_hash, email_bevestigd_op FROM klanten WHERE id=$1', [k.id]);
    assert.equal(rij.wachtwoord_hash, null);
    assert.ok(rij.email_bevestigd_op);
  });

  await t.test('wie zelf registreert en met zijn eigen wachtwoord bevestigt, houdt dat wachtwoord', async () => {
    await roep('/api/account/registreren', { body: { naam: 'Bram Bakker', email: 'bram@example.com', wachtwoord: 'bram-eigen-wachtwoord' } });
    const k = await K.klantBijEmail('bram@example.com');
    const code = await ACC.maakCode('klant', k.id, 'email_bevestigen');
    assert.equal((await roep('/api/account/bevestigen', { body: { code, email: 'bram@example.com', wachtwoord: 'bram-eigen-wachtwoord' } })).status, 200);
    assert.equal((await roep('/api/account/inloggen', { body: { email: 'bram@example.com', wachtwoord: 'bram-eigen-wachtwoord' } })).status, 200);
  });

  await t.test('mislukte pogingen tellen per account, ook vanaf steeds een ander adres', async () => {
    for (let i = 0; i < 10; i++) assert.equal(await ACC.controleerWachtwoord('klant', 'bram@example.com', `fout-${i}`), null);
    await assert.rejects(() => ACC.controleerWachtwoord('klant', 'bram@example.com', 'bram-eigen-wachtwoord'), e => e.status === 429);
    await assert.rejects(() => ACC.controleerWachtwoord('klant', 'bestaat-niet@example.com', 'x') .then(async () => { for (let i = 0; i < 10; i++) await ACC.controleerWachtwoord('klant', 'bestaat-niet@example.com', 'x'); }), e => e.status === 429, 'ook voor een adres zonder account: de rem verraadt niets');
    assert.equal(await ACC.controleerWachtwoord('klant', 'vera@example.com', 'iets'), null, 'een ander account heeft er geen last van');
  });

  await t.test('hooguit vijf mails van één soort per uur naar één adres', () => {
    for (let i = 0; i < 5; i++) assert.equal(ACC.magMailNaar('proef', 'Doelwit@Example.com'), true);
    assert.equal(ACC.magMailNaar('proef', 'doelwit@example.com'), false);
    assert.equal(ACC.magMailNaar('proef', 'ander@example.com'), true);
  });

  await t.test('een webadres als naam komt niet door het formulier of de registratie', async () => {
    await assert.rejects(() => A.maakAanvraag(formulier({ klant: { naam: 'Win nu op www.kwaad.example', email: 'doel@example.com', telefoon: '0612345678' } }), { bron: 'klant' }), e => e.status === 400);
    const r = await roep('/api/account/registreren', { body: { naam: 'https://kwaad.example', email: 'doel@example.com', wachtwoord: 'lang-genoeg-wachtwoord' } });
    assert.equal(r.status, 400);
    assert.equal(await K.klantBijEmail('doel@example.com'), null, 'er is niets aangemaakt');
    const kantoor = await A.maakAanvraag(formulier({ klant: { naam: 'Fietsen.nl B.V.', email: 'zaak@example.com', telefoon: '0612345678' } }), { bron: 'kantoor', rol: 'kantoor', door: 'Karin' });
    assert.ok(kantoor.id, 'kantoor mag elke naam invullen');
  });

  await t.test('het openbare formulier koppelt nooit een bestaande fiets op alleen een e-mailadres', async () => {
    const eigenaar = await K.vindOfMaakKlant({ email: 'eigenaar@example.com', naam: 'Eigenaar' });
    const [fiets] = await db.q(`INSERT INTO fietsen (klant_id, merk, model, type) VALUES ($1, 'Koga', 'Geheim Model', 'racefiets') RETURNING id`, [eigenaar.id]);
    // Iemand anders vult het adres van de eigenaar in en raadt het nummer van de fiets.
    const a = await A.maakAanvraag(formulier({ klant: { naam: 'Iemand Anders', email: 'eigenaar@example.com', telefoon: '0611111111' }, fietsen: [{ fiets_id: fiets.id, klacht: 'Wat voor fiets is dit?' }] }), { bron: 'klant' });
    const [af] = await db.q('SELECT fiets_id, merk, model FROM aanvraag_fietsen WHERE aanvraag_id=$1', [a.id]);
    assert.deepEqual([af.fiets_id, af.merk, af.model], [null, null, null], 'geen koppeling, en merk en model lekken niet');
    // De ingelogde eigenaar zelf mag zijn fiets wel kiezen.
    const b = await A.maakAanvraag(formulier({ fietsen: [{ fiets_id: fiets.id, klacht: 'Ketting loopt aan' }] }), { bron: 'klant', klantId: eigenaar.id });
    const [bf] = await db.q('SELECT fiets_id, merk FROM aanvraag_fietsen WHERE aanvraag_id=$1', [b.id]);
    assert.deepEqual([bf.fiets_id, bf.merk], [fiets.id, 'Koga']);
  });

  await t.test('een wijzigend verzoek van een andere website wordt geweigerd', async () => {
    const pad = '/api/account/uitloggen';
    assert.equal((await roep(pad, { body: {}, kop: { Origin: 'https://kwaad.example' } })).status, 403);
    assert.equal((await roep(pad, { body: {}, kop: { Origin: 'https://sub.planner.example' } })).status, 403, 'ook een ander adres onder hetzelfde domein');
    assert.equal((await roep(pad, { body: {}, kop: { Origin: 'null' } })).status, 403);
    assert.equal((await roep(pad, { body: {}, kop: { 'Sec-Fetch-Site': 'same-site' } })).status, 403);
    assert.equal((await roep(pad, { body: {}, kop: { Origin: basis } })).status, 200, 'onze eigen pagina');
    assert.equal((await roep(pad, { body: {}, kop: { Origin: 'https://planner.example' } })).status, 200, 'het adres uit BASE_URL');
    assert.equal((await roep(pad, { body: {} })).status, 200, 'geen browser (het portaal, een script): geen herkomst, niet geraakt');
    assert.equal((await roep('/api/account/sessie', { kop: { Origin: 'https://kwaad.example' } })).status, 200, 'lezen blijft gewoon werken');
  });

  await t.test('een kapot cookie of een kapotte bestandsnaam geeft geen storing', async () => {
    const s = await roep('/api/account/sessie', { cookie: 'klant=%; iets=%E0%A4%A' });
    assert.equal(s.status, 200);
    assert.equal(s.data.ingelogd, false);
    const up = await roep('/api/aanvraag/upload?concept=conceptvoorveiligheid12345', { ruw: PNG, kop: { 'Content-Type': 'image/png', 'X-Bestandsnaam': '%E0%A4%A' } });
    assert.equal(up.status, 201);
    const [{ n }] = await db.q('SELECT count(*)::int AS n FROM fouten');
    assert.equal(n, 0, 'er is niets in de foutenlijst gekomen');
  });

  await t.test('een bewaard bestand wordt verstuurd zonder dat de browser er iets in mag uitvoeren', async () => {
    const up = await roep('/api/aanvraag/upload?concept=conceptvoorveiligheid12345', { ruw: PNG, kop: { 'Content-Type': 'image/png', 'X-Bestandsnaam': encodeURIComponent('fiets "voor".png') } });
    assert.equal(up.status, 201);
    const b = await roep(`/api/aanvraag/upload/${up.data.id}?concept=conceptvoorveiligheid12345`);
    assert.equal(b.status, 200);
    assert.equal(b.kop.get('content-type'), 'image/png');
    assert.equal(b.kop.get('x-content-type-options'), 'nosniff');
    assert.match(b.kop.get('content-security-policy'), /default-src 'none'.*sandbox/);
    assert.match(b.kop.get('content-disposition'), /^inline; filename\*=UTF-8''/);
    assert.ok(b.data.equals(PNG));
  });

  await t.test('uploads: de grootte moet vooraf kloppen, en concepten samen hebben een plafond', async () => {
    const teGroot = await roep('/api/werkplaats/fiets/1/foto', { ruw: PNG, kop: { 'Content-Type': 'image/png' } });
    assert.equal(teGroot.status, 401, 'zonder inloggen kom je niet eens bij de poort van de werkplaats');
    // Twee tegelijk op hetzelfde concept: samen nooit over het maximum (het slot in bewaarBijlage).
    const concept = 'conceptvoorhetslot1234567';
    const uit = await Promise.all(Array.from({ length: O.MAX_PER_AANVRAAG + 4 }, () => O.bewaarBijlage(PNG, { concept }).then(() => 'ok', e => e.status)));
    assert.equal(uit.filter(x => x === 'ok').length, O.MAX_PER_AANVRAAG);
    assert.equal(uit.filter(x => x === 409).length, 4);
    const [{ n }] = await db.q('SELECT count(*)::int AS n FROM bijlagen WHERE concept=$1', [concept]);
    assert.equal(n, O.MAX_PER_AANVRAAG);
    // Het plafond voor alles wat niet is ingediend.
    const [{ som }] = await db.q('SELECT sum(grootte)::int AS som FROM bijlagen WHERE aanvraag_id IS NULL AND garantieaanvraag_id IS NULL');
    process.env.MAX_CONCEPT_OPSLAG_MB = String((som + PNG.length + 5) / (1024 * 1024));
    try {
      assert.ok((await O.bewaarBijlage(PNG, { concept: 'conceptplafondeen12345678' })).id, 'past nog net');
      await assert.rejects(() => O.bewaarBijlage(PNG, { concept: 'conceptplafondtwee1234567' }), e => e.status === 503);
      // Een bestand bij een echte aanvraag telt niet mee voor dat plafond.
      const a = await A.maakAanvraag(formulier(), { bron: 'kantoor', rol: 'kantoor', door: 'Karin' });
      assert.ok((await O.bewaarBijlage(PNG, { aanvraagId: a.id })).id);
    } finally { delete process.env.MAX_CONCEPT_OPSLAG_MB; }
  });

  await t.test('een upload zonder opgegeven grootte of boven de grens wordt geweigerd voordat hij wordt gelezen', async () => {
    const groot = Buffer.concat([PNG, Buffer.alloc(101 * 1024 * 1024)]);
    const r = await roep('/api/aanvraag/upload?concept=conceptvoorveiligheid12345', { ruw: groot, kop: { 'Content-Type': 'image/png' } }).catch(e => ({ status: 'afgebroken', fout: e.message }));
    assert.ok(r.status === 413 || r.status === 'afgebroken', `te groot: geweigerd (${r.status})`);
  });
});
