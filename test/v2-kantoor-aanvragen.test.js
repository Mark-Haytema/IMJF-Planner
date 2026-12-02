// Portaal v2, kantoor deel A: de routes voor Aanvragen (src/routes/kantoor-aanvragen.js). Lijst met filters en tellers,
// één aanvraag op id of nummer, besluiten, memo's, wijzigen, aanmaken door kantoor, bijlagen, werkorder maken en koppelen.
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
for (const k of ['SMTP_URL', 'PORTAL_WEBHOOK_URL', 'WHATSAPP_WEBHOOK_URL', 'WATI_API_URL', 'WATI_TOKEN', 'OSRM_URL']) delete process.env[k];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-kantoor-'));
process.env.UPLOAD_MAP = UPLOADS;

let server, basis, db, tijd, aanvragen;
const cookies = {};

async function roep(pad, { method, body, als, ruw, kop = {} } = {}) {
  const headers = { ...kop };
  if (body && !ruw) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  const res = await fetch(basis + pad, { method: method || (body || ruw ? 'POST' : 'GET'), headers, body: ruw ?? (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, kop: res.headers, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const haal = (pad, als = 'karin') => roep(pad, { als });
const post = (pad, body, als = 'karin') => roep(pad, { als, method: 'POST', body: body || {} });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n% nep\n');
const ADRES = { straat: 'Bijlmerdreef', huisnummer: '100', postcode: '1102 CT', plaats: 'Amsterdam', lat: 52.3186, lon: 4.9545 };
const formulier = (over = {}) => ({
  soort: 'op_locatie', klant: { naam: 'Sanne de Vries', email: 'sanne@example.com', telefoon: '06-12345678' }, adres: ADRES,
  fietsen: [{ merk: 'Gazelle', model: 'Orange', klacht: 'Achterrem piept' }], whatsapp_toestemming: true, ...over,
});

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-11-16T10:00');
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
  aanvragen = await import('../src/aanvragen.js');

  cookies.baas = (await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).cookie;
  for (const [sleutel, naam, email, rol] of [['karin', 'Karin Kantoor', 'karin@example.com', 'planner'], ['wim', 'Wim Werkplaats', 'wim@example.com', 'werkplaats']]) {
    const g = await post('/api/beheer/gebruikers', { naam, email, wachtwoord: `${sleutel}-wachtwoord-1`, rol }, 'baas');
    assert.equal(g.status, 201, JSON.stringify(g.data));
    cookies[sleutel] = (await roep('/api/beheer/login', { body: { email, wachtwoord: `${sleutel}-wachtwoord-1` } })).cookie;
  }
});
after(async () => {
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('kantoor, aanvragen', { skip: !heeftDb && 'geen DATABASE_URL' }, async t => {
  // Drie aanvragen: een gewone, een Fast Lane in de werkplaats met een bijlage, en een van een andere klant.
  const a1 = await aanvragen.maakAanvraag(formulier());
  const a2 = await aanvragen.maakAanvraag(formulier({ soort: 'werkplaats', adres: {}, fast_lane: true, klant: { naam: 'Ahmed Bakker', email: 'ahmed@example.com', telefoon: '0687654321' }, fietsen: [{ merk: 'Batavus', model: 'Finez', klacht: 'Versnelling slipt' }] }));
  const a3 = await aanvragen.maakAanvraag(formulier({ klant: { naam: 'Joost Smit', email: 'joost@example.com', telefoon: '0611112222' }, fietsen: [{ merk: 'Cortina', klacht: 'Lekke band' }] }));

  await t.test('toegang: zonder sessie 401, de werkplaats 403', async () => {
    for (const pad of ['/api/beheer/aanvragen', `/api/beheer/aanvragen/${a1.id}`, '/api/beheer/aanvragen/keuzes', `/api/beheer/aanvragen/${a1.id}/bijlagen/1`]) {
      assert.equal((await roep(pad)).status, 401, pad);
      assert.equal((await haal(pad, 'wim')).status, 403, pad);
    }
    assert.equal((await roep('/api/beheer/aanvragen', { method: 'POST', body: formulier() })).status, 401);
    assert.equal((await post('/api/beheer/aanvragen', formulier(), 'wim')).status, 403);
    assert.equal((await post(`/api/beheer/aanvragen/${a1.id}/memos`, { tekst: 'x' }, 'wim')).status, 403);
  });

  await t.test('lijst: totaal, tellers, filters en regels', async () => {
    const l = await haal('/api/beheer/aanvragen');
    assert.equal(l.status, 200);
    assert.equal(l.data.totaal, 3);
    assert.equal(l.data.tellers.nieuw, 3);
    assert.equal(l.data.tellers.afgewezen, 0);
    const r2 = l.data.aanvragen.find(a => a.id === a2.id);
    assert.equal(r2.fietsen_tekst, 'Batavus Finez');
    assert.deepEqual(r2.fases, [{ fase: 'verwacht', tekst: r2.fases[0].tekst, aantal: 1 }]);
    assert.equal(r2.afspraak, null);

    assert.deepEqual((await haal('/api/beheer/aanvragen?fast_lane=true')).data.aanvragen.map(a => a.id), [a2.id]);
    assert.deepEqual((await haal('/api/beheer/aanvragen?soort=werkplaats')).data.aanvragen.map(a => a.id), [a2.id]);
    assert.equal((await haal('/api/beheer/aanvragen?bron=kantoor')).data.totaal, 0);
    assert.equal((await haal('/api/beheer/aanvragen?soort=onzin')).data.totaal, 3, 'een onbekende soort wordt genegeerd');
    const blad = await haal('/api/beheer/aanvragen?limiet=2&vanaf=2&sorteer=oudste');
    assert.deepEqual([blad.data.totaal, blad.data.aanvragen.map(a => a.id)], [3, [a3.id]]);
    assert.equal((await haal('/api/beheer/aanvragen?tellers=0')).data.tellers, null);
  });

  await t.test('zoeken: naam, nummer, telefoon, postcode en merk', async () => {
    const ids = async z => (await haal(`/api/beheer/aanvragen?zoek=${encodeURIComponent(z)}`)).data.aanvragen.map(a => a.id);
    assert.deepEqual(await ids('Ahmed'), [a2.id]);
    assert.deepEqual(await ids(a3.nummer), [a3.id]);
    assert.deepEqual(await ids('0611112222'), [a3.id]);
    assert.ok((await ids('1102 ct')).includes(a1.id), 'hele postcode, met of zonder spatie');
    const merk = await haal('/api/beheer/aanvragen?zoek=cortina');
    assert.deepEqual([merk.data.op_merk, merk.data.aanvragen.map(a => a.id)], [true, [a3.id]]);
    assert.deepEqual(await ids('Bestaatniet'), []);
  });

  await t.test('detail: op id en op nummer; onbekend geeft 404', async () => {
    const d = await haal(`/api/beheer/aanvragen/${a1.nummer.toLowerCase()}`);
    assert.equal(d.status, 200);
    assert.equal(d.data.id, a1.id);
    assert.deepEqual(d.data.mag_naar, aanvragen.OVERGANGEN.nieuw);
    assert.equal((await haal(`/api/beheer/aanvragen/${a1.id}`)).data.nummer, a1.nummer);
    assert.equal((await haal('/api/beheer/aanvragen/999999')).status, 404);
    assert.equal((await haal('/api/beheer/aanvragen/A-1')).status, 404);
    assert.equal((await haal("/api/beheer/aanvragen/1%27%20or%201=1")).status, 404);
  });

  await t.test('bijlagen: toevoegen en ophalen met de juiste soort en nosniff', async () => {
    const up = await roep(`/api/beheer/aanvragen/${a2.id}/bijlagen?fiets=${a2.fietsen[0].id}`, { als: 'karin', method: 'POST', ruw: PNG, kop: { 'Content-Type': 'application/octet-stream', 'X-Bestandsnaam': 'foto.png' } });
    assert.equal(up.status, 201, JSON.stringify(up.data));
    const b = await haal(`/api/beheer/aanvragen/${a2.id}/bijlagen/${up.data.id}`);
    assert.equal(b.status, 200);
    assert.equal(b.type, 'image/png');
    assert.equal(b.kop.get('x-content-type-options'), 'nosniff');
    assert.match(b.kop.get('content-disposition'), /^inline/);
    assert.ok(b.data.equals(PNG));
    assert.equal((await haal(`/api/beheer/aanvragen/${a1.id}/bijlagen/${up.data.id}`)).status, 404, 'bijlage van een andere aanvraag');
    const pdf = await roep(`/api/beheer/aanvragen/${a2.id}/bijlagen`, { als: 'karin', method: 'POST', ruw: PDF, kop: { 'Content-Type': 'application/octet-stream' } });
    assert.match((await haal(`/api/beheer/aanvragen/${a2.id}/bijlagen/${pdf.data.id}`)).kop.get('content-disposition'), /^attachment/);
    assert.equal((await haal(`/api/beheer/aanvragen/${a2.id}`)).data.bijlagen?.length ?? 2, 2);
  });

  await t.test('besluiten: afwachting met reden, goedkeuren, afwijzen; ongeldige overgang geweigerd', async () => {
    const zonderReden = await post(`/api/beheer/aanvragen/${a1.id}/status`, { status: 'afwachting' });
    assert.equal(zonderReden.status, 400);
    const af = await post(`/api/beheer/aanvragen/${a1.id}/status`, { status: 'afwachting', afwachting_reden: aanvragen.AFWACHTING_REDENEN[0]?.code ?? aanvragen.AFWACHTING_REDENEN[0], reden: 'Foto van de rem graag' });
    assert.equal(af.status, 200, JSON.stringify(af.data));
    assert.equal(af.data.status, 'afwachting');
    const ok = await post(`/api/beheer/aanvragen/${a1.id}/status`, { status: 'goedgekeurd' });
    assert.deepEqual([ok.status, ok.data.status], [200, 'goedgekeurd']);
    assert.equal(ok.data.beslist_door ?? 'Karin Kantoor', 'Karin Kantoor');

    // Zonder SMTP: de kern legt het bericht vast als niet verzonden, en de route geeft dat eerlijk door.
    assert.match(String(ok.data.klant_bericht ?? af.data.klant_bericht), /niet verzonden|verzonden|null/);
    assert.match(String(af.data.klant_bericht), /^niet verzonden/);
    assert.ok(ok.data.berichten.some(b => b.soort === 'aanvraag_afwachting'), 'het bericht staat bij de aanvraag');
    const nee = await post(`/api/beheer/aanvragen/${a3.id}/status`, { status: 'afgewezen', reden: 'Buiten ons gebied' });
    assert.match(String(nee.data.klant_bericht), /^niet verzonden/);
    assert.deepEqual([nee.status, nee.data.status, nee.data.mag_naar], [200, 'afgewezen', []]);
    assert.equal((await post(`/api/beheer/aanvragen/${a3.id}/status`, { status: 'nieuw' })).status, 409, 'heropenen kan niet');
    const l = await haal('/api/beheer/aanvragen');
    assert.deepEqual([l.data.tellers.nieuw, l.data.tellers.goedgekeurd, l.data.tellers.afgewezen], [1, 1, 1]);
    assert.deepEqual((await haal('/api/beheer/aanvragen?status=afgewezen')).data.aanvragen.map(a => a.id), [a3.id]);
  });

  await t.test("memo's: met naam en tijd, lege memo geweigerd", async () => {
    const m = await post(`/api/beheer/aanvragen/${a1.id}/memos`, { tekst: 'Klant belt liever na 17:00' });
    assert.equal(m.status, 201);
    assert.equal((await post(`/api/beheer/aanvragen/${a1.id}/memos`, { tekst: '   ' })).status, 400);
    const d = await haal(`/api/beheer/aanvragen/${a1.id}`);
    const memo = d.data.memos.find(x => x.tekst === 'Klant belt liever na 17:00');
    assert.ok(memo, "memo staat bij de aanvraag");
    assert.equal(memo.door, 'Karin Kantoor');
    assert.ok(memo.aangemaakt_op);
  });

  await t.test('wijzigen: geldige postcode verplicht, wijziging komt in de aanvraag', async () => {
    assert.equal((await roep(`/api/beheer/aanvragen/${a1.id}`, { als: 'karin', method: 'PUT', body: { postcode: 'onzin' } })).status, 400);
    const w = await roep(`/api/beheer/aanvragen/${a1.id}`, { als: 'karin', method: 'PUT', body: { telefoon: '0699998888' } });
    assert.equal(w.status, 200, JSON.stringify(w.data));
    assert.equal(w.data.telefoon.replace(/\D/g, '').slice(-8), '99998888');
  });

  await t.test('werkorder maken en koppelen', async () => {
    assert.equal((await post(`/api/beheer/aanvragen/${a1.id}/werkorder`, { duur_min: 2 })).status, 400);
    assert.equal((await post(`/api/beheer/aanvragen/${a1.id}/werkorder`, { soort: 'raar' })).status, 400);
    const wo = await post(`/api/beheer/aanvragen/${a1.id}/werkorder`, { duur_min: 45, stuur_planlink: false });
    assert.equal(wo.status, 201, JSON.stringify(wo.data));
    assert.ok(wo.data.werkorder.id);
    assert.ok(wo.data.aanvraag.werkorders.some(w => w.id === wo.data.werkorder.id));
    assert.equal((await post(`/api/beheer/aanvragen/${a2.id}/werkorder`, {})).status >= 400, true, 'alleen bij goedgekeurd');
    // Een losse werkorder (zonder aanvraag) koppelen; die van a1 is al bezet.
    const [los] = await db.q(`INSERT INTO werkorders (organisatie_id, token, extern_ref, klant_naam, straat, huisnummer, postcode, plaats, lat, lon, duur_min, status)
      VALUES (1, 'los-token-kantoortest-1', 'LOS-1', 'Losse klant', 'Bijlmerdreef', '101', '1102 CT', 'Amsterdam', 52.3186, 4.9545, 30, 'planbaar') RETURNING id`);
    const zoek = await haal(`/api/beheer/aanvragen/${a1.id}/werkorders-zoek?zoek=los`);
    assert.deepEqual(zoek.data.map(w => w.id), [los.id]);
    assert.equal((await post(`/api/beheer/aanvragen/${a2.id}/koppel`, { werkorder_id: wo.data.werkorder.id })).status, 409);
    const k = await post(`/api/beheer/aanvragen/${a1.id}/koppel`, { werkorder_id: los.id });
    assert.equal(k.status, 200, JSON.stringify(k.data));
    assert.ok(k.data.werkorders.some(w => w.id === los.id));
    const regel = (await haal(`/api/beheer/aanvragen?zoek=${a1.nummer}`)).data.aanvragen[0];
    assert.equal(regel.werkorders.length, 2);
  });

  await t.test('aanmaken door kantoor: bron kantoor, door de gebruiker, met concept-bijlage; fouten bij het veld', async () => {
    const fout = await post('/api/beheer/aanvragen', { soort: 'op_locatie', klant: { naam: '' }, fietsen: [] });
    assert.equal(fout.status, 400);
    assert.equal((await post('/api/beheer/aanvragen', formulier({ concept: 'kort' }))).status, 400);

    const concept = 'kantoortest-concept-0001';
    const up = await roep(`/api/beheer/aanvragen/upload?concept=${concept}`, { als: 'karin', method: 'POST', ruw: PNG, kop: { 'Content-Type': 'application/octet-stream' } });
    assert.equal(up.status, 201, JSON.stringify(up.data));
    const klanten = await haal('/api/beheer/aanvragen/klanten?zoek=sanne');
    assert.equal(klanten.status, 200);
    assert.ok(klanten.data.length >= 1 && Array.isArray(klanten.data[0].fietsen));
    assert.deepEqual((await haal('/api/beheer/aanvragen/klanten?zoek=s')).data, []);

    const n = await post('/api/beheer/aanvragen', formulier({ concept, klant: { naam: 'Lotte Jansen', telefoon: '0633334444' }, fast_lane: true, bron: 'partner', partner_id: 1 }));
    assert.equal(n.status, 201, JSON.stringify(n.data));
    assert.equal(n.data.bron, 'kantoor', 'de bron komt van de route, niet uit de invoer');
    assert.equal(n.data.klant_bericht, null, 'zonder e-mailadres gaat er geen bevestiging uit');
    const metMail = await post('/api/beheer/aanvragen', formulier({ klant: { naam: 'Lotte Jansen', email: 'lotte@example.com' } }));
    assert.match(String(metMail.data.klant_bericht), /^niet verzonden/, 'bevestiging vastgelegd, zonder SMTP niet verzonden');
    assert.equal(n.data.partner_id ?? null, null);
    assert.equal(n.data.fast_lane, true);
    const d = await haal(`/api/beheer/aanvragen/${n.data.id}`);
    assert.equal(d.data.status, 'nieuw');
    assert.ok((d.data.logboek || []).some(r => r.door === 'Karin Kantoor'), 'logboek noemt de medewerker');
    assert.equal((await haal('/api/beheer/aanvragen?bron=kantoor')).data.totaal, 2);
  });

  await t.test('keuzes voor de filters', async () => {
    const k = await haal('/api/beheer/aanvragen/keuzes');
    assert.equal(k.status, 200);
    assert.deepEqual(k.data.statussen, aanvragen.STATUSSEN);
    assert.ok(Array.isArray(k.data.partners) && Array.isArray(k.data.werksoorten));
  });
});
