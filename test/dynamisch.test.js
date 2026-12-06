// Versie 0.22: dynamisch openzetten (src/dynamisch.js). De planner zet zelf een rit open voor de regio's waar genoeg
// werkorders wachten: het minimum per rit, regio's combineren, de harde controle op een voorstel van Claude, het vangnet
// als Claude niets bruikbaars geeft, de voorstelmodus, het terugnemen van een lege rit en de berichten aan de klant.
// Claude zelf wordt hier nagebootst (zetClaude); de echte koppeling staat in test/dynamisch-claude.test.js.
// Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
for (const naam of ['SMTP_URL', 'PORTAL_WEBHOOK_URL', 'OSRM_URL', 'VROOM_URL', 'ANTHROPIC_API_KEY', 'CLAUDE_MODEL', 'INTEGRATIE_CLAUDE']) delete process.env[naam];

let server, basis, db, tijd, dyn, operatie;
let cookie;

async function roep(pad, { method, body, sleutel, als } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookie;
  if (sleutel) headers.Authorization = `Bearer ${sleutel}`;
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const q = (tekst, params) => db.q(tekst, params);
const zet = instellingen => q('UPDATE organisaties SET instellingen = instellingen || $1::jsonb WHERE id=1', [JSON.stringify(instellingen)]);

// Vier buurten met elk een eigen postcodegebied. Oost en Diemen liggen dicht bij elkaar (ongeveer 3 km), de rest ligt ver uit elkaar.
const BUURT = {
  Zuidoost: { postcodes: '1101-1108', postcode: '1102AB', lat: 52.295, lon: 4.975 },
  Oost: { postcodes: '1091-1098', postcode: '1097AB', lat: 52.355, lon: 4.925 },
  Diemen: { postcodes: '1110-1113', postcode: '1111AB', lat: 52.34, lon: 4.96 },
  Haarlem: { postcodes: '2011-2015', postcode: '2011AB', lat: 52.38, lon: 4.63 },
  Noord: { postcodes: '1031-1035', postcode: '1031AB', lat: 52.4, lon: 4.9 },
};
const regio = {};
let teller = 0;
/** Een goedgekeurde werkorder komt binnen (zoals uit het portaal): de planner stuurt de planlink, of het bericht dat het nog even duurt. */
async function nieuw(buurt, extra = {}) {
  const b = BUURT[buurt], ref = `D${++teller}`;
  const res = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: {
    referentie: ref, klant: { naam: `Klant Nummer${teller}`, email: `${ref.toLowerCase()}@example.com`, telefoon: '0612345678' },
    adres: { straat: 'Teststraat', huisnummer: String(teller), postcode: b.postcode, plaats: 'Amsterdam', lat: b.lat + teller * 0.0002, lon: b.lon }, werksoort: 'reparatie', ...extra } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  await dyn.rustig();
  const [wo] = await q('SELECT * FROM werkorders WHERE extern_ref=$1', [ref]);
  return wo;
}
const berichten = async (soort, ids = null) => (await q('SELECT werkorder_id, soort, onderwerp, tekst FROM berichten WHERE soort=$1 AND ($2::int[] IS NULL OR werkorder_id = ANY($2)) ORDER BY id', [soort, ids]));
const ritten = () => q(`SELECT r.*, to_char(r.datum, 'YYYY-MM-DD') AS dag FROM ritten r ORDER BY r.datum, r.id`);
const laatsteRonde = async () => (await q('SELECT * FROM dynamiek_rondes ORDER BY id DESC LIMIT 1'))[0];

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS dynamiek_rondes, koppelingen, koppeling_wijzigingen, integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-11-16T10:00'); // maandag
  const { maakApp } = await import('../src/server.js');
  dyn = await import('../src/dynamisch.js');
  operatie = await import('../src/operatie.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (!heeftDb) return;
  dyn?.zetClaude(null);
  await dyn?.rustig();
  server?.close();
  await db.sluit();
});

test('dynamisch openzetten', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let A, B;
  const zuidoost = [], oost = [], diemen = [], haarlem = [], noord = [];

  await t.test('rooster: een werkdag zonder vaste regio zet zelf geen rit open', async () => {
    const login = await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } });
    cookie = login.cookie;
    for (const [naam, b] of Object.entries(BUURT)) regio[naam] = (await q('INSERT INTO regios (organisatie_id, naam, postcodes) VALUES (1,$1,$2) RETURNING id', [naam, b.postcodes]))[0].id;
    [A] = await q(`INSERT INTO monteurs (organisatie_id, naam, pincode, actief) VALUES (1,'Mo Monteur','2468',true) RETURNING *`);
    [B] = await q(`INSERT INTO monteurs (organisatie_id, naam, pincode, actief) VALUES (1,'Bo Bus','1357',true) RETURNING *`);
    await zet({ dynamisch_combineer_km: 4 });

    // Dinsdag en donderdag werkt A, woensdag werkt B; de planner kiest de regio's. Een meegestuurde regio wordt dan genegeerd.
    const a = await roep('/api/beheer/weekindeling', { als: true, body: { monteur_id: A.id, weekdagen: [2, 4], dynamisch: true, regio_id: regio.Oost } });
    assert.equal(a.status, 201);
    assert.equal(a.data.ritten, 0);
    assert.equal((await roep('/api/beheer/weekindeling', { als: true, body: { monteur_id: B.id, weekdagen: [3], dynamisch: true } })).status, 201);
    const rooster = (await roep('/api/beheer/weekindeling', { als: true })).data;
    assert.equal(rooster.length, 3);
    assert.ok(rooster.every(r => r.dynamisch === true && r.regio_id === null));
    assert.equal((await ritten()).length, 0, 'zonder wachtende werkorders gaat er niets open');
    assert.equal(await dyn.dynamischActief(1), true);

    // De vrije werkdagen: op zijn vroegst over twee dagen, op zijn laatst over veertien.
    const o = await dyn.overzichtDynamisch(1);
    assert.deepEqual(o.dagen.map(d => `${d.datum} ${d.monteur_naam}`), ['2026-11-18 Bo Bus', '2026-11-19 Mo Monteur', '2026-11-24 Mo Monteur', '2026-11-25 Bo Bus', '2026-11-26 Mo Monteur']);
    assert.equal(o.dagen[0].capaciteit, 9);
    assert.deepEqual([o.aan, o.zelf, o.beslisser, o.rooster_dagen], [true, true, 'regels', 3]);
  });

  await t.test('vier wachtenden is te weinig: geen rit, de klant hoort dat hij bericht krijgt', async () => {
    for (let i = 0; i < 4; i++) zuidoost.push(await nieuw('Zuidoost'));
    assert.equal((await ritten()).length, 0);
    assert.equal((await berichten('planlink')).length, 0, 'er valt niets te kiezen, dus geen planlink');
    const wacht = await berichten('wacht');
    assert.equal(wacht.length, 4);
    assert.equal(wacht[0].onderwerp, 'Je aanvraag is goedgekeurd');
    assert.match(wacht[0].tekst, /per buurt/);
    assert.doesNotMatch(wacht[0].tekst, /\/plan\//, 'geen link naar een pagina waar niets te kiezen valt');
    assert.ok(zuidoost.every(w => w.wachtlijst_sinds && !w.wachtlijst_gemeld_op), 'ze staan op de wachtlijst zonder erom te vragen');

    const o = await dyn.overzichtDynamisch(1);
    const r = o.regios.find(x => x.naam === 'Zuidoost');
    assert.deepEqual([r.wachtend, r.tekort, r.stand, r.stand_tekst], [4, 4, 'tekort', 'nog 1 nodig']);
    assert.deepEqual([o.tellers.wachtend, o.tellers.tekort], [4, 4]);
    const ronde = await laatsteRonde();
    assert.equal(ronde.bron, 'geen');
    assert.match(ronde.toelichting, /Zuidoost: 4 wachtenden, 1 te weinig/);
    // Herinneringen zijn er voor wie kan kiezen en dat niet doet; wie wacht krijgt er geen.
    assert.equal(await operatie.stuurHerinneringen(1), 0);
  });

  await t.test('de vijfde maakt het minimum vol: de planner zet de rit open en iedereen kan kiezen', async () => {
    zuidoost.push(await nieuw('Zuidoost'));
    const r = await ritten();
    assert.equal(r.length, 1);
    assert.deepEqual([r[0].dag, r[0].monteur_id, r[0].regio_id, r[0].extra_regio_ids, r[0].dynamisch, r[0].opengezet_door, r[0].status], ['2026-11-18', B.id, regio.Zuidoost, [], true, 'regels', 'open']);
    assert.match(r[0].reden, /^5 wachtenden in Zuidoost/);
    // De vijfde krijgt gewoon de planlink; de vier die wachtten krijgen het bericht dat er plek is.
    const vijfde = zuidoost[4];
    assert.deepEqual((await berichten('planlink')).map(b => b.werkorder_id), [vijfde.id]);
    assert.equal((await berichten('wacht', [vijfde.id])).length, 0);
    assert.equal(vijfde.wachtlijst_sinds, null);
    const plek = await berichten('plek');
    assert.deepEqual(plek.map(b => b.werkorder_id).sort((a, b) => a - b), zuidoost.slice(0, 4).map(w => w.id));
    assert.match(plek[0].tekst, /er is bij jou in de buurt plek/);
    assert.match(plek[0].tekst, /\/plan\//);
    const opties = (await roep('/api/v1/werkorders/D5/opties', { sleutel: 'test-sleutel' })).data;
    assert.ok(opties.length && opties.every(x => x.datum === '2026-11-18'));

    const ronde = await laatsteRonde();
    assert.deepEqual([ronde.bron, ronde.aanleiding, ronde.ritten.length, ronde.ritten[0].uitkomst, ronde.ritten[0].rit_id], ['regels', 'wijziging', 1, 'opengezet', r[0].id]);
    const o = await dyn.overzichtDynamisch(1);
    assert.equal(o.regios.find(x => x.naam === 'Zuidoost').stand, 'rit');
    assert.equal(o.tellers.tekort, 0);
    assert.equal(o.ritten.length, 1);
    assert.deepEqual([o.ritten[0].dynamisch, o.ritten[0].regio_namen, o.ritten[0].stops, o.ritten[0].capaciteit], [true, 'Zuidoost', 0, 9]);
  });

  await t.test('een tweede ronde op dezelfde stand zet niets dubbel open en vraagt niets opnieuw', async () => {
    const eerste = await dyn.draaiRonde(1, { aanleiding: 'uur' });
    assert.equal(eerste.opengezet || 0, 0);
    assert.deepEqual(await dyn.draaiRonde(1, { aanleiding: 'uur' }), { overgeslagen: 'ongewijzigd' });
    assert.equal((await ritten()).length, 1);
    // Met de hand kijkt de planner altijd opnieuw.
    const hand = await dyn.draaiRonde(1, { aanleiding: 'hand', door: 'Beheer' });
    assert.deepEqual([hand.bron, hand.opengezet], ['geen', 0]);
    assert.equal((await laatsteRonde()).door, 'Beheer');
  });

  await t.test('twee buurten die dicht bij elkaar liggen halen samen het minimum', async () => {
    for (let i = 0; i < 3; i++) oost.push(await nieuw('Oost'));
    diemen.push(await nieuw('Diemen'));
    assert.equal((await ritten()).length, 1, 'vier is nog steeds te weinig');
    diemen.push(await nieuw('Diemen'));
    const r = await ritten();
    assert.equal(r.length, 2);
    // De volgende vrije werkdag is donderdag (A); de buurt met de meeste wachtenden is de hoofdregio.
    assert.deepEqual([r[1].dag, r[1].monteur_id, r[1].regio_id, r[1].extra_regio_ids, r[1].dynamisch], ['2026-11-19', A.id, regio.Oost, [regio.Diemen], true]);
    assert.match(r[1].reden, /^5 wachtenden in Oost en Diemen/);
    assert.equal((await berichten('plek', [...oost, ...diemen].map(w => w.id))).length, 4);
    assert.equal((await berichten('planlink', [diemen[1].id])).length, 1);
  });

  await t.test('een buurt die te ver weg ligt wordt niet gecombineerd; na een week staat het op de aandachtslijst', async () => {
    for (let i = 0; i < 2; i++) haarlem.push(await nieuw('Haarlem'));
    assert.equal((await ritten()).length, 2);
    const o = await dyn.overzichtDynamisch(1);
    assert.deepEqual((({ wachtend, tekort, stand }) => [wachtend, tekort, stand])(o.regios.find(x => x.naam === 'Haarlem')), [2, 2, 'tekort']);
    assert.equal((await operatie.aandacht(1)).filter(p => p.soort.startsWith('dynamisch')).length, 0);

    tijd.zetKlok('2026-11-17T09:00');
    await q(`UPDATE werkorders SET aangemaakt_op = '2026-11-09T09:00+01' WHERE id = ANY($1)`, [haarlem.map(w => w.id)]);
    const punten = await operatie.aandacht(1);
    const punt = punten.find(p => p.soort === 'dynamisch_wacht');
    assert.match(punt.tekst, /In Haarlem wachten 2 klanten al 8 dagen; dat is te weinig voor een rit \(minimaal 5\)/);
    assert.deepEqual(punt.naar, { tab: 'dynamisch' });
    assert.equal((await dyn.overzichtDynamisch(1)).regios.find(x => x.naam === 'Haarlem').stand, 'te_lang');
    // De gewone melding over de wachtlijst raadt niet meer aan om zelf ritten open te zetten.
    assert.match(punten.find(p => p.soort === 'wachtlijst').tekst, /De planner zet een rit open zodra er genoeg wachten/);
    tijd.zetKlok('2026-11-16T10:00');
    await q(`UPDATE werkorders SET aangemaakt_op = '2026-11-16T09:00+01' WHERE id = ANY($1)`, [haarlem.map(w => w.id)]);
  });

  await t.test('Claude beslist: hij krijgt alleen aantallen, en wat niet klopt wordt afgekeurd', async () => {
    const gezien = [];
    dyn.zetClaude({ staatAan: () => true, vraag: async invoer => {
      gezien.push(invoer);
      return { model: 'nep-model', tokens: { in: 900, uit: 80 }, toelichting: 'Noord krijgt een rit op dinsdag.', ritten: [
        { datum: '2026-11-17', monteur_id: A.id, regio_ids: [regio.Noord], reden: 'Morgen al.' },             // geen vrije werkdag
        { datum: '2026-11-24', monteur_id: A.id, regio_ids: [regio.Noord, 9999], reden: 'Met een regio die niet bestaat.' },
        { datum: '2026-11-24', monteur_id: A.id, regio_ids: [regio.Noord], reden: 'Genoeg wachtenden in Noord.' },
        { datum: '2026-11-24', monteur_id: A.id, regio_ids: [regio.Haarlem], reden: 'Dezelfde dag nog een keer.' },
      ] };
    } });
    assert.equal((await dyn.overzichtDynamisch(1)).beslisser, 'claude');

    // Drie in Noord (samen met Haarlem vijf zonder rit): Claude wordt gevraagd, maar zijn rit voor Noord haalt het minimum niet.
    for (let i = 0; i < 3; i++) noord.push(await nieuw('Noord'));
    assert.equal((await ritten()).length, 2);
    let ronde = await laatsteRonde();
    assert.deepEqual([ronde.bron, ronde.model, ronde.tokens], ['claude', 'nep-model', { in: 900, uit: 80 }]);
    assert.deepEqual(ronde.ritten.map(r => r.uitkomst), ['afgekeurd', 'afgekeurd', 'afgekeurd', 'afgekeurd']);
    assert.match(ronde.ritten[2].waarom, /er wachten maar 3 werkorders voor, minimaal 5/);

    // Wat er naar buiten ging: aantallen, datums en nummers. Geen namen, adressen, postcodes, telefoonnummers of e-mailadressen.
    const tekst = JSON.stringify(gezien);
    for (const verboden of ['Klant', 'Nummer', 'Teststraat', 'example.com', '0612345678', '1031AB', '1031', 'Mo Monteur', 'Bo Bus', '52.4', '4.9']) assert.ok(!tekst.includes(verboden), `"${verboden}" hoort niet in de invoer voor Claude`);
    const invoer = gezien.at(-1);
    assert.deepEqual(Object.keys(invoer).sort(), ['dagen', 'open_ritten', 'regels', 'regios', 'vandaag']);
    assert.deepEqual(invoer.regels, { min_per_rit: 5, max_wacht_dagen: 7, combineer_km: 4, eerste_dag: '2026-11-18', laatste_dag: '2026-11-30' });
    assert.deepEqual(invoer.regios.find(r => r.id === regio.Noord), { id: regio.Noord, naam: 'Noord', wachtend: 3, waarvan_in_beoordeling: 0, fast_lane: 0, oudste_wacht_dagen: 0, werk_min: 135, vrije_plekken: 0, tekort: 3,
      buren: invoer.regios.find(r => r.id === regio.Noord).buren });
    assert.ok(invoer.regios.find(r => r.id === regio.Noord).buren.every(b => Object.keys(b).join() === 'id,km'));
    assert.deepEqual(invoer.dagen.map(d => `${d.datum} ${d.monteur_id}`), [`2026-11-24 ${A.id}`, `2026-11-25 ${B.id}`, `2026-11-26 ${A.id}`]);
    assert.deepEqual(Object.keys(invoer.open_ritten[0]).sort(), ['capaciteit', 'datum', 'dynamisch', 'monteur_id', 'regio_ids', 'stops']);

    // Met vijf in Noord klopt zijn derde rit wel; de rest blijft afgekeurd, elk met de reden.
    for (let i = 0; i < 2; i++) noord.push(await nieuw('Noord'));
    const r = await ritten();
    assert.equal(r.length, 3);
    assert.deepEqual([r[2].dag, r[2].monteur_id, r[2].regio_id, r[2].opengezet_door, r[2].reden], ['2026-11-24', A.id, regio.Noord, 'claude', 'Genoeg wachtenden in Noord.']);
    ronde = await laatsteRonde();
    assert.deepEqual(ronde.ritten.map(x => x.uitkomst), ['afgekeurd', 'afgekeurd', 'opengezet', 'afgekeurd']);
    assert.match(ronde.ritten[0].waarom, /geen vrije werkdag/);
    assert.match(ronde.ritten[1].waarom, /onbekende of te veel regio/);
    assert.match(ronde.ritten[3].waarom, /in dezelfde ronde al gebruikt/);
    assert.equal(ronde.toelichting, 'Noord krijgt een rit op dinsdag.');
    // Met Claude loopt het openzetten op de achtergrond: de klant krijgt eerst "je hoort van ons" en daarna "je kunt kiezen".
    assert.equal((await berichten('wacht', noord.map(w => w.id))).length, 5);
    assert.equal((await berichten('plek', noord.map(w => w.id))).length, 5);
    assert.equal((await berichten('planlink', noord.map(w => w.id))).length, 0);
  });

  await t.test('geeft Claude niets bruikbaars, dan beslissen de ingebouwde regels en ziet kantoor waarom', async () => {
    dyn.zetClaude({ staatAan: () => true, vraag: async () => { throw new Error('Claude antwoordde niet op tijd.'); } });
    await zet({ dynamisch_min_per_rit: 2 });
    const uit = await dyn.draaiRonde(1, { aanleiding: 'hand', door: 'Beheer' });
    assert.deepEqual([uit.bron, uit.opengezet, uit.fout], ['regels', 1, 'Claude antwoordde niet op tijd.']);
    const r = await ritten();
    assert.equal(r.length, 4);
    const rit = r.find(x => x.regio_id === regio.Haarlem);
    assert.deepEqual([rit.dag, rit.monteur_id, rit.opengezet_door], ['2026-11-25', B.id, 'regels']);
    const punt = (await operatie.aandacht(1)).find(p => p.soort === 'dynamisch_claude');
    assert.match(punt.tekst, /Claude gaf .* geen voorstel \(Claude antwoordde niet op tijd\.\); de planner besliste zelf/);
    dyn.zetClaude(null);
    assert.equal((await dyn.overzichtDynamisch(1)).beslisser, 'regels');
  });

  await t.test('een lege rit vervalt als er niemand meer voor wacht; een rit met een klant blijft altijd staan', async () => {
    // Eén klant in Zuidoost heeft gekozen; daarna vervallen alle andere werkorders daar en in Haarlem.
    const [zo] = (await ritten()).filter(x => x.regio_id === regio.Zuidoost);
    const kies = await roep(`/api/plan/${zuidoost[0].token}`, {});
    assert.equal(kies.status, 200);
    const optie = kies.data.dagen[0];
    assert.equal(optie.datum, '2026-11-18');
    assert.equal((await roep(`/api/plan/${zuidoost[0].token}/kies`, { body: { datum: optie.datum, tijdvak: optie.tijdvakken[0].code || optie.tijdvakken[0] } })).status, 200);
    await q(`UPDATE werkorders SET status='geannuleerd' WHERE id = ANY($1)`, [[...zuidoost.slice(1), ...haarlem].map(w => w.id)]);

    const uit = await dyn.draaiRonde(1, { aanleiding: 'uur' });
    assert.equal(uit.teruggenomen, 1);
    const r = await ritten();
    assert.equal(r.length, 3);
    assert.ok(!r.some(x => x.regio_id === regio.Haarlem), 'de lege rit voor Haarlem is weg');
    assert.ok(r.some(x => x.id === zo.id), 'de rit met een klant blijft');
    assert.ok(r.some(x => x.regio_id === regio.Noord), 'een lege rit waar nog klanten voor wachten blijft');
    const ronde = await laatsteRonde();
    assert.deepEqual(ronde.teruggenomen.map(x => [x.datum, x.monteur_id, x.regio_ids]), [['2026-11-25', B.id, [regio.Haarlem]]]);
    // De dag is weer vrij voor een andere buurt.
    assert.ok((await dyn.overzichtDynamisch(1)).dagen.some(d => d.datum === '2026-11-25'));
  });

  await t.test('voorstelmodus: de planner stelt voor, kantoor zet open', async () => {
    await zet({ dynamisch_zelf: 0 });
    haarlem.length = 0;
    for (let i = 0; i < 2; i++) haarlem.push(await nieuw('Haarlem'));
    assert.equal((await ritten()).length, 3, 'er gaat niets vanzelf open');
    assert.equal((await berichten('wacht', haarlem.map(w => w.id))).length, 2);
    const o = await dyn.overzichtDynamisch(1);
    assert.equal(o.zelf, false);
    assert.equal(o.voorstellen.length, 1);
    const v = o.voorstellen[0];
    assert.deepEqual([v.datum, v.monteur_naam, v.regio_namen, v.uitkomst, v.wachtenden], ['2026-11-25', 'Bo Bus', 'Haarlem', 'voorstel', 2]);

    await assert.rejects(dyn.keurVoorstelGoed(1, v.ronde_id - 1, v.index, 'Beheer'), e => e.status === 409 && /verlopen/.test(e.message));
    const goed = await dyn.keurVoorstelGoed(1, v.ronde_id, v.index, 'Planner Piet');
    assert.equal(goed.uitkomst, 'opengezet');
    const rit = (await ritten()).find(x => x.regio_id === regio.Haarlem);
    assert.deepEqual([rit.dag, rit.dynamisch, rit.opengezet_door], ['2026-11-25', true, 'Planner Piet']);
    await assert.rejects(dyn.keurVoorstelGoed(1, v.ronde_id, v.index, 'Beheer'), e => e.status === 409 && /al verwerkt/.test(e.message));
    assert.equal((await dyn.overzichtDynamisch(1)).voorstellen.length, 0);
    await zet({ dynamisch_zelf: 1, dynamisch_min_per_rit: 5 });
  });

  await t.test('aanvragen die nog beoordeeld worden: zichtbaar, en ze tellen alleen mee als dat is ingesteld', async () => {
    const b = BUURT.Oost;
    for (let i = 0; i < 2; i++) await q(`INSERT INTO aanvragen (soort, status, token, postcode, lat, lon) VALUES ('op_locatie', 'nieuw', $1, $2, $3, $4)`, [`tok-nieuw-${i}`, b.postcode, b.lat, b.lon]);
    await q(`INSERT INTO aanvragen (soort, status, token, postcode, lat, lon) VALUES ('werkplaats', 'nieuw', 'tok-werkplaats', $1, $2, $3)`, [b.postcode, b.lat, b.lon]);
    let o = await dyn.overzichtDynamisch(1), r = o.regios.find(x => x.naam === 'Oost');
    assert.deepEqual([r.wachtend, r.waarvan_in_beoordeling, r.in_beoordeling, o.tellers.in_beoordeling], [3, 0, 2, 2]);
    await zet({ dynamisch_tel_nieuw: 1 });
    o = await dyn.overzichtDynamisch(1); r = o.regios.find(x => x.naam === 'Oost');
    assert.deepEqual([r.wachtend, r.waarvan_in_beoordeling, r.in_beoordeling], [5, 2, 2]);
    await zet({ dynamisch_tel_nieuw: 0 });
  });

  await t.test('een vaste regel in het rooster blijft werken, en met dynamisch uit verandert er niets voor de klant', async () => {
    const vast = await roep('/api/beheer/weekindeling', { als: true, body: { monteur_id: B.id, weekdagen: [5], regio_id: regio.Zuidoost } });
    assert.equal(vast.status, 201);
    assert.ok(vast.data.ritten >= 3, 'elke vrijdag een rit, weken vooruit');
    const vrijdag = (await ritten()).filter(x => new Date(x.dag + 'T00:00:00Z').getUTCDay() === 5);
    assert.ok(vrijdag.length >= 3 && vrijdag.every(x => !x.dynamisch && x.regio_id === regio.Zuidoost && x.opengezet_door === null));

    await zet({ dynamisch_aan: 0 });
    assert.equal(await dyn.dynamischActief(1), false);
    assert.deepEqual(await dyn.draaiRonde(1, { aanleiding: 'hand' }), { overgeslagen: 'uit' });
    const wo = await nieuw('Haarlem', { stuur_planlink: true });
    // Geen rit voor Haarlem te kiezen (de rit van de 25e zit er nog, dus neem een buurt zonder rit).
    const ver = await q(`INSERT INTO regios (organisatie_id, naam, postcodes) VALUES (1,'Ver weg','9000-9999') RETURNING id`);
    assert.ok(ver[0].id);
    BUURT.Ver = { postcode: '9001AB', lat: 53.2, lon: 6.56 };
    const weg = await nieuw('Ver');
    assert.equal((await berichten('planlink', [wo.id, weg.id])).length, 2, 'met dynamisch uit krijgt iedereen gewoon de planlink');
    assert.equal(weg.wachtlijst_sinds, null);
    assert.deepEqual(await operatie.aandacht(1).then(p => p.filter(x => x.soort.startsWith('dynamisch'))), []);
    await zet({ dynamisch_aan: 1 });
  });
});
