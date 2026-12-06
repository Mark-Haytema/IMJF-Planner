// Versie 0.8: wat een proef in de praktijk nodig heeft. Opnieuw melden alleen bij een ander uur, rit overdragen,
// een monteur valt uit, de aandachtslijst, herinneringen, meldingen uit het team en intrekken van toegang.
// Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.OSRM_URL;

// PDOK (adressen zoeken) vindt in deze test niets; alle andere aanroepen gaan gewoon door.
const echteFetch = globalThis.fetch;
globalThis.fetch = (url, opties) => (String(url).includes('pdok') ? Promise.resolve({ ok: true, json: async () => ({ response: { docs: [] } }) }) : echteFetch(url, opties));

let server, basis, db, tijd, operatie;
const cookies = {};
async function roep(pad, { method, body, als, sleutel } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  if (sleutel) headers.Authorization = `Bearer ${sleutel}`;
  const res = await echteFetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
async function logIn(naam, body, pad = '/api/beheer/login') {
  const res = await roep(pad, { body });
  if (res.cookie) cookies[naam] = res.cookie;
  return res;
}
let teller = 0;
async function klant(naam, lat, lon, extra = {}) {
  const ref = `K-${++teller}`;
  const res = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: { referentie: ref, klant: { naam, email: `${ref.toLowerCase()}@example.com`, telefoon: '0612345678' },
    adres: { straat: 'Teststraat', huisnummer: String(teller), postcode: '1102AB', plaats: 'Amsterdam', lat, lon }, werksoort: 'reparatie', ...extra } });
  assert.equal(res.status, 201);
  return { ref, token: res.data.plan_url.split('/').pop(), id: (await roep(`/api/beheer/werkorders?zoek=${ref}`, { als: 'baas' })).data[0].id };
}
const berichten = async soort => (await roep('/api/beheer/berichten', { als: 'baas' })).data.filter(b => b.soort === soort);
const dag = async d => (await roep(`/api/beheer/dag/${d}`, { als: 'baas' })).data;
const post = (pad, body) => roep(pad, { als: 'baas', method: 'POST', body });

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  operatie = await import('../src/operatie.js');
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

test('proef in de praktijk', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  const D = '2026-11-18';
  let A, B, C, ritA, ritB, k;

  await t.test('inrichting: drie monteurs, twee ritten, vier klanten', async () => {
    await logIn('baas', { wachtwoord: 'test-wachtwoord' });
    [A, B, C] = await Promise.all(['Anne', 'Bas', 'Cor'].map(async naam => (await post('/api/beheer/monteurs', { naam, pincode: '1357', actief: true })).data));
    for (const m of [A, B]) assert.equal((await post('/api/beheer/ritten', { van: D, tot: D, monteur_id: m.id, pauze_min: 0, weekdagen: [0, 1, 2, 3, 4, 5, 6] })).data.gemaakt, 1);
    const d = await dag(D);
    ritA = d.ritten.find(r => r.monteur_naam === 'Anne'); ritB = d.ritten.find(r => r.monteur_naam === 'Bas');
    k = [await klant('Een', 52.312, 4.944), await klant('Twee', 52.318, 4.954), await klant('Drie', 52.322, 4.960), await klant('Vier', 52.309, 4.950)];
    for (const [i, x] of k.entries()) assert.equal((await post(`/api/beheer/werkorders/${x.id}/toewijzen`, { rit_id: i < 2 ? ritA.id : ritB.id, tijdvak: i % 2 ? 'middag' : 'ochtend' })).status, 200);
    for (const r of [ritA, ritB]) await post(`/api/beheer/ritten/${r.id}/optimaliseer`);
  });

  await t.test('opnieuw vastzetten stuurt alleen bericht als het uur verandert', async () => {
    assert.deepEqual((await post(`/api/beheer/ritten/${ritA.id}/vastzetten`)).data, { stops: 2, gemeld: 2 });
    assert.equal((await post(`/api/beheer/ritten/${ritB.id}/vastzetten`)).data.gemeld, 2);
    assert.equal((await berichten('tijdvak')).length, 4);
    await post(`/api/beheer/ritten/${ritA.id}/heropen`);
    assert.deepEqual((await post(`/api/beheer/ritten/${ritA.id}/vastzetten`)).data, { stops: 2, gemeld: 0 }, 'zelfde uur: geen tweede e-mail');
    assert.equal((await berichten('tijdvak')).length, 4);
    assert.equal((await berichten('gewijzigd')).length, 0);
  });

  await t.test('rit overdragen aan een collega', async () => {
    assert.equal((await post(`/api/beheer/ritten/${ritA.id}/overdragen`, { monteur_id: B.id })).status, 409, 'Bas heeft al een rit');
    const uit = await post(`/api/beheer/ritten/${ritA.id}/overdragen`, { monteur_id: C.id });
    assert.deepEqual(uit.data, { stops: 2, monteur: 'Cor' });
    assert.equal((await roep(`/api/volg/${k[0].token}`)).data.monteur_naam, 'Cor', 'de klant ziet de nieuwe monteur');
    assert.equal((await berichten('tijdvak')).length, 4, 'geen nieuw bericht: het uur is gelijk');
    // een klus waar de collega de vaardigheid niet voor heeft houdt de overdracht tegen
    await roep(`/api/beheer/monteurs/${C.id}`, { als: 'baas', method: 'PUT', body: { vaardigheden: 'e-bike' } });
    const e = await klant('E-bike', 52.315, 4.948, { vaardigheden: ['e-bike'] });
    await post(`/api/beheer/ritten/${ritA.id}/heropen`);
    assert.equal((await post(`/api/beheer/werkorders/${e.id}/toewijzen`, { rit_id: ritA.id, tijdvak: 'middag' })).status, 200);
    const nee = await post(`/api/beheer/ritten/${ritA.id}/overdragen`, { monteur_id: A.id });
    assert.equal(nee.status, 409);
    assert.match(nee.data.fout, /Anne mist de vaardigheid voor E-bike \(e-bike\)/);
    await post(`/api/beheer/werkorders/${e.id}/loskoppelen`);
    await post(`/api/beheer/ritten/${ritA.id}/optimaliseer`);
    await post(`/api/beheer/ritten/${ritA.id}/vastzetten`);
  });

  await t.test('monteur valt uit: stops gaan naar de collega, alleen wie een ander uur krijgt hoort het', async () => {
    const voor = Object.fromEntries((await dag(D)).ritten.flatMap(r => r.stops).map(s => [s.klant_naam, s.klant_venster]));
    const uit = await post(`/api/beheer/ritten/${ritA.id}/uitval`, { reden: 'ziek' });
    assert.equal(uit.status, 200);
    assert.equal(uit.data.verdeeld, 2);
    assert.deepEqual(uit.data.zonder_plek, []);
    assert.deepEqual(uit.data.over, ['Bas']);
    const d = await dag(D);
    assert.equal(d.ritten.length, 1, 'de rit van de uitgevallen monteur is weg');
    assert.equal(d.ritten[0].status, 'vastgezet', 'de rit van Bas staat weer vast');
    assert.deepEqual(d.ritten[0].stops.map(s => s.status), ['ingepland', 'ingepland', 'ingepland', 'ingepland']);
    const na = Object.fromEntries(d.ritten[0].stops.map(s => [s.klant_naam, s.klant_venster]));
    const anders = Object.keys(na).filter(n => na[n] !== voor[n]);
    assert.equal(uit.data.opnieuw_gemeld, anders.length);
    assert.deepEqual((await berichten('gewijzigd')).map(b => b.klant_naam).sort(), anders.sort(), 'precies de klanten met een ander uur');
    assert.equal((await roep('/api/beheer/afwezigheid', { als: 'baas' })).data.filter(a => a.monteur_naam === 'Cor' && a.reden === 'ziek').length, 1);
    assert.equal((await roep(`/api/volg/${k[0].token}`)).data.monteur_naam, 'Bas');
    const details = (await roep(`/api/beheer/werkorders/${k[0].id}/details`, { als: 'baas' })).data;
    assert.ok(details.geschiedenis.some(g => g.tekst.startsWith('Cor valt uit')));
    // niemand anders die dag: duidelijke weigering in plaats van klanten kwijtraken
    const nee = await post(`/api/beheer/ritten/${d.ritten[0].id}/uitval`, {});
    assert.equal(nee.status, 409);
    assert.match(nee.data.fout, /niemand anders/);
    ritB = d.ritten[0];
  });

  await t.test('aandachtslijst: adres niet gevonden, rit niet vastgezet, melding uit het team', async () => {
    assert.deepEqual((await roep('/api/beheer/aandacht', { als: 'baas' })).data, [], 'alles op orde');
    await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: { referentie: 'ZOEK-1', klant: { naam: 'Zoek' }, adres: { postcode: '9999ZZ', huisnummer: '1' }, werksoort: 'reparatie' } });
    await logIn('bas', { monteur_id: B.id, pincode: '1357' }, '/api/monteur/login');
    assert.equal((await roep('/api/monteur/melding', { als: 'bas', body: { tekst: 'Adres van klant Twee klopt niet' } })).status, 201);
    await post(`/api/beheer/ritten/${ritB.id}/heropen`);
    tijd.zetKlok('2026-11-17T17:30'); // na het sluitmoment, de dag voor de rit
    const lijst = (await roep('/api/beheer/aandacht', { als: 'baas' })).data;
    assert.deepEqual(lijst.map(p => p.soort), ['adres', 'niet_vast', 'melding']);
    assert.match(lijst[1].tekst, /De rit van Bas morgen \(4 stops\) is nog niet vastgezet/);
    assert.deepEqual(lijst[1].naar, { tab: 'planning', datum: D });
    const [m] = (await roep('/api/beheer/meldingen', { als: 'baas' })).data;
    assert.equal(m.van, 'Bas');
    await post(`/api/beheer/meldingen/${m.id}/afhandelen`, { antwoord: 'Aangepast' });
    await post(`/api/beheer/ritten/${ritB.id}/vastzetten`);
    assert.deepEqual((await roep('/api/beheer/aandacht', { als: 'baas' })).data.map(p => p.soort), ['adres']);
  });

  await t.test('dag zelf: dubbel afmelden is geen fout, niet gelukt gaat naar kantoor, niet gestart valt op', async () => {
    await roep('/api/beheer/instellingen', { als: 'baas', method: 'PUT', body: { instellingen: { kantoor_email: 'kantoor@example.com' } } });
    tijd.zetKlok(`${D}T09:15`);
    assert.ok((await roep('/api/beheer/aandacht', { als: 'baas' })).data.some(p => p.soort === 'niet_gestart'), 'drie kwartier na vertrektijd nog niet gestart');
    await roep('/api/monteur/rit/start', { als: 'bas', method: 'POST' });
    const stops = (await roep('/api/monteur/vandaag', { als: 'bas' })).data.stops;
    await roep(`/api/monteur/stop/${stops[0].id}/aangekomen`, { als: 'bas', body: {} });
    assert.equal((await roep(`/api/monteur/stop/${stops[0].id}/klaar`, { als: 'bas', body: {} })).status, 200);
    assert.deepEqual((await roep(`/api/monteur/stop/${stops[0].id}/klaar`, { als: 'bas', body: {} })).data, { ok: true, al_gedaan: true });
    await roep(`/api/monteur/stop/${stops[1].id}/niet_gelukt`, { als: 'bas', body: { reden: 'Klant niet thuis' } });
    const kantoor = await berichten('kantoor');
    assert.equal(kantoor.length, 1);
    assert.match(kantoor[0].onderwerp, /^Bezoek niet gelukt: /);
    assert.ok((await roep('/api/beheer/aandacht', { als: 'baas' })).data.some(p => p.soort === 'niet_gelukt'));
    // kantoor laat een notitie achter en stuurt het bericht voor de volgende klant opnieuw
    assert.equal((await roep(`/api/beheer/werkorders/${stops[2].id}/notitie`, { als: 'baas', method: 'PUT', body: { tekst: 'Belt terug na 14:00' } })).status, 200);
    assert.equal((await post(`/api/beheer/werkorders/${stops[2].id}/stuur-opnieuw`)).data.soort, 'tijdvak');
    assert.equal((await roep(`/api/beheer/werkorders/${stops[2].id}/details`, { als: 'baas' })).data.kantoor_notitie, 'Belt terug na 14:00');
  });

  await t.test('afspraken van gisteren die niet zijn afgemeld blijven niet onopgemerkt', async () => {
    tijd.zetKlok('2026-11-19T10:00');
    const punt = (await roep('/api/beheer/aandacht', { als: 'baas' })).data.find(p => p.soort === 'niet_afgemeld');
    assert.match(punt.tekst, /^2 afspraken van een eerdere dag zijn nooit afgemeld/);
    assert.deepEqual(punt.naar, { tab: 'planning', datum: D });
  });

  await t.test('herinnering aan klanten die niet plannen: na drie dagen, hooguit twee keer, niet als er niets te kiezen is', async () => {
    const traag = await klant('Traag', 52.314, 4.946);
    assert.equal(await operatie.stuurHerinneringen(), 0, 'pas na drie dagen, en nu is er ook niets te kiezen');
    await post('/api/beheer/ritten', { van: '2026-11-20', tot: '2026-12-11', monteur_id: A.id, weekdagen: [1, 2, 3, 4, 5] });
    // vaste datum: de testklok staat stil in november 2026, de database loopt op de echte tijd
    await db.q(`UPDATE werkorders SET aangemaakt_op = '2026-11-14T10:00:00+01' WHERE id=$1`, [traag.id]);
    tijd.zetKlok('2026-11-19T23:30');
    assert.equal(await operatie.stuurHerinneringen(), 0, 'niet in de nacht');
    tijd.zetKlok('2026-11-19T10:00');
    assert.equal(await operatie.stuurHerinneringen(), 1);
    assert.equal(await operatie.stuurHerinneringen(), 0, 'niet meteen nog een keer');
    tijd.zetKlok('2026-11-21T10:00');
    assert.equal(await operatie.stuurHerinneringen(), 0, 'twee dagen later: nog te vroeg');
    tijd.zetKlok('2026-11-23T10:00');
    assert.equal(await operatie.stuurHerinneringen(), 1);
    tijd.zetKlok('2026-11-30T10:00');
    assert.equal(await operatie.stuurHerinneringen(), 0, 'na twee keer is het klaar');
    tijd.zetKlok('2026-11-19T10:00');
    const mails = (await berichten('herinnering')).filter(b => b.klant_naam === 'Traag');
    assert.equal(mails.length, 2);
    assert.equal(mails[0].onderwerp, 'Herinnering: plan nu je afspraak!');
  });

  await t.test('dagoverzicht voor kantoor: één keer per dag, na het sluitmoment', async () => {
    tijd.zetKlok('2026-11-19T16:00');
    assert.equal(await operatie.dagoverzicht(), false, 'nog niet');
    tijd.zetKlok('2026-11-19T17:10');
    assert.equal(await operatie.dagoverzicht(), true);
    assert.equal(await operatie.dagoverzicht(), false, 'niet nog een keer');
    const mail = (await berichten('kantoor')).find(b => b.onderwerp.startsWith('Dagoverzicht'));
    assert.match(mail.tekst, /Morgen, vrijdag 20 november:\n- Anne: 0 stops \(open\)/);
    assert.match(mail.tekst, /Vraagt aandacht:\n- /);
  });

  await t.test('toegang intrekken werkt direct; systeempagina alleen voor een beheerder', async () => {
    const p = await post('/api/beheer/gebruikers', { naam: 'Piet', email: 'piet@example.com', wachtwoord: 'een-lang-wachtwoord', rol: 'planner' });
    await logIn('piet', { email: 'piet@example.com', wachtwoord: 'een-lang-wachtwoord' });
    assert.equal((await roep('/api/beheer/aandacht', { als: 'piet' })).status, 200);
    assert.equal((await roep('/api/beheer/systeem', { als: 'piet' })).status, 403);
    await roep(`/api/beheer/gebruikers/${p.data.id}`, { als: 'baas', method: 'PUT', body: { naam: 'Piet', email: 'piet@example.com', rol: 'planner', actief: false } });
    assert.equal((await roep('/api/beheer/aandacht', { als: 'piet' })).status, 401, 'uitgeschakeld account: de bestaande sessie stopt');
    await roep(`/api/beheer/monteurs/${B.id}`, { als: 'baas', method: 'PUT', body: { actief: false } });
    assert.equal((await roep('/api/monteur/vandaag', { als: 'bas' })).status, 401, 'uitgeschakelde monteur: idem');

    await operatie.legFoutVast('test', new Error('proeffout'));
    const sys = (await roep('/api/beheer/systeem', { als: 'baas' })).data;
    assert.match(sys.versie, /^\d+\.\d+\.\d+$/);
    assert.equal(sys.fouten[0].tekst, 'proeffout');
    assert.equal(sys.inrichting.find(i => i.tekst.startsWith('E-mail')).ok, false);
    assert.equal(sys.inrichting.find(i => i.tekst.includes('kantoor')).ok, true);
    assert.equal((await post('/api/beheer/systeem/testmail')).data.status, 'niet verzonden (geen SMTP ingesteld)');
    assert.deepEqual((await roep('/gezond?alles=1')).data, { ok: true, database: true, rekenmotor: process.env.VROOM_URL ? 'VROOM' : 'ingebouwd', vroom_bereikbaar: process.env.VROOM_URL ? true : null });
  });
});
