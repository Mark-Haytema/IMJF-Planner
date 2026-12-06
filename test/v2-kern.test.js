// Portaal v2, stap 1 (het fundament): klanten, accounts, prijs, opslag, aanvragen (overgangen, logboek, werkplaatsfases,
// klantStatus), Nieuw binnen met de bron `eigen`, het afronden van een aanvraag als de monteur klaar is, en het geraamte
// van de koppelingen. Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
delete process.env.PORTAAL_BRON; // zonder instelling: de eigen aanvragen (v2)
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.WHATSAPP_WEBHOOK_URL;
delete process.env.WATI_API_URL;
delete process.env.WATI_TOKEN;
delete process.env.OSRM_URL;
for (const d of ['WILMAR', 'MONEYBIRD', 'PAYNL', 'PLUGANDPAY', 'AIRCALL', 'GA4']) delete process.env[`INTEGRATIE_${d}`];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-uploads-'));
process.env.UPLOAD_MAP = UPLOADS;

let server, basis, db, tijd, aanvragen, klanten, accounts, prijs, opslag, auth;
const cookies = {};

async function roep(pad, { method, body, als, ruw, kop = {} } = {}) {
  const headers = { ...kop };
  if (body && !ruw) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  const res = await fetch(basis + pad, { method: method || (body || ruw ? 'POST' : 'GET'), headers, body: ruw ?? (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const post = (pad, body, als = 'baas') => roep(pad, { als, method: 'POST', body: body || {} });
const haal = (pad, als = 'baas') => roep(pad, { als });

// Kleine bestanden met de juiste eerste bytes.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(60, 2)]);
const MOV = Buffer.concat([Buffer.from([0, 0, 0, 0x14]), Buffer.from('ftypqt  '), Buffer.alloc(60, 2)]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(60, 3)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(40)]);
const PDF = Buffer.from('%PDF-1.4\n% nep aankoopnota\n');
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

// Een adres in Zuidoost met coördinaten, zodat de test geen internet nodig heeft.
const ADRES = { straat: 'Bijlmerdreef', huisnummer: '100', postcode: '1102 CT', plaats: 'Amsterdam', lat: 52.3186, lon: 4.9545 };
const formulier = (over = {}) => ({
  soort: 'op_locatie', klant: { naam: 'Sanne de Vries', email: 'Sanne@Example.com', telefoon: '06-12345678' }, adres: ADRES,
  fietsen: [{ merk: 'Gazelle', model: 'Orange', type: 'stadsfiets', klacht: 'Achterrem piept' }], whatsapp_toestemming: true, ...over,
});

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS dynamiek_rondes, integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-11-16T10:00'); // maandag
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
  [aanvragen, klanten, accounts, prijs, opslag, auth] = await Promise.all(['aanvragen', 'klanten', 'accounts', 'prijs', 'opslag', 'auth'].map(m => import(`../src/${m}.js`)));
});
after(async () => {
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('opslag: de soort komt uit de eerste bytes, niet uit de naam', async () => {
  const { herkenSoort } = await import('../src/opslag.js');
  assert.deepEqual([PNG, JPEG, WEBP, HEIC, MP4, MOV, PDF, GIF, SVG, Buffer.alloc(3)].map(herkenSoort),
    ['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'video/mp4', 'video/quicktime', 'application/pdf', null, null, null]);
});

test('klantStatus: wat de klant ziet, uit status, werkorders en werkplaatsfases', async () => {
  const { klantStatus } = await import('../src/aanvragen.js');
  const ks = (a, x = {}) => klantStatus({ soort: 'op_locatie', taal: 'nl', ...a }, x);
  const huidig = s => s.stappen.find(x => x.huidig)?.code ?? null;
  assert.equal(ks({ status: 'nieuw' }).code, 'aangemeld');
  assert.equal(ks({ status: 'nieuw' }, { taal: 'en' }).tekst, 'Received');
  const wacht = ks({ status: 'afwachting', afwachting_reden: 'onderdelen' });
  assert.deepEqual([wacht.code, wacht.tekst, wacht.toelichting, huidig(wacht)], ['in_behandeling', 'In behandeling', 'We wachten op onderdelen.', 'in_behandeling']);
  assert.equal(ks({ status: 'goedgekeurd' }).code, 'in_behandeling', 'goedgekeurd, nog zonder werkorder');
  assert.equal(ks({ status: 'goedgekeurd' }, { werkorders: [{ status: 'planbaar', soort: 'stop' }] }).code, 'afspraak_plannen');
  const ingepland = ks({ status: 'goedgekeurd' }, { werkorders: [{ status: 'ingepland', soort: 'stop', datum: '2026-11-17', venster_van: 540, venster_tot: 840 }] });
  assert.deepEqual([ingepland.code, ingepland.afspraak], ['ingepland', { datum: '2026-11-17', datum_tekst: 'dinsdag 17 november', van: '09:00', tot: '14:00' }]);
  assert.deepEqual(ingepland.stappen.map(s => [s.code, s.klaar, s.huidig]).slice(0, 4), [['aangemeld', true, false], ['in_behandeling', true, false], ['afspraak_plannen', true, false], ['ingepland', false, true]]);
  assert.equal(ks({ status: 'goedgekeurd' }, { werkorders: [{ status: 'onderweg', soort: 'stop' }] }).tekst, 'Monteur onderweg');
  assert.equal(ks({ status: 'goedgekeurd' }, { werkorders: [{ status: 'aangekomen', soort: 'stop' }] }).code, 'aan_het_werk');
  assert.equal(ks({ status: 'goedgekeurd' }, { werkorders: [{ status: 'geannuleerd', soort: 'stop' }] }).code, 'in_behandeling', 'een geannuleerde werkorder telt niet');
  assert.equal(ks({ status: 'afgerond' }).code, 'afgerond');
  const af = ks({ status: 'afgewezen' });
  assert.deepEqual([af.code, huidig(af), af.stappen.some(s => s.klaar)], ['afgewezen', null, false], 'bij afgewezen stopt de lijn');
  // Werkplaats.
  const wp = (fases, a = {}) => ks({ soort: 'werkplaats', status: 'goedgekeurd', ...a }, { fietsen: fases.map(f => ({ werkplaats_fase: f })) });
  assert.equal(wp(['verwacht']).code, 'in_behandeling');
  assert.match(wp(['verwacht']).toelichting, /werkplaats brengen/);
  assert.equal(wp(['diagnose', 'verwacht']).code, 'aan_het_werk');
  assert.equal(wp(['klaar', 'in_reparatie']).code, 'aan_het_werk');
  assert.equal(wp(['klaar', 'klaar']).code, 'klaar_voor_ophalen');
  assert.equal(wp(['klaar'], { taal: 'en' }).tekst, 'Ready for pick-up');
  assert.deepEqual(wp(['klaar']).stappen.map(s => s.code), ['aangemeld', 'in_behandeling', 'aan_het_werk', 'klaar_voor_ophalen', 'afgerond']);
  // Ophalen en brengen.
  const ob = (werkorders, fases = ['verwacht']) => ks({ soort: 'ophalen_brengen', status: 'goedgekeurd' }, { werkorders, fietsen: fases.map(f => ({ werkplaats_fase: f })) });
  assert.equal(ob([{ status: 'planbaar', soort: 'ophalen' }]).code, 'afspraak_plannen');
  const ophalenOnderweg = ob([{ status: 'onderweg', soort: 'ophalen' }]);
  assert.deepEqual([ophalenOnderweg.code, huidig(ophalenOnderweg)], ['onderweg', 'ingepland'], 'onderweg om op te halen staat op de lijn bij ingepland');
  assert.equal(ob([{ status: 'afgerond', soort: 'ophalen' }], ['ingenomen']).code, 'aan_het_werk');
  assert.equal(ob([{ status: 'afgerond', soort: 'ophalen' }], ['klaar']).code, 'terugbrengen');
  const terug = ob([{ status: 'afgerond', soort: 'ophalen' }, { status: 'onderweg', soort: 'afleveren' }], ['klaar']);
  assert.deepEqual([terug.code, huidig(terug)], ['onderweg', 'terugbrengen']);
});

test('v2: het fundament', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let zuidoost, sanne, monteur;

  await t.test('inrichting: kantoor, een monteur, regio\'s met voorrijkosten, werksoorten en ritten', async () => {
    cookies.baas = (await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).cookie;
    monteur = (await post('/api/beheer/monteurs', { naam: 'Anne', pincode: '1357', actief: true })).data;
    zuidoost = (await post('/api/beheer/regios', { naam: 'Zuidoost', postcodes: '1100-1109' })).data;
    const west = (await post('/api/beheer/regios', { naam: 'West', postcodes: '1050-1059' })).data;
    await db.q('UPDATE regios SET voorrijkosten_cent=2500 WHERE id=$1', [zuidoost.id]);
    await db.q('UPDATE regios SET fast_lane=false WHERE id=$1', [west.id]);
    await post('/api/beheer/regios', { naam: 'Verborgen', postcodes: '1200-1209' }).then(r => db.q('UPDATE regios SET zichtbaar_voor_klant=false WHERE id=$1', [r.data.id]));
    for (const [code, soort] of [['ophalen', 'ophalen'], ['afleveren', 'afleveren']]) assert.equal((await post('/api/beheer/werksoorten', { code, naam: code, soort, duur_min: 15 })).status, 201);
    assert.equal((await post('/api/beheer/ritten', { van: '2026-11-17', tot: '2026-11-20', monteur_id: monteur.id, regio_id: zuidoost.id })).data.gemaakt, 4);
  });

  await t.test('klanten: vinden of aanmaken op e-mailadres, zonder bestaande gegevens met leeg te overschrijven', async () => {
    sanne = await klanten.vindOfMaakKlant({ email: ' Sanne@Example.COM ', naam: 'Sanne de Vries', postcode: '1102 ct' });
    assert.deepEqual([sanne.email, sanne.naam, sanne.postcode, sanne.telefoon, sanne.nieuw, sanne.whatsapp_toestemming], ['sanne@example.com', 'Sanne de Vries', '1102CT', null, true, false]);
    const weer = await klanten.vindOfMaakKlant({ email: 'sanne@example.com', naam: '', telefoon: '0612345678', postcode: '9999ZZ', whatsapp_toestemming: true });
    assert.deepEqual([weer.id, weer.naam, weer.telefoon, weer.postcode, weer.nieuw, weer.whatsapp_toestemming], [sanne.id, 'Sanne de Vries', '0612345678', '1102CT', false, true]);
    const nogmaals = await klanten.vindOfMaakKlant({ email: 'sanne@example.com', whatsapp_toestemming: false });
    assert.equal(nogmaals.whatsapp_toestemming, true, 'een eerder gegeven toestemming blijft staan');
    await assert.rejects(klanten.vindOfMaakKlant({ email: 'geen-adres' }), /geldig e-mailadres/);
    const gewijzigd = await klanten.wijzigKlant(sanne.id, { telefoon: '0687654321', taal: 'en', marketing_toestemming: true });
    assert.deepEqual([gewijzigd.telefoon, gewijzigd.taal, gewijzigd.marketing_toestemming, gewijzigd.naam], ['0687654321', 'en', true, 'Sanne de Vries']);
    await klanten.wijzigKlant(sanne.id, { taal: 'nl' });
    const fiets = await klanten.maakFiets(sanne.id, { merk: 'Gazelle', model: 'Orange', type: 'stadsfiets' });
    await assert.rejects(klanten.maakFiets(sanne.id, {}), /merk/);
    assert.deepEqual((await klanten.fietsenVan(sanne.id)).map(f => f.id), [fiets.id]);
    await assert.rejects(klanten.wijzigFiets(sanne.id + 999, fiets.id, { kleur: 'rood' }), /niet gevonden/, 'een fiets van een ander');
    assert.ok(/^[A-Za-z0-9_-]{12}$/.test(await klanten.qrTokenVoor(fiets.id)));
  });

  await t.test('accounts: wachtwoord, eenmalige codes, sessiecookies en de controle op de eigenaar', async () => {
    await assert.rejects(accounts.zetWachtwoord('klant', sanne.id, 'kort'), /minstens 10/);
    await accounts.zetWachtwoord('klant', sanne.id, 'een-lang-wachtwoord');
    assert.deepEqual(await accounts.controleerWachtwoord('klant', 'SANNE@example.com', 'een-lang-wachtwoord'), { soort: 'klant', id: sanne.id });
    assert.equal(await accounts.controleerWachtwoord('klant', 'sanne@example.com', 'fout-wachtwoord'), null);
    assert.equal(await accounts.controleerWachtwoord('klant', 'niemand@example.com', 'een-lang-wachtwoord'), null);
    const [{ wachtwoord_hash: hash }] = await db.q('SELECT wachtwoord_hash FROM klanten WHERE id=$1', [sanne.id]);
    assert.match(hash, /^[0-9a-f]{32}:[0-9a-f]{128}$/, 'scrypt met eigen zout, zoals bij gebruikers');

    // Eenmalige codes: alleen de hash staat in de database, één keer bruikbaar, verloopt, een nieuwe maakt de oude ongeldig.
    const code = await accounts.maakCode('klant', sanne.id, 'inloggen');
    assert.equal((await db.q('SELECT count(*)::int AS n FROM eenmalige_codes WHERE code_hash=$1', [code]))[0].n, 0, 'de code zelf staat nergens');
    assert.equal(await accounts.gebruikCode('wachtwoord_vergeten', code), null, 'alleen voor het doel waarvoor hij is gemaakt');
    assert.deepEqual(await accounts.gebruikCode('inloggen', code), { soort: 'klant', id: sanne.id });
    assert.equal(await accounts.gebruikCode('inloggen', code), null, 'werkt maar één keer');
    assert.ok((await klanten.klantBijId(sanne.id)).email_bevestigd_op, 'wie de link uit de mail gebruikt heeft het adres bevestigd');
    const oud = await accounts.maakCode('klant', sanne.id, 'wachtwoord_vergeten');
    const nieuw = await accounts.maakCode('klant', sanne.id, 'wachtwoord_vergeten');
    assert.equal(await accounts.gebruikCode('wachtwoord_vergeten', oud), null, 'de vorige code vervalt');
    tijd.zetKlok('2026-11-16T11:01');
    assert.equal(await accounts.gebruikCode('wachtwoord_vergeten', nieuw), null, 'na een uur verlopen');
    tijd.zetKlok('2026-11-16T10:00');

    // Sessies: een eigen kleine app met logIn en eisKlant / eisPartner, zoals de routes ze straks gebruiken.
    const mini = express();
    mini.use(auth.cookies);
    mini.post('/in/:soort/:id', auth.veilig(async (req, res) => { await accounts.logIn(req, res, req.params.soort, Number(req.params.id)); res.json({ ok: true }); }));
    mini.get('/klant', accounts.eisKlant, (req, res) => res.json(req.klant));
    mini.get('/partner', accounts.eisPartner, (req, res) => res.json(req.partner));
    mini.use((err, _req, res, _next) => res.status(err.status || 500).json({ fout: err.message }));
    const s = await new Promise(klaar => { const x = mini.listen(0, () => klaar(x)); });
    const m = `http://127.0.0.1:${s.address().port}`;
    try {
      const inloggen = async (soort, id) => (await fetch(`${m}/in/${soort}/${id}`, { method: 'POST' })).headers.get('set-cookie').split(';')[0];
      const als = async (pad, koek) => { const r = await fetch(m + pad, { headers: koek ? { Cookie: koek } : {} }); return { status: r.status, data: await r.json() }; };
      assert.equal((await als('/klant')).status, 401);
      const koek = await inloggen('klant', sanne.id);
      assert.match(koek, /^klant=/);
      assert.deepEqual((await als('/klant', koek)).data, { id: sanne.id, naam: 'Sanne de Vries', email: 'sanne@example.com', taal: 'nl' });
      assert.equal((await als('/partner', koek.replace(/^klant=/, 'partner='))).status, 401, 'een klantcookie is geen partnercookie');
      await accounts.zetWachtwoord('klant', sanne.id, 'een-ander-lang-wachtwoord');
      assert.equal((await als('/klant', koek)).status, 401, 'na een nieuw wachtwoord vervallen de oude sessies');
      await accounts.zetWachtwoord('klant', sanne.id, 'een-lang-wachtwoord');

      const [p] = await db.q(`INSERT INTO partners (naam, status) VALUES ('Fietsenzaak Oost', 'aangevraagd') RETURNING id`);
      const [g] = await db.q(`INSERT INTO partner_gebruikers (partner_id, naam, email) VALUES ($1, 'Piet Partner', 'piet@example.com') RETURNING id`, [p.id]);
      await accounts.zetWachtwoord('partner', g.id, 'partner-wachtwoord');
      const pk = await inloggen('partner', g.id);
      assert.equal((await als('/partner', pk)).status, 403, 'een aangevraagde partner heeft nog geen rechten');
      await db.q(`UPDATE partners SET status='actief' WHERE id=$1`, [p.id]);
      assert.deepEqual((await als('/partner', pk)).data, { gebruiker_id: g.id, naam: 'Piet Partner', email: 'piet@example.com', partner_id: p.id, partner_naam: 'Fietsenzaak Oost' });
      await db.q(`UPDATE partners SET status='geblokkeerd' WHERE id=$1`, [p.id]);
      assert.equal((await als('/partner', pk)).status, 403);
      await db.q(`UPDATE partners SET status='actief' WHERE id=$1`, [p.id]);
    } finally { s.close(); }
    assert.equal((await roep('/api/account/iets')).status, 401, 'het klantaccount is dicht zonder sessie');
    assert.equal((await roep('/api/partner/iets')).status, 401);
  });

  await t.test('prijs: voorrijkosten uit de regio, ophalen en brengen, Fast Lane, kortingscodes, buiten het gebied', async () => {
    const ind = x => prijs.berekenIndicatie({ soort: 'op_locatie', postcode: '1102CT', ...x });
    const gewoon = await ind();
    assert.deepEqual([gewoon.in_gebied, gewoon.regio.naam, gewoon.totaal_cent, gewoon.regels.map(r => r.code)], [true, 'Zuidoost', 2500, ['voorrijkosten']]);
    const west = await ind({ postcode: '1055AA' });
    assert.equal(west.totaal_cent, 2995, 'zonder eigen bedrag: de standaard uit de instellingen');
    assert.deepEqual([(await ind({ soort: 'ophalen_brengen' })).totaal_cent], [2500 + 1500]);
    assert.deepEqual([(await ind({ fast_lane: true })).totaal_cent], [2500 + 2500]);
    const westSnel = await ind({ postcode: '1055AA', fast_lane: true });
    assert.deepEqual([westSnel.totaal_cent, westSnel.fast_lane_mogelijk, !!westSnel.melding], [2995, false, true], 'in West kan Fast Lane niet');
    const wp = await prijs.berekenIndicatie({ soort: 'werkplaats', fast_lane: true });
    assert.deepEqual([wp.in_gebied, wp.totaal_cent], [true, 2500], 'werkplaats: geen voorrijkosten, wel Fast Lane');
    for (const pc of ['2011RD', '1205AA']) {
      const buiten = await ind({ postcode: pc });
      assert.deepEqual([buiten.in_gebied, buiten.uitkomst, buiten.totaal_cent], [false, 'buiten_gebied', null], pc);
      assert.match(buiten.melding.nl, /komen we \(nog\) niet/);
    }
    // Kortingscodes.
    await db.q(`INSERT INTO kortingscodes (code, soort, waarde, maximum) VALUES ('TIENPROCENT', 'procent', 10, 2), ('VIJFEURO', 'bedrag', 500, NULL), ('VEEL', 'bedrag', 99999, NULL)`);
    await db.q(`INSERT INTO kortingscodes (code, soort, waarde, geldig_tot) VALUES ('OUD', 'procent', 50, '2026-11-15')`);
    await db.q(`INSERT INTO kortingscodes (code, soort, waarde, geldig_van) VALUES ('LATER', 'procent', 50, '2026-12-01')`);
    await db.q(`INSERT INTO kortingscodes (code, soort, waarde, actief) VALUES ('UIT', 'procent', 50, false)`);
    await assert.rejects(db.q(`INSERT INTO kortingscodes (code, soort, waarde) VALUES ('TEVEEL', 'procent', 150)`), /check/i, 'meer dan 100 procent kan niet');
    const tien = await ind({ kortingscode: ' tienprocent ' });
    assert.deepEqual([tien.korting_cent, tien.totaal_cent, tien.kortingscode], [250, 2250, { code: 'TIENPROCENT', geldig: true, reden: null }]);
    assert.equal((await ind({ kortingscode: 'VIJFEURO' })).totaal_cent, 2000);
    assert.equal((await ind({ kortingscode: 'VEEL' })).totaal_cent, 0, 'nooit onder nul');
    for (const [code, reden] of [['OUD', /verlopen/], ['LATER', /nog niet geldig/], ['UIT', /bestaat niet/], ['ONBEKEND', /bestaat niet/]]) {
      const r = await ind({ kortingscode: code });
      assert.equal(r.kortingscode.geldig, false, code);
      assert.match(r.kortingscode.reden, reden);
      assert.equal(r.totaal_cent, 2500);
    }
    assert.equal(await prijs.boekKortingscode('TIENPROCENT'), true);
    assert.equal(await prijs.boekKortingscode('TIENPROCENT'), true);
    assert.equal(await prijs.boekKortingscode('TIENPROCENT'), false, 'maximaal twee keer');
    assert.match((await ind({ kortingscode: 'TIENPROCENT' })).kortingscode.reden, /te vaak/);
    await db.q(`UPDATE kortingscodes SET gebruikt=0 WHERE code='TIENPROCENT'`);
  });

  let concept, a1;
  await t.test('opslag: soort, grootte en aantal op de server; het bestand staat buiten public/ onder een willekeurige sleutel', async () => {
    concept = 'formulier-abcdefghijklmnop';
    const foto = await opslag.bewaarBijlage(PNG, { concept, naam: '../../etc/passwd.png' });
    assert.deepEqual([foto.soort, foto.mime, foto.grootte, foto.naam], ['foto', 'image/png', PNG.length, 'passwd.png']);
    const [rij] = await db.q('SELECT sleutel FROM bijlagen WHERE id=$1', [foto.id]);
    assert.match(rij.sleutel, /^[0-9a-f]{48}$/);
    assert.ok(fs.existsSync(path.join(UPLOADS, rij.sleutel.slice(0, 2), rij.sleutel)), 'op schijf in UPLOAD_MAP');
    assert.deepEqual((await opslag.haalBijlage(foto.id)).data, PNG);
    await assert.rejects(opslag.bewaarBijlage(GIF, { concept }), e => e.status === 415);
    await assert.rejects(opslag.bewaarBijlage(SVG, { concept }), e => e.status === 415, 'svg kan script bevatten');
    await assert.rejects(opslag.bewaarBijlage(Buffer.concat([JPEG, Buffer.alloc(15 * 1024 * 1024)]), { concept }), e => e.status === 413);
    await assert.rejects(opslag.bewaarBijlage(PNG, { concept: '../x' }), e => e.status === 400);
    await opslag.bewaarBijlage(PDF, { concept });
    await opslag.bewaarBijlage(MP4, { concept });
    await opslag.bewaarBijlage(MOV, { concept });
    await assert.rejects(opslag.bewaarBijlage(MP4, { concept }), /2 video/);
    const ander = 'ander-formulier-0000000000';
    for (let i = 0; i < 12; i++) await opslag.bewaarBijlage(JPEG, { concept: ander });
    await assert.rejects(opslag.bewaarBijlage(JPEG, { concept: ander }), e => e.status === 409, 'hooguit 12 per aanvraag');
    const [laatste] = await db.q('SELECT id, sleutel FROM bijlagen WHERE concept=$1 ORDER BY id DESC LIMIT 1', [ander]);
    assert.equal(await opslag.verwijderBijlage(laatste.id), true);
    assert.equal(fs.existsSync(path.join(UPLOADS, laatste.sleutel.slice(0, 2), laatste.sleutel)), false);
    assert.equal(await opslag.verwijderBijlage(laatste.id), false);
    assert.equal(await opslag.haalBijlage('../1'), null);
    // Na een dag niet ingediend: opgeruimd (de klok uit src/tijd.js).
    tijd.zetKlok('2026-11-17T09:00');
    assert.equal(await opslag.ruimConceptenOp(), 0, 'nog geen dag oud');
    await db.q(`UPDATE bijlagen SET aangemaakt_op = aangemaakt_op - interval '2 days' WHERE concept=$1`, [ander]);
    assert.equal(await opslag.ruimConceptenOp(), 11);
    tijd.zetKlok('2026-11-16T10:00');
  });

  await t.test('aanvraag indienen: klant vinden, prijs, kortingscode, bijlagen van het formulier, leesbaar nummer', async () => {
    a1 = await aanvragen.maakAanvraag(formulier({ concept, kortingscode: 'tienprocent', fast_lane: true, klant_opmerking: 'Bel even aan', instructies: 'mag niet van de klant komen' }));
    assert.match(a1.nummer, /^A-1\d{4}$/);
    assert.deepEqual([a1.status, a1.bron, a1.soort, a1.klant_id, a1.email, a1.postcode, a1.fast_lane, a1.prijsindicatie_cent, a1.voorrijkosten_cent, a1.korting_cent, a1.kortingscode, a1.instructies],
      ['nieuw', 'klant', 'op_locatie', sanne.id, 'sanne@example.com', '1102CT', true, 4500, 2500, 500, 'TIENPROCENT', null]);
    assert.equal(a1.bijlagen.length, 4, 'de bijlagen van het formulier hangen nu aan de aanvraag');
    assert.equal((await db.q('SELECT count(*)::int AS n FROM bijlagen WHERE concept=$1', [concept]))[0].n, 0);
    assert.equal((await db.q(`SELECT gebruikt FROM kortingscodes WHERE code='TIENPROCENT'`))[0].gebruikt, 1);
    assert.deepEqual(a1.fietsen.map(f => [f.merk, f.klacht, f.werkplaats_fase]), [['Gazelle', 'Achterrem piept', null]]);
    assert.deepEqual(a1.logboek.map(l => [l.rol, l.soort, l.voor_klant]), [['klant', 'aangemaakt', true]]);
    assert.equal(a1.klant_status.code, 'aangemeld');
    assert.match(a1.token, /^[0-9a-f]{32}$/);
    const a2 = await aanvragen.maakAanvraag(formulier({ soort: 'werkplaats', adres: {} }));
    assert.equal(Number(a2.nummer.slice(2)), Number(a1.nummer.slice(2)) + 1, 'oplopend');
    assert.equal(a2.fietsen[0].werkplaats_fase, 'verwacht');
    assert.equal(a2.voorrijkosten_cent, 0);

    const fout = async (over, re, opties) => assert.rejects(aanvragen.maakAanvraag(formulier(over), opties), re);
    await fout({ soort: 'iets' }, /Kies wat voor reparatie/);
    await fout({ klant: { naam: 'X', telefoon: '06' } }, /e-mailadres/);
    await fout({ klant: { naam: 'X', email: 'x@example.com' } }, /telefoonnummer/);
    await fout({ fietsen: [] }, /welke fiets/);
    await fout({ fietsen: [{ merk: 'Batavus' }] }, /wat er mis is/);
    await fout({ adres: { ...ADRES, postcode: '12' } }, /postcode/);
    await fout({ adres: { ...ADRES, postcode: '2011 RD', lat: 52.38, lon: 4.63 } }, /komen we \(nog\) niet/);
    await fout({ kortingscode: 'OUD' }, /verlopen/);
    // Kantoor mag buiten het gebied, zonder e-mail, en met instructies en duur.
    const k = await aanvragen.maakAanvraag(formulier({ klant: { naam: 'Inloop zonder mail' }, adres: { ...ADRES, postcode: '2011RD', lat: 52.38, lon: 4.63 }, instructies: 'Achterom', duur_min: 30 }),
      { bron: 'kantoor', door: 'Karin van Kantoor' });
    assert.deepEqual([k.bron, k.klant_id, k.instructies, k.duur_min, k.prijsindicatie_cent, k.logboek[0].door], ['kantoor', null, 'Achterom', 30, null, 'Karin van Kantoor']);
  });

  await t.test('een fiets uit het account mag alleen als hij van deze klant is; een partneraanvraag draagt de partner uit de sessie', async () => {
    const [fiets] = await klanten.fietsenVan(sanne.id);
    const ander = await klanten.vindOfMaakKlant({ email: 'ander@example.com', naam: 'Ander' });
    const vreemd = await klanten.maakFiets(ander.id, { merk: 'Cortina' });
    const a = await aanvragen.maakAanvraag(formulier({ klant: {}, fietsen: [{ fiets_id: fiets.id, klacht: 'Licht doet het niet' }, { fiets_id: vreemd.id, klacht: 'Band lek' }] }), { klantId: sanne.id });
    assert.deepEqual(a.fietsen.map(f => [f.fiets_id, f.merk]), [[fiets.id, 'Gazelle'], [null, null]]);
    assert.equal(a.naam, 'Sanne de Vries', 'naam uit het account');
    const af = await klanten.hangFietsAanKlant(a.fietsen[1].id);
    assert.equal(af.klant_id, sanne.id);
    assert.equal((await klanten.hangFietsAanKlant(a.fietsen[1].id)).id, af.id, 'twee keer is dezelfde fiets');
    const [p] = await db.q(`SELECT p.id AS partner_id, g.id AS gebruiker_id FROM partners p JOIN partner_gebruikers g ON g.partner_id=p.id`);
    const pa = await aanvragen.maakAanvraag(formulier({ klant: { naam: 'Klant van partner', email: 'klant.partner@example.com' }, instructies: 'Sleutel ligt bij de buren' }),
      { bron: 'partner', door: 'Piet Partner', partner: p });
    assert.deepEqual([pa.bron, pa.partner_id, pa.partner_gebruiker_id, pa.instructies, pa.partner.naam], ['partner', p.partner_id, p.gebruiker_id, 'Sleutel ligt bij de buren', 'Fietsenzaak Oost']);
    const lijst = await aanvragen.lijstAanvragen({ partner_id: p.partner_id });
    assert.deepEqual(lijst.aanvragen.map(x => x.id), [pa.id], 'een partner ziet alleen de eigen aanvragen');
  });

  await t.test('overgangen: alleen wat mag, met reden waar dat moet, en elk besluit in het logboek', async () => {
    const nieuw = () => aanvragen.maakAanvraag(formulier(), { bron: 'kantoor', door: 'Karin' });
    const kan = (id, s, o = {}) => aanvragen.zetStatus(id, s, { door: 'Karin', rol: 'kantoor', ...o });
    const a = await nieuw();
    await assert.rejects(kan(a.id, 'afgerond'), e => e.status === 409);
    await assert.rejects(kan(a.id, 'afwachting'), /reden voor het wachten/);
    await assert.rejects(kan(a.id, 'afwachting', { afwachting_reden: 'anders' }), /toelichting/);
    await assert.rejects(kan(a.id, 'afgewezen'), /reden voor het afwijzen/);
    await assert.rejects(kan(a.id, 'zomaar'), e => e.status === 400);
    const w = await kan(a.id, 'afwachting', { afwachting_reden: 'onderdelen', reden: 'Remschijf besteld' });
    assert.deepEqual([w.status, w.afwachting_reden, w.reden, w.beslist_door], ['afwachting', 'onderdelen', 'Remschijf besteld', 'Karin']);
    // Terug naar beoordelen (om alsnog via Nieuw binnen in te plannen): alleen kantoor, en de klant ziet er niets van.
    for (const rol of ['klant', 'partner', 'monteur']) await assert.rejects(kan(a.id, 'nieuw', { rol }), e => e.status === 403, `${rol} mag niet terug naar beoordelen`);
    const terug = await kan(a.id, 'nieuw');
    assert.deepEqual([terug.status, terug.afwachting_reden, terug.reden], ['nieuw', null, null]);
    await assert.rejects(kan(a.id, 'nieuw'), e => e.status === 409, 'nieuw -> nieuw kan niet');
    assert.equal((await kan(a.id, 'goedgekeurd')).status, 'goedgekeurd');
    await assert.rejects(kan(a.id, 'afgewezen', { reden: 'x' }), e => e.status === 409);
    assert.equal((await kan(a.id, 'afgerond')).afgerond_op instanceof Date, true);
    for (const s of aanvragen.STATUSSEN) await assert.rejects(kan(a.id, s, { reden: 'x', afwachting_reden: 'onderdelen' }), e => e.status === 409, `afgerond -> ${s}`);
    const d = await aanvragen.aanvraagDetails(a.id);
    assert.deepEqual(d.logboek.map(l => [l.tekst, l.rol, l.door, l.voor_klant]), [
      [`Aanvraag ${a.nummer} ingediend door kantoor`, 'kantoor', 'Karin', true],
      ['In afwachting: Wacht op onderdelen', 'kantoor', 'Karin', true],
      ['Toelichting: Remschijf besteld', 'kantoor', 'Karin', false],
      ['Terug naar beoordelen', 'kantoor', 'Karin', false],
      ['Goedgekeurd', 'kantoor', 'Karin', true],
      ['Afgerond', 'kantoor', 'Karin', true]]);
    // Elke toegestane overgang uit de tabel werkt; elke andere geeft 409.
    for (const [van, naar] of Object.entries(aanvragen.OVERGANGEN)) {
      for (const doel of aanvragen.STATUSSEN) {
        const x = await nieuw();
        const pad = { nieuw: [], afwachting: ['afwachting'], goedgekeurd: ['goedgekeurd'], afgewezen: ['afgewezen'], geannuleerd: ['geannuleerd'], afgerond: ['goedgekeurd', 'afgerond'] }[van];
        for (const s of pad) await kan(x.id, s, { reden: 'r', afwachting_reden: 'informatie' });
        const p = kan(x.id, doel, { reden: 'r', afwachting_reden: 'informatie' });
        if (naar.includes(doel)) assert.equal((await p).status, doel, `${van} -> ${doel}`);
        else await assert.rejects(p, e => e.status === 409, `${van} -> ${doel} hoort niet te kunnen`);
      }
    }
  });

  await t.test('memo\'s, interne instructies en het interne logboek komen nooit bij de klant', async () => {
    const a = await aanvragen.maakAanvraag(formulier({ instructies: 'Hond in de tuin' }), { bron: 'kantoor', door: 'Karin' });
    await aanvragen.voegMemoToe(a.id, 'Klant was eerder ontevreden', { door: 'Karin' });
    await assert.rejects(aanvragen.voegMemoToe(a.id, '  ', { door: 'Karin' }), /leeg/);
    await aanvragen.schrijfLog(a.id, 'Intern gebeld', { door: 'Karin', rol: 'kantoor' });
    const kantoor = await aanvragen.aanvraagDetails(a.id, { voor: 'kantoor' });
    assert.deepEqual([kantoor.instructies, kantoor.memos.length, kantoor.logboek.length, kantoor.klant.email, 'wachtwoord_hash' in kantoor.klant], ['Hond in de tuin', 1, 2, 'sanne@example.com', false]);
    const klant = await aanvragen.aanvraagBijToken(a.token);
    assert.deepEqual([klant.instructies, klant.memos, klant.klant, klant.logboek.length], [undefined, undefined, undefined, 1]);
    assert.equal(await aanvragen.aanvraagBijToken('0'.repeat(32)), null);
    assert.equal(await aanvragen.aanvraagBijToken("' OR 1=1 --"), null);
    // Zelf wijzigen: een klant alleen een paar velden, en alleen zolang er nog niet is beslist.
    const w = await aanvragen.wijzigAanvraag(a.id, { telefoon: '0611111111', instructies: 'mag niet', naam: 'mag ook niet' }, { door: 'Sanne', rol: 'klant' });
    assert.deepEqual([w.telefoon, w.instructies, w.naam], ['0611111111', 'Hond in de tuin', 'Sanne de Vries']);
    await aanvragen.zetStatus(a.id, 'goedgekeurd', { door: 'Karin' });
    await assert.rejects(aanvragen.wijzigAanvraag(a.id, { telefoon: '06' }, { rol: 'klant' }), e => e.status === 409);
    assert.equal((await aanvragen.wijzigAanvraag(a.id, { duur_min: 60 }, { door: 'Karin', rol: 'kantoor' })).duur_min, 60);
  });

  await t.test('lijst voor kantoor: filters en zoeken', async () => {
    const alles = await aanvragen.lijstAanvragen({ limiet: 200 });
    assert.ok(alles.totaal >= 40);
    assert.ok(alles.aanvragen.every(x => x.klant_status?.code));
    const z = await aanvragen.lijstAanvragen({ zoek: a1.nummer });
    assert.deepEqual(z.aanvragen.map(x => x.id), [a1.id]);
    assert.ok((await aanvragen.lijstAanvragen({ zoek: '06-1234 5678' })).aanvragen.some(x => x.id === a1.id), 'telefoon op cijfers');
    assert.ok((await aanvragen.lijstAanvragen({ zoek: '1102 ct' })).aanvragen.some(x => x.id === a1.id), 'postcode');
    assert.ok((await aanvragen.lijstAanvragen({ zoek: 'sanne' })).aanvragen.some(x => x.id === a1.id));
    assert.equal((await aanvragen.lijstAanvragen({ zoek: '%' })).totaal, 0, 'een procentteken is gewoon een teken');
    assert.ok((await aanvragen.lijstAanvragen({ zoek: '1102', limiet: 200 })).aanvragen.some(x => x.id === a1.id), 'een halve postcode');
    // Merk en model van een fiets, en het kenmerk dat een partner meegeeft.
    await db.q(`UPDATE aanvraag_fietsen SET merk='Zeldzaammerk', model='Type Q7' WHERE id=(SELECT min(id) FROM aanvraag_fietsen WHERE aanvraag_id=$1)`, [a1.id]);
    await db.q(`UPDATE aanvragen SET extra = extra || '{"kenmerk":"PO-778899"}' WHERE id=$1`, [a1.id]);
    for (const zoek of ['zeldzaammerk', 'type q7', 'Zeldzaammerk Type', 'po-7788']) assert.deepEqual((await aanvragen.lijstAanvragen({ zoek })).aanvragen.map(x => x.id), [a1.id], zoek);
    assert.ok((await aanvragen.lijstAanvragen({ status: 'nieuw,afwachting' })).aanvragen.every(x => ['nieuw', 'afwachting'].includes(x.status)));
    assert.ok((await aanvragen.lijstAanvragen({ soort: 'werkplaats', fase: 'verwacht' })).aanvragen.every(x => x.soort === 'werkplaats'));
    const wachtend = await aanvragen.lijstAanvragen({ status: 'nieuw', sorteer: 'wachtend', limiet: 3 });
    assert.equal(wachtend.aanvragen[0].id, a1.id, 'Fast Lane eerst');
    assert.equal(wachtend.aanvragen.length, 3);
  });

  let nb;
  await t.test('Nieuw binnen met de bron `eigen`: de eigen aanvragen, foto\'s, goedkeuren en inplannen met aanvraag_id', async () => {
    const res = await haal('/api/beheer/nieuw');
    assert.equal(res.status, 200);
    assert.equal(res.data.bron, 'eigen');
    const t1 = res.data.tickets.find(x => x.id === a1.id);
    assert.deepEqual([t1.nummer, t1.status, t1.soort, t1.bron, t1.klant.email, t1.adres.postcode, t1.adres.lat, t1.fietsen[0].klacht, t1.fast_lane, t1.prijsindicatie_cent, t1.whatsapp_toestemming],
      [a1.nummer, 'nieuw', 'op_locatie', 'klant', 'sanne@example.com', '1102CT', ADRES.lat, 'Achterrem piept', true, 4500, true]);
    assert.equal(res.data.tickets[0].fast_lane, true, 'Fast Lane bovenaan');
    assert.deepEqual(t1.fotos, [`/api/beheer/nieuw/${a1.id}/foto/0`], 'alleen de foto, niet de pdf of de video');
    const foto = await haal(t1.fotos[0]);
    assert.deepEqual([foto.status, foto.type, foto.data.equals(PNG)], [200, 'image/png', true]);
    assert.equal((await roep(t1.fotos[0])).status, 401, 'foto alleen voor kantoor');
    assert.equal((await haal(`/api/beheer/nieuw/${a1.id}/foto/5`)).status, 404);
    assert.equal((await haal('/api/beheer/tellers')).data.nieuw, res.data.tickets.length);
    const pa = res.data.tickets.find(x => x.bron === 'partner');
    assert.deepEqual([pa.partner, pa.instructies], ['Fietsenzaak Oost', 'Sleutel ligt bij de buren']);

    const d = (await haal(`/api/beheer/nieuw/${a1.id}`)).data;
    assert.deepEqual([d.in_gebied, d.regio], [true, 'Zuidoost']);
    const m = d.mogelijkheden[0];
    const ok = await post(`/api/beheer/nieuw/${a1.id}/goedkeuren`, { wijze: 'inplannen', datum: m.datum, tijdvak: m.tijdvak });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    const [wo] = await db.q('SELECT * FROM werkorders WHERE id=$1', [ok.data.werkorder.id]);
    assert.deepEqual([wo.aanvraag_id, wo.extern_ref, wo.status, wo.prioriteit, wo.whatsapp_toestemming], [a1.id, a1.nummer, 'dag_gekozen', 1, true]);
    const na = await aanvragen.aanvraagDetails(a1.id);
    assert.deepEqual([na.status, na.beslist_door, na.werkorders.map(w => w.id), na.klant_status.code], ['goedgekeurd', 'Beheer', [wo.id], 'ingepland']);
    assert.ok(na.logboek.some(l => /Goedgekeurd in Nieuw binnen: ingepland op [a-z]+dag \d+ [a-z]+, \d\d:\d\d/.test(l.tekst)));
    assert.equal((await post(`/api/beheer/nieuw/${a1.id}/goedkeuren`, { wijze: 'klant_kiest' })).status, 409, 'al beoordeeld');
    nb = wo;

    // In afwachting en afwijzen.
    const w = await aanvragen.maakAanvraag(formulier({ klant: { naam: 'Wachter', email: 'wacht@example.com', telefoon: '0600000001' } }));
    assert.equal((await post(`/api/beheer/nieuw/${w.id}/goedkeuren`, { wijze: 'afwachting', reden: 'informatie', toelichting: 'Welk model?' })).status, 200);
    assert.deepEqual(Object.values((await db.q('SELECT status, afwachting_reden, reden FROM aanvragen WHERE id=$1', [w.id]))[0]), ['afwachting', 'informatie', 'Welk model?']);
    const af = await aanvragen.maakAanvraag(formulier({ klant: { naam: 'Afgewezen', email: 'af@example.com', telefoon: '0600000002' } }));
    assert.equal((await post(`/api/beheer/nieuw/${af.id}/afwijzen`, { reden: 'Dubbel ingediend' })).status, 200);
    const afd = await aanvragen.aanvraagBijToken(af.token);
    assert.deepEqual([afd.status, afd.klant_status.code, afd.logboek.at(-1).tekst], ['afgewezen', 'afgewezen', 'Reden: Dubbel ingediend']);
    assert.equal((await haal('/api/beheer/nieuw')).data.tickets.some(x => [w.id, af.id, a1.id].includes(x.id)), false);
  });

  await t.test('de monteur meldt klaar: de aanvraag wordt afgerond', async () => {
    // De werkorder van hierboven staat vandaag op de rit van Anne, en die rit is begonnen.
    const [rit] = await db.q(`INSERT INTO ritten (organisatie_id, datum, monteur_id, status) VALUES (1, '2026-11-16', $1, 'onderweg') RETURNING id`, [monteur.id]);
    await db.q(`UPDATE werkorders SET rit_id=$2, status='ingepland', volgorde=1 WHERE id=$1`, [nb.id, rit.id]);
    cookies.anne = (await roep('/api/monteur/login', { body: { monteur_id: monteur.id, pincode: '1357' } })).cookie;
    const weg = await post(`/api/monteur/stop/${nb.id}/onderweg`, {}, 'anne');
    assert.equal(weg.status, 200, JSON.stringify(weg.data));
    assert.equal((await aanvragen.klantStatusVan(a1.id)).code, 'onderweg');
    assert.equal((await post(`/api/monteur/stop/${nb.id}/klaar`, {}, 'anne')).status, 200);
    const a = await aanvragen.aanvraagDetails(a1.id);
    assert.deepEqual([a.status, a.klant_status.code], ['afgerond', 'afgerond']);
    assert.equal(a.logboek.at(-1).rol, 'systeem');
    cookies.rit = rit.id;
  });

  await t.test('werkplaats: fases in volgorde; alle fietsen opgehaald rondt af', async () => {
    const a = await aanvragen.maakAanvraag(formulier({ soort: 'werkplaats', adres: {}, fietsen: [{ merk: 'Batavus', klacht: 'Ketting' }, { merk: 'Sparta', klacht: 'Spaken' }] }));
    const [f1, f2] = a.fietsen.map(f => f.id);
    const fase = (id, f) => aanvragen.zetFase(id, f, { door: 'Wim', rol: 'werkplaats' });
    await assert.rejects(fase(f1, 'ingenomen'), /nog niet goedgekeurd/);
    await aanvragen.zetStatus(a.id, 'goedgekeurd', { door: 'Karin' });
    await assert.rejects(fase(f1, 'klaar'), e => e.status === 409 && /Verwacht/.test(e.message));
    await assert.rejects(fase(f1, 'bestaatniet'), e => e.status === 400);
    for (const f of ['ingenomen', 'diagnose', 'wacht_op_onderdelen', 'in_reparatie', 'klaar']) assert.equal((await fase(f1, f)).werkplaats_fase, f);
    assert.equal((await fase(f1, 'in_reparatie')).fase_tekst, 'In reparatie', 'terug kan waar dat in het echt gebeurt');
    await fase(f1, 'klaar');
    await assert.rejects(fase(f1, 'diagnose'), e => e.status === 409);
    assert.equal((await aanvragen.klantStatusVan(a.id)).code, 'aan_het_werk');
    for (const f of ['ingenomen', 'diagnose', 'klaar']) await fase(f2, f);
    assert.equal((await aanvragen.klantStatusVan(a.id)).code, 'klaar_voor_ophalen');
    await fase(f1, 'opgehaald');
    assert.equal((await aanvragen.haalAanvraag(a.id)).status, 'goedgekeurd');
    await fase(f2, 'opgehaald');
    assert.equal((await aanvragen.haalAanvraag(a.id)).status, 'afgerond');
    const log = (await aanvragen.aanvraagBijToken(a.token)).logboek.map(l => l.tekst);
    assert.ok(log.includes('Batavus: wacht op onderdelen'), log.join(' | '));
    const opLocatie = await aanvragen.maakAanvraag(formulier());
    await aanvragen.zetStatus(opLocatie.id, 'goedgekeurd', { door: 'Karin' });
    await assert.rejects(fase(opLocatie.fietsen[0].id, 'ingenomen'), /op locatie/);
  });

  await t.test('ophalen en brengen: ophalen via Nieuw binnen, terugbrengen ontstaat als alles klaar is, afgerond na het terugbrengen', async () => {
    const a = await aanvragen.maakAanvraag(formulier({ soort: 'ophalen_brengen', klant: { naam: 'Olaf Ophaal', email: 'olaf@example.com', telefoon: '0600000003' } }));
    const ticket = (await haal('/api/beheer/nieuw')).data.tickets.find(x => x.id === a.id);
    assert.equal(ticket.soort, 'ophalen');
    const ok = await post(`/api/beheer/nieuw/${a.id}/goedkeuren`, { wijze: 'klant_kiest' });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    let wos = await aanvragen.werkordersVan(a.id);
    assert.deepEqual(wos.map(w => [w.extern_ref, w.soort, w.status]), [[a.nummer, 'ophalen', 'planbaar']]);
    assert.equal((await aanvragen.klantStatusVan(a.id)).code, 'afspraak_plannen');
    // De monteur haalt op (hier rechtstreeks op afgerond gezet) en de werkplaats werkt de fiets af.
    await db.q(`UPDATE werkorders SET status='afgerond' WHERE id=$1`, [wos[0].id]);
    await aanvragen.werkorderAfgerond(wos[0].id);
    assert.equal((await aanvragen.haalAanvraag(a.id)).status, 'goedgekeurd', 'na ophalen is de aanvraag nog niet klaar');
    const f = a.fietsen[0].id;
    for (const s of ['ingenomen', 'diagnose', 'in_reparatie']) await aanvragen.zetFase(f, s, { door: 'Wim', rol: 'werkplaats' });
    assert.equal((await aanvragen.klantStatusVan(a.id)).code, 'aan_het_werk');
    await aanvragen.zetFase(f, 'klaar', { door: 'Wim', rol: 'werkplaats' });
    wos = await aanvragen.werkordersVan(a.id);
    assert.deepEqual(wos.map(w => [w.extern_ref, w.soort, w.status]), [[a.nummer, 'ophalen', 'afgerond'], [`${a.nummer}-T`, 'afleveren', 'planbaar']]);
    const ks = await aanvragen.klantStatusVan(a.id);
    assert.deepEqual([ks.code, ks.stappen.find(s => s.huidig).code], ['terugbrengen', 'terugbrengen']);
    const [planlink] = await db.q(`SELECT soort FROM berichten WHERE werkorder_id=$1`, [wos[1].id]);
    assert.equal(planlink?.soort, 'planlink', 'de klant krijgt de link om een moment voor het terugbrengen te kiezen');
    // De monteur brengt terug.
    await db.q(`UPDATE werkorders SET rit_id=$2, status='ingepland', volgorde=2 WHERE id=$1`, [wos[1].id, cookies.rit]);
    assert.equal((await post(`/api/monteur/stop/${wos[1].id}/klaar`, {}, 'anne')).status, 200);
    const klaar = await aanvragen.aanvraagDetails(a.id);
    assert.deepEqual([klaar.status, klaar.fietsen[0].werkplaats_fase, klaar.klant_status.code], ['afgerond', 'opgehaald', 'afgerond']);
  });

  await t.test('annuleren haalt open werkorders uit de planning; een lopende werkorder houdt het tegen', async () => {
    const a = await aanvragen.maakAanvraag(formulier());
    await aanvragen.zetStatus(a.id, 'goedgekeurd', { door: 'Karin' });
    const wo = await aanvragen.maakWerkorderVoorAanvraag(a.id, {}, 'Karin');
    assert.deepEqual([wo.aanvraag_id, wo.status], [a.id, 'planbaar']);
    await db.q(`UPDATE werkorders SET status='onderweg' WHERE id=$1`, [wo.id]);
    await assert.rejects(aanvragen.zetStatus(a.id, 'geannuleerd', { door: 'Karin' }), /al onderweg/);
    await db.q(`UPDATE werkorders SET status='ingepland' WHERE id=$1`, [wo.id]);
    assert.equal((await aanvragen.zetStatus(a.id, 'geannuleerd', { door: 'Karin', reden: 'Klant belde af' })).status, 'geannuleerd');
    assert.equal((await db.q('SELECT status FROM werkorders WHERE id=$1', [wo.id]))[0].status, 'geannuleerd');
    await assert.rejects(aanvragen.maakWerkorderVoorAanvraag(a.id, {}, 'Karin'), e => e.status === 409);
  });

  await t.test('rollen: werkplaats komt niet in het beheer, wel in de werkplaats', async () => {
    const wim = await post('/api/beheer/gebruikers', { naam: 'Wim Werkplaats', email: 'wim@example.com', wachtwoord: 'werkplaats-wachtwoord', rol: 'werkplaats' });
    assert.deepEqual([wim.status, wim.data.rol], [201, 'werkplaats']);
    const login = await roep('/api/beheer/login', { body: { email: 'wim@example.com', wachtwoord: 'werkplaats-wachtwoord' } });
    assert.deepEqual([login.status, login.data.rol], [200, 'werkplaats']);
    cookies.wim = login.cookie;
    assert.equal((await haal('/api/beheer/ik', 'wim')).status, 403);
    assert.equal((await haal('/api/beheer/nieuw', 'wim')).status, 403);
    assert.equal((await haal('/api/beheer/aanvragen-bestaat-nog-niet', 'wim')).status, 403);
    assert.equal((await haal('/api/werkplaats/bord', 'wim')).status, 200, 'de werkplaats komt op het bord');
    assert.equal((await haal('/api/werkplaats/bord')).status, 200, 'kantoor mag ook in de werkplaats');
    assert.equal((await roep('/api/werkplaats/bord')).status, 401);
    assert.equal((await haal('/api/beheer/tweestap', 'wim')).data.rol, 'werkplaats', 'de eigen tweede stap mag wel');
    cookies.anneAlsKantoor = cookies.anne;
    assert.equal((await roep('/api/werkplaats/bord', { als: 'anne' })).status, 401, 'een monteurcookie is geen kantoorcookie');
  });

  await t.test('koppelingen: standaard uit; nagebootst antwoordt en logt zonder persoonsgegevens; echt is nog niet gebouwd', async () => {
    const k = await import('../src/integraties/index.js');
    const gedeeld = await import('../src/integraties/gedeeld.js');
    const tel = async () => (await db.q('SELECT count(*)::int AS n FROM integratie_log'))[0].n;
    assert.deepEqual(gedeeld.DIENSTEN.map(gedeeld.stand), ['uit', 'uit', 'uit', 'uit', 'uit', 'uit']);
    const voor = await tel();
    assert.equal(await k.wilmar.maakWerkorder({ nummer: 'A-1' }), null);
    assert.equal(await k.ga4.meldGebeurtenis('aanvraag_ingediend', { referentie: 'A-1' }), null);
    assert.equal(await tel(), voor, 'uit: niets gelogd');
    for (const d of gedeeld.DIENSTEN) process.env[`INTEGRATIE_${d.toUpperCase()}`] = 'nagebootst';
    try {
      assert.match((await k.wilmar.maakWerkorder({ nummer: a1.nummer })).extern_id, /^WM-NB-/);
      assert.equal(typeof (await k.wilmar.haalFactuur('WM-NB-1')).totaal_cent, 'number');
      assert.match((await k.moneybird.vindOfMaakContact({ id: sanne.id, email: 'sanne@example.com' })).contact_id, /^MB-NB-/);
      assert.ok((await k.paynl.maakBetaallink({ bedrag_cent: 4500, omschrijving: 'Reparatie', referentie: a1.nummer })).url.includes('bedrag=4500'));
      assert.equal(await k.plugandpay.abonnementVan({ id: sanne.id }), null);
      await db.q(`INSERT INTO abonnementen (klant_id, plan, status, bron, sinds) VALUES ($1, 'Onderhoud Plus', 'actief', 'kantoor', '2026-01-01')`, [sanne.id]);
      assert.equal((await k.plugandpay.abonnementVan({ id: sanne.id })).plan, 'Onderhoud Plus');
      assert.deepEqual(await k.aircall.herkenBeller('+31 6 87654321'), { klant_id: sanne.id, naam: 'Sanne de Vries', open_aanvragen: (await aanvragen.lijstAanvragen({ klant_id: sanne.id, status: 'nieuw,afwachting,goedgekeurd' })).totaal });
      assert.equal(await k.aircall.herkenBeller('0201234567'), null);
      assert.deepEqual(await k.ga4.meldGebeurtenis('aanvraag_goedgekeurd', { referentie: a1.nummer }), { ok: true });
      await assert.rejects(k.ga4.meldGebeurtenis('iets_anders', {}), /Onbekende gebeurtenis/);
      // Een aanvraag indienen meldt zich bij GA4 (op de achtergrond).
      const voorGa = (await db.q(`SELECT count(*)::int AS n FROM integratie_log WHERE dienst='ga4' AND wat='meldGebeurtenis'`))[0].n;
      await aanvragen.maakAanvraag(formulier());
      await new Promise(r => setTimeout(r, 50));
      assert.equal((await db.q(`SELECT count(*)::int AS n FROM integratie_log WHERE dienst='ga4' AND wat='meldGebeurtenis'`))[0].n, voorGa + 1);
      process.env.INTEGRATIE_WILMAR = 'echt';
      await assert.rejects(k.wilmar.maakWerkorder({ nummer: 'A-1' }), /nog niet gebouwd/);
      const log = await db.q('SELECT dienst, wat, stand, uitkomst, referentie, fout FROM integratie_log ORDER BY id');
      const tekst = JSON.stringify(log);
      assert.ok(!/sanne|example\.com|8765/i.test(tekst), `geen persoonsgegevens in het log: ${tekst}`);
      assert.ok(log.some(l => l.dienst === 'moneybird' && l.referentie === `klant-${sanne.id}`));
      assert.deepEqual(Object.values(log.at(-1)).slice(0, 4), ['wilmar', 'maakWerkorder', 'echt', 'mislukt']);
      assert.equal(gedeeld.zonderGeheimen('Bearer abc123 voor jan@example.com op 06-12345678'), 'Bearer [weg] voor [e-mail] op [nummer]');
    } finally { for (const d of gedeeld.DIENSTEN) delete process.env[`INTEGRATIE_${d.toUpperCase()}`]; }
  });
});
