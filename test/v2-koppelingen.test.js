// v3: Instellingen > Koppelingen. De sleutels van WATI, Moneybird, Aircall en Wilmar: versleuteld bewaard, nooit terug naar de
// browser, getest tegen een NEPDIENST op localhost (nooit een echte dienst), alleen voor een beheerder.
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg. Geen internet nodig.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim-voor-de-sessies';
process.env.GEHEIMEN_SLEUTEL = 'een-lange-geheime-sleutel-voor-de-koppelingen-1';
process.env.BASE_URL = 'https://planner.example';
delete process.env.PORTAAL_BRON;
delete process.env.SMTP_URL;
delete process.env.KOPPELINGEN_TESTADRESSEN;
for (const k of ['WATI_API_URL', 'WATI_TOKEN', 'WATI_CHANNEL_NUMBER', 'MONEYBIRD_ACCESS_TOKEN', 'MONEYBIRD_ADMINISTRATION_ID', 'AIRCALL_API_ID', 'AIRCALL_API_TOKEN',
  'WILMAR_API_URL', 'WILMAR_API_KEY', 'WILMAR_PASSWORD', 'WILMAR_ORG_ID', 'WILMAR_BRANCH_ID']) delete process.env[k];
for (const d of ['WILMAR', 'MONEYBIRD', 'PAYNL', 'PLUGANDPAY', 'AIRCALL', 'GA4']) delete process.env[`INTEGRATIE_${d}`];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-koppelingen-'));
process.env.UPLOAD_MAP = UPLOADS;

// De geheimen in deze test. Geen ervan mag ooit in een antwoord, de database (leesbaar), een log of een melding staan.
const G = {
  wati: 'wati-token-ABCDEF1234567890-geheim',
  watiOmgeving: 'wati-omgeving-ZYXWVU0987654321',
  moneybird: 'mb-token-QWERTY1234567890-geheim',
  aircallId: 'aircall-id-112233445566',
  aircallToken: 'aircall-token-778899AABBCC',
  wilmarKey: 'wilmar-key-1234567890abcd',
  wilmarWachtwoord: 'wilmar-wachtwoord-geheim-99',
  wilmarBewijs: 'WILMAR-TOEGANGSBEWIJS-0123456789',
};
const ALLE = Object.values(G);

let server, basis, db, K, W, nep, nepBasis;
const cookies = {};
const antwoorden = []; // de tekst van elk antwoord van de planner, om aan het eind op geheimen na te lopen
const logregels = [];
const oudConsole = {};

async function roep(pad, { method, body, als } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  const tekst = await res.text();
  antwoorden.push(tekst);
  let data = null;
  try { data = JSON.parse(tekst); } catch { /* geen JSON */ }
  return { status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const haal = (pad, als = 'baas') => roep(pad, { als });
const zet = (dienst, body, als = 'baas') => roep(`/api/beheer/koppelingen/${dienst}`, { method: 'PUT', body, als });
const toets = (dienst, als = 'baas') => roep(`/api/beheer/koppelingen/${dienst}/test`, { method: 'POST', body: {}, als });
const kaart = async dienst => (await haal('/api/beheer/koppelingen')).data.koppelingen.find(k => k.dienst === dienst);

// ---- De nepdienst: doet WATI, Moneybird, Aircall en Wilmar na, plus een trage en een kapotte variant ----------------
const gezien = [];
function nepdienst(req, res) {
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x'), auth = req.headers.authorization || '';
    gezien.push({ pad: u.pathname, auth, body });
    const json = (status, d) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(typeof d === 'string' ? d : JSON.stringify(d)); };
    // Een dienst die bij een fout de meegestuurde sleutel terugzegt: die mag nergens bij ons terechtkomen.
    const weiger = () => json(401, { message: `Ongeldig token: ${auth}` });
    if (u.pathname.startsWith('/traag/')) return setTimeout(() => json(200, []), 12_000);
    if (u.pathname.startsWith('/kapot/')) return json(200, 'dit is geen { json');
    if (u.pathname.startsWith('/omleiding/')) { res.writeHead(302, { Location: 'http://127.0.0.1:1/' }); return res.end(); }
    // Een kwaadwillende (of gekraakte) dienst die de meegestuurde sleutel terugzegt in de namen die hij geeft.
    if (u.pathname === '/echo/123456/api/ext/v3/messageTemplates') return json(200, { messageTemplates: [{ elementName: auth, status: 'APPROVED' }, { elementName: auth.replace('Bearer ', ''), status: 'APPROVED' }, { elementName: 'echt_sjabloon', status: 'APPROVED' }] });
    if (u.pathname === '/echo-mb/administrations.json') return json(200, [{ id: '323456789012345678', name: `Administratie ${auth}` }]);
    if (u.pathname === '/langzaam/123456/api/ext/v3/messageTemplates') return setTimeout(() => json(200, { messageTemplates: [{ elementName: 'planlink_nl', status: 'APPROVED' }] }), 700);
    // WATI (tenant 123456 in het adres)
    if (u.pathname === '/wati/123456/api/ext/v3/messageTemplates') {
      if (auth !== `Bearer ${G.wati}` && auth !== `Bearer ${G.watiOmgeving}`) return weiger();
      return json(200, { messageTemplates: [{ elementName: 'planlink_nl', status: 'APPROVED' }, { elementName: 'herinnering_nl', status: 'APPROVED' }, { elementName: 'afgekeurd', status: 'REJECTED' }] });
    }
    if (u.pathname.startsWith('/wati/123456/api/v2/sendTemplateMessage') || u.pathname === '/wati/123456/api/ext/v3/messageTemplates/send') {
      if (auth !== `Bearer ${G.wati}` && auth !== `Bearer ${G.watiOmgeving}`) return weiger();
      return json(200, { result: true });
    }
    // Moneybird
    if (u.pathname === '/mb/administrations.json') {
      if (auth !== `Bearer ${G.moneybird}`) return weiger();
      return json(200, [{ id: '123456789012345678', name: 'IkMaakJeFiets B.V.' }, { id: '223456789012345678', name: 'Proefadministratie' }]);
    }
    // Aircall
    if (u.pathname === '/ac/ping') {
      if (auth !== `Basic ${Buffer.from(`${G.aircallId}:${G.aircallToken}`).toString('base64')}`) return weiger();
      return json(200, { ping: 'pong' });
    }
    // Wilmar Api v2: inloggen geeft een toegangsbewijs; Stores/all met dat bewijs.
    if (u.pathname === '/wm/api/v1/Account' && req.method === 'POST') {
      let b = {};
      try { b = JSON.parse(body); } catch { /* leeg */ }
      if (b.apiKey !== G.wilmarKey || b.password !== G.wilmarWachtwoord) return json(401, { error: `Inloggen mislukt voor ${b.apiKey}/${b.password}` });
      return json(200, { accessToken: G.wilmarBewijs, accessTokenExpiresUtc: '2026-11-16T10:15:00Z', refreshToken: 'ververs-123', refreshTokenExpiresUtc: '2026-11-17T10:00:00Z' });
    }
    if (u.pathname === '/wm/api/v1/Stores/all') {
      if (auth !== `Bearer ${G.wilmarBewijs}`) return weiger();
      return json(200, [{ organisationId: 3545, branchId: 1, name: 'IkMaakJeFiets', city: 'Amsterdam' }, { organisationId: 3545, branchId: 2, name: 'Werkplaats Oost', city: 'Amsterdam' }]);
    }
    json(404, { message: 'onbekend' });
  });
}

before(async () => {
  if (!heeftDb) return;
  for (const m of ['log', 'warn', 'error', 'info']) { oudConsole[m] = console[m]; console[m] = (...a) => { logregels.push(a.map(x => (x instanceof Error ? `${x.message} ${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); oudConsole[m](...a); }; }
  db = await import('../src/db.js');
  const tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS dynamiek_rondes, koppelingen, koppeling_wijzigingen, integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-11-16T10:00');
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
  nep = http.createServer(nepdienst);
  await new Promise(klaar => nep.listen(0, '127.0.0.1', klaar));
  nepBasis = `http://127.0.0.1:${nep.address().port}`;
  K = await import('../src/koppelingen.js');
  W = await import('../src/wati.js');

  cookies.baas = (await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).cookie;
  const g = await roep('/api/beheer/gebruikers', { body: { naam: 'Karin Kantoor', email: 'karin@example.com', wachtwoord: 'karin-wachtwoord-1', rol: 'planner' }, als: 'baas' });
  assert.equal(g.status, 201, JSON.stringify(g.data));
  cookies.karin = (await roep('/api/beheer/login', { body: { email: 'karin@example.com', wachtwoord: 'karin-wachtwoord-1' } })).cookie;
});
after(async () => {
  if (!heeftDb) return;
  // Niets achterlaten voor de testbestanden hierna (die kennen deze tabellen niet en verwachten WATI uit de omgeving).
  await db.q('DROP TABLE IF EXISTS dynamiek_rondes, koppelingen, koppeling_wijzigingen').catch(() => {});
  await K.laadKoppelingen().catch(() => {});
  for (const m of Object.keys(oudConsole)) console[m] = oudConsole[m];
  server?.close(); nep?.close(); nep?.closeAllConnections?.();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('koppelingen: hulpfuncties zonder database', async t => {
  const { versleutel, ontsleutel } = await import('../src/geheimen.js');
  await t.test('versleutelen: elke keer anders, en alleen te lezen bij dezelfde dienst en hetzelfde veld', () => {
    const a = versleutel('mijn-sleutel-1234', 'koppeling:moneybird:token'), b = versleutel('mijn-sleutel-1234', 'koppeling:moneybird:token');
    assert.notEqual(a, b, 'een eigen nonce per waarde');
    assert.ok(!a.includes('mijn-sleutel'));
    assert.equal(ontsleutel(a, 'koppeling:moneybird:token'), 'mijn-sleutel-1234');
    assert.equal(ontsleutel(a, 'koppeling:wati:token'), null, 'gekopieerd naar een andere dienst: niet te lezen');
    assert.equal(ontsleutel(a.slice(0, -2) + 'AA', 'koppeling:moneybird:token'), null, 'aangepast: niet te lezen');
    assert.equal(ontsleutel('kapot', 'x'), null);
  });
  await t.test('IPv6: alleen gewone internetadressen gelden als buiten', async () => {
    const { isInternIp } = await import('../src/koppelingen.js');
    for (const ip of ['::7f00:1', '::127.0.0.1', 'fec0::1', '2002:7f00:1::1', '64:ff9b::7f00:1', '64:ff9b:1::1', '2001::1', '2001:db8::1', '3fff::1', '::', 'ff02::1', '100::1']) assert.equal(isInternIp(ip), true, ip);
    for (const ip of ['2a00:1450:4001::1', '2606:4700:4700::1111', '2001:4860:4860::8888']) assert.equal(isInternIp(ip), false, ip);
  });

  await t.test('interne adressen worden herkend', async () => {
    const { isInternIp } = await import('../src/koppelingen.js');
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '100.64.0.1']) assert.equal(isInternIp(ip), true, ip);
    for (const ip of ['8.8.8.8', '172.32.0.1', '2a00:1450:4001::1', '1.1.1.1']) assert.equal(isInternIp(ip), false, ip);
  });
});

test('koppelingen: toegang, opslaan, testen en geheimhouding', { skip: !heeftDb && 'geen DATABASE_URL' }, async t => {
  await t.test('zonder sessie 401, kantoor zonder beheerrechten 403', async () => {
    assert.equal((await roep('/api/beheer/koppelingen')).status, 401);
    assert.equal((await roep('/api/beheer/koppelingen/wati', { method: 'PUT', body: {} })).status, 401);
    assert.equal((await haal('/api/beheer/koppelingen', 'karin')).status, 403);
    assert.equal((await zet('wati', { geheimen: { token: 'iets-van-karin-123' } }, 'karin')).status, 403);
    assert.equal((await toets('wati', 'karin')).status, 403);
    assert.equal((await roep('/api/beheer/koppelingen/wati/sleutel', { method: 'DELETE', als: 'karin' })).status, 403);
    const r = await haal('/api/beheer/koppelingen');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.koppelingen.map(k => k.dienst), ['wati', 'moneybird', 'aircall', 'wilmar', 'claude']);
    assert.ok(r.data.koppelingen.every(k => k.toestand === 'niet_ingesteld'));
    assert.equal((await zet('bestaatniet', {})).status, 404);
  });

  await t.test('interne en onveilige adressen worden geweigerd', async () => {
    for (const adres of ['https://127.0.0.1/123456', 'https://localhost/x', 'https://10.0.0.5', 'https://192.168.2.1/api', 'https://[::1]/x', 'https://169.254.169.254/latest',
      'http://live-mt-server.wati.io/123', 'https://gebruiker:ww@live-mt-server.wati.io/1', 'https://intranet/x', 'https://live-mt-server.wati.io:8443/1', 'ftp://x.nl', 'geen adres',
      'https://8.8.8.8/123456', 'https://[2a00:1450:4001::1]/1', 'https://[::127.0.0.1]/x', 'https://[fec0::1]/x', 'https://[2002:7f00:1::1]/x']) {
      const r = await zet('wati', { velden: { adres } });
      assert.equal(r.status, 400, adres);
      assert.equal(r.data.veld, 'adres');
    }
    assert.equal((await zet('moneybird', { velden: { adres: 'https://kwaad.example/api' } })).status, 400, 'een vast adres is niet te wijzigen');
    const goed = await zet('wati', { velden: { adres: 'https://live-mt-server.wati.io/123456/' } });
    assert.equal(goed.status, 200);
    assert.equal(goed.data.velden.find(v => v.naam === 'adres').in_scherm, 'https://live-mt-server.wati.io/123456');
  });

  await t.test('een sleutel opslaan: in de database versleuteld, naar de browser alleen "ingesteld" en de laatste 4', async () => {
    process.env.KOPPELINGEN_TESTADRESSEN = '1';
    const r = await zet('wati', { stand: 'echt', velden: { adres: `${nepBasis}/wati/123456`, kanaal: '' }, geheimen: { token: `Bearer ${G.wati}` } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const token = r.data.velden.find(v => v.naam === 'token');
    assert.deepEqual([token.ingesteld, token.laatste4, token.bron, token.gewijzigd.door], [true, G.wati.slice(-4), 'scherm', 'Beheer']);
    assert.equal(r.data.toestand, 'niet_getest');
    const [rij] = await db.q('SELECT row_to_json(k)::text AS t FROM koppelingen k WHERE dienst=$1', ['wati']);
    assert.ok(!rij.t.includes(G.wati) && !rij.t.includes(G.wati.slice(5, 20)), 'geen leesbare sleutel in de database');
    assert.match(rij.t, /"token": ?"v1\./);
    // Een leeg geheimveld laat de sleutel staan.
    const leeg = await zet('wati', { geheimen: { token: '' }, velden: { kanaal: '' } });
    assert.equal(leeg.data.velden.find(v => v.naam === 'token').ingesteld, true);
    // Korte sleutel: geen laatste 4.
    const kort = await zet('aircall', { geheimen: { api_id: 'kort123' } });
    assert.equal(kort.data.velden.find(v => v.naam === 'api_id').laatste4, null);
    // Het wijzigingslog noemt veldnamen, geen waarden.
    const log = await db.q('SELECT * FROM koppeling_wijzigingen ORDER BY id');
    assert.ok(log.some(l => l.dienst === 'wati' && l.velden.includes('token') && l.door === 'Beheer'));
    assert.ok(!JSON.stringify(log).includes(G.wati));
  });

  await t.test('WATI testen: de goedgekeurde sjablonen, er wordt niets verstuurd', async () => {
    gezien.length = 0;
    const r = await toets('wati');
    assert.equal(r.status, 200);
    assert.equal(r.data.uitslag.ok, true, r.data.uitslag.melding);
    assert.deepEqual(r.data.uitslag.extra.sjablonen, ['herinnering_nl', 'planlink_nl']);
    assert.equal(r.data.koppeling.toestand, 'werkt');
    assert.ok(gezien.every(g => !g.pad.includes('send')), 'alleen een leesverzoek');
  });

  await t.test('WATI verstuurt met de gegevens uit het scherm, en valt terug op de omgeving', async () => {
    gezien.length = 0;
    assert.equal(W.watiAan(), true);
    const uit = await W.stuurWati('31612345678', 'planlink_nl', { naam: 'Test' });
    assert.equal(uit.ok, true, uit.status);
    assert.equal(gezien.at(-1).auth, `Bearer ${G.wati}`);
    assert.match(gezien.at(-1).pad, /^\/wati\/123456\/api\/v2\/sendTemplateMessage/);
    // Stand nagebootst: niets naar buiten.
    await zet('wati', { stand: 'nagebootst' });
    gezien.length = 0;
    assert.equal((await W.stuurWati('31612345678', 'planlink_nl', {})).ok, true);
    assert.equal(gezien.length, 0);
    await zet('wati', { stand: 'uit' });
    assert.equal(W.watiAan(), false);
    await zet('wati', { stand: 'echt' });
    // De sleutel uit het scherm weg: dan gelden de omgeving (en het adres uit de omgeving, niet dat uit het scherm).
    assert.equal((await roep('/api/beheer/koppelingen/wati/sleutel', { method: 'DELETE', als: 'baas' })).status, 200);
    assert.equal((await zet('wati', { velden: { adres: `${nepBasis}/ergens-anders` } })).status, 200, 'zonder bewaarde sleutel mag het adres vrij gewijzigd worden');
    assert.equal(W.watiAan(), false, 'geen sleutel meer, en de omgeving is leeg');
    process.env.WATI_API_URL = `${nepBasis}/wati/123456`;
    process.env.WATI_TOKEN = G.watiOmgeving;
    try {
      gezien.length = 0;
      assert.equal(W.watiAan(), true);
      assert.equal((await W.stuurWati('31612345678', 'planlink_nl', {})).ok, true);
      assert.equal(gezien.at(-1).auth, `Bearer ${G.watiOmgeving}`);
      assert.match(gezien.at(-1).pad, /^\/wati\/123456\//, 'het adres uit het scherm krijgt geen sleutel uit de omgeving');
      const k = await kaart('wati');
      const token = k.velden.find(v => v.naam === 'token');
      assert.deepEqual([token.bron, token.in_scherm], ['omgeving', false]);
      assert.equal(k.velden.find(v => v.naam === 'adres').bron, 'omgeving');
    } finally { delete process.env.WATI_API_URL; delete process.env.WATI_TOKEN; }
    await zet('wati', { velden: { adres: `${nepBasis}/wati/123456` }, geheimen: { token: G.wati } });
  });

  await t.test('een fout van de dienst lekt geen sleutel in de melding of het log', async () => {
    const r = await zet('wati', { geheimen: { token: 'verkeerd-token-0000111122223333' } });
    assert.equal(r.status, 200);
    const t1 = await toets('wati');
    assert.equal(t1.data.uitslag.ok, false);
    assert.equal(t1.data.uitslag.melding, 'Sleutel geweigerd (401)');
    assert.equal(t1.data.koppeling.toestand, 'geweigerd');
    const verstuurd = await W.stuurWati('31612345678', 'planlink_nl', {});
    assert.equal(verstuurd.ok, false);
    assert.ok(!verstuurd.status.includes('verkeerd-token-0000111122223333'), verstuurd.status);
    const log = await db.q('SELECT * FROM integratie_log');
    assert.ok(log.some(l => l.wat === 'verbindingstest' && l.uitkomst === 'mislukt'));
    assert.ok(!JSON.stringify(log).includes('verkeerd-token'));
    G.verkeerd = 'verkeerd-token-0000111122223333'; ALLE.push(G.verkeerd);
    await zet('wati', { geheimen: { token: G.wati } });
  });

  await t.test('een bewaarde sleutel gaat niet mee naar een ander adres', async () => {
    gezien.length = 0;
    const r = await zet('wati', { velden: { adres: `${nepBasis}/echo/123456` } });
    assert.equal(r.status, 400, 'alleen het adres wijzigen, met een bewaarde sleutel: geweigerd');
    assert.equal(r.data.veld, 'adres');
    assert.match(r.data.fout, /sleutel opnieuw/);
    assert.equal((await kaart('wati')).velden.find(v => v.naam === 'adres').waarde, `${nepBasis}/wati/123456`, 'het adres is niet gewijzigd');
    await toets('wati');
    await W.stuurWati('31612345678', 'planlink_nl', { naam: 'Test' });
    assert.ok(gezien.length && gezien.every(g => g.pad.startsWith('/wati/123456/')), 'de sleutel ging alleen naar het oude adres');
    // Andere velden wijzigen zonder de sleutel blijft gewoon kunnen.
    assert.equal((await zet('wati', { velden: { kanaal: '31201234567' } })).status, 200);
    assert.equal((await zet('wati', { velden: { kanaal: '' } })).status, 200);
    // Wilmar heeft twee geheimen: allebei opnieuw, niet één.
    await zet('wilmar', { velden: { adres: `${nepBasis}/wm` }, geheimen: { api_key: G.wilmarKey, wachtwoord: G.wilmarWachtwoord } });
    assert.equal((await zet('wilmar', { velden: { adres: `${nepBasis}/elders` }, geheimen: { api_key: G.wilmarKey } })).status, 400);
    assert.equal((await zet('wilmar', { velden: { adres: `${nepBasis}/wm2` }, geheimen: { api_key: G.wilmarKey, wachtwoord: G.wilmarWachtwoord } })).status, 200);
    await db.q(`DELETE FROM koppelingen WHERE dienst='wilmar'`);
    await K.laadKoppelingen('wilmar');
  });

  await t.test('namen die een dienst teruggeeft komen nooit met een sleutel in het scherm of de database', async () => {
    // Met de sleutel erbij mag het adres wijzigen; deze nepdienst zegt de sleutel terug in zijn sjabloonnamen.
    assert.equal((await zet('wati', { velden: { adres: `${nepBasis}/echo/123456` }, geheimen: { token: G.wati } })).status, 200);
    const r = await toets('wati');
    assert.equal(r.data.uitslag.ok, true, r.data.uitslag.melding);
    assert.deepEqual(r.data.uitslag.extra.sjablonen, ['echt_sjabloon'], 'alleen namen in het formaat van WATI');
    await zet('moneybird', { velden: { adres: `${nepBasis}/echo-mb` }, geheimen: { token: G.moneybird } });
    const m = await toets('moneybird');
    assert.equal(m.data.uitslag.extra.administraties[0].naam, 'Administratie Bearer [weg]');
    const [{ t: bewaard }] = await db.q(`SELECT coalesce(json_agg(k), '[]')::text AS t FROM koppelingen k`);
    assert.ok(!bewaard.includes(G.wati) && !bewaard.includes(G.moneybird), 'geen leesbare sleutel in laatste_test');
    await db.q(`DELETE FROM koppelingen WHERE dienst='moneybird'`);
    await K.laadKoppelingen('moneybird');
    await zet('wati', { velden: { adres: `${nepBasis}/wati/123456` }, geheimen: { token: G.wati } });
  });

  await t.test('een test die nog liep toen de sleutel werd gewijzigd, zet geen "Werkt" bij de nieuwe sleutel', async () => {
    await zet('wati', { velden: { adres: `${nepBasis}/langzaam/123456` }, geheimen: { token: G.wati } });
    const lopend = K.testKoppeling('wati', 'Beheer');
    await new Promise(klaar => setTimeout(klaar, 150));
    G.nooitGetest = 'nooit-getest-token-5555666677778888'; ALLE.push(G.nooitGetest);
    assert.equal((await zet('wati', { geheimen: { token: G.nooitGetest } })).status, 200);
    const uitslag = await lopend;
    assert.deepEqual([uitslag.ok, uitslag.code], [false, 'verouderd']);
    assert.match(uitslag.melding, /Test opnieuw/);
    const k = await kaart('wati');
    assert.equal(k.toestand, 'niet_getest', 'de nieuwe sleutel is niet getest en staat ook zo in het scherm');
    assert.equal(k.laatste_test, null);
    // Zonder wijziging tussendoor wordt de uitslag gewoon bewaard.
    assert.equal((await K.testKoppeling('wati', 'Beheer')).ok, true);
    assert.equal((await kaart('wati')).toestand, 'werkt');
    await zet('wati', { velden: { adres: `${nepBasis}/wati/123456` }, geheimen: { token: G.wati } });
  });

  await t.test('het verzoek gaat naar het adres dat is gecontroleerd: een naam die naar het eigen netwerk wijst wordt bij het verbinden geweigerd', async () => {
    const poort = new URL(nepBasis).port;
    delete process.env.KOPPELINGEN_TESTADRESSEN;
    try {
      gezien.length = 0;
      await assert.rejects(K.veiligVerzoek(`http://localhost:${poort}/ac/ping`, { signal: AbortSignal.timeout(3000) }), e => e.code === 'EINTERN');
      assert.equal(gezien.length, 0, 'er is geen verbinding gemaakt');
    } finally { process.env.KOPPELINGEN_TESTADRESSEN = '1'; }
    const r = await K.veiligVerzoek(`http://localhost:${poort}/omleiding/x`, { signal: AbortSignal.timeout(3000) });
    assert.equal(r.status, 302, 'doorsturen wordt niet gevolgd');
  });

  await t.test('Moneybird: na de test de administratie kiezen', async () => {
    assert.equal((await zet('moneybird', { stand: 'echt' })).status, 400, 'echt is nog niet gebouwd');
    await zet('moneybird', { velden: { adres: `${nepBasis}/mb` }, geheimen: { token: G.moneybird } });
    const r = await toets('moneybird');
    assert.equal(r.data.uitslag.ok, true, r.data.uitslag.melding);
    assert.equal(r.data.uitslag.extra.administraties.length, 2);
    assert.equal(r.data.koppeling.toestand, 'niet_ingesteld', 'eerst nog een administratie kiezen');
    await zet('moneybird', { velden: { administratie_id: '123456789012345678' } });
    const r2 = await toets('moneybird');
    assert.equal(r2.data.uitslag.melding, 'Werkt: administratie IkMaakJeFiets B.V. gevonden.');
    assert.equal(r2.data.koppeling.toestand, 'werkt');
    await zet('moneybird', { stand: 'nagebootst' });
    const { moneybird } = await import('../src/integraties/index.js');
    assert.ok((await moneybird.legFactuurVast({ nummer: 'F-1' })).factuur_id, 'de stand uit het scherm geldt voor de functies');
  });

  await t.test('Aircall: ping met Basic', async () => {
    await zet('aircall', { velden: { adres: `${nepBasis}/ac` }, geheimen: { api_id: G.aircallId, api_token: G.aircallToken } });
    const r = await toets('aircall');
    assert.equal(r.data.uitslag.ok, true, r.data.uitslag.melding);
    assert.equal(r.data.uitslag.melding, 'Werkt: Aircall antwoordt.');
  });

  await t.test('Wilmar: inloggen en de winkels; het toegangsbewijs wordt nergens bewaard', async () => {
    await zet('wilmar', { velden: { adres: `${nepBasis}/wm` }, geheimen: { api_key: G.wilmarKey, wachtwoord: 'fout-wachtwoord-123' } });
    const fout = await toets('wilmar');
    assert.equal(fout.data.uitslag.melding, 'Sleutel geweigerd (401)');
    await zet('wilmar', { geheimen: { wachtwoord: G.wilmarWachtwoord } });
    const r = await toets('wilmar');
    assert.equal(r.data.uitslag.ok, true, r.data.uitslag.melding);
    assert.equal(r.data.uitslag.extra.winkels.length, 2);
    await zet('wilmar', { velden: { organisatie_id: '3545', filiaal_id: '2' } });
    const r2 = await toets('wilmar');
    assert.equal(r2.data.uitslag.melding, 'Werkt: ingelogd bij Wilmar, winkel Werkplaats Oost, Amsterdam gevonden.');
    assert.equal(r2.data.koppeling.toestand, 'werkt');
    const [{ t: alles }] = await db.q(`SELECT (SELECT coalesce(json_agg(k), '[]') FROM koppelingen k)::text || (SELECT coalesce(json_agg(l), '[]') FROM integratie_log l)::text AS t`);
    assert.ok(!alles.includes(G.wilmarBewijs));
  });

  await t.test('traag, kapot, doorsturen en een intern adres buiten de testopstelling', async () => {
    const aircallNaar = adres => zet('aircall', { velden: { adres }, geheimen: { api_id: G.aircallId, api_token: G.aircallToken } });
    assert.equal((await aircallNaar(`${nepBasis}/kapot`)).status, 200);
    assert.match((await toets('aircall')).data.uitslag.melding, /geen JSON/);
    assert.equal((await aircallNaar(`${nepBasis}/omleiding`)).status, 200);
    assert.match((await toets('aircall')).data.uitslag.melding, /stuurt door/);
    assert.equal((await aircallNaar(`${nepBasis}/traag`)).status, 200);
    const begin = Date.now();
    const traag = await toets('aircall');
    assert.equal(traag.data.uitslag.melding, 'Dienst antwoordt niet binnen 10 seconden.');
    assert.ok(Date.now() - begin < 11_500);
    assert.equal((await aircallNaar('http://127.0.0.1:1')).status, 200);
    assert.equal((await toets('aircall')).data.uitslag.melding, 'Dienst niet bereikbaar.');
    // Zonder testschakelaar: een adres op het eigen netwerk (dat al in de database stond) wordt niet benaderd.
    assert.equal((await aircallNaar(`${nepBasis}/ac`)).status, 200);
    delete process.env.KOPPELINGEN_TESTADRESSEN;
    try {
      gezien.length = 0;
      const k = await kaart('aircall');
      assert.equal(k.velden.find(v => v.naam === 'adres').waarde, 'https://api.aircall.io/v1', 'buiten de testopstelling geldt het vaste adres');
      await zet('wati', { velden: {} });
      const w = await toets('wati');
      assert.equal(w.data.uitslag.ok, false);
      assert.match(w.data.uitslag.melding, /niet toegestaan/);
      assert.equal(gezien.length, 0, 'er is niets naar het interne adres gegaan');
    } finally { process.env.KOPPELINGEN_TESTADRESSEN = '1'; }
  });

  await t.test('een andere GEHEIMEN_SLEUTEL: "niet ingesteld", zonder storing', async () => {
    const oud = process.env.GEHEIMEN_SLEUTEL;
    process.env.GEHEIMEN_SLEUTEL = 'een-heel-andere-sleutel-na-een-verhuizing-2';
    try {
      await K.laadKoppelingen();
      const r = await haal('/api/beheer/koppelingen');
      assert.equal(r.status, 200);
      const mb = r.data.koppelingen.find(k => k.dienst === 'moneybird');
      assert.equal(mb.toestand, 'niet_ingesteld');
      assert.equal(mb.onleesbaar, true);
      assert.equal(mb.velden.find(v => v.naam === 'token').onleesbaar, true);
      assert.equal(W.watiAan(), false, 'WATI verstuurt niets met een onleesbare sleutel');
      assert.equal((await toets('moneybird')).status, 409, 'testen kan niet zonder sleutel');
      // Opnieuw invullen werkt gewoon.
      assert.equal((await zet('moneybird', { geheimen: { token: G.moneybird } })).data.velden.find(v => v.naam === 'token').onleesbaar, false);
    } finally { process.env.GEHEIMEN_SLEUTEL = oud; await K.laadKoppelingen(); }
    const [{ n }] = await db.q('SELECT count(*)::int AS n FROM fouten');
    assert.equal(n, 0);
  });

  await t.test('sleutel verwijderen', async () => {
    const r = await roep('/api/beheer/koppelingen/aircall/sleutel', { method: 'DELETE', als: 'baas' });
    assert.equal(r.status, 200);
    assert.equal(r.data.toestand, 'niet_ingesteld');
    assert.equal((await roep('/api/beheer/koppelingen/aircall/sleutel', { method: 'DELETE', als: 'baas' })).status, 409);
    assert.ok((await db.q(`SELECT 1 FROM koppeling_wijzigingen WHERE dienst='aircall' AND wat='sleutel verwijderd'`)).length);
  });

  await t.test('geen geheim in enig antwoord, logregel of tabel', async () => {
    const alles = antwoorden.join('\n');
    for (const g of ALLE) assert.ok(!alles.includes(g), `antwoord bevat ${g.slice(0, 8)}...`);
    const logs = logregels.join('\n');
    for (const g of ALLE) assert.ok(!logs.includes(g), `log bevat ${g.slice(0, 8)}...`);
    for (const tabel of ['koppelingen', 'koppeling_wijzigingen', 'integratie_log', 'fouten', 'berichten']) {
      const [{ t: inhoud }] = await db.q(`SELECT coalesce(json_agg(x), '[]')::text AS t FROM ${tabel} x`);
      for (const g of ALLE) assert.ok(!inhoud.includes(g), `${tabel} bevat ${g.slice(0, 8)}...`);
    }
  });

  await t.test('de rem op testen werkt', async () => {
    let status = 200, n = 0;
    while (status !== 429 && n < 40) { status = (await toets('wilmar')).status; n++; }
    assert.equal(status, 429, 'na twintig tests in tien minuten: even wachten');
  });
});
