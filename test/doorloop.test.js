// Loopt de hele keten door tegen een echte PostgreSQL-database:
// portaal levert werkorder aan -> klant kiest dag en tijdvak -> kantoor optimaliseert en zet vast
// -> monteur rijdt de route -> klant volgt.
// Draaien: DATABASE_URL=postgresql://.../planner_test npm test   (de database wordt leeggemaakt!)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.OSRM_URL;

let server, basis, db, tijd;
const cookies = {};

async function roep(pad, { method, body, als, sleutel } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  if (sleutel) headers.Authorization = `Bearer ${sleutel}`;
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  const zet = res.headers.get('set-cookie');
  if (zet) cookies[zet.split('=')[0]] = zet.split(';')[0];
  return { status: res.status, data: await res.json().catch(() => null) };
}

// PDOK wordt in de test nagebootst, zodat de uitkomst niet van het netwerk afhangt.
const echteFetch = globalThis.fetch;
globalThis.fetch = (url, opties) => {
  if (!String(url).startsWith('https://api.pdok.nl')) return echteFetch(url, opties);
  const gevonden = !String(url).includes('0000XX');
  return Promise.resolve(new Response(JSON.stringify({ response: { docs: gevonden ? [{ centroide_ll: 'POINT(4.9550 52.3190)', weergavenaam: 'Testadres', postcode: '1102AB', huisnummer: 5 }] : [{ centroide_ll: 'POINT(5.72 50.84)', weergavenaam: 'Heel ander adres', postcode: '6211AA', huisnummer: 1 }] } }), { status: 200 }));
};

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  await db.db().query('DROP TABLE IF EXISTS dynamiek_rondes, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen, toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE');
  tijd.zetKlok('2026-11-16T10:00'); // maandag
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

const adressen = [
  ['WO-1', 'Klant Een', '1102CT', 52.3186, 4.9545],
  ['WO-2', 'Klant Twee', '1101BA', 52.3120, 4.9440],
  ['WO-3', 'Klant Drie', '1104AA', 52.3090, 4.9790],
];
const werkorder = ([referentie, naam, postcode, lat, lon], extra = {}) => ({
  referentie, klant: { naam, email: `${referentie.toLowerCase()}@example.com` },
  adres: { straat: 'Teststraat', huisnummer: '1', postcode, plaats: 'Amsterdam', lat, lon }, werksoort: 'reparatie', ...extra,
});

test('volledige doorloop', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  const tokens = {};
  let monteurId, ritId;

  await t.test('beveiliging: zonder login of sleutel geen toegang', async () => {
    assert.equal((await roep('/api/beheer/ritten')).status, 401);
    assert.equal((await roep('/api/v1/werkorders', { body: werkorder(adressen[0]) })).status, 401);
    assert.equal((await roep('/api/v1/werkorders', { body: werkorder(adressen[0]), sleutel: 'fout' })).status, 401);
    assert.equal((await roep('/api/monteur/vandaag')).status, 401);
    assert.equal((await roep('/api/beheer/login', { body: { wachtwoord: 'fout' } })).status, 401);
    assert.equal((await roep('/api/plan/bestaat-niet')).status, 404);
  });

  await t.test('kantoor richt in: monteur, regio en ritten', async () => {
    assert.equal((await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).status, 200);
    const m = await roep('/api/beheer/monteurs', { als: 'beheer', body: { naam: 'Test Monteur', pincode: '4321', vaardigheden: 'e-bike', actief: true } });
    assert.equal(m.status, 201);
    monteurId = m.data.id;
    const r = await roep('/api/beheer/regios', { als: 'beheer', body: { naam: 'Zuidoost', postcodes: '1100-1109' } });
    // di 17 t/m vr 20 november, alleen dinsdag en donderdag
    const uit = await roep('/api/beheer/ritten', { als: 'beheer', body: { van: '2026-11-17', tot: '2026-11-20', weekdagen: [2, 4], monteur_id: monteurId, regio_id: r.data.id } });
    assert.deepEqual(uit.data, { gemaakt: 2, overgeslagen: 0, feestdagen: [], afwezig: 0 });
    const nogEens = await roep('/api/beheer/ritten', { als: 'beheer', body: { van: '2026-11-17', tot: '2026-11-17', monteur_id: monteurId } });
    assert.deepEqual(nogEens.data, { gemaakt: 0, overgeslagen: 1, feestdagen: [], afwezig: 0 });
  });

  await t.test('portaal levert werkorders aan en krijgt een planlink terug', async () => {
    for (const a of adressen) {
      const res = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder(a) });
      assert.equal(res.status, 201);
      assert.equal(res.data.status, 'planbaar');
      assert.match(res.data.plan_url, /\/plan\/[0-9a-f]{32}$/);
      tokens[a[0]] = res.data.plan_url.split('/').pop();
    }
    // dezelfde referentie nog eens = bijwerken, geen dubbele werkorder
    await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder(adressen[0]) });
    const lijst = await roep('/api/beheer/werkorders', { als: 'beheer' });
    assert.equal(lijst.data.length, 3);
  });

  await t.test('klant ziet alleen dagen in zijn regio en binnen het sluitmoment', async () => {
    const plan = await roep(`/api/plan/${tokens['WO-1']}`);
    assert.equal(plan.data.mag_kiezen, true);
    assert.deepEqual(plan.data.dagen.map(d => d.datum), ['2026-11-17', '2026-11-19']);
    assert.deepEqual(plan.data.dagen[0].tijdvakken, ['ochtend', 'middag']);
    assert.deepEqual(plan.data.tijdvakken.map(x => x.label), ['09:00 - 14:00', '12:00 - 18:00']);

    // buiten de regio: geen dagen
    const buiten = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder(['WO-9', 'Klant Ver', '1013JG', 52.384, 4.888]) });
    const planBuiten = await roep(`/api/plan/${buiten.data.plan_url.split('/').pop()}`);
    assert.deepEqual(planBuiten.data.dagen, []);

    // klus die een vaardigheid vraagt die de monteur niet heeft: geen dagen
    const lassen = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder(['WO-8', 'Klant Las', '1102CT', 52.318, 4.954], { vaardigheden: ['lassen'] }) });
    assert.deepEqual((await roep(`/api/plan/${lassen.data.plan_url.split('/').pop()}`)).data.dagen, []);

    // na 17:00 is de dinsdag dicht
    tijd.zetKlok('2026-11-16T17:05');
    assert.deepEqual((await roep(`/api/plan/${tokens['WO-1']}`)).data.dagen.map(d => d.datum), ['2026-11-19']);
    tijd.zetKlok('2026-11-16T10:00');
  });

  await t.test('klant kiest, verzet, en een vol tijdvak verdwijnt', async () => {
    assert.equal((await roep(`/api/plan/${tokens['WO-1']}/kies`, { body: { datum: '2026-11-18', tijdvak: 'ochtend' } })).status, 409);
    assert.equal((await roep(`/api/plan/${tokens['WO-1']}/kies`, { body: { datum: '2026-11-19', tijdvak: 'ochtend' } })).status, 200);
    let plan = await roep(`/api/plan/${tokens['WO-1']}`);
    assert.equal(plan.data.status, 'dag_gekozen');
    assert.equal(plan.data.afspraak.datum, '2026-11-19');
    // verzetten naar dinsdagochtend
    assert.equal((await roep(`/api/plan/${tokens['WO-1']}/kies`, { body: { datum: '2026-11-17', tijdvak: 'ochtend' } })).status, 200);
    assert.equal((await roep(`/api/plan/${tokens['WO-2']}/kies`, { body: { datum: '2026-11-17', tijdvak: 'middag' } })).status, 200);
    assert.equal((await roep(`/api/plan/${tokens['WO-3']}/kies`, { body: { datum: '2026-11-17', tijdvak: 'ochtend' } })).status, 200);

    // vul de dinsdagochtend met lange klussen tot hij vol is
    let vol = false;
    for (let i = 0; i < 8 && !vol; i++) {
      const res = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder([`VUL-${i}`, `Vuller ${i}`, '1103AA', 52.315 + i * 0.001, 4.96], { duur_min: 90 }) });
      const tok = res.data.plan_url.split('/').pop();
      const dag = (await roep(`/api/plan/${tok}`)).data.dagen.find(d => d.datum === '2026-11-17');
      if (!dag || !dag.tijdvakken.includes('ochtend')) { vol = true; break; }
      assert.equal((await roep(`/api/plan/${tok}/kies`, { body: { datum: '2026-11-17', tijdvak: 'ochtend' } })).status, 200);
    }
    assert.equal(vol, true, 'de ochtend raakt vol');
    const berichten = await roep('/api/beheer/berichten', { als: 'beheer' });
    assert.ok(berichten.data.some(b => b.soort === 'bevestiging'));
    assert.ok(berichten.data.some(b => b.soort === 'planlink'));
  });

  await t.test('kantoor optimaliseert, stuurt bij en zet vast', async () => {
    let dag = (await roep('/api/beheer/dag/2026-11-17', { als: 'beheer' })).data;
    assert.equal(dag.ritten.length, 1);
    ritId = dag.ritten[0].id;
    const aantal = dag.ritten[0].stops.length;
    assert.ok(aantal >= 4);
    // vastzetten zonder route kan niet
    assert.equal((await roep(`/api/beheer/ritten/${ritId}/vastzetten`, { als: 'beheer', method: 'POST' })).status, 409);
    const opt = await roep(`/api/beheer/ritten/${ritId}/optimaliseer`, { als: 'beheer', method: 'POST' });
    assert.deepEqual(opt.data.nietToegewezen, []);
    assert.equal(opt.data.motor, process.env.VROOM_URL ? 'VROOM' : 'ingebouwd');
    dag = (await roep('/api/beheer/dag/2026-11-17', { als: 'beheer' })).data;
    const stops = dag.ritten[0].stops;
    assert.deepEqual(stops.map(s => s.volgorde), stops.map((_, i) => i + 1));
    for (const s of stops) {
      assert.ok(s.gepland_aankomst_min >= s.venster_van && s.gepland_aankomst_min <= s.venster_tot, `${s.extern_ref} valt binnen het gekozen tijdvak`);
      assert.equal(s.te_laat, false);
    }
    // de middagklant (WO-2) komt als laatste
    assert.equal(stops.at(-1).extern_ref, 'WO-2');
    // handmatig omdraaien mag, maar wordt gemeld als het niet haalbaar is
    const om = await roep(`/api/beheer/ritten/${ritId}/volgorde`, { als: 'beheer', body: { ids: stops.map(s => s.id).reverse() } });
    assert.equal(om.data.haalbaar, false);
    await roep(`/api/beheer/ritten/${ritId}/optimaliseer`, { als: 'beheer', method: 'POST' });

    assert.equal((await roep(`/api/beheer/ritten/${ritId}/vastzetten`, { als: 'beheer', method: 'POST' })).status, 200);
    const volg = (await roep(`/api/volg/${tokens['WO-1']}`)).data;
    assert.equal(volg.status, 'ingepland');
    assert.match(volg.venster.van, /^\d\d:\d\d$/);
    const [u1, m1] = volg.venster.van.split(':').map(Number), [u2, m2] = volg.venster.tot.split(':').map(Number);
    assert.equal(u2 * 60 + m2 - (u1 * 60 + m1), 60, 'tijdvak van een uur');
    assert.equal(volg.monteur, null, 'geen positie zolang de monteur niet naar deze klant rijdt');
    // na vastzetten kan de klant niet meer zelf verzetten
    assert.equal((await roep(`/api/plan/${tokens['WO-1']}/kies`, { body: { datum: '2026-11-19', tijdvak: 'ochtend' } })).status, 409);
    assert.ok((await roep('/api/beheer/berichten', { als: 'beheer' })).data.some(b => b.soort === 'tijdvak'));
  });

  await t.test('monteur rijdt de route en de klant volgt', async () => {
    tijd.zetKlok('2026-11-17T08:30');
    assert.equal((await roep('/api/monteur/login', { body: { monteur_id: monteurId, pincode: '0000' } })).status, 401);
    assert.equal((await roep('/api/monteur/login', { body: { monteur_id: monteurId, pincode: '4321' } })).status, 200);
    let v = (await roep('/api/monteur/vandaag', { als: 'monteur' })).data;
    assert.equal(v.rit.status, 'vastgezet');
    const eerste = v.stops[0], tweede = v.stops[1];
    // positie voor de start wordt niet bewaard
    assert.equal((await roep('/api/monteur/positie', { als: 'monteur', body: { lat: 52.30, lon: 4.94 } })).data.bewaard, false);
    assert.equal((await roep(`/api/monteur/stop/${eerste.id}/onderweg`, { als: 'monteur', method: 'POST' })).status, 409);
    assert.equal((await roep('/api/monteur/rit/start', { als: 'monteur', method: 'POST' })).status, 200);

    assert.equal((await roep(`/api/monteur/stop/${eerste.id}/onderweg`, { als: 'monteur', method: 'POST' })).status, 200);
    assert.equal((await roep('/api/monteur/positie', { als: 'monteur', body: { lat: 52.305, lon: 4.945, nauwkeurigheid: 12 } })).data.bewaard, true);

    const tokenEerste = (await roep('/api/beheer/werkorders', { als: 'beheer' })).data.find(w => w.id === eerste.id).volg_url.split('/').pop();
    const tokenTweede = (await roep('/api/beheer/werkorders', { als: 'beheer' })).data.find(w => w.id === tweede.id).volg_url.split('/').pop();
    const volgEerste = (await roep(`/api/volg/${tokenEerste}`)).data;
    assert.equal(volgEerste.status, 'onderweg');
    assert.deepEqual(volgEerste.monteur, { lat: 52.305, lon: 4.945 });
    const volgTweede = (await roep(`/api/volg/${tokenTweede}`)).data;
    assert.equal(volgTweede.monteur, null, 'de tweede klant ziet de monteur nog niet');
    assert.equal(volgTweede.stops_voor_u, 1);

    // vertraging: de eerste klus loopt uit, het tijdvak van de tweede klant schuift mee
    const voor = volgTweede.venster.van;
    tijd.zetKlok('2026-11-17T09:05');
    await roep(`/api/monteur/stop/${eerste.id}/aangekomen`, { als: 'monteur', method: 'POST' });
    tijd.zetKlok('2026-11-17T11:40');
    await roep(`/api/monteur/stop/${eerste.id}/klaar`, { als: 'monteur', method: 'POST' });
    const na = (await roep(`/api/volg/${tokenTweede}`)).data.venster.van;
    assert.ok(na > voor, `tijdvak schuift op (${voor} -> ${na})`);
    assert.equal((await roep(`/api/volg/${tokenEerste}`)).data.status, 'afgerond');

    // niet gelukt vraagt een reden
    assert.equal((await roep(`/api/monteur/stop/${tweede.id}/niet_gelukt`, { als: 'monteur', body: {} })).status, 400);
    await roep(`/api/monteur/stop/${tweede.id}/niet_gelukt`, { als: 'monteur', body: { reden: 'Klant niet thuis' } });
    assert.equal((await roep(`/api/volg/${tokenTweede}`)).data.reden, 'Klant niet thuis');

    // dienst beëindigen kan pas als alles is afgemeld
    assert.equal((await roep('/api/monteur/rit/einde', { als: 'monteur', method: 'POST' })).status, 409);
    v = (await roep('/api/monteur/vandaag', { als: 'monteur' })).data;
    for (const s of v.stops.filter(x => x.status === 'ingepland')) {
      await roep(`/api/monteur/stop/${s.id}/aangekomen`, { als: 'monteur', method: 'POST' });
      await roep(`/api/monteur/stop/${s.id}/klaar`, { als: 'monteur', method: 'POST' });
    }
    assert.equal((await roep('/api/monteur/rit/einde', { als: 'monteur', method: 'POST' })).status, 200);
    const [{ n }] = await db.q('SELECT count(*)::int AS n FROM posities');
    assert.equal(n, 0, 'positie is na de dienst gewist');
    const status = await roep('/api/v1/werkorders/WO-1', { sleutel: 'test-sleutel' });
    assert.ok(['afgerond', 'niet_gelukt'].includes(status.data.status));
  });
});

test('uitbreidingen versie 0.2', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  const planning = await import('../src/planning.js');
  tijd.zetKlok('2026-11-17T12:00');
  let ritA, ritB;

  await t.test('adres niet gevonden -> kantoor corrigeert -> klant krijgt alsnog een planlink', async () => {
    const res = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: { referentie: 'ADR-1', klant: { naam: 'Klant Adres', email: 'adr@example.com' }, adres: { postcode: '0000XX', huisnummer: '1' } } });
    assert.equal(res.data.status, 'adres_onbekend');
    assert.equal(res.data.adres_gevonden, false);
    const wo = (await roep('/api/beheer/werkorders?zoek=ADR-1', { als: 'beheer' })).data[0];
    const fix = await roep(`/api/beheer/werkorders/${wo.id}`, { als: 'beheer', method: 'PUT', body: { klant: { naam: 'Klant Adres', email: 'adr@example.com' }, adres: { postcode: '1102 AB', huisnummer: '5' }, duur_min: 30 } });
    assert.deepEqual(fix.data, { ok: true, status: 'planbaar', adres_gevonden: true });
    const na = (await roep('/api/beheer/werkorders?zoek=ADR-1', { als: 'beheer' })).data[0];
    assert.equal(na.lat, 52.319);
    assert.equal(na.duur_min, 30);
    assert.ok((await roep('/api/beheer/berichten', { als: 'beheer' })).data.some(b => b.soort === 'planlink' && b.extern_ref === 'ADR-1'));
  });

  await t.test('dag verdelen over twee monteurs en een stop verplaatsen', async () => {
    const m2 = await roep('/api/beheer/monteurs', { als: 'beheer', body: { naam: 'Tweede Monteur', pincode: '9999', actief: true } });
    await roep('/api/beheer/ritten', { als: 'beheer', body: { van: '2026-11-19', tot: '2026-11-19', monteur_id: m2.data.id, pauze_min: 45 } });
    for (let i = 0; i < 5; i++) {
      const res = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder([`V-${i}`, `Verdeel ${i}`, '1104AA', 52.305 + i * 0.004, 4.97 + i * 0.003], { duur_min: 50 }) });
      const tok = res.data.plan_url.split('/').pop();
      assert.equal((await roep(`/api/plan/${tok}/kies`, { body: { datum: '2026-11-19', tijdvak: i < 3 ? 'ochtend' : 'middag' } })).status, 200);
    }
    let dag = (await roep('/api/beheer/dag/2026-11-19', { als: 'beheer' })).data;
    assert.equal(dag.ritten.length, 2);
    assert.equal(dag.ritten.find(r => r.monteur_naam === 'Tweede Monteur').pauze_min, 45);
    const totaal = dag.ritten.reduce((n, r) => n + r.stops.length, 0);
    const uit = await roep('/api/beheer/dag/2026-11-19/verdeel', { als: 'beheer', method: 'POST' });
    assert.equal(uit.status, 200);
    assert.deepEqual(uit.data.nietToegewezen, []);
    assert.equal(uit.data.per_rit.reduce((a, b) => a + b, 0), totaal);
    dag = (await roep('/api/beheer/dag/2026-11-19', { als: 'beheer' })).data;
    for (const r of dag.ritten) for (const s of r.stops) {
      assert.ok(s.volgorde != null);
      assert.ok(s.gepland_aankomst_min >= s.venster_van && s.gepland_aankomst_min <= s.venster_tot);
    }
    // Verplaats zo dat de ingelogde monteur ('Test Monteur') in elk geval werk overhoudt voor de volgende stap.
    ritA = dag.ritten.find(r => r.monteur_naam === 'Test Monteur');
    ritB = dag.ritten.find(r => r.monteur_naam === 'Tweede Monteur');
    const [bron, doel] = ritB.stops.length ? [ritB, ritA] : [ritA, ritB];
    const stop = bron.stops[0];
    assert.equal((await roep(`/api/beheer/werkorders/${stop.id}/verplaats`, { als: 'beheer', body: { rit_id: doel.id } })).status, 200);
    dag = (await roep('/api/beheer/dag/2026-11-19', { als: 'beheer' })).data;
    const verplaatst = dag.ritten.find(r => r.id === doel.id).stops.find(s => s.id === stop.id);
    assert.equal(verplaatst.volgorde, null);
    assert.equal(verplaatst.tijdvak_code, stop.tijdvak_code, 'het gekozen tijdvak blijft staan');
  });

  await t.test('op het sluitmoment worden ritten automatisch geoptimaliseerd en vastgezet', async () => {
    assert.deepEqual(await planning.sluitRitten(), [], 'voor het sluitmoment gebeurt er niets');
    const inst = (await roep('/api/beheer/instellingen', { als: 'beheer' })).data.instellingen;
    assert.equal(inst.auto_optimaliseer, 1);
    await roep('/api/beheer/instellingen', { als: 'beheer', method: 'PUT', body: { instellingen: { auto_vastzetten: 1 } } });
    tijd.zetKlok('2026-11-18T17:01');
    const gedaan = await planning.sluitRitten();
    assert.ok(gedaan.length >= 1);
    assert.ok(gedaan.every(g => g.datum === '2026-11-19' && g.vastgezet && g.niet_toegewezen === 0));
    assert.deepEqual(await planning.sluitRitten(), [], 'elke rit maar één keer');
    const dag = (await roep('/api/beheer/dag/2026-11-19', { als: 'beheer' })).data;
    for (const r of dag.ritten.filter(x => x.stops.length)) {
      assert.equal(r.status, 'vastgezet');
      assert.ok(r.stops.every(s => s.status === 'ingepland' && s.klant_venster));
    }
  });

  await t.test('monteur meldt af met notitie; rapportage en CSV kloppen', async () => {
    tijd.zetKlok('2026-11-19T08:45');
    await roep('/api/monteur/rit/start', { als: 'monteur', method: 'POST' });
    const v = (await roep('/api/monteur/vandaag', { als: 'monteur' })).data;
    assert.equal(v.rit.status, 'onderweg');
    const s = v.stops[0];
    tijd.zetKlok(`2026-11-19T${s.gepland}`);
    await roep(`/api/monteur/stop/${s.id}/aangekomen`, { als: 'monteur', method: 'POST' });
    tijd.zetKlok('2026-11-19T11:00');
    assert.equal((await roep(`/api/monteur/stop/${s.id}/klaar`, { als: 'monteur', body: { notitie: 'Ketting ook vervangen; "extra" werk' } })).status, 200);

    const rap = (await roep('/api/beheer/rapport?van=2026-11-17&tot=2026-11-19', { als: 'beheer' })).data;
    assert.ok(rap.ritten.length >= 2);
    assert.equal(rap.totaal.stops, rap.ritten.reduce((n, r) => n + r.stops, 0));
    assert.ok(rap.totaal.afgerond >= 2);
    assert.equal(rap.totaal.niet_gelukt, 1);
    assert.equal(rap.niet_gelukt[0].reden, 'Klant niet thuis');
    const vandaag = rap.ritten.find(r => r.datum === '2026-11-19' && r.afgerond === 1);
    assert.equal(vandaag.op_tijd, 1, 'aankomst op het geplande moment telt als binnen het gemelde tijdvak');
    assert.equal(vandaag.gem_afwijking, 0);

    const csv = await echteFetch(`${basis}/api/beheer/rapport.csv?van=2026-11-17&tot=2026-11-19`, { headers: { Cookie: cookies.beheer } });
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    const tekst = await csv.text();
    assert.ok(tekst.includes('Datum;Monteur;Volgorde;Referentie'));
    assert.ok(tekst.includes('"Ketting ook vervangen; ""extra"" werk"'), 'puntkomma en aanhalingstekens zijn netjes afgeschermd');
    assert.equal((await echteFetch(`${basis}/api/beheer/rapport.csv`)).status, 401);
  });

  await t.test('huisstijl, agenda-item, beoordeling, statusfilter en afmelden met eerder tijdstip', async () => {
    // huisstijl: openbaar op te vragen, instelbaar met controle op de invoer
    // (de achtergronden per scherm zitten sinds 0.21 ook in dit antwoord; die bewaakt test/v2-achtergronden.test.js)
    const merkZonderAchtergronden = async () => { const { achtergronden, ...rest } = (await roep('/api/merk')).data; assert.equal(typeof achtergronden, 'object'); return rest; };
    assert.deepEqual(await merkZonderAchtergronden(), { naam: 'IkMaakJeFiets', kleur: '#F18C25', logo: null, whatsapp: null });
    assert.equal((await roep('/api/beheer/instellingen', { als: 'beheer', method: 'PUT', body: { instellingen: { merkkleur: 'oranje' } } })).status, 400);
    assert.equal((await roep('/api/beheer/instellingen', { als: 'beheer', method: 'PUT', body: { instellingen: { logo_url: 'javascript:alert(1)' } } })).status, 400);
    assert.equal((await roep('/api/beheer/instellingen', { als: 'beheer', method: 'PUT', body: { instellingen: { merkkleur: '#0a5fd1', logo_url: 'https://example.com/logo.png' } } })).status, 200);
    assert.deepEqual(await merkZonderAchtergronden(), { naam: 'IkMaakJeFiets', kleur: '#0A5FD1', logo: 'https://example.com/logo.png', whatsapp: null });
    await roep('/api/beheer/instellingen', { als: 'beheer', method: 'PUT', body: { instellingen: { merkkleur: '#F18C25', logo_url: '' } } });

    const lijst = (await roep('/api/beheer/werkorders', { als: 'beheer' })).data;
    const klaar = lijst.find(w => w.status === 'afgerond' && w.datum === '2026-11-19');
    const gepland = lijst.find(w => w.status === 'ingepland' && w.datum === '2026-11-19');
    const tok = w => w.volg_url.split('/').pop();

    // agenda-item voor een geplande afspraak, niet voor een afgeronde
    const ics = await echteFetch(`${basis}/api/plan/${tok(gepland)}/afspraak.ics`);
    assert.match(ics.headers.get('content-type'), /text\/calendar/);
    const agenda = await ics.text();
    assert.match(agenda, /BEGIN:VEVENT/);
    assert.match(agenda, /DTSTART;TZID=Europe\/Amsterdam:20261119T\d{6}/);
    assert.match(agenda, /SUMMARY:Fietsreparatie IkMaakJeFiets/);
    const [, van] = agenda.match(/DTSTART;TZID=[^:]*:\d{8}T(\d{4})/), [, tot] = agenda.match(/DTEND;TZID=[^:]*:\d{8}T(\d{4})/);
    assert.equal((Number(tot.slice(0, 2)) * 60 + Number(tot.slice(2))) - (Number(van.slice(0, 2)) * 60 + Number(van.slice(2))), 60, 'het agenda-item is het tijdvak van een uur');
    assert.equal((await echteFetch(`${basis}/api/plan/${tok(klaar)}/afspraak.ics`)).status, 404);

    // beoordelen kan alleen na een afgerond bezoek, met 1 tot 5 sterren
    assert.equal((await roep(`/api/volg/${tok(gepland)}/beoordeling`, { body: { score: 5 } })).status, 409);
    assert.equal((await roep(`/api/volg/${tok(klaar)}/beoordeling`, { body: { score: 6 } })).status, 400);
    assert.equal((await roep(`/api/volg/${tok(klaar)}`)).data.kan_beoordelen, true);
    assert.equal((await roep(`/api/volg/${tok(klaar)}/beoordeling`, { body: { score: 4, tekst: 'Snel geholpen' } })).status, 200);
    assert.equal((await roep(`/api/volg/${tok(klaar)}`)).data.beoordeling, 4);
    const rap = (await roep('/api/beheer/rapport?van=2026-11-17&tot=2026-11-19', { als: 'beheer' })).data;
    assert.equal(rap.totaal.gem_beoordeling, 4);
    assert.equal(rap.totaal.beoordelingen, 1);
    assert.equal(rap.beoordelingen[0].tekst, 'Snel geholpen');

    // statusfilter
    const alleenKlaar = (await roep('/api/beheer/werkorders?status=afgerond', { als: 'beheer' })).data;
    assert.ok(alleenKlaar.length >= 1 && alleenKlaar.every(w => w.status === 'afgerond'));

    // afmelden uit de wachtrij: het tijdstip van drukken telt, niet het moment van versturen
    tijd.zetKlok('2026-11-19T13:30');
    const v = (await roep('/api/monteur/vandaag', { als: 'monteur' })).data;
    const volgende = v.stops.find(s => s.status === 'ingepland');
    await roep(`/api/monteur/stop/${volgende.id}/aangekomen`, { als: 'monteur', body: { min: 12 * 60 + 10 } });
    await roep(`/api/monteur/stop/${volgende.id}/klaar`, { als: 'monteur', body: { min: 12 * 60 + 55, notitie: 'Zonder bereik afgemeld' } });
    const na = (await roep(`/api/beheer/werkorders?zoek=${volgende.klant_naam.split(' ').pop()}`, { als: 'beheer' })).data.find(w => w.id === volgende.id);
    assert.equal(na.aankomst_min, 730);
    assert.equal(na.vertrek_min, 775);
    // een tijdstip in de toekomst wordt genegeerd
    const nog = v.stops.find(s => s.status === 'ingepland' && s.id !== volgende.id);
    if (nog) {
      await roep(`/api/monteur/stop/${nog.id}/aangekomen`, { als: 'monteur', body: { min: 23 * 60 } });
      const w = (await roep('/api/beheer/werkorders', { als: 'beheer' })).data.find(x => x.id === nog.id);
      assert.equal(w.aankomst_min, 13 * 60 + 30);
    }
  });
});

test('uitbreidingen versie 0.6', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  const planning = await import('../src/planning.js');
  tijd.zetKlok('2026-11-19T14:00');
  let ebikeMonteur, tokB;

  await t.test('beveiligingskoppen: geen verwijzer, geen opslag van API-antwoorden', async () => {
    const pagina = await echteFetch(`${basis}/beheer`);
    assert.equal(pagina.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(pagina.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(pagina.headers.get('x-frame-options'), 'DENY');
    assert.equal((await echteFetch(`${basis}/api/plan/bestaat-niet`)).headers.get('cache-control'), 'no-store');
  });

  await t.test('ritten openzetten slaat feestdagen over', async () => {
    const monteurs = (await roep('/api/beheer/monteurs', { als: 'beheer' })).data;
    ebikeMonteur = monteurs.find(m => m.vaardigheden.includes('e-bike'));
    const kerst = await roep('/api/beheer/ritten', { als: 'beheer', body: { van: '2026-12-24', tot: '2026-12-28', monteur_id: ebikeMonteur.id } });
    assert.equal(kerst.data.gemaakt, 3);
    assert.deepEqual(kerst.data.feestdagen, ['Eerste Kerstdag (2026-12-25)', 'Tweede Kerstdag (2026-12-26)']);
    const toch = await roep('/api/beheer/ritten', { als: 'beheer', body: { van: '2026-12-25', tot: '2026-12-25', monteur_id: ebikeMonteur.id, sla_feestdagen_over: false } });
    assert.equal(toch.data.gemaakt, 1);
  });

  await t.test('activiteit in Bumbal-vorm aanleveren, plannen en weer afzeggen', async () => {
    const activiteit = {
      nr: 'B-1', duration: 40, description: 'Lekke band', remarks: 'bel aan',
      address: { full_name: 'Bumbal Klant', street_1: 'Teststraat', house_nr: '7', house_nr_addendum: 'A', zipcode: '1102 AB', city: 'Amsterdam' },
      communication: { email: 'b@example.com', phone_nr: '0611' }, tags: [{ name: 'E-bike' }, { name: 'onbekend' }],
    };
    assert.equal((await echteFetch(`${basis}/api/bumbal/activity/set`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(activiteit) })).status, 401);
    const res = await echteFetch(`${basis}/api/bumbal/activity/set`, { method: 'POST', headers: { 'Content-Type': 'application/json', ApiKey: 'test-sleutel' }, body: JSON.stringify(activiteit) });
    assert.equal(res.status, 201);
    const antwoord = await res.json();
    assert.equal(antwoord.nr, 'B-1');
    assert.equal(antwoord.status, 'planbaar');
    tokB = antwoord.plan_url.split('/').pop();
    const wo = (await roep('/api/beheer/werkorders?zoek=B-1', { als: 'beheer' })).data.find(w => w.extern_ref === 'B-1');
    assert.equal(wo.duur_min, 40);
    assert.equal(wo.huisnummer, '7A');
    assert.deepEqual(wo.vaardigheden, ['e-bike']);
    assert.equal(wo.omschrijving, 'Lekke band - bel aan');

    await roep('/api/beheer/ritten', { als: 'beheer', body: { van: '2026-11-24', tot: '2026-11-24', monteur_id: ebikeMonteur.id, pauze_min: 0 } });
    assert.equal((await roep(`/api/plan/${tokB}/kies`, { body: { datum: '2026-11-24', tijdvak: 'ochtend' } })).status, 200);
    assert.equal((await roep(`/api/plan/${tokB}/afzeggen`, { method: 'POST' })).status, 200);
    const na = (await roep(`/api/plan/${tokB}`)).data;
    assert.equal(na.status, 'planbaar');
    assert.equal(na.afspraak, null);
    assert.equal((await roep(`/api/plan/${tokB}/afzeggen`, { method: 'POST' })).status, 409);
    assert.ok((await roep('/api/beheer/berichten', { als: 'beheer' })).data.some(b => b.soort === 'afgezegd' && b.extern_ref === 'B-1'));
    assert.equal((await roep(`/api/plan/${tokB}/kies`, { body: { datum: '2026-11-24', tijdvak: 'ochtend' } })).status, 200);
  });

  await t.test('monteur loopt uit: de klant krijgt precies één vertragingsbericht', async () => {
    const dag = (await roep('/api/beheer/dag/2026-11-24', { als: 'beheer' })).data;
    const rit = dag.ritten[0];
    await roep(`/api/beheer/ritten/${rit.id}/optimaliseer`, { als: 'beheer', method: 'POST' });
    assert.equal((await roep(`/api/beheer/ritten/${rit.id}/vastzetten`, { als: 'beheer', method: 'POST' })).status, 200);
    tijd.zetKlok('2026-11-24T08:45');
    assert.equal((await roep('/api/monteur/rit/start', { als: 'monteur', method: 'POST' })).status, 200);
    const telVertraging = async () => (await roep('/api/beheer/berichten', { als: 'beheer' })).data.filter(b => b.soort === 'vertraging' && b.extern_ref === 'B-1');
    await roep('/api/monteur/vandaag', { als: 'monteur' });
    assert.equal((await telVertraging()).length, 0, 'op schema: geen bericht');
    tijd.zetKlok('2026-11-24T11:30'); // de stop stond rond 09:00 gepland
    await roep('/api/monteur/vandaag', { als: 'monteur' });
    await roep('/api/monteur/vandaag', { als: 'monteur' });
    const berichten = await telVertraging();
    assert.equal(berichten.length, 1);
    assert.match(berichten[0].onderwerp, /iets later: rond 1[12]:\d\d/);
    const bord = (await roep('/api/beheer/dag/2026-11-24', { als: 'beheer' })).data;
    assert.equal(bord.ritten[0].stops[0].loopt_uit, true);
  });

  await t.test('foto bij een stop: monteur stuurt, kantoor bekijkt', async () => {
    const v = (await roep('/api/monteur/vandaag', { als: 'monteur' })).data;
    const stop = v.stops[0];
    const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]).toString('base64')}`;
    assert.equal((await roep(`/api/monteur/stop/${stop.id}/foto`, { als: 'monteur', body: { data: 'geen foto' } })).status, 400);
    assert.equal((await roep(`/api/monteur/stop/${stop.id}/foto`, { body: { data: jpeg } })).status, 401);
    assert.equal((await roep(`/api/monteur/stop/${stop.id}/foto`, { als: 'monteur', body: { data: jpeg } })).status, 201);
    const lijst = (await roep(`/api/beheer/werkorders/${stop.id}/fotos`, { als: 'beheer' })).data;
    assert.equal(lijst.length, 1);
    const foto = await echteFetch(`${basis}/api/beheer/fotos/${lijst[0].id}`, { headers: { Cookie: cookies.beheer } });
    assert.equal(foto.headers.get('content-type'), 'image/jpeg');
    assert.equal((await foto.arrayBuffer()).byteLength, 9);
    assert.equal((await echteFetch(`${basis}/api/beheer/fotos/${lijst[0].id}`)).status, 401);
    assert.equal((await roep('/api/beheer/dag/2026-11-24', { als: 'beheer' })).data.ritten[0].stops[0].fotos, 1);
  });

  await t.test('bewaartermijn: klantgegevens van oude werkorders worden gewist, de cijfers blijven', async () => {
    assert.equal(await planning.ruimOp(), 0, 'binnen de termijn gebeurt er niets');
    await roep('/api/beheer/instellingen', { als: 'beheer', method: 'PUT', body: { instellingen: { bewaar_maanden: 1 } } });
    tijd.zetKlok('2027-03-01T10:00');
    const gewist = await planning.ruimOp();
    assert.ok(gewist >= 3);
    const wo = (await roep('/api/beheer/werkorders?zoek=WO-1', { als: 'beheer' })).data.find(w => w.extern_ref === 'WO-1');
    assert.equal(wo.klant_naam, '(gewist)');
    assert.equal(wo.email, null);
    assert.equal(wo.straat, null);
    assert.equal(wo.postcode, '1102');
    assert.equal(wo.lat, null);
    assert.ok(['afgerond', 'niet_gelukt'].includes(wo.status), 'de status blijft staan');
    assert.ok(!(await roep('/api/beheer/berichten', { als: 'beheer' })).data.some(b => b.extern_ref === 'WO-1'));
    assert.equal(await planning.ruimOp(), 0);
    const rap = (await roep('/api/beheer/rapport?van=2026-11-17&tot=2026-11-19', { als: 'beheer' })).data;
    assert.ok(rap.totaal.stops >= 5, 'de rapportage telt de bezoeken nog steeds');
    // een werkorder die nog loopt blijft ongemoeid
    const open = (await roep('/api/beheer/werkorders?zoek=ADR-1', { als: 'beheer' })).data[0];
    assert.equal(open.klant_naam, 'Klant Adres');
  });
});
