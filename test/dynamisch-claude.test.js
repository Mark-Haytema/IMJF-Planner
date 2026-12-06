// Dynamisch plannen: de koppeling met Claude (src/integraties/claude.js) en de kaart bij Instellingen > Koppelingen.
// Getest tegen een NEPDIENST op localhost die POST /v1/messages en GET /v1/models/<id> nadoet; nooit tegen api.anthropic.com.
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
// Niets uit de omgeving van de machine mag meedoen: alleen wat deze test zelf invult.
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_PROFILE', 'ANTHROPIC_LOG', 'CLAUDE_MODEL', 'INTEGRATIE_CLAUDE']) delete process.env[k];
process.env.KOPPELINGEN_TESTADRESSEN = '1';
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-claude-'));
process.env.UPLOAD_MAP = process.env.UPLOAD_MAP || UPLOADS;

const SLEUTEL = 'sk-ant-test-0123456789abcdefGEHEIM';
const VERKEERD = 'sk-ant-verkeerd-9876543210zyxwvuFOUT';
const ALLE = [SLEUTEL, VERKEERD];

// De invoer zoals src/dynamisch.js hem maakt (alleen aantallen; monteurs als nummer).
const INVOER = {
  vandaag: '2026-12-06',
  regels: { min_per_rit: 5, max_wacht_dagen: 7, eerste_dag: '2026-12-08', laatste_dag: '2026-12-20' },
  regios: [
    { id: 3, naam: 'Zuid', wachtend: 6, waarvan_in_beoordeling: 2, fast_lane: 1, oudste_wacht_dagen: 5, werk_min: 270, vrije_plekken: 0, tekort: 6, buren: [{ id: 4, km: 3.2 }] },
    { id: 4, naam: 'Oost', wachtend: 2, waarvan_in_beoordeling: 0, fast_lane: 0, oudste_wacht_dagen: 8, werk_min: 90, vrije_plekken: 0, tekort: 2, buren: [{ id: 3, km: 3.2 }] },
  ],
  dagen: [{ datum: '2026-12-09', weekdag: 'woensdag', monteur_id: 2, capaciteit: 9, werk: 'alles' }],
  open_ritten: [{ datum: '2026-12-08', monteur_id: 1, regio_ids: [1], stops: 3, capaciteit: 9, dynamisch: true }],
};
const VOORSTEL = {
  ritten: [{ datum: '2026-12-09', monteur_id: 2, regio_ids: [3, 4], reden: '8 wachtenden in Zuid en Oost, oudste wacht 8 dagen, 1 Fast Lane.' }],
  toelichting: 'Zuid en Oost samen op woensdag; Oost haalt alleen het minimum niet.',
};

let server, basis, db, K, C, G, nep, nepBasis;
const cookies = {};
const antwoorden = [];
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
const zet = body => roep('/api/beheer/koppelingen/claude', { method: 'PUT', body, als: 'baas' });
const toets = () => roep('/api/beheer/koppelingen/claude/test', { method: 'POST', body: {}, als: 'baas' });
const kaart = async () => (await roep('/api/beheer/koppelingen', { als: 'baas' })).data.koppelingen.find(k => k.dienst === 'claude');

// ---- De nepdienst ------------------------------------------------------------------------------------------------
const gezien = [];
let gedrag = 'goed';
const bericht = (inhoud, extra = {}) => ({
  id: 'msg_nep_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
  content: [{ type: 'thinking', thinking: '', signature: 'nep' }, { type: 'text', text: inhoud }],
  stop_reason: 'end_turn', stop_sequence: null, stop_details: null, usage: { input_tokens: 1234, output_tokens: 567 }, ...extra,
});
function nepdienst(req, res) {
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    // SDK 1.x (API-versie 2026-10-21) stuurt de sleutel als Authorization: Bearer; oudere versies als x-api-key. Beide nadoen.
    const sleutel = req.headers['x-api-key'] || String(req.headers.authorization || '').replace(/^Bearer /, '');
    gezien.push({ methode: req.method, pad: u.pathname, kop: req.headers, body });
    const json = (status, d) => { if (res.destroyed) return; res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(typeof d === 'string' ? d : JSON.stringify(d)); };
    // Een dienst die de meegestuurde sleutel terugzegt in zijn foutmelding: die mag nergens bij ons terechtkomen.
    const weiger = () => json(401, { type: 'error', error: { type: 'authentication_error', message: `invalid x-api-key: ${sleutel}` } });
    if (req.method === 'GET' && u.pathname.startsWith('/v1/models/')) {
      if (sleutel !== SLEUTEL) return weiger();
      const id = decodeURIComponent(u.pathname.slice('/v1/models/'.length));
      if (id !== 'claude-opus-5-5') return json(404, { type: 'error', error: { type: 'not_found_error', message: `model: ${id}` } });
      return json(200, { type: 'model', id, display_name: 'Claude Opus 5.5', created_at: '2026-10-01T00:00:00Z' });
    }
    if (req.method === 'POST' && u.pathname === '/v1/messages') {
      if (sleutel !== SLEUTEL) return weiger();
      switch (gedrag) {
        case 'goed': return json(200, bericht(JSON.stringify(VOORSTEL)));
        case 'fallback': return json(200, { ...bericht(JSON.stringify(VOORSTEL)), model: 'claude-opus-4-8',
          content: [{ type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' } }, { type: 'text', text: JSON.stringify(VOORSTEL) }] });
        case 'leeg': return json(200, bericht(JSON.stringify({ ritten: [], toelichting: 'Noord heeft 3 wachtenden, 2 te weinig.' })));
        case 'lang': return json(200, bericht(JSON.stringify({ ritten: [{ ...VOORSTEL.ritten[0], regio_ids: [3, 3, 4], reden: 'x'.repeat(500) }], toelichting: 'y'.repeat(900) })));
        case 'weigering': return json(200, bericht('', { content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: null, explanation: null } }));
        case 'afgekapt': return json(200, bericht('{"ritten": [', { stop_reason: 'max_tokens' }));
        case 'kapot': return json(200, bericht('dit is geen { json'));
        case 'vorm': return json(200, bericht(JSON.stringify({ ritten: [{ datum: '9-12-2026', monteur_id: '2', regio_ids: [3], reden: 'x' }], toelichting: 'z' })));
        case 'vorm2': return json(200, bericht(JSON.stringify({ ritten: [{ datum: '2026-02-30', monteur_id: 2, regio_ids: [3], reden: 'x' }], toelichting: 'z' })));
        case 'teveel': return json(200, bericht(JSON.stringify({ ritten: Array.from({ length: 41 }, () => VOORSTEL.ritten[0]), toelichting: 'z' })));
        case 'storing': return json(500, { type: 'error', error: { type: 'api_error', message: `intern: ${sleutel}` } });
        case 'druk': res.writeHead(429, { 'Content-Type': 'application/json', 'retry-after': '0' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'te veel' } }));
        case 'wegvallen': return req.socket.destroy();
        case 'traag': return setTimeout(() => json(200, bericht(JSON.stringify(VOORSTEL))), 2_000);
        default: return json(500, {});
      }
    }
    json(404, { type: 'error', error: { type: 'not_found_error', message: 'onbekend' } });
  });
}

before(async () => {
  if (!heeftDb) return;
  for (const m of ['log', 'warn', 'error', 'info', 'debug']) { oudConsole[m] = console[m]; console[m] = (...a) => { logregels.push(a.map(x => (x instanceof Error ? `${x.message} ${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); oudConsole[m](...a); }; }
  db = await import('../src/db.js');
  const tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS dynamiek_rondes, koppelingen, koppeling_wijzigingen, integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-12-06T10:00');
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
  nep = http.createServer(nepdienst);
  await new Promise(klaar => nep.listen(0, '127.0.0.1', klaar));
  nepBasis = `http://127.0.0.1:${nep.address().port}`;
  K = await import('../src/koppelingen.js');
  C = await import('../src/integraties/claude.js');
  G = await import('../src/integraties/gedeeld.js');
  cookies.baas = (await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).cookie;
});
after(async () => {
  if (!heeftDb) return;
  await db.q('DROP TABLE IF EXISTS dynamiek_rondes, koppelingen, koppeling_wijzigingen').catch(() => {});
  await K.laadKoppelingen().catch(() => {});
  for (const m of Object.keys(oudConsole)) console[m] = oudConsole[m];
  server?.close(); nep?.close(); nep?.closeAllConnections?.();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

/** Roept vraagRitvoorstel aan en geeft de ClaudeFout terug (faalt als er iets anders wordt gegooid of niets). */
async function fout(opties) {
  try { await C.vraagRitvoorstel(INVOER, opties); } catch (e) {
    assert.ok(e instanceof C.ClaudeFout, `geen ClaudeFout maar ${e?.constructor?.name}: ${e?.message}`);
    for (const g of ALLE) assert.ok(!e.message.includes(g), 'sleutel in de melding');
    assert.ok(!/invalid x-api-key|intern:/.test(e.message), 'tekst van de dienst in de melding');
    return e;
  }
  assert.fail('er werd geen fout gegooid');
}

test('Claude: de vorm van een antwoord (zonder dienst)', async () => {
  const { controleerVorm, ClaudeFout, SCHEMA } = await import('../src/integraties/claude.js');
  const goed = controleerVorm({ ritten: [{ datum: '2026-12-09', monteur_id: 2, regio_ids: [3, 3, 4], reden: `a\nb${'r'.repeat(400)}` }], toelichting: 't'.repeat(700) });
  assert.deepEqual(goed.ritten[0].regio_ids, [3, 4]);
  assert.equal(goed.ritten[0].reden.length, 300);
  assert.ok(!goed.ritten[0].reden.includes('\n'));
  assert.equal(goed.toelichting.length, 600);
  for (const slecht of [null, [], { ritten: {} , toelichting: '' }, { ritten: [] }, { ritten: [{ datum: '2026-13-01', monteur_id: 1, regio_ids: [1], reden: '' }], toelichting: '' },
    { ritten: [{ datum: '2026-12-09', monteur_id: 1.5, regio_ids: [1], reden: '' }], toelichting: '' }, { ritten: [{ datum: '2026-12-09', monteur_id: 1, regio_ids: [], reden: '' }], toelichting: '' },
    { ritten: [{ datum: '2026-12-09', monteur_id: 1, regio_ids: ['1'], reden: '' }], toelichting: '' }, { ritten: [{ datum: '2026-12-09', monteur_id: 1, regio_ids: [1], reden: 3 }], toelichting: '' }])
    assert.throws(() => controleerVorm(slecht), e => e instanceof ClaudeFout && e.code === 'antwoord', JSON.stringify(slecht));
  // Het schema: elk object gesloten en alle velden verplicht.
  const objecten = [SCHEMA, SCHEMA.properties.ritten.items];
  for (const o of objecten) { assert.equal(o.additionalProperties, false); assert.deepEqual([...o.required].sort(), Object.keys(o.properties).sort()); }
  assert.ok(!/minimum|maxLength|minLength|maxItems|minItems/.test(JSON.stringify(SCHEMA)));
});

test('Claude: koppeling, verbindingstest en ritvoorstel tegen een nepdienst', { skip: !heeftDb && 'geen DATABASE_URL' }, async t => {
  await t.test('zonder sleutel: niet ingesteld, stand uit, en geen aanroep', async () => {
    const k = await kaart();
    assert.ok(k, 'de kaart staat in het scherm');
    assert.equal(k.naam, 'Claude (Anthropic)');
    assert.equal(k.toestand, 'niet_ingesteld');
    assert.deepEqual([k.stand, k.stand_bron], ['uit', 'standaard']);
    assert.ok(k.standen.includes('echt'));
    const model = k.velden.find(v => v.naam === 'model');
    assert.deepEqual([model.soort, model.verplicht, model.waarde, model.voorbeeld], ['tekst', false, null, 'claude-opus-5-5']);
    assert.equal(k.velden.find(v => v.naam === 'sleutel').geheim, true);
    assert.equal(C.claudeStaatAan(), false);
    gezien.length = 0;
    assert.equal((await fout()).code, 'uit');
    // Stand echt uit de omgeving, maar geen sleutel: code sleutel, en ook dan niets naar buiten.
    process.env.INTEGRATIE_CLAUDE = 'echt';
    try { assert.equal((await fout()).code, 'sleutel'); } finally { delete process.env.INTEGRATIE_CLAUDE; }
    assert.equal(gezien.length, 0);
  });

  await t.test('sleutel bewaren: versleuteld, nooit terug naar de browser, en de stand gaat vanzelf op echt', async () => {
    const r = await zet({ velden: { adres: nepBasis, model: '' }, geheimen: { sleutel: SLEUTEL } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const s = r.data.velden.find(v => v.naam === 'sleutel');
    assert.deepEqual([s.ingesteld, s.laatste4, s.bron], [true, SLEUTEL.slice(-4), 'scherm']);
    assert.deepEqual([r.data.stand, r.data.stand_bron], ['echt', 'standaard']);
    assert.equal(G.stand('claude'), 'echt', 'stand() zegt hetzelfde als het scherm');
    assert.equal(C.claudeStaatAan(), true);
    assert.equal(r.data.toestand, 'niet_getest');
    const [rij] = await db.q('SELECT row_to_json(k)::text AS t FROM koppelingen k WHERE dienst=$1', ['claude']);
    assert.ok(!rij.t.includes(SLEUTEL) && !rij.t.includes(SLEUTEL.slice(8, 24)), 'geen leesbare sleutel in de database');
  });

  await t.test('verbindingstest: goed, onbekend model en een geweigerde sleutel', async () => {
    gezien.length = 0;
    const r = await toets();
    assert.equal(r.status, 200);
    assert.equal(r.data.uitslag.ok, true, r.data.uitslag.melding);
    assert.equal(r.data.uitslag.melding, 'Werkt: model Claude Opus 5.5 gevonden.');
    assert.equal(r.data.koppeling.toestand, 'werkt');
    assert.deepEqual(gezien.map(g => `${g.methode} ${g.pad}`), ['GET /v1/models/claude-opus-5-5'], 'alleen een leesverzoek, niets dat geld kost');
    assert.ok(gezien[0].kop.authorization === `Bearer ${SLEUTEL}` || gezien[0].kop['x-api-key'] === SLEUTEL, 'de sleutel in de kopregel');

    assert.equal((await zet({ velden: { model: 'claude-bestaat-niet' } })).status, 200);
    const onbekend = await toets();
    assert.equal(onbekend.data.uitslag.ok, false);
    assert.match(onbekend.data.uitslag.melding, /Model claude-bestaat-niet bestaat niet voor deze sleutel \(404\)/);
    assert.equal((await zet({ velden: { model: '' } })).status, 200);

    assert.equal((await zet({ geheimen: { sleutel: VERKEERD } })).status, 200);
    const geweigerd = await toets();
    assert.equal(geweigerd.data.uitslag.melding, 'Sleutel geweigerd (401)');
    assert.equal(geweigerd.data.koppeling.toestand, 'geweigerd');
    assert.equal((await zet({ geheimen: { sleutel: SLEUTEL } })).status, 200);
  });

  await t.test('ritvoorstel: het voorstel, met de juiste kopregels en body', async () => {
    gedrag = 'goed'; gezien.length = 0;
    const v = await C.vraagRitvoorstel(INVOER);
    assert.deepEqual(v.ritten, VOORSTEL.ritten);
    assert.equal(v.toelichting, VOORSTEL.toelichting);
    assert.equal(v.model, 'claude-opus-5-5');
    assert.deepEqual(v.tokens, { in: 1234, uit: 567 });
    assert.ok(Number.isInteger(v.duur_ms) && v.duur_ms >= 0);
    assert.equal(gezien.length, 1);
    const { kop, body, pad } = gezien[0];
    assert.equal(pad, '/v1/messages');
    assert.ok(kop.authorization === `Bearer ${SLEUTEL}` || kop['x-api-key'] === SLEUTEL, 'de sleutel in de kopregel');
    assert.equal(kop['anthropic-version'], '2026-10-21');
    assert.match(kop['anthropic-beta'], /server-side-fallback-2026-07-01/);
    const b = JSON.parse(body);
    assert.equal(b.model, 'claude-opus-5-5', 'leeg modelveld: het standaardmodel');
    assert.equal(b.max_tokens, 16000);
    assert.equal(b.fallbacks, 'default');
    assert.deepEqual(b.thinking, { type: 'adaptive' });
    assert.equal(b.output_config.effort, 'medium');
    assert.equal(b.output_config.format.type, 'json_schema');
    assert.deepEqual(b.output_config.format.schema, C.SCHEMA);
    assert.equal(b.system, C.SYSTEEM);
    for (const verboden of ['temperature', 'top_p', 'top_k', 'budget_tokens', 'tools', 'stream', 'betas']) assert.ok(!Object.hasOwn(b, verboden), verboden);
    assert.equal(b.messages.length, 1);
    assert.equal(b.messages[0].role, 'user');
    assert.deepEqual(JSON.parse(b.messages[0].content), INVOER, 'de invoer gaat precies zo mee');
    assert.ok(!body.includes('"thinking":{"type":"adaptive","budget'));
  });

  await t.test('een ander model uit het scherm, een overstap naar een ander model en een lege lijst', async () => {
    assert.equal((await zet({ velden: { model: 'claude-sonnet-5-5' } })).status, 200);
    gedrag = 'goed'; gezien.length = 0;
    await C.vraagRitvoorstel(INVOER);
    assert.equal(JSON.parse(gezien[0].body).model, 'claude-sonnet-5-5');
    assert.equal((await zet({ velden: { model: '' } })).status, 200);
    gedrag = 'fallback';
    const f = await C.vraagRitvoorstel(INVOER);
    assert.equal(f.model, 'claude-opus-4-8');
    assert.equal(f.ritten.length, 1);
    gedrag = 'leeg';
    const leeg = await C.vraagRitvoorstel(INVOER);
    assert.deepEqual(leeg.ritten, []);
    assert.match(leeg.toelichting, /Noord/);
    gedrag = 'lang';
    const lang = await C.vraagRitvoorstel(INVOER);
    assert.deepEqual([lang.ritten[0].reden.length, lang.toelichting.length, lang.ritten[0].regio_ids], [300, 600, [3, 4]]);
  });

  await t.test('weigering, afgekapt, kapotte JSON en een verkeerde vorm', async () => {
    gedrag = 'weigering'; assert.equal((await fout()).code, 'geweigerd');
    gedrag = 'afgekapt'; assert.equal((await fout()).code, 'antwoord');
    gedrag = 'kapot'; assert.equal((await fout()).code, 'antwoord');
    gedrag = 'vorm'; assert.equal((await fout()).code, 'antwoord');
    gedrag = 'vorm2'; assert.equal((await fout()).code, 'antwoord');
    gedrag = 'teveel'; assert.equal((await fout()).code, 'antwoord');
  });

  await t.test('storingen: 401, 500, 429, verbinding weg en te traag', async () => {
    assert.equal((await zet({ geheimen: { sleutel: VERKEERD } })).status, 200);
    gedrag = 'goed';
    const s = await fout();
    assert.equal(s.code, 'sleutel');
    assert.match(s.message, /weigert de sleutel \(401\)/);
    assert.equal((await zet({ geheimen: { sleutel: SLEUTEL } })).status, 200);

    gedrag = 'storing'; gezien.length = 0;
    const st = await fout();
    assert.equal(st.code, 'fout');
    assert.match(st.message, /status 500/);
    assert.equal(gezien.length, 2, 'één keer opnieuw geprobeerd (maxRetries 1)');
    gedrag = 'druk';
    assert.match((await fout()).message, /te veel verzoeken/);
    gedrag = 'wegvallen';
    const weg = await fout();
    assert.equal(weg.code, 'fout');
    assert.match(weg.message, /niet bereikbaar/);
    gedrag = 'traag';
    const begin = Date.now();
    assert.equal((await fout({ tijdslimiet_ms: 300 })).code, 'tijd');
    assert.ok(Date.now() - begin < 5_000, 'de tijdslimiet geldt');
    gedrag = 'goed';
  });

  await t.test('stand uit in het scherm: code uit, en de nepdienst ziet niets', async () => {
    const r = await zet({ stand: 'uit' });
    assert.deepEqual([r.data.stand, r.data.stand_bron], ['uit', 'scherm']);
    assert.equal(G.stand('claude'), 'uit');
    assert.equal(C.claudeStaatAan(), false);
    gezien.length = 0;
    assert.equal((await fout()).code, 'uit');
    assert.equal(gezien.length, 0);
    const aan = await zet({ stand: 'echt' });
    assert.equal(aan.data.stand, 'echt');
    assert.equal(C.claudeStaatAan(), true);
  });

  await t.test('het log: elke aanroep een regel, zonder invoer, antwoord of sleutel', async () => {
    const log = await db.q(`SELECT * FROM integratie_log WHERE dienst='claude' ORDER BY id`);
    assert.ok(log.some(l => l.wat === 'ritvoorstel' && l.uitkomst === 'gelukt'));
    assert.ok(log.some(l => l.wat === 'ritvoorstel' && l.uitkomst === 'mislukt' && l.fout === 'tijd'));
    assert.ok(log.some(l => l.wat === 'verbindingstest'));
    const tekst = JSON.stringify(log);
    for (const g of ALLE) assert.ok(!tekst.includes(g));
    assert.ok(!tekst.includes('Zuid') && !tekst.includes('wachtenden'), 'geen invoer of antwoord in het log');
  });

  await t.test('geen sleutel in enig antwoord, logregel of tabel', async () => {
    const alles = antwoorden.join('\n');
    for (const g of ALLE) assert.ok(!alles.includes(g), `antwoord bevat ${g.slice(0, 10)}...`);
    const logs = logregels.join('\n');
    for (const g of ALLE) assert.ok(!logs.includes(g), `log bevat ${g.slice(0, 10)}...`);
    for (const tabel of ['koppelingen', 'koppeling_wijzigingen', 'integratie_log', 'fouten']) {
      const [{ t: inhoud }] = await db.q(`SELECT coalesce(json_agg(x), '[]')::text AS t FROM ${tabel} x`);
      for (const g of ALLE) assert.ok(!inhoud.includes(g), `${tabel} bevat ${g.slice(0, 10)}...`);
    }
  });
});
