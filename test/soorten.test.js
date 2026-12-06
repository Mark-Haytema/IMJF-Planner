// Versie 0.9: soorten werk met eigen boekregels (reparatie, ophalen, afleveren), ritten per soort werk en met meer
// zones, geblokkeerde dagen, laadtijd op het depot, de akkoordverklaring, de bedankmail, prioriteit en WhatsApp.
// Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { regelsVoor, pastOpRit } from '../src/regels.js';
import { REGELS_REPARATIE, REGELS_TRANSPORT } from '../src/inrichting.js';
import { weeknummer } from '../src/automaat.js';
import { waNummer, waLink } from '../src/berichten.js';
import { inGrens } from '../src/planning.js';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
process.env.TESTONTVANGER = '1';
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.WHATSAPP_WEBHOOK_URL;
delete process.env.WATI_API_URL;
delete process.env.WATI_TOKEN;
delete process.env.WATI_CHANNEL_NUMBER;
delete process.env.OSRM_URL;

const uur = (u, m = 0) => u * 60 + m;
const TV = [{ code: 'ochtend', van: 540, tot: 840 }, { code: 'middag', van: 720, tot: 1080 }, { code: 'ochtend_ma', van: 600, tot: 840, standaard: false }, { code: 'dag', van: 600, tot: 1080, standaard: false }];

test('boekregels: sluittijd per weekdag en tijdvakken per dag, zoals in Bumbal', () => {
  const inst = { tijdvakken: TV, sluit_uur: 17, min_dagen_vooruit: 1, max_dagen_vooruit: 28 };
  const rep = regelsVoor({ ...inst, regels: REGELS_REPARATIE }), tr = regelsVoor(inst, { regels: REGELS_TRANSPORT });
  // 2026-11-19 is een donderdag
  assert.equal(rep.eersteDag({ datum: '2026-11-19', min: uur(18, 59) }), '2026-11-20', 'donderdag voor 19:00: vrijdag kan nog');
  assert.equal(rep.eersteDag({ datum: '2026-11-19', min: uur(19) }), '2026-11-23', 'donderdag na 19:00: pas maandag');
  assert.equal(rep.eersteDag({ datum: '2026-11-20', min: uur(12) }), '2026-11-23', 'vrijdag overdag: maandag');
  assert.equal(rep.eersteDag({ datum: '2026-11-20', min: uur(20) }), '2026-11-24', 'vrijdagavond: dinsdag');
  assert.equal(tr.eersteDag({ datum: '2026-11-19', min: uur(21) }), '2026-11-20', 'ophalen sluit pas om 22:00');
  assert.equal(tr.eersteDag({ datum: '2026-11-17', min: uur(18, 30) }), '2026-11-19', 'behalve op dinsdag: dan om 18:00');
  assert.deepEqual(rep.tijdvakken('2026-11-23').map(t => t.code), ['ochtend_ma', 'middag'], 'maandag begint om 10:00');
  assert.deepEqual(rep.tijdvakken('2026-11-24').map(t => t.code), ['ochtend', 'middag']);
  assert.deepEqual(rep.tijdvakken('2026-11-21'), [], 'zaterdag dicht');
  assert.deepEqual(tr.tijdvakken('2026-11-24').map(t => t.code), ['dag']);
  assert.deepEqual(tr.alle().map(t => t.code), ['dag']);
  assert.equal(rep.laatsteDag({ datum: '2026-11-19', min: 0 }), '2026-12-03');
  // zonder regels: het eenvoudige model
  const kaal = regelsVoor(inst);
  assert.deepEqual(kaal.tijdvakken('2026-11-21').map(t => t.code), ['ochtend', 'middag']);
  assert.equal(kaal.eersteDag({ datum: '2026-11-19', min: uur(17) }), '2026-11-21');
  assert.equal(pastOpRit('transport', 'ophalen') && pastOpRit('stop', 'stop') && pastOpRit('alles', 'afleveren') && !pastOpRit('stop', 'ophalen') && !pastOpRit('transport', 'stop'), true);
});

test('weeknummer en WhatsApp-nummers', () => {
  assert.equal(weeknummer('2026-11-16'), 47);
  assert.equal(weeknummer('2026-01-01'), 1);
  assert.equal(weeknummer('2027-01-03'), 53);
  assert.equal(waNummer('06 12 34 56 78'), '31612345678');
  assert.equal(waNummer('+31 6 12345678'), '31612345678');
  assert.equal(waNummer('0031612345678'), '31612345678');
  assert.equal(waNummer('geen'), null);
  assert.equal(waLink('0612345678', 'Hoi & hallo'), 'https://wa.me/31612345678?text=Hoi%20%26%20hallo');
});

test('grens op de kaart: ligt een adres binnen het getekende vlak?', () => {
  const vierkant = [[[52.30, 4.90], [52.30, 5.00], [52.36, 5.00], [52.36, 4.90]]];
  assert.equal(inGrens({ lat: 52.33, lon: 4.95 }, vierkant), true);
  assert.equal(inGrens({ lat: 52.40, lon: 4.95 }, vierkant), false);
  assert.equal(inGrens({ lat: 52.33, lon: 5.01 }, vierkant), false);
  assert.equal(inGrens({ lat: '52.33', lon: '4.95' }, vierkant), true, 'coordinaten als tekst uit de database');
  assert.equal(inGrens({ lat: null, lon: null }, vierkant), false);
  assert.equal(inGrens({ lat: 52.33, lon: 4.95 }, null), false);
  // twee losse vlakken: binnen een van de twee is genoeg
  assert.equal(inGrens({ lat: 52.05, lon: 4.30 }, [...vierkant, [[52.0, 4.2], [52.0, 4.4], [52.1, 4.4], [52.1, 4.2]]]), true);
});

let server, basis, db, tijd;
const cookies = {};
async function roep(pad, { method, body, als, sleutel } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  if (sleutel) headers.Authorization = `Bearer ${sleutel}`;
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const post = (pad, body) => roep(pad, { als: 'baas', method: 'POST', body: body || {} });
const zet = (pad, body) => roep(pad, { als: 'baas', method: 'PUT', body });
async function klant(ref, naam, postcode, lat, lon, extra = {}) {
  const res = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: { referentie: ref, klant: { naam, email: `${ref.toLowerCase()}@example.com`, telefoon: '06 1234 5678' },
    adres: { straat: 'Teststraat', huisnummer: '1', postcode, plaats: 'Teststad', lat, lon }, ...extra } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return { ref, token: res.data.plan_url.split('/').pop(), id: (await roep(`/api/beheer/werkorders?zoek=${ref}`, { als: 'baas' })).data[0].id };
}
const plan = async k => (await roep(`/api/plan/${k.token}`)).data;
const berichten = async soort => (await roep('/api/beheer/berichten', { als: 'baas' })).data.filter(b => b.soort === soort);

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  await db.db().query('DROP TABLE IF EXISTS dynamiek_rondes, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen, toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE');
  tijd.zetKlok('2026-11-19T10:00'); // donderdag
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
});

test('soorten werk in de praktijk', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let A, B, zoneA, zoneB1, rep, haal, breng, ritDi;

  await t.test('inrichting uit Bumbal: zones, soorten werk en regels; herhalen verandert niets', async () => {
    const { richtIn } = await import('../src/inrichting.js');
    assert.deepEqual(await richtIn(), { regios: 7, werksoorten: 3 });
    await richtIn();
    cookies.baas = (await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).cookie;
    const regios = (await roep('/api/beheer/regios', { als: 'baas' })).data;
    assert.equal(regios.length, 7);
    zoneA = regios.find(r => r.naam === 'Zone A'); zoneB1 = regios.find(r => r.naam === 'Zone B1');
    const soorten = (await roep('/api/beheer/werksoorten', { als: 'baas' })).data;
    assert.deepEqual(soorten.map(s => `${s.code}:${s.soort}:${s.duur_min}`).sort(), ['afleveren:afleveren:20', 'ophalen:ophalen:20', 'reparatie:stop:45']);
    const inst = (await roep('/api/beheer/instellingen', { als: 'baas' })).data.instellingen;
    assert.equal(inst.max_dagen_vooruit, 14);
    assert.equal(inst.laad_start_min, 10);
    assert.equal(inst.tijdvakken.length, 4);
    assert.equal((await roep('/api/beheer/voertuigen', { als: 'baas' })).data[0].kenteken, 'VRX66S');
  });

  await t.test('ritten per soort werk en met meer zones; een geblokkeerde dag wordt overgeslagen', async () => {
    A = (await post('/api/beheer/monteurs', { naam: 'Anne', pincode: '1357', actief: true })).data;
    B = (await post('/api/beheer/monteurs', { naam: 'Bas', pincode: '2468', actief: true })).data;
    assert.equal((await post('/api/beheer/geblokkeerd', { datum: '2026-11-25', omschrijving: 'Bussen APK' })).status, 201);
    const a = await post('/api/beheer/ritten', { van: '2026-11-23', tot: '2026-11-25', monteur_id: A.id, regio_id: zoneA.id, werk: 'stop', naam: 'Route AMST' });
    assert.deepEqual([a.data.gemaakt, a.data.geblokkeerd], [2, 1]);
    const b = await post('/api/beheer/ritten', { van: '2026-11-24', tot: '2026-11-24', monteur_id: B.id, regio_id: zoneA.id, extra_regio_ids: [zoneB1.id], werk: 'transport', start_min: 600, eind_min: 1020, naam: 'Dropoff/pickup' });
    assert.equal(b.data.gemaakt, 1);
    const dag = (await roep('/api/beheer/dag/2026-11-24', { als: 'baas' })).data;
    ritDi = Object.fromEntries(dag.ritten.map(r => [r.monteur_naam, r]));
    assert.equal(ritDi.Bas.regio_naam, 'Zone A, Zone B1');
    assert.equal(ritDi.Bas.werk, 'transport');
  });

  await t.test('klant ziet alleen wat bij zijn soort werk en zone hoort', async () => {
    rep = await klant('R-1', 'Reparatie Amsterdam', '1102AB', 52.312, 4.944, { werksoort: 'reparatie' });
    haal = await klant('H-1', 'Ophalen Haarlem', '2012MD', 52.38, 4.63, { soort: 'ophalen' });
    breng = await klant('B-1', 'Brengen Amsterdam', '1076CW', 52.34, 4.86, { werksoort: 'afleveren', prioriteit: 'hoog' });
    const repHaarlem = await klant('R-2', 'Reparatie Haarlem', '2012MD', 52.38, 4.63, { werksoort: 'reparatie' });

    const p = await plan(rep);
    assert.equal(p.soort, 'stop');
    assert.deepEqual(p.tijdvakken.map(x => x.code), ['ochtend', 'middag', 'ochtend_ma']);
    assert.deepEqual(p.dagen.map(d => [d.datum, d.tijdvakken]), [['2026-11-23', ['ochtend_ma', 'middag']], ['2026-11-24', ['ochtend', 'middag']]], 'maandag een later ochtendblok; alleen de ritten voor reparatie');
    const h = await plan(haal);
    assert.equal(h.soort, 'ophalen');
    assert.deepEqual(h.tijdvakken.map(x => x.code), ['dag']);
    assert.deepEqual(h.dagen.map(d => [d.datum, d.tijdvakken]), [['2026-11-24', ['dag']]], 'alleen de rit voor ophalen en afleveren, die ook Zone B1 rijdt');
    assert.deepEqual((await plan(repHaarlem)).dagen, [], 'voor reparatie rijdt er niemand in Haarlem');
    // de uitnodiging past bij het soort werk, in de je-vorm
    const mails = await berichten('planlink');
    assert.match(mails.find(m => m.klant_naam === 'Ophalen Haarlem').tekst, /^Hoi Ophalen,\n\nJe kunt nu zelf een dag en tijdvak kiezen voor het ophalen van je fiets:/);
    assert.match(mails.find(m => m.klant_naam === 'Brengen Amsterdam').tekst, /voor het bezorgen van je fiets/);
    assert.match(mails.find(m => m.klant_naam === 'Reparatie Amsterdam').tekst, /voor het bezoek van onze monteur/);
    assert.equal(mails[0].onderwerp, 'Plan jouw afspraak eenvoudig in!');
    // hoge prioriteit staat vooraan in de wachtrij
    assert.equal((await roep('/api/beheer/dag/2026-11-24', { als: 'baas' })).data.wachtrij[0].extern_ref, 'B-1');
  });

  await t.test('sluittijd per soort werk: vrijdagavond is maandag dicht voor reparatie', async () => {
    tijd.zetKlok('2026-11-20T19:30'); // vrijdag na 19:00
    assert.deepEqual((await plan(rep)).dagen.map(d => d.datum), ['2026-11-24']);
    assert.equal((await roep(`/api/plan/${rep.token}/kies`, { body: { datum: '2026-11-23', tijdvak: 'ochtend_ma' } })).status, 409);
    tijd.zetKlok('2026-11-19T10:00');
  });

  await t.test('boeken, laadtijd op het depot en de volgorde', async () => {
    assert.equal((await roep(`/api/plan/${rep.token}/kies`, { body: { datum: '2026-11-24', tijdvak: 'ochtend' } })).status, 200);
    assert.equal((await roep(`/api/plan/${haal.token}/kies`, { body: { datum: '2026-11-24', tijdvak: 'dag' } })).status, 200);
    assert.equal((await roep(`/api/plan/${breng.token}/kies`, { body: { datum: '2026-11-24', tijdvak: 'dag' } })).status, 200);
    assert.equal((await roep(`/api/plan/${rep.token}/kies`, { body: { datum: '2026-11-24', tijdvak: 'dag' } })).status, 409, 'een tijdvak van een ander soort werk kan niet');
    for (const r of Object.values(ritDi)) { await post(`/api/beheer/ritten/${r.id}/optimaliseer`); assert.equal((await post(`/api/beheer/ritten/${r.id}/vastzetten`)).status, 200); }
    const dag = (await roep('/api/beheer/dag/2026-11-24', { als: 'baas' })).data;
    const bas = dag.ritten.find(r => r.monteur_naam === 'Bas'), anne = dag.ritten.find(r => r.monteur_naam === 'Anne');
    assert.deepEqual(anne.stops.map(s => s.extern_ref), ['R-1']);
    assert.deepEqual(bas.stops.map(s => s.soort).sort(), ['afleveren', 'ophalen']);
    assert.ok(bas.stops[0].gepland_aankomst_min > 610, 'de bus vertrekt pas na tien minuten laden');
    const uur1 = await berichten('tijdvak');
    assert.match(uur1.find(m => m.klant_naam === 'Ophalen Haarlem').onderwerp, /^We halen je fiets op dinsdag 24 november tussen /);
    assert.match(uur1.find(m => m.klant_naam === 'Brengen Amsterdam').onderwerp, /^We brengen je fiets dinsdag 24 november tussen /);
  });

  await t.test('afronden: akkoordverklaring verplicht bij reparatie en afleveren, niet bij ophalen; bedankmail en WhatsApp', async () => {
    tijd.zetKlok('2026-11-24T08:50');
    process.env.WHATSAPP_WEBHOOK_URL = `${basis}/api/testontvanger`;
    for (const [naam, m, pin] of [['anne', A, '1357'], ['bas', B, '2468']]) cookies[naam] = (await roep('/api/monteur/login', { body: { monteur_id: m.id, pincode: pin } })).cookie;
    await roep('/api/monteur/rit/start', { als: 'anne', method: 'POST' });
    const v = (await roep('/api/monteur/vandaag', { als: 'anne' })).data;
    assert.equal(v.akkoord_verplicht, true);
    const stop = v.stops[0];
    assert.equal(stop.soort, 'stop');
    assert.match(stop.whatsapp_url, /^https:\/\/wa\.me\/31612345678\?text=Hoi%20Reparatie%20Amsterdam%2C%20hier%20is%20Anne%20van%20IkMaakJeFiets/);
    await roep(`/api/monteur/stop/${stop.id}/onderweg`, { als: 'anne', body: {} });
    const wa = await berichten('whatsapp');
    assert.equal(wa.length, 1, 'het onderweg-bericht ging ook naar de WhatsApp-koppeling');
    assert.deepEqual([wa[0].aan, wa[0].status, wa[0].onderwerp], ['31612345678', 'verzonden', 'onderweg: De monteur komt eraan!']);
    await roep(`/api/monteur/stop/${stop.id}/aangekomen`, { als: 'anne', body: {} });
    const zonder = await roep(`/api/monteur/stop/${stop.id}/klaar`, { als: 'anne', body: { notitie: 'Band geplakt' } });
    assert.equal(zonder.status, 400);
    assert.match(zonder.data.fout, /akkoordverklaring/);
    assert.equal((await roep(`/api/monteur/stop/${stop.id}/klaar`, { als: 'anne', body: { akkoord: { uitgevoerd: true, werkt: true, naam: 'R. Amsterdam', verklaard: false } } })).status, 400);
    assert.equal((await roep(`/api/monteur/stop/${stop.id}/klaar`, { als: 'anne', body: { notitie: 'Band geplakt', akkoord: { uitgevoerd: true, werkt: false, toelichting: 'Rem piept nog', naam: 'R. Amsterdam', verklaard: true } } })).status, 200);
    const d = (await roep(`/api/beheer/werkorders/${stop.id}/details`, { als: 'baas' })).data;
    assert.deepEqual([d.akkoord.naam, d.akkoord.werkt, d.akkoord.toelichting, d.akkoord.verklaard], ['R. Amsterdam', false, 'Rem piept nog', true]);
    assert.match(d.whatsapp_url, /^https:\/\/wa\.me\/31612345678\?text=Hoi%20Reparatie/);
    const dank = await berichten('afgerond');
    assert.equal(dank.length, 1);
    assert.equal(dank[0].onderwerp, 'Bedankt voor je vertrouwen in IkMaakJeFiets');
    assert.match(dank[0].tekst, /Je fiets is weer klaar\./);

    tijd.zetKlok('2026-11-24T10:05');
    await roep('/api/monteur/rit/start', { als: 'bas', method: 'POST' });
    const stops = (await roep('/api/monteur/vandaag', { als: 'bas' })).data.stops;
    const ophaal = stops.find(s => s.soort === 'ophalen'), aflever = stops.find(s => s.soort === 'afleveren');
    assert.equal((await roep(`/api/monteur/stop/${ophaal.id}/klaar`, { als: 'bas', body: {} })).status, 200, 'bij ophalen valt er nog niets te verklaren');
    assert.equal((await roep(`/api/monteur/stop/${aflever.id}/klaar`, { als: 'bas', body: {} })).status, 400);
    assert.match((await berichten('afgerond')).find(m => m.klant_naam === 'Ophalen Haarlem').tekst, /Je fiets is opgehaald\./);
    delete process.env.WHATSAPP_WEBHOOK_URL;
  });

  await t.test('eigen regels voor een werksoort via het scherm; om de week rijden', async () => {
    const soorten = (await roep('/api/beheer/werksoorten', { als: 'baas' })).data, ophalen = soorten.find(s => s.code === 'ophalen');
    assert.equal((await zet(`/api/beheer/werksoorten/${ophalen.id}/regels`, { regels: { sluiting: { 1: { min: 9999, voor: 1, na: 2 } } } })).status, 400);
    const uit = await zet(`/api/beheer/werksoorten/${ophalen.id}/regels`, { regels: { per_dag: { 3: ['dag', 'bestaat-niet'] }, max_dagen: 7 } });
    assert.deepEqual(uit.data.regels, { per_dag: { 3: ['dag'] }, max_dagen: 7 });
    assert.equal((await zet(`/api/beheer/werksoorten/${ophalen.id}/regels`, { regels: null })).data.regels, null, 'terug naar de standaardregels');
    assert.equal((await zet('/api/beheer/instellingen', { instellingen: { whatsapp_nummer: 'bel maar' } })).status, 400);
    assert.equal((await zet('/api/beheer/instellingen', { instellingen: { whatsapp_nummer: '020 123 4567' } })).status, 200);
    assert.equal((await roep('/api/merk')).data.whatsapp, 'https://wa.me/31201234567');
    // vaste week: Anne rijdt op donderdag alleen in de oneven weken
    tijd.zetKlok('2026-11-24T12:00'); // week 48
    const w = await post('/api/beheer/weekindeling', { monteur_id: A.id, weekdagen: [4], weken: 'oneven', werk: 'stop', naam: 'Zuid-Holland' });
    assert.equal(w.status, 201);
    const ritten = (await roep('/api/beheer/ritten', { als: 'baas' })).data.filter(r => r.monteur_naam === 'Anne' && r.datum > '2026-11-25');
    assert.deepEqual(ritten.map(r => r.datum), ['2026-12-03', '2026-12-17'], 'donderdagen in week 49 en 51');
    assert.equal(ritten[0].naam, 'Zuid-Holland');
  });
  await t.test('WhatsApp via WATI: sjabloon per soort bericht, variabelen ingevuld, weigering zichtbaar', async () => {
    // Nagebootste WATI: onthoudt wat er binnenkomt en antwoordt zoals WATI dat doet.
    const gezien = [];
    let antwoord = { result: true };
    const wati = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => { gezien.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) }); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(antwoord)); }); });
    await new Promise(klaar => wati.listen(0, klaar));
    try {
      assert.equal((await zet('/api/beheer/instellingen', { instellingen: { whatsapp_sjablonen: { planlink: 'naam met spatie' } } })).status, 400);
      assert.equal((await zet('/api/beheer/instellingen', { instellingen: { whatsapp_sjablonen: { planlink: 'imjf_uitnodiging', bevestiging: '' } } })).status, 200);
      assert.equal((await post('/api/beheer/systeem/testwhatsapp', { nummer: '0612345678' })).status, 409, 'zonder WATI_API_URL en WATI_TOKEN gebeurt er niets');
      await klant('W-0', 'Zonder Wati', '1102AB', 52.312, 4.944, { werksoort: 'reparatie' });
      assert.equal(gezien.length, 0);

      // v2: het adres met het tenant-id erin, nummer in de query
      process.env.WATI_API_URL = `http://127.0.0.1:${wati.address().port}/123456/`;
      process.env.WATI_TOKEN = 'Bearer geheim-token';
      const k1 = await klant('W-1', 'Wati Klant', '1102AB', 52.312, 4.944, { werksoort: 'ophalen' });
      assert.equal(gezien.length, 1, 'alleen de uitnodiging heeft een sjabloon');
      assert.equal(gezien[0].url, '/123456/api/v2/sendTemplateMessage?whatsappNumber=31612345678');
      assert.equal(gezien[0].auth, 'Bearer geheim-token', 'een geplakt "Bearer " wordt niet verdubbeld');
      assert.equal(gezien[0].body.template_name, 'imjf_uitnodiging');
      const par = Object.fromEntries(gezien[0].body.parameters.map(x => [x.name, x.value]));
      assert.deepEqual([par.naam, par.bedrijf, par.wat, par.referentie], ['Wati', 'IkMaakJeFiets', 'het ophalen van je fiets', 'W-1']);
      assert.ok(par.link.endsWith(`/plan/${k1.token}`));
      assert.equal(par.datum, undefined, 'lege variabelen gaan niet mee');
      const log = (await berichten('whatsapp')).find(b => b.klant_naam === 'Wati Klant');
      assert.deepEqual([log.aan, log.status, log.onderwerp], ['31612345678', 'verzonden', 'planlink: sjabloon imjf_uitnodiging']);

      // v3: met jullie eigen WhatsApp-nummer als kanaal, nummer van de klant in de body
      process.env.WATI_API_URL = `http://127.0.0.1:${wati.address().port}`;
      process.env.WATI_CHANNEL_NUMBER = '+31 20 123 4567';
      const test = await post('/api/beheer/systeem/testwhatsapp', { nummer: '06 1111 2222', soort: 'planlink' });
      assert.deepEqual(test.data, { ok: true, status: 'verzonden' });
      assert.equal(gezien[1].url, '/api/ext/v3/messageTemplates/send');
      assert.deepEqual([gezien[1].body.channel_number, gezien[1].body.target, gezien[1].body.broadcast_name], ['31201234567', '31611112222', 'planner_test']);

      // WATI neemt het verzoek aan maar weigert het bericht: dat staat bij de berichten en op de aandachtslijst
      antwoord = { result: true, receivers: [{ waId: '31612345678', isValidWhatsAppNumber: false, errors: [] }] };
      await klant('W-2', 'Geen Whatsapp', '1102AB', 52.312, 4.944, { werksoort: 'reparatie' });
      assert.equal((await berichten('whatsapp')).find(b => b.klant_naam === 'Geen Whatsapp').status, 'mislukt: geen geldig WhatsApp-nummer');
      antwoord = { result: false, info: 'Template not found' };
      assert.deepEqual((await post('/api/beheer/systeem/testwhatsapp', { nummer: '0611112222' })).data, { ok: false, status: 'mislukt: Template not found' });
      assert.ok((await roep('/api/beheer/aandacht', { als: 'baas' })).data.some(p => p.soort === 'mail' && /niet aangekomen/.test(p.tekst)));
      const sys = (await roep('/api/beheer/systeem', { als: 'baas' })).data;
      assert.equal(sys.inrichting.find(x => x.tekst.startsWith('WhatsApp via WATI')).ok, true);
    } finally {
      delete process.env.WATI_API_URL; delete process.env.WATI_TOKEN; delete process.env.WATI_CHANNEL_NUMBER;
      wati.close();
    }
  });
  await t.test('regio met een getekende grens: wie erbinnen woont kan boeken, wie erbuiten woont niet', async () => {
    tijd.zetKlok('2026-11-24T12:00');
    assert.equal((await post('/api/beheer/regios/getekend', { naam: 'Te klein', grens: [[[52.3, 4.9], [52.3, 5.0]]] })).status, 400);
    assert.equal((await post('/api/beheer/regios/getekend', { naam: 'Buitenland', grens: [[[48.8, 2.3], [48.9, 2.3], [48.9, 2.4]]] })).status, 400);
    const g = await post('/api/beheer/regios/getekend', { naam: 'Getekend Almere', grens: [[[52.33, 5.15], [52.33, 5.30], [52.42, 5.30], [52.42, 5.15]]] });
    assert.equal(g.status, 201);
    assert.match(g.data.kleur, /^#[0-9A-F]{6}$/i);
    assert.deepEqual((await roep('/api/beheer/regios/zoek?lat=52.37&lon=5.22', { als: 'baas' })).data.map(r => r.naam), ['Getekend Almere']);
    const m = (await post('/api/beheer/monteurs', { naam: 'Cas', pincode: '9753', actief: true })).data;
    assert.equal((await post('/api/beheer/ritten', { van: '2026-11-27', tot: '2026-11-27', monteur_id: m.id, regio_id: g.data.id, werk: 'stop' })).data.gemaakt, 1);
    // postcode 1315 staat in geen enkele postcodelijst van deze rit; alleen de grens telt
    const binnen = await klant('G-1', 'Binnen De Grens', '1315AB', 52.37, 5.22, { werksoort: 'reparatie' });
    const buiten = await klant('G-2', 'Buiten De Grens', '1315AB', 52.50, 5.47, { werksoort: 'reparatie' });
    // (op 3 december rijdt Anne zonder regio; die dag kan iedereen kiezen en telt hier niet mee)
    const op27 = async k => (await plan(k)).dagen.some(d => d.datum === '2026-11-27');
    assert.equal(await op27(binnen), true);
    assert.equal(await op27(buiten), false);
    // grens weghalen: de regio heeft dan niets meer en niemand past erin
    assert.equal((await zet(`/api/beheer/regios/${g.data.id}/grens`, { grens: null })).data.grens, null);
    assert.equal(await op27(binnen), false);
  });
  await t.test('portaalkoppeling: werkbon zoals het portaal hem stuurt, bijwerken en intrekken', async () => {
    const stuur = (method, pad, body) => roep(pad, { method, body, sleutel: 'test-sleutel' });
    const ref = 'Ticket 6842 - vanmoof S3';
    const nieuw = await stuur('POST', '/api/v1/werkorders', { referentie: ref, werksoort: 'reparatie', duur_min: 45, omschrijving: 'Achterband lek',
      klant: { naam: 'Portaal Klant', email: 'pk@example.com', telefoon: '+31612345678' }, adres: { straat: 'Teststraat', huisnummer: '9', postcode: '1102AB', plaats: 'Amsterdam', lat: 52.312, lon: 4.944 } });
    assert.equal(nieuw.status, 201);
    assert.equal(nieuw.data.status, 'planbaar');
    assert.ok(nieuw.data.plan_url && nieuw.data.volg_url);
    const enc = encodeURIComponent(ref);
    const bij = await stuur('PATCH', `/api/v1/werkorders/${enc}`, { omschrijving: 'Achterband lek, ook remmen nakijken' });
    assert.equal(bij.status, 200);
    assert.equal((await roep('/api/beheer/werkorders?zoek=6842', { als: 'baas' })).data[0].omschrijving, 'Achterband lek, ook remmen nakijken');
    // aanvulling komt eronder en vervangt een eerdere aanvulling
    await stuur('PATCH', `/api/v1/werkorders/${enc}`, { aanvulling: 'Fiets 1: VanMoof S3' });
    await stuur('PATCH', `/api/v1/werkorders/${enc}`, { aanvulling: 'Fiets 1: VanMoof S3\nFiets 2: Gazelle' });
    assert.equal((await roep('/api/beheer/werkorders?zoek=6842', { als: 'baas' })).data[0].omschrijving,
      'Achterband lek, ook remmen nakijken\n\nBijgewerkt vanuit het portaal:\nFiets 1: VanMoof S3\nFiets 2: Gazelle');
    assert.equal((await stuur('PATCH', '/api/v1/werkorders/bestaat-niet', { omschrijving: 'x' })).status, 404);
    assert.equal((await stuur('PATCH', `/api/v1/werkorders/${enc}`, { duur_min: 2 })).status, 400);
    // afleveren van hetzelfde ticket bestaat ernaast
    const breng = await stuur('POST', '/api/v1/werkorders', { referentie: `${ref} (afleveren)`, werksoort: 'afleveren', duur_min: 20, klant: { naam: 'Portaal Klant' }, adres: { straat: 'Teststraat', huisnummer: '9', postcode: '1102AB', plaats: 'Amsterdam', lat: 52.312, lon: 4.944 } });
    assert.equal(breng.status, 201);
    assert.equal((await stuur('DELETE', `/api/v1/werkorders/${enc}`)).status, 200);
    assert.equal((await stuur('GET', `/api/v1/werkorders/${enc}`)).data.status, 'geannuleerd');
    assert.equal((await stuur('GET', `/api/v1/werkorders/${encodeURIComponent(`${ref} (afleveren)`)}`)).data.status, 'planbaar');
  });
});
