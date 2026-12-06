// Portaal v2, stap 2: het klantaccount (/api/account). Account maken en bevestigen met de code uit de mail, inloggen,
// wachtwoord vergeten, inloggen per link, gegevens, e-mailadres wijzigen, reparaties (lijst, detail, foto's, annuleren,
// garantie), fietsen, verzoek om het account te verwijderen, en vooral: niets van een ander (klant A vraagt reparatie,
// fiets, bijlage en garantie van klant B op: 404).
// De mails komen bij een kleine SMTP-ontvanger in deze test binnen; zo lezen we de code zoals een klant hem krijgt.
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
process.env.BASE_URL = 'http://planner.test';
delete process.env.PORTAAL_BRON;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.WHATSAPP_WEBHOOK_URL;
delete process.env.WATI_API_URL;
delete process.env.WATI_TOKEN;
delete process.env.OSRM_URL;
for (const d of ['WILMAR', 'MONEYBIRD', 'PAYNL', 'PLUGANDPAY', 'AIRCALL', 'GA4']) delete process.env[`INTEGRATIE_${d}`];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-account-'));
process.env.UPLOAD_MAP = UPLOADS;

// ---- Een kleine SMTP-ontvanger: bewaart elke mail als { aan, onderwerp, tekst } ----------------------------
const post = [];
const smtp = net.createServer(s => {
  let buf = '', data = false;
  s.write('220 test\r\n');
  s.on('data', d => {
    buf += d.toString('latin1');
    for (;;) {
      if (data) {
        const e = buf.indexOf('\r\n.\r\n');
        if (e < 0) return;
        post.push(leesMail(buf.slice(0, e)));
        buf = buf.slice(e + 5); data = false; s.write('250 ok\r\n');
        continue;
      }
      const i = buf.indexOf('\r\n');
      if (i < 0) return;
      const opdracht = buf.slice(0, 4).toUpperCase();
      buf = buf.slice(i + 2);
      if (opdracht === 'EHLO') s.write('250-test\r\n250 OK\r\n');
      else if (opdracht === 'DATA') { s.write('354 ga je gang\r\n'); data = true; }
      else if (opdracht === 'QUIT') { s.write('221 dag\r\n'); s.end(); }
      else s.write('250 ok\r\n');
    }
  });
});
function leesMail(ruw) {
  const ontvouw = ruw.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16)));
  const kop = n => (ruw.match(new RegExp(`^${n}: (.*)$`, 'mi'))?.[1] || '').trim();
  const aan = kop('To').replace(/.*</, '').replace(/>.*/, '').toLowerCase();
  // Het onderwerp kan als =?UTF-8?Q?...?= zijn gecodeerd.
  const onderwerp = kop('Subject').replace(/=\?utf-8\?[qQ]\?(.*?)\?=/gi, (_, t) => t.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/g, (__, x) => String.fromCharCode(parseInt(x, 16))));
  return { aan, onderwerp, tekst: ontvouw };
}
/** Wacht op de volgende mail aan dit adres (die nog niet is gelezen) en geeft de code en de link eruit. */
// Alleen de mails over het account (de kern stuurt ook berichten over een aanvraag naar hetzelfde adres).
const ACCOUNTMAIL = /e-mailadres|email address|Activeer je account|Activate your account|al een account|already have an account|wachtwoord|password|in te loggen|login link/i;
async function mailAan(adres, { verwacht = true } = {}) {
  for (let i = 0; i < (verwacht ? 60 : 10); i++) {
    const m = post.find(x => x.aan === adres && !x.gelezen && ACCOUNTMAIL.test(x.onderwerp));
    if (m) {
      m.gelezen = true;
      const url = m.tekst.match(/http:\/\/planner\.test\/account\/[a-z-]+\?[^\s"<]+/)?.[0]?.replace(/&amp;/g, '&');
      const code = url ? new URL(url).searchParams.get('code') : null;
      return { ...m, url, code, t: url ? new URL(url).searchParams.get('t') : null };
    }
    await new Promise(r => setTimeout(r, 50));
  }
  return null;
}

let server, basis, db, tijd, aanvragen;
const koek = {};
async function roep(pad, { method, body, als, ruw, kop = {} } = {}) {
  const headers = { ...kop };
  if (body && !ruw) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = koek[als];
  const res = await fetch(basis + pad, { method: method || (body || ruw ? 'POST' : 'GET'), headers, body: ruw ?? (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, kop: res.headers, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const stuur = (pad, body, als) => roep(`/api/account${pad}`, { body: body || {}, als });
const haal = (pad, als) => roep(`/api/account${pad}`, { als });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const ADRES = { straat: 'Bijlmerdreef', huisnummer: '100', postcode: '1102 CT', plaats: 'Amsterdam', lat: 52.3186, lon: 4.9545 };
const formulier = (naam, email, over = {}) => ({
  soort: 'op_locatie', klant: { naam, email, telefoon: '0612345678' }, adres: ADRES,
  fietsen: [{ merk: 'Gazelle', model: 'Orange', type: 'stadsfiets', klacht: 'Achterrem piept' }], ...over,
});

before(async () => {
  if (!heeftDb) return;
  await new Promise(klaar => smtp.listen(0, '127.0.0.1', klaar));
  process.env.SMTP_URL = `smtp://127.0.0.1:${smtp.address().port}`;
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
  aanvragen = await import('../src/aanvragen.js');
});
after(async () => {
  smtp.close();
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('v2: het klantaccount', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let nummerA, nummerB, fietsB, garantieB, bijlageB;

  await t.test('zonder inloggen: alles achter het account geeft 401', async () => {
    for (const pad of ['/ik', '/aanvragen', '/fietsen', '/garantie', '/aanvragen/A-10001']) assert.equal((await haal(pad)).status, 401, pad);
    assert.equal((await stuur('/fietsen', { merk: 'Gazelle' })).status, 401);
    assert.equal((await roep('/api/account/fietsen/1', { method: 'DELETE' })).status, 401);
  });

  await t.test('account maken: zelfde antwoord voor nieuw, bekend zonder account en bestaand account; inloggen pas na bevestigen', async () => {
    // Klant B (Bram) heeft eerder zonder account een aanvraag gedaan; Ans heeft al een account.
    const eerder = await aanvragen.maakAanvraag(formulier('Bram Bos', 'bram@example.com'), { bron: 'klant' });
    nummerB = eerder.nummer;
    const ans = await stuur('/registreren', { email: 'ans@example.com', naam: 'Ans Akker', wachtwoord: 'kort' });
    assert.equal(ans.status, 400);
    assert.match(ans.data.fout, /10 tekens/);

    const tijden = [];
    for (const email of ['ans@example.com', 'Bram@Example.com']) {
      const begin = Date.now();
      const r = await stuur('/registreren', { email, naam: 'Iemand', wachtwoord: 'een-goed-wachtwoord' });
      tijden.push(Date.now() - begin);
      assert.deepEqual([r.status, r.data], [200, { ok: true }]);
      assert.equal(r.cookie, undefined, 'geen sessie voor bevestigen');
    }
    assert.ok(Math.abs(tijden[0] - tijden[1]) < 250, `ongeveer even lang: ${tijden}`);

    // Ans: nieuw adres. Inloggen kan nog niet; bevestigen eist het wachtwoord bij de code.
    const welkom = await mailAan('ans@example.com');
    assert.match(welkom.onderwerp, /Bevestig je e-mailadres/);
    assert.ok(welkom.code && welkom.url.includes('/account/bevestigen?code='));
    const vooraf = await stuur('/inloggen', { email: 'ans@example.com', wachtwoord: 'een-goed-wachtwoord' });
    assert.deepEqual([vooraf.status, vooraf.data.onbevestigd, vooraf.cookie], [403, true, undefined]);
    const opnieuw = await mailAan('ans@example.com'); // bij een poging zonder bevestiging komt er een nieuwe link
    assert.notEqual(opnieuw.code, welkom.code);
    assert.equal((await stuur('/bevestigen', { code: welkom.code, email: 'ans@example.com', wachtwoord: 'een-goed-wachtwoord' })).status, 400, 'de oude code geldt niet meer');
    assert.equal((await stuur('/bevestigen', { code: opnieuw.code, email: 'ans@example.com', wachtwoord: 'fout-wachtwoord!!' })).status, 401);
    const bev = await stuur('/bevestigen', { code: opnieuw.code, email: 'ans@example.com', wachtwoord: 'een-goed-wachtwoord' });
    assert.equal(bev.status, 200);
    koek.ans = bev.cookie;
    assert.equal((await haal('/ik', 'ans')).data.naam, 'Iemand');
    const [{ bevestigd }] = await db.q(`SELECT email_bevestigd_op IS NOT NULL AS bevestigd FROM klanten WHERE email='ans@example.com'`);
    assert.ok(bevestigd);

    // Bram: klant van eerder zonder account. Het wachtwoord uit het formulier telt niet; de mail laat hem er een kiezen.
    const kies = await mailAan('bram@example.com');
    assert.match(kies.onderwerp, /Activeer je account/);
    assert.ok(kies.url.includes('/account/wachtwoord-kiezen?code='));
    assert.equal((await stuur('/inloggen', { email: 'bram@example.com', wachtwoord: 'een-goed-wachtwoord' })).status, 401);
    assert.equal((await stuur('/wachtwoord-kiezen', { code: kies.code, wachtwoord: 'kort' })).status, 400);
    const gekozen = await stuur('/wachtwoord-kiezen', { code: kies.code, wachtwoord: 'brams-eigen-wachtwoord' });
    assert.equal(gekozen.status, 200, 'een te kort wachtwoord kostte de code niet');
    koek.bram = gekozen.cookie;
    const lijst = (await haal('/aanvragen', 'bram')).data;
    assert.deepEqual(lijst.lopend.map(a => a.nummer), [nummerB], 'na bevestigen ziet Bram zijn eerdere aanvraag');
    assert.equal((await stuur('/wachtwoord-kiezen', { code: kies.code, wachtwoord: 'nog-een-wachtwoord' })).status, 400, 'een code werkt één keer');

    // Nog een keer registreren op een bestaand account: zelfde antwoord, de mail zegt dat er al een account is.
    assert.equal((await stuur('/registreren', { email: 'ans@example.com', naam: 'X', wachtwoord: 'nog-een-goed-wachtwoord' })).status, 200);
    assert.match((await mailAan('ans@example.com')).onderwerp, /al een account/);
    assert.equal((await stuur('/inloggen', { email: 'ans@example.com', wachtwoord: 'nog-een-goed-wachtwoord' })).status, 401, 'het wachtwoord van de ander telt niet');
  });

  await t.test('inloggen, uitloggen, wachtwoord vergeten en inloggen per link', async () => {
    assert.equal((await stuur('/inloggen', { email: 'ans@example.com', wachtwoord: 'verkeerd-wachtwoord' })).status, 401);
    const ok = await stuur('/inloggen', { email: 'ANS@example.com', wachtwoord: 'een-goed-wachtwoord' });
    assert.equal(ok.status, 200);
    const uit = await roep('/api/account/uitloggen', { body: {}, kop: { Cookie: ok.cookie } });
    assert.match(uit.kop.get('set-cookie'), /klant=;.*Max-Age=0/);

    // Onbekend adres: hetzelfde antwoord, geen mail.
    assert.deepEqual((await stuur('/wachtwoord-vergeten', { email: 'niemand@example.com' })).data, { ok: true });
    assert.equal(await mailAan('niemand@example.com', { verwacht: false }), null);
    assert.equal((await stuur('/wachtwoord-vergeten', { email: 'geen-adres' })).status, 400);
    assert.deepEqual((await stuur('/wachtwoord-vergeten', { email: 'ans@example.com' })).data, { ok: true });
    const m = await mailAan('ans@example.com');
    assert.ok(m.url.includes('/account/nieuw-wachtwoord?code='));
    const nieuw = await stuur('/wachtwoord-kiezen', { soort: 'vergeten', code: m.code, wachtwoord: 'ans-nieuw-wachtwoord' });
    assert.equal(nieuw.status, 200);
    assert.equal((await haal('/ik', 'ans')).status, 401, 'een nieuw wachtwoord maakt oude sessies ongeldig');
    koek.ans = nieuw.cookie;
    assert.equal((await haal('/ik', 'ans')).status, 200);

    // Inloggen per link.
    assert.deepEqual((await stuur('/inloglink', { email: 'ans@example.com' })).data, { ok: true });
    const l = await mailAan('ans@example.com');
    assert.ok(l.url.includes('/account/inloggen-link?code='));
    const per = await stuur('/inloglink/gebruik', { code: l.code });
    assert.equal(per.status, 200);
    assert.ok(per.cookie.startsWith('klant='));
    assert.equal((await stuur('/inloglink/gebruik', { code: l.code })).status, 400, 'één keer');
    assert.equal((await stuur('/inloglink/gebruik', { code: 'x' })).status, 400);
  });

  await t.test('reparaties: lijst, detail met foto, annuleren zolang het mag, garantie op een afgeronde reparatie', async () => {
    const [ans] = await db.q(`SELECT id FROM klanten WHERE email='ans@example.com'`);
    const a = await aanvragen.maakAanvraag(formulier('Ans Akker', 'x@x.nl'), { bron: 'klant', klantId: ans.id });
    nummerA = a.nummer;
    const af = await aanvragen.maakAanvraag(formulier('Ans Akker', 'x@x.nl', { soort: 'werkplaats', adres: {} }), { bron: 'klant', klantId: ans.id });
    await aanvragen.zetStatus(af.id, 'goedgekeurd', { door: 'kantoor' });
    await aanvragen.zetStatus(af.id, 'afgerond', { door: 'kantoor' });
    const { bewaarBijlage } = await import('../src/opslag.js');
    const foto = await bewaarBijlage(PNG, { aanvraagId: a.id, naam: 'rem.png', door: 'Ans', rol: 'klant' });
    await bewaarBijlage(PNG, { aanvraagId: a.id, naam: 'intern.png', door: 'kantoor', rol: 'kantoor' });
    await aanvragen.voegMemoToe(a.id, 'Geheime memo', { door: 'kantoor' });

    const lijst = (await haal('/aanvragen', 'ans')).data;
    assert.deepEqual(lijst.lopend.map(x => x.nummer), [nummerA]);
    assert.deepEqual(lijst.geschiedenis.map(x => [x.nummer, x.status]), [[af.nummer, 'afgerond']]);
    assert.ok(lijst.lopend[0].klant_status.stappen.length > 3, 'lopend: met de hele statuslijn');

    const d = (await haal(`/aanvragen/${nummerA}`, 'ans')).data;
    assert.equal(d.nummer, nummerA);
    assert.deepEqual(d.bijlagen.map(b => b.naam), ['rem.png'], 'alleen de foto\'s die de klant zelf stuurde');
    assert.equal(d.mag_annuleren, true);
    assert.equal(d.mag_garantie, false);
    // De klant ziet welke kortingscode er op de prijsindicatie zit (en hoeveel).
    assert.deepEqual([d.kortingscode, d.korting_cent], [null, 0]);
    await db.q(`UPDATE aanvragen SET kortingscode='WELKOM10', korting_cent=250 WHERE id=$1`, [a.id]);
    const metKorting = (await haal(`/aanvragen/${nummerA}`, 'ans')).data;
    assert.deepEqual([metKorting.kortingscode, metKorting.korting_cent], ['WELKOM10', 250]);
    const tekst = JSON.stringify(d);
    for (const geheim of ['Geheime memo', 'instructies', 'token', 'memos']) assert.ok(!tekst.includes(geheim), `niet in de details: ${geheim}`);
    const beeld = await roep(`/api/account/aanvragen/${nummerA}/bijlagen/${foto.id}`, { als: 'ans' });
    assert.deepEqual([beeld.status, beeld.type, beeld.kop.get('x-content-type-options')], [200, 'image/png', 'nosniff']);

    // Garantie: niet op een lopende reparatie; wel op de afgeronde, met een foto erbij, en de klant ziet de stand.
    assert.equal((await stuur(`/aanvragen/${nummerA}/garantie`, { omschrijving: 'De rem piept alweer erg' }, 'ans')).status, 409);
    assert.equal((await stuur(`/aanvragen/${af.nummer}/garantie`, { omschrijving: 'kort' }, 'ans')).status, 400);
    const g = await stuur(`/aanvragen/${af.nummer}/garantie`, { omschrijving: 'De rem piept alweer erg' }, 'ans');
    assert.equal(g.status, 201);
    assert.equal(g.data.status, 'nieuw');
    assert.equal((await stuur(`/aanvragen/${af.nummer}/garantie`, { omschrijving: 'Nog een keer hetzelfde' }, 'ans')).status, 409, 'één lopende garantieaanvraag per reparatie');
    const up = await roep(`/api/account/garantie/${g.data.id}/bijlagen`, { als: 'ans', ruw: PNG, kop: { 'Content-Type': 'image/png', 'X-Bestandsnaam': 'piep.png' } });
    assert.equal(up.status, 201);
    const gl = (await haal('/garantie', 'ans')).data;
    assert.deepEqual(gl.map(x => [x.nummer, x.status, x.bijlagen.length]), [[af.nummer, 'nieuw', 1]]);
    assert.equal((await haal(`/aanvragen/${af.nummer}`, 'ans')).data.garantieaanvragen.length, 1);
    await db.q(`UPDATE garantieaanvragen SET status='in_behandeling' WHERE id=$1`, [g.data.id]);
    assert.equal((await roep(`/api/account/garantie/${g.data.id}/bijlagen`, { als: 'ans', ruw: PNG, kop: { 'Content-Type': 'image/png' } })).status, 409, 'na het begin van de behandeling niet meer');
    // Toegekend: de klant ziet het nummer van de reparatie onder garantie, maar nooit een aanvraag van een ander.
    assert.equal(gl[0].nieuwe_nummer, null);
    await db.q(`UPDATE garantieaanvragen SET nieuwe_aanvraag_id=$2 WHERE id=$1`, [g.data.id, a.id]);
    assert.equal((await haal('/garantie', 'ans')).data[0].nieuwe_nummer, nummerA);
    const [vreemd] = await db.q(`SELECT id FROM aanvragen WHERE klant_id IS DISTINCT FROM (SELECT klant_id FROM garantieaanvragen WHERE id=$1) LIMIT 1`, [g.data.id]);
    if (vreemd) {
      await db.q(`UPDATE garantieaanvragen SET nieuwe_aanvraag_id=$2 WHERE id=$1`, [g.data.id, vreemd.id]);
      assert.equal((await haal('/garantie', 'ans')).data[0].nieuwe_nummer, null, 'aanvraag van een ander: geen nummer');
    }
    await db.q(`UPDATE garantieaanvragen SET nieuwe_aanvraag_id=NULL WHERE id=$1`, [g.data.id]);

    // Annuleren.
    const ann = await stuur(`/aanvragen/${nummerA}/annuleren`, {}, 'ans');
    assert.equal(ann.status, 200);
    assert.equal((await aanvragen.haalAanvraag(a.id)).status, 'geannuleerd');
    assert.equal((await stuur(`/aanvragen/${nummerA}/annuleren`, {}, 'ans')).status, 409);
    assert.equal((await stuur(`/aanvragen/${af.nummer}/annuleren`, {}, 'ans')).status, 409, 'afgerond: niet meer');
  });

  await t.test('fietsen: toevoegen, wijzigen, verwijderen (niet met een lopende reparatie), met geschiedenis', async () => {
    assert.equal((await stuur('/fietsen', { kleur: 'rood' }, 'bram')).status, 400);
    assert.equal((await stuur('/fietsen', { merk: 'x'.repeat(81) }, 'bram')).status, 400);
    const f = await stuur('/fietsen', { merk: 'Batavus', model: 'Finez', type: 'e-bike', framenummer: 'AB123' }, 'bram');
    assert.equal(f.status, 201);
    fietsB = f.data.id;
    assert.equal((await roep(`/api/account/fietsen/${fietsB}`, { method: 'PATCH', body: { kleur: 'blauw' }, als: 'bram' })).status, 200);
    // Bram vraagt een reparatie aan voor deze fiets: verwijderen kan dan even niet.
    const [bram] = await db.q(`SELECT id FROM klanten WHERE email='bram@example.com'`);
    const r = await aanvragen.maakAanvraag(formulier('Bram Bos', 'x@x.nl', { fietsen: [{ fiets_id: fietsB, klacht: 'Accu laadt niet' }] }), { bron: 'klant', klantId: bram.id });
    const lijst = (await haal('/fietsen', 'bram')).data;
    const fiets = lijst.find(x => x.id === fietsB);
    assert.deepEqual([fiets.kleur, fiets.lopend, fiets.geschiedenis.map(x => x.nummer)], ['blauw', true, [r.nummer]]);
    const weg = await roep(`/api/account/fietsen/${fietsB}`, { method: 'DELETE', als: 'bram' });
    assert.equal(weg.status, 409);
    assert.match(weg.data.fout, new RegExp(r.nummer));
    await aanvragen.zetStatus(r.id, 'geannuleerd', { door: 'kantoor' });
    assert.equal((await roep(`/api/account/fietsen/${fietsB}`, { method: 'DELETE', als: 'bram' })).status, 200);
    assert.ok(!(await haal('/fietsen', 'bram')).data.some(x => x.id === fietsB));
    // Een nieuwe voor de toegangstests hieronder.
    fietsB = (await stuur('/fietsen', { merk: 'Sparta' }, 'bram')).data.id;
  });

  await t.test('niets van een ander: reparatie, fiets, bijlage en garantie van klant B geven 404 voor klant A', async () => {
    const [bram] = await db.q(`SELECT id FROM klanten WHERE email='bram@example.com'`);
    const [b] = await db.q('SELECT id FROM aanvragen WHERE nummer=$1', [nummerB]);
    await aanvragen.zetStatus(b.id, 'goedgekeurd', { door: 'kantoor' });
    await aanvragen.zetStatus(b.id, 'afgerond', { door: 'kantoor' });
    const { bewaarBijlage } = await import('../src/opslag.js');
    bijlageB = (await bewaarBijlage(PNG, { aanvraagId: b.id, naam: 'bram.png', door: 'Bram', rol: 'klant' })).id;
    garantieB = (await stuur(`/aanvragen/${nummerB}/garantie`, { omschrijving: 'Mijn rem piept weer' }, 'bram')).data.id;
    assert.ok(garantieB);
    const gbijlage = (await roep(`/api/account/garantie/${garantieB}/bijlagen`, { als: 'bram', ruw: PNG, kop: { 'Content-Type': 'image/png' } })).data.id;

    const pogingen = [
      haal(`/aanvragen/${nummerB}`, 'ans'),
      haal(`/aanvragen/${nummerB}/bijlagen/${bijlageB}`, 'ans'),
      haal(`/aanvragen/${nummerA}/bijlagen/${bijlageB}`, 'ans'), // eigen aanvraag, bijlage van een ander
      stuur(`/aanvragen/${nummerB}/annuleren`, {}, 'ans'),
      stuur(`/aanvragen/${nummerB}/garantie`, { omschrijving: 'Ik doe alsof ik Bram ben' }, 'ans'),
      roep(`/api/account/fietsen/${fietsB}`, { method: 'PATCH', body: { merk: 'Gestolen' }, als: 'ans' }),
      roep(`/api/account/fietsen/${fietsB}`, { method: 'DELETE', als: 'ans' }),
      haal(`/garantie/${garantieB}/bijlagen/${gbijlage}`, 'ans'),
      roep(`/api/account/garantie/${garantieB}/bijlagen`, { als: 'ans', ruw: PNG, kop: { 'Content-Type': 'image/png' } }),
      roep(`/api/account/garantie/${garantieB}/bijlagen/${gbijlage}`, { method: 'DELETE', als: 'ans' }),
    ];
    for (const [i, p] of (await Promise.all(pogingen)).entries()) assert.equal(p.status, 404, `poging ${i}`);
    assert.ok(!(await haal('/fietsen', 'ans')).data.some(f => f.id === fietsB));
    assert.ok(!(await haal('/garantie', 'ans')).data.some(g => g.id === garantieB));
    assert.ok(!JSON.stringify((await haal('/aanvragen', 'ans')).data).includes(nummerB));
    // Een klant-id in het verzoek doet niets.
    await stuur('/fietsen', { merk: 'Koga', klant_id: bram.id }, 'ans');
    assert.ok(!(await haal('/fietsen', 'bram')).data.some(f => f.merk === 'Koga'));
    // Bram zelf kan alles nog.
    assert.equal((await haal(`/garantie/${garantieB}/bijlagen/${gbijlage}`, 'bram')).status, 200);
    assert.equal((await haal(`/aanvragen/${nummerB}/bijlagen/${bijlageB}`, 'bram')).status, 200);
  });

  await t.test('mijn gegevens: wijzigen, taal (Engels), wachtwoord, abonnement, overal uitloggen, verwijderverzoek', async () => {
    const [ans] = await db.q(`SELECT id FROM klanten WHERE email='ans@example.com'`);
    await db.q(`INSERT INTO abonnementen (klant_id, plan, status, bron, sinds) VALUES ($1,'Onderhoud Plus','actief','kantoor','2026-03-01')`, [ans.id]);
    assert.equal((await stuur('/ik', { postcode: '12' }, 'ans')).status, 400);
    assert.equal((await stuur('/ik', { naam: '' }, 'ans')).status, 400);
    assert.equal((await stuur('/ik', { telefoon: 'bel me' }, 'ans')).status, 400);
    const w = await stuur('/ik', { naam: 'Ans Akker', telefoon: '06 1234 5678', straat: 'Javaplein', huisnummer: '21', postcode: '1095 cj', plaats: 'Amsterdam', whatsapp_toestemming: true, taal: 'en', email: 'nep@example.com' }, 'ans');
    assert.equal(w.status, 200);
    const ik = (await haal('/ik', 'ans')).data;
    assert.deepEqual([ik.naam, ik.postcode, ik.taal, ik.whatsapp_toestemming, ik.email], ['Ans Akker', '1095CJ', 'en', true, 'ans@example.com'], 'e-mail gaat niet via deze route');
    assert.deepEqual(ik.abonnementen.map(a => [a.plan, a.status]), [['Onderhoud Plus', 'actief']]);
    assert.equal((await stuur('/ik', { postcode: '12' }, 'ans')).data.fout, 'Enter a valid Dutch postcode, for example 1012 AB.', 'meldingen in de taal van de klant');
    assert.equal((await haal('/aanvragen', 'ans')).data.geschiedenis[0].klant_status.code, 'afgerond');

    // Wachtwoord wijzigen met het huidige.
    assert.equal((await stuur('/ik/wachtwoord', { huidig: 'fout-fout-fout', nieuw: 'ans-derde-wachtwoord' }, 'ans')).status, 400);
    const ww = await stuur('/ik/wachtwoord', { huidig: 'ans-nieuw-wachtwoord', nieuw: 'ans-derde-wachtwoord' }, 'ans');
    assert.equal(ww.status, 200);
    koek.ans = ww.cookie;
    // Overal uitloggen: ook deze sessie, en een tweede.
    const tweede = (await stuur('/inloggen', { email: 'ans@example.com', wachtwoord: 'ans-derde-wachtwoord' })).cookie;
    assert.equal((await stuur('/ik/overal-uitloggen', { wachtwoord: 'fout-fout-fout' }, 'ans')).status, 400);
    assert.equal((await stuur('/ik/overal-uitloggen', { wachtwoord: 'ans-derde-wachtwoord' }, 'ans')).status, 200);
    assert.equal((await roep('/api/account/ik', { kop: { Cookie: tweede } })).status, 401);
    assert.equal((await haal('/ik', 'ans')).status, 401);
    koek.ans = (await stuur('/inloggen', { email: 'ans@example.com', wachtwoord: 'ans-derde-wachtwoord' })).cookie;

    // Verzoek om het account te verwijderen: een melding voor kantoor, niets gewist; twee keer geeft één melding.
    assert.equal((await stuur('/ik/verwijderen', { toelichting: 'Ik verhuis' }, 'ans')).status, 200);
    assert.equal((await stuur('/ik/verwijderen', {}, 'ans')).status, 200);
    const meldingen = await db.q(`SELECT rol, tekst FROM meldingen WHERE tekst LIKE 'Verzoek om account te verwijderen%'`);
    assert.equal(meldingen.length, 1);
    assert.match(meldingen[0].tekst, /Ik verhuis/);
    assert.ok((await haal('/ik', 'ans')).data.verwijderverzoek_op);
    assert.equal((await haal('/ik', 'ans')).status, 200, 'het account bestaat nog');
  });

  await t.test('e-mailadres wijzigen: bevestigen op het nieuwe adres, melding op het oude', async () => {
    assert.equal((await stuur('/ik/email', { email: 'nieuw@example.com', wachtwoord: 'fout-fout-fout' }, 'ans')).status, 400);
    assert.equal((await stuur('/ik/email', { email: 'nieuw@example.com', wachtwoord: 'ans-derde-wachtwoord' }, 'ans')).status, 200);
    const m = await mailAan('nieuw@example.com');
    assert.match(m.onderwerp, /Confirm your new email address/, 'Ans staat op Engels');
    assert.ok(m.code && m.t);
    assert.equal((await stuur('/email-bevestigen', { code: m.code, t: m.t.slice(0, -2) + 'xx' })).status, 400, 'een vervalst bewijs telt niet');
    // Een bewijs met een ander adres erin, bij dezelfde code: de handtekening klopt dan niet.
    assert.equal((await haal('/ik', 'ans')).data.email, 'ans@example.com', 'tot bevestigen blijft het oude adres');
    // Ans bevestigt in de browser waarin ze is ingelogd: die sessie wordt vernieuwd. Een sessie van vóór de wijziging
    // (bijvoorbeeld op een ander apparaat) is daarna ongeldig, net als links die nog naar het oude adres zijn gestuurd.
    koek.ansOud = koek.ans;
    await stuur('/wachtwoord-vergeten', { email: 'ans@example.com' });
    const oudeLink = await mailAan('ans@example.com');
    const ok = await stuur('/email-bevestigen', { code: m.code, t: m.t }, 'ans');
    assert.equal(ok.status, 200);
    assert.ok(ok.cookie, 'de eigen sessie is vernieuwd');
    koek.ans = ok.cookie;
    assert.equal((await haal('/ik', 'ans')).data.email, 'nieuw@example.com');
    assert.equal((await haal('/ik', 'ansOud')).status, 401, 'een sessie van voor de wijziging werkt niet meer');
    assert.equal((await stuur('/wachtwoord-kiezen', { soort: 'vergeten', code: oudeLink.code, wachtwoord: 'gekaapt-wachtwoord-1' })).status, 400, 'de link in de oude mailbox is vervallen');
    assert.match((await mailAan('ans@example.com')).onderwerp, /email address has changed/);
    assert.equal((await stuur('/inloggen', { email: 'nieuw@example.com', wachtwoord: 'ans-derde-wachtwoord' })).status, 200);
    // Naar een adres dat al bij een ander hoort: pas bij bevestigen geweigerd.
    assert.equal((await stuur('/ik/email', { email: 'bram@example.com', wachtwoord: 'ans-derde-wachtwoord' }, 'ans')).status, 200);
    const m2 = await mailAan('bram@example.com');
    assert.equal((await stuur('/email-bevestigen', { code: m2.code, t: m2.t })).status, 409);
  });

  await t.test('geen mailtekst met code in de tabel berichten', async () => {
    const rijen = await db.q(`SELECT tekst FROM berichten WHERE soort='account'`); // alleen de accountmails; berichten over een aanvraag hebben hun eigen soort
    assert.ok(rijen.length > 5);
    assert.ok(rijen.every(r => r.tekst == null));
  });
});
