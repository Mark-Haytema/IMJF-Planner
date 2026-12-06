// Portaal v2, partnerportaal (src/routes/partner.js): aanmelden, inloggen (ook als partner die nog niet actief is),
// wachtwoord kiezen met de code uit de mail, werkorders aanmaken met bijlagen, de lijst met filters, CSV, één werkorder,
// bericht aan kantoor, annuleren, het bedrijf. En vooral: een partner ziet nooit iets van een andere partner (404).
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg.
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
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-partner-'));
process.env.UPLOAD_MAP = UPLOADS;

let server, basis, db, tijd, aanvragen, accounts;
const koek = {};
const ids = {};

async function roep(pad, { method, body, als, ruw, kop = {} } = {}) {
  const headers = { ...kop };
  if (body && !ruw) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = koek[als];
  const res = await fetch(basis + pad, { method: method || (body || ruw ? 'POST' : 'GET'), headers, body: ruw ?? (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, kop: res.headers, data: type.includes('json') ? await res.json() : await res.text(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const post = (pad, body, als) => roep(pad, { als, method: 'POST', body: body || {} });
const haal = (pad, als) => roep(pad, { als });
async function inloggen(wie, email, ww) {
  const r = await post('/api/partner/inloggen', { email, wachtwoord: ww });
  assert.equal(r.status, 200, `inloggen ${email}: ${JSON.stringify(r.data)}`);
  koek[wie] = r.cookie;
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const ADRES = { straat: 'Bijlmerdreef', huisnummer: '100', postcode: '1102 CT', plaats: 'Amsterdam', lat: 52.3186, lon: 4.9545 };
const werkorder = (over = {}) => ({
  soort: 'op_locatie', klant: { naam: 'Eva Jansen', telefoon: '06-12345678', email: 'eva@example.com' }, adres: ADRES,
  fietsen: [{ merk: 'Gazelle', model: 'Orange', type: 'Stadsfiets', klacht: 'Achterrem piept' }], kenmerk: 'KET-1', ...over,
});
const AANMELDING = {
  bedrijfsnaam: 'Bakfietsverhuur Noord', kvk: '12345678', soort: 'verhuur', straat: 'Buiksloterweg', huisnummer: '5', postcode: '1031 CC', plaats: 'Amsterdam',
  naam: 'Nina Noord', email: 'nina@example.com', telefoon: '020 123 4567', aantallen: '5_20', wachtwoord: 'een-lang-wachtwoord',
};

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
  [aanvragen, accounts] = await Promise.all(['aanvragen', 'accounts'].map(m => import(`../src/${m}.js`)));
  // Twee actieve partners: A (De Ketting, Petra) en B (Leasefiets Noord, Lars).
  for (const [k, naam, gnaam, email, ww] of [['a', 'Fietsenzaak De Ketting', 'Petra Partner', 'petra@example.com', 'demo-partner-1'], ['b', 'Leasefiets Noord', 'Lars Lease', 'lars@example.com', 'demo-partner-2']]) {
    const [p] = await db.q(`INSERT INTO partners (naam, kvk, contact_naam, contact_email, status) VALUES ($1,'87654321',$2,$3,'actief') RETURNING id`, [naam, gnaam, email]);
    const [g] = await db.q(`INSERT INTO partner_gebruikers (partner_id, naam, email) VALUES ($1,$2,$3) RETURNING id`, [p.id, gnaam, email]);
    await accounts.zetWachtwoord('partner', g.id, ww);
    ids[k] = { partner_id: p.id, gebruiker_id: g.id };
  }
  await inloggen('petra', 'petra@example.com', 'demo-partner-1');
  await inloggen('lars', 'lars@example.com', 'demo-partner-2');
});
after(async () => {
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

const metDb = { skip: !heeftDb && 'DATABASE_URL niet gezet' };

test('zonder sessie: 401 op alles achter de inlog; fout wachtwoord geeft 401', metDb, async () => {
  for (const pad of ['/ik', '/overzicht', '/werkorders', '/werkorders.csv', '/werkorders/1', '/bedrijf', '/eindklanten', '/postcode?postcode=1102CT'])
    assert.equal((await haal(`/api/partner${pad}`)).status, 401, pad);
  assert.equal((await post('/api/partner/werkorders', werkorder())).status, 401);
  assert.equal((await post('/api/partner/inloggen', { email: 'petra@example.com', wachtwoord: 'fout-wachtwoord' })).status, 401);
  // Een klantcookie of kantoorcookie met dezelfde inhoud is geen partnercookie.
  assert.equal((await roep('/api/partner/ik', { kop: { Cookie: koek.petra.replace(/^partner=/, 'klant=') } })).status, 401);
  assert.deepEqual((await haal('/api/partner/ik', 'petra')).data, { naam: 'Petra Partner', email: 'petra@example.com', partner_naam: 'Fietsenzaak De Ketting' });
});

test('aanmelden: velden worden gecontroleerd, de partner wordt aangevraagd, en het verraadt niet of een adres bekend is', metDb, async () => {
  const fout = await post('/api/partner/aanmelden', { ...AANMELDING, kvk: '123', postcode: 'abc', wachtwoord: 'kort' });
  assert.equal(fout.status, 400);
  assert.deepEqual(Object.keys(fout.data.velden).sort(), ['kvk', 'postcode', 'wachtwoord']);
  const goed = await post('/api/partner/aanmelden', AANMELDING);
  assert.equal(goed.status, 201);
  assert.equal(goed.cookie, undefined, 'aanmelden logt niet in');
  const [p] = await db.q(`SELECT p.*, g.wachtwoord_hash IS NOT NULL AS ww FROM partners p JOIN partner_gebruikers g ON g.partner_id=p.id WHERE g.email='nina@example.com'`);
  assert.deepEqual([p.naam, p.kvk, p.status, p.postcode, p.contact_telefoon, p.ww], ['Bakfietsverhuur Noord', '12345678', 'aangevraagd', '1031CC', '020 123 4567', true]);
  assert.match(p.notitie, /Verhuurder.*5 tot 20 per maand/);
  // Nog een keer met hetzelfde adres (ook een bekend adres van een actieve partner): hetzelfde antwoord, niets erbij.
  for (const email of ['nina@example.com', 'PETRA@example.com']) {
    const nog = await post('/api/partner/aanmelden', { ...AANMELDING, email, bedrijfsnaam: 'Iets anders' });
    assert.deepEqual([nog.status, nog.data], [201, { ok: true }]);
  }
  assert.equal((await db.q(`SELECT count(*)::int AS n FROM partners WHERE naam='Iets anders'`))[0].n, 0);
  // Lokveld ingevuld: hetzelfde antwoord, maar er gebeurt niets.
  const robot = await post('/api/partner/aanmelden', { ...AANMELDING, email: 'robot@example.com', website: 'http://spam.example' });
  assert.equal(robot.status, 201);
  assert.equal((await db.q(`SELECT count(*)::int AS n FROM partner_gebruikers WHERE email='robot@example.com'`))[0].n, 0);
  // Er is per mail laten weten wat er gebeurde (zonder de tekst te bewaren: geen SMTP in de test).
  assert.ok((await db.q(`SELECT count(*)::int AS n FROM berichten WHERE soort='account' AND aan='nina@example.com'`))[0].n >= 2);
});

test('inloggen als partner die nog niet actief is: inloggen lukt, de rest geeft 403 met uitleg (de wachtpagina)', metDb, async () => {
  await inloggen('nina', 'nina@example.com', 'een-lang-wachtwoord');
  const ik = await haal('/api/partner/ik', 'nina');
  assert.equal(ik.status, 403);
  assert.match(ik.data.fout, /wordt nog beoordeeld/);
  assert.equal((await post('/api/partner/werkorders', werkorder(), 'nina')).status, 403);
  assert.equal((await haal('/api/partner/werkorders', 'nina')).status, 403);
  // Uitloggen kan altijd.
  const uit = await post('/api/partner/uitloggen', {}, 'nina');
  assert.match(uit.kop.get('set-cookie'), /partner=;.*Max-Age=0/);
  // Kantoor zet hem op actief: dezelfde sessie mag nu verder.
  await db.q(`UPDATE partners SET status='actief' WHERE naam='Bakfietsverhuur Noord'`);
  assert.equal((await haal('/api/partner/ik', 'nina')).status, 200);
  await db.q(`UPDATE partners SET status='geblokkeerd' WHERE naam='Bakfietsverhuur Noord'`);
  assert.match((await haal('/api/partner/ik', 'nina')).data.fout, /geblokkeerd/);
});

test('wachtwoord kiezen met de code uit de mail (vergeten of uitnodiging van kantoor)', metDb, async () => {
  assert.deepEqual((await post('/api/partner/wachtwoord-vergeten', { email: 'onbekend@example.com' })).data, { ok: true });
  assert.deepEqual((await post('/api/partner/wachtwoord-vergeten', { email: 'lars@example.com' })).data, { ok: true });
  // Een uitnodiging zoals kantoor die maakt: een nieuwe collega van A zonder wachtwoord.
  const [g] = await db.q(`INSERT INTO partner_gebruikers (partner_id, naam, email) VALUES ($1, 'Pim Collega', 'pim@example.com') RETURNING id`, [ids.a.partner_id]);
  const code = await accounts.maakCode('partner', g.id, 'wachtwoord_vergeten');
  const kort = await post('/api/partner/wachtwoord-instellen', { code, wachtwoord: 'kort' });
  assert.equal(kort.status, 400, 'een te kort wachtwoord');
  const goed = await post('/api/partner/wachtwoord-instellen', { code, wachtwoord: 'pim-zijn-wachtwoord' });
  assert.equal(goed.status, 200, 'de code is na een te kort wachtwoord nog bruikbaar');
  koek.pim = goed.cookie;
  assert.equal((await haal('/api/partner/ik', 'pim')).data.partner_naam, 'Fietsenzaak De Ketting');
  assert.equal((await post('/api/partner/wachtwoord-instellen', { code, wachtwoord: 'nog-een-wachtwoord' })).status, 400, 'een code werkt één keer');
  assert.equal((await post('/api/partner/wachtwoord-instellen', { code: 'x'.repeat(32), wachtwoord: 'nog-een-wachtwoord' })).status, 400);
  // Een klantcode is geen partnercode.
  const [k] = await db.q(`INSERT INTO klanten (email, naam) VALUES ('kl@example.com', 'Klant') RETURNING id`);
  const klantcode = await accounts.maakCode('klant', k.id, 'wachtwoord_vergeten');
  assert.equal((await post('/api/partner/wachtwoord-instellen', { code: klantcode, wachtwoord: 'nog-een-wachtwoord' })).status, 400);
});

test('werkorder aanmaken: velden gecontroleerd, partner uit de sessie, bijlagen uit het formulier, kenmerk bewaard', metDb, async () => {
  const leeg = await post('/api/partner/werkorders', werkorder({ klant: { naam: '' }, fietsen: [{ merk: 'Gazelle' }], adres: {} }), 'petra');
  assert.equal(leeg.status, 400);
  assert.deepEqual(Object.keys(leeg.data.velden).sort(), ['huisnummer', 'klacht_0', 'naam', 'plaats', 'postcode', 'straat', 'telefoon']);

  const concept = 'formulier-van-petra-0001';
  const up = await roep(`/api/partner/upload?concept=${concept}`, { als: 'petra', ruw: PNG, kop: { 'Content-Type': 'image/png', 'X-Bestandsnaam': 'schade.png' } });
  assert.equal(up.status, 201);
  // Een tweede bestand, en weer weg: alleen met het juiste concept.
  const up2 = await roep(`/api/partner/upload?concept=${concept}`, { als: 'petra', ruw: PNG, kop: { 'Content-Type': 'image/png' } });
  assert.equal((await roep(`/api/partner/upload/${up2.data.id}?concept=ander-concept-0000001`, { als: 'petra', method: 'DELETE' })).status, 404);
  assert.equal((await roep(`/api/partner/upload/${up2.data.id}?concept=${concept}`, { als: 'petra', method: 'DELETE' })).status, 200);

  // Een partner_id of partner in het verzoek telt niet: de partner komt uit de sessie.
  const r = await post('/api/partner/werkorders', { ...werkorder({ fast_lane: true, opmerking: 'Sleutel bij de buren', concept }), partner_id: ids.b.partner_id, partner: ids.b, bron: 'kantoor' }, 'petra');
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.aantal_bijlagen, 1);
  ids.wa = r.data.id; ids.wa_nummer = r.data.nummer;
  const [a] = await db.q('SELECT * FROM aanvragen WHERE id=$1', [r.data.id]);
  assert.deepEqual([a.bron, a.partner_id, a.partner_gebruiker_id, a.extra.kenmerk, a.instructies, a.fast_lane, a.status],
    ['partner', ids.a.partner_id, ids.a.gebruiker_id, 'KET-1', 'Sleutel bij de buren', true, 'nieuw']);
  // Werkplaats: geen adres nodig, de naam mag leeg (dan de partner zelf).
  const wp = await post('/api/partner/werkorders', { soort: 'werkplaats', klant: {}, fietsen: [{ merk: 'Trek', klacht: 'Grote beurt' }, { merk: 'Cube', klacht: 'Ketting' }], kenmerk: '=HYPERLINK("x")' }, 'petra');
  assert.equal(wp.status, 201, JSON.stringify(wp.data));
  ids.wp = wp.data.id;
  const [w] = await db.q('SELECT naam, postcode FROM aanvragen WHERE id=$1', [wp.data.id]);
  assert.deepEqual([w.naam, w.postcode], ['Fietsenzaak De Ketting', null]);
  // Lars maakt er ook een.
  const b = await post('/api/partner/werkorders', werkorder({ klant: { naam: 'Bert Berends', telefoon: '0687654321' }, kenmerk: 'LEASE-9' }), 'lars');
  assert.equal(b.status, 201);
  ids.wb = b.data.id; ids.wb_nummer = b.data.nummer;
});

test('een partner ziet niets van een andere partner: werkorder, bijlage, CSV, eindklanten, bericht en annuleren', metDb, async () => {
  const [bijlage] = await db.q('SELECT id FROM bijlagen WHERE aanvraag_id=$1', [ids.wa]);
  // Lars (B) vraagt de werkorder en de bijlage van Petra (A) op.
  assert.equal((await haal(`/api/partner/werkorders/${ids.wa}`, 'lars')).status, 404);
  assert.equal((await haal(`/api/partner/werkorders/${ids.wa}/bijlagen/${bijlage.id}`, 'lars')).status, 404);
  // Ook niet via zijn eigen werkorder met de bijlage van een ander.
  assert.equal((await haal(`/api/partner/werkorders/${ids.wb}/bijlagen/${bijlage.id}`, 'lars')).status, 404);
  assert.equal((await post(`/api/partner/werkorders/${ids.wa}/bericht`, { tekst: 'hallo' }, 'lars')).status, 404);
  assert.equal((await post(`/api/partner/werkorders/${ids.wa}/annuleren`, {}, 'lars')).status, 404);
  assert.equal((await roep(`/api/partner/werkorders/${ids.wa}/bijlagen`, { als: 'lars', ruw: PNG, kop: { 'Content-Type': 'image/png' } })).status, 404);
  assert.equal((await haal('/api/partner/werkorders/abc', 'lars')).status, 404);
  // De lijst, de CSV en de eindklanten van B bevatten alleen B.
  const lijst = await haal('/api/partner/werkorders', 'lars');
  assert.deepEqual(lijst.data.werkorders.map(x => x.id), [ids.wb]);
  const csvB = await haal('/api/partner/werkorders.csv', 'lars');
  assert.equal(csvB.status, 200);
  assert.ok(csvB.data.includes(ids.wb_nummer) && !csvB.data.includes(ids.wa_nummer) && !csvB.data.includes('Eva Jansen'));
  const zoekB = await haal('/api/partner/werkorders.csv?zoek=Eva', 'lars');
  assert.equal(zoekB.data.trim().split('\r\n').length, 1, 'alleen de kop');
  const eindB = await haal('/api/partner/eindklanten?zoek=Eva', 'lars');
  assert.deepEqual(eindB.data, []);
  assert.deepEqual((await haal('/api/partner/eindklanten', 'lars')).data.map(k => k.naam), ['Bert Berends']);
  // Petra ziet haar eigen bijlage wel, met het opgeslagen soort en nosniff.
  const b = await haal(`/api/partner/werkorders/${ids.wa}/bijlagen/${bijlage.id}`, 'petra');
  assert.deepEqual([b.status, b.type, b.kop.get('x-content-type-options')], [200, 'image/png', 'nosniff']);
});

test('lijst: filters, zoeken op nummer, kenmerk, naam en postcode, bladeren; CSV met bescherming tegen formules', metDb, async () => {
  const zoek = async (q, als = 'petra') => (await haal(`/api/partner/werkorders?${q}`, als)).data;
  assert.equal((await zoek('')).totaal, 2);
  assert.deepEqual((await zoek('zoek=KET-1')).werkorders.map(x => x.id), [ids.wa]);
  assert.deepEqual((await zoek(`zoek=${ids.wa_nummer}`)).werkorders.map(x => x.id), [ids.wa]);
  assert.deepEqual((await zoek('zoek=eva')).werkorders.map(x => x.id), [ids.wa]);
  assert.deepEqual((await zoek('zoek=1102 ct')).werkorders.map(x => x.id), [ids.wa]);
  assert.deepEqual((await zoek('soort=werkplaats')).werkorders.map(x => x.id), [ids.wp]);
  assert.equal((await zoek('groep=nieuw')).totaal, 2);
  assert.equal((await zoek('groep=afgerond')).totaal, 0);
  assert.equal((await zoek('van=2026-11-16&tot=2026-11-16')).totaal, 2);
  assert.equal((await zoek('van=2026-11-17')).totaal, 0);
  const p1 = await zoek('per=5&pagina=1');
  assert.deepEqual([p1.werkorders.length, p1.pagina], [2, 1]);
  assert.equal((await zoek('per=5&pagina=2')).werkorders.length, 0);
  const rij = (await zoek(`zoek=${ids.wa_nummer}`)).werkorders[0];
  assert.deepEqual([rij.kenmerk, rij.status_partner.tekst, rij.fietsen.length, rij.ingediend_door], ['KET-1', 'Nieuw', 1, 'Petra Partner']);

  const csv = await haal('/api/partner/werkorders.csv', 'petra');
  assert.match(csv.type, /text\/csv/);
  assert.match(csv.kop.get('content-disposition'), /attachment; filename="werkorders-2026-11-16\.csv"/);
  assert.ok(csv.data.replace(/^\uFEFF/, '').startsWith('"Nummer";"Kenmerk"'), 'de kop (fetch haalt de BOM al weg)');
  assert.ok(csv.data.includes(`"'=HYPERLINK(""x"")"`), 'een formule in een veld wordt tekst');
  assert.ok(csv.data.includes('"Trek: Grote beurt | Cube: Ketting"'), 'de klachten staan erin');
  const { csvVeld } = await import('../src/routes/partner.js');
  assert.deepEqual(['=1+1', '+31612', '-2', '@SOM', '\tx', 'gewoon', 'a"b', null].map(csvVeld), [`"'=1+1"`, `"'+31612"`, `"'-2"`, `"'@SOM"`, `"'\tx"`, '"gewoon"', '"a""b"', '""']);
});

test('één werkorder: details voor de partner zonder interne gegevens; bericht aan kantoor; bijlage toevoegen', metDb, async () => {
  await aanvragen.voegMemoToe(ids.wa, 'Interne memo van kantoor', { door: 'Karin' });
  const d = (await haal(`/api/partner/werkorders/${ids.wa}`, 'petra')).data;
  assert.equal(d.nummer, ids.wa_nummer);
  assert.equal(d.kenmerk, 'KET-1');
  for (const weg of ['instructies', 'memos', 'token', 'klant_id', 'prijsindicatie_cent', 'oud_id']) assert.equal(d[weg], undefined, weg);
  assert.match(d.status_url, /\/status\/[a-f0-9]{32}$/);
  assert.deepEqual([d.mag_annuleren, d.mag_aanvullen, d.bijlagen.length, d.fietsen[0].klacht], [true, true, 1, 'Achterrem piept']);

  const leeg = await post(`/api/partner/werkorders/${ids.wa}/bericht`, { tekst: '  ' }, 'petra');
  assert.equal(leeg.status, 400);
  const bericht = await post(`/api/partner/werkorders/${ids.wa}/bericht`, { tekst: 'Klant is na 17 uur thuis' }, 'petra');
  assert.equal(bericht.status, 201);
  // Kantoor ziet het in het logboek; de eindklant op de statuspagina niet; de partner zelf wel.
  const kantoor = await aanvragen.aanvraagDetails(ids.wa, { voor: 'kantoor' });
  assert.ok(kantoor.logboek.some(r => r.tekst.includes('na 17 uur') && r.rol === 'partner'));
  const klant = await aanvragen.aanvraagDetails(ids.wa, { voor: 'klant' });
  assert.ok(!klant.logboek.some(r => r.tekst.includes('na 17 uur')));
  const nu = (await haal(`/api/partner/werkorders/${ids.wa}`, 'petra')).data;
  assert.ok(nu.logboek.some(r => r.tekst.includes('na 17 uur')));

  const extra = await roep(`/api/partner/werkorders/${ids.wa}/bijlagen`, { als: 'petra', ruw: PNG, kop: { 'Content-Type': 'image/png', 'X-Bestandsnaam': 'framenummer.png' } });
  assert.equal(extra.status, 201);
  const svg = await roep(`/api/partner/werkorders/${ids.wa}/bijlagen`, { als: 'petra', ruw: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), kop: { 'Content-Type': 'image/svg+xml' } });
  assert.equal(svg.status, 415);
});

test('overzicht: tellers en wat aandacht vraagt (in afwachting met reden, afgewezen)', metDb, async () => {
  await aanvragen.zetStatus(ids.wp, 'afwachting', { door: 'Karin', rol: 'kantoor', afwachting_reden: 'informatie', reden: 'Welke maat band?' });
  const o = (await haal('/api/partner/overzicht', 'petra')).data;
  assert.deepEqual(o.tellers, { nieuw: 1, behandeling: 1, ingepland: 0, werkplaats: 0, klaar_deze_maand: 0 });
  assert.equal(o.totaal, 2);
  assert.deepEqual(o.aandacht.map(a => [a.id, a.wacht_reden, a.reden]), [[ids.wp, 'Wacht op informatie', 'Welke maat band?']]);
  // Goedgekeurd en in de werkplaats.
  await aanvragen.zetStatus(ids.wp, 'goedgekeurd', { door: 'Karin', rol: 'kantoor' });
  const [f] = await db.q('SELECT id FROM aanvraag_fietsen WHERE aanvraag_id=$1 ORDER BY id LIMIT 1', [ids.wp]);
  await aanvragen.zetFase(f.id, 'ingenomen', { door: 'Wim', rol: 'werkplaats' });
  const o2 = (await haal('/api/partner/overzicht', 'petra')).data;
  assert.deepEqual([o2.tellers.werkplaats, o2.tellers.behandeling], [1, 0]);
  assert.deepEqual((await haal('/api/partner/werkorders?groep=werkplaats', 'petra')).data.werkorders.map(x => x.id), [ids.wp]);
  // Lars ziet zijn eigen tellers.
  assert.deepEqual((await haal('/api/partner/overzicht', 'lars')).data.tellers, { nieuw: 1, behandeling: 0, ingepland: 0, werkplaats: 0, klaar_deze_maand: 0 });
});

test('annuleren: alleen zolang de werkorder nieuw of in afwachting is', metDb, async () => {
  assert.equal((await post(`/api/partner/werkorders/${ids.wp}/annuleren`, {}, 'petra')).status, 409, 'goedgekeurd: via kantoor');
  const ok = await post(`/api/partner/werkorders/${ids.wa}/annuleren`, { reden: 'Klant heeft afgezegd' }, 'petra');
  assert.equal(ok.status, 200);
  const [a] = await db.q('SELECT status, reden FROM aanvragen WHERE id=$1', [ids.wa]);
  assert.deepEqual([a.status, a.reden], ['geannuleerd', 'Klant heeft afgezegd']);
  assert.equal((await post(`/api/partner/werkorders/${ids.wa}/annuleren`, {}, 'petra')).status, 409);
  assert.equal((await post(`/api/partner/werkorders/${ids.wa}/bericht`, { tekst: 'nog iets' }, 'petra')).status, 409);
  const d = (await haal(`/api/partner/werkorders/${ids.wa}`, 'petra')).data;
  assert.deepEqual([d.status_partner.tekst, d.mag_annuleren, d.mag_aanvullen], ['Geannuleerd', false, false]);
});

test('bedrijf: gegevens en collega van het eigen bedrijf; contact wijzigen; eigen wachtwoord wijzigen', metDb, async () => {
  const b = (await haal('/api/partner/bedrijf', 'petra')).data;
  assert.equal(b.bedrijf.naam, 'Fietsenzaak De Ketting');
  assert.deepEqual(b.collegas.map(c => c.email).sort(), ['petra@example.com', 'pim@example.com']);
  assert.equal(b.collegas.find(c => c.ik).email, 'petra@example.com');
  assert.ok(!b.collegas.some(c => 'wachtwoord_hash' in c));
  assert.equal((await post('/api/partner/bedrijf', { contact_telefoon: 'x', contact_email: 'geen-mail' }, 'petra')).status, 400);
  assert.equal((await post('/api/partner/bedrijf', { contact_telefoon: '020 765 4321', contact_email: 'Balie@Ketting.example' }, 'petra')).status, 200);
  const [p] = await db.q('SELECT contact_telefoon, contact_email, naam FROM partners WHERE id=$1', [ids.a.partner_id]);
  assert.deepEqual([p.contact_telefoon, p.contact_email, p.naam], ['020 765 4321', 'balie@ketting.example', 'Fietsenzaak De Ketting']);
  // Wachtwoord: het huidige moet kloppen; daarna zijn oude sessies ongeldig en krijgt deze een nieuw cookie.
  const fout = await post('/api/partner/wachtwoord', { huidig: 'fout', nieuw: 'nieuw-wachtwoord-123' }, 'petra');
  assert.deepEqual([fout.status, Object.keys(fout.data.velden)], [400, ['huidig']]);
  const oud = koek.petra;
  const goed = await post('/api/partner/wachtwoord', { huidig: 'demo-partner-1', nieuw: 'nieuw-wachtwoord-123' }, 'petra');
  assert.equal(goed.status, 200);
  koek.petra = goed.cookie;
  assert.equal((await roep('/api/partner/ik', { kop: { Cookie: oud } })).status, 401);
  assert.equal((await haal('/api/partner/ik', 'petra')).status, 200);
});
