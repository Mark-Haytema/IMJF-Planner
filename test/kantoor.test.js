// Versie 0.7: accounts en rechten, vaste weekindeling, afwezigheid, wachtlijst, taal en opmerking van de klant,
// spoed invoegen, opnieuw plannen en de geschiedenis per werkorder. Draait tegen een echte PostgreSQL-database.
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

let server, basis, db, tijd, automaat;
const cookies = {};

async function roep(pad, { method, body, als, sleutel } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  if (sleutel) headers.Authorization = `Bearer ${sleutel}`;
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
async function logIn(naam, body, pad = '/api/beheer/login') {
  const res = await roep(pad, { body });
  if (res.cookie) cookies[naam] = res.cookie;
  return res;
}
const werkorder = (referentie, naam, lat, lon, extra = {}) => ({
  referentie, klant: { naam, email: `${referentie.toLowerCase()}@example.com` },
  adres: { straat: 'Teststraat', huisnummer: '1', postcode: '1102AB', plaats: 'Amsterdam', lat, lon }, werksoort: 'reparatie', ...extra,
});
const token = antwoord => antwoord.data.plan_url.split('/').pop();
const berichten = async soort => (await roep('/api/beheer/berichten', { als: 'baas' })).data.filter(b => b.soort === soort);

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  automaat = await import('../src/automaat.js');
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

test('kantoor en automatisering', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let monteur, rit17, tokW, tokS;

  await t.test('accounts: eigen login, rollen en de laatste beheerder blijft', async () => {
    assert.deepEqual((await logIn('baas', { wachtwoord: 'test-wachtwoord' })).data, { ok: true, naam: 'Beheer', rol: 'beheerder' });
    assert.equal((await roep('/api/beheer/gebruikers', { als: 'baas', body: { naam: 'Kort', email: 'kort@example.com', wachtwoord: 'te-kort' } })).status, 400);
    const piet = await roep('/api/beheer/gebruikers', { als: 'baas', body: { naam: 'Planner Piet', email: 'Piet@Example.com', wachtwoord: 'een-lang-wachtwoord', rol: 'planner' } });
    assert.equal(piet.status, 201);
    assert.equal(piet.data.wachtwoord_hash, undefined, 'de hash komt nooit terug');
    assert.equal((await roep('/api/beheer/gebruikers', { als: 'baas', body: { naam: 'Dubbel', email: 'piet@example.com', wachtwoord: 'een-lang-wachtwoord' } })).status, 409);
    const anna = await roep('/api/beheer/gebruikers', { als: 'baas', body: { naam: 'Anna Beheer', email: 'anna@example.com', wachtwoord: 'nog-een-lang-wachtwoord', rol: 'beheerder' } });

    assert.equal((await logIn('piet', { email: 'piet@example.com', wachtwoord: 'fout-wachtwoord' })).status, 401);
    assert.deepEqual((await logIn('piet', { email: 'PIET@example.com', wachtwoord: 'een-lang-wachtwoord' })).data, { ok: true, naam: 'Planner Piet', rol: 'planner' });
    assert.deepEqual((await roep('/api/beheer/ik', { als: 'piet' })).data, { id: piet.data.id, naam: 'Planner Piet', rol: 'planner' });
    // een planner mag plannen, maar geen instellingen of gebruikers wijzigen
    assert.equal((await roep('/api/beheer/gebruikers', { als: 'piet' })).status, 403);
    assert.equal((await roep('/api/beheer/instellingen', { als: 'piet', method: 'PUT', body: { instellingen: { sluit_uur: 12 } } })).status, 403);
    const m = await roep('/api/beheer/monteurs', { als: 'piet', body: { naam: 'Mo Monteur', pincode: '2468', actief: true } });
    assert.equal(m.status, 201);
    monteur = m.data;

    // de enige beheerder kan zichzelf niet degraderen of verwijderen
    await logIn('anna', { email: 'anna@example.com', wachtwoord: 'nog-een-lang-wachtwoord' });
    assert.equal((await roep(`/api/beheer/gebruikers/${anna.data.id}`, { als: 'anna', method: 'PUT', body: { naam: 'Anna Beheer', email: 'anna@example.com', rol: 'planner' } })).status, 409);
    assert.equal((await roep(`/api/beheer/gebruikers/${anna.data.id}`, { als: 'anna', method: 'DELETE' })).status, 409);
    // wachtwoord wijzigen werkt, het oude niet meer
    assert.equal((await roep(`/api/beheer/gebruikers/${piet.data.id}`, { als: 'anna', method: 'PUT', body: { naam: 'Planner Piet', email: 'piet@example.com', rol: 'planner', wachtwoord: 'een-nieuw-lang-wachtwoord' } })).status, 200);
    assert.equal((await logIn('weg', { email: 'piet@example.com', wachtwoord: 'een-lang-wachtwoord' })).status, 401);
    assert.equal((await logIn('piet', { email: 'piet@example.com', wachtwoord: 'een-nieuw-lang-wachtwoord' })).status, 200);
  });

  await t.test('vaste weekindeling zet ritten open; afwezigheid en verwijderen worden onthouden', async () => {
    const res = await roep('/api/beheer/weekindeling', { als: 'piet', body: { monteur_id: monteur.id, weekdagen: [2, 4], pauze_min: 0 } });
    assert.equal(res.status, 201);
    assert.equal(res.data.ritten, 8, 'di en do, vier weken vooruit vanaf morgen');
    assert.equal(await automaat.vulWeekindeling(), 0, 'een tweede keer verandert niets');
    const ritten = (await roep('/api/beheer/ritten', { als: 'piet' })).data;
    assert.deepEqual(ritten.map(r => r.datum), ['2026-11-17', '2026-11-19', '2026-11-24', '2026-11-26', '2026-12-01', '2026-12-03', '2026-12-08', '2026-12-10']);
    rit17 = ritten[0];

    const weg = await roep('/api/beheer/afwezigheid', { als: 'piet', body: { monteur_id: monteur.id, van: '2026-11-24', tot: '2026-11-26', reden: 'vakantie' } });
    assert.equal(weg.data.ritten_vervallen, 2);
    assert.deepEqual(weg.data.ritten_met_werk, []);
    assert.equal(await automaat.vulWeekindeling(), 0, 'afwezige dagen komen niet terug');
    // handmatig openzetten slaat de afwezigheid ook over
    assert.equal((await roep('/api/beheer/ritten', { als: 'piet', body: { van: '2026-11-24', tot: '2026-11-24', monteur_id: monteur.id } })).data.afwezig, 1);

    const dec1 = ritten.find(r => r.datum === '2026-12-01');
    assert.equal((await roep(`/api/beheer/ritten/${dec1.id}`, { als: 'piet', method: 'DELETE' })).status, 200);
    assert.equal(await automaat.vulWeekindeling(), 0, 'een verwijderde rit komt niet vanzelf terug');

    const lijst = (await roep('/api/beheer/afwezigheid', { als: 'piet' })).data;
    const vakantie = lijst.find(a => a.reden === 'vakantie');
    assert.equal((await roep(`/api/beheer/afwezigheid/${vakantie.id}`, { als: 'piet', method: 'DELETE' })).data.ritten, 2, 'na intrekken staan de ritten er weer');
  });

  await t.test('wachtlijst: seintje zodra er voor deze klant plek is', async () => {
    const w = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder('W-1', 'Wachter', 52.318, 4.954, { vaardigheden: ['e-bike'] }) });
    tokW = token(w);
    assert.deepEqual((await roep(`/api/plan/${tokW}`)).data.dagen, [], 'geen monteur met e-bike: geen dagen');
    assert.equal((await roep(`/api/plan/${tokW}/wachtlijst`, { body: {} })).status, 200);
    assert.equal((await roep(`/api/plan/${tokW}`)).data.op_wachtlijst, true);
    assert.equal(await automaat.meldWachtlijst(), 0);
    await roep(`/api/beheer/monteurs/${monteur.id}`, { als: 'piet', method: 'PUT', body: { vaardigheden: 'e-bike' } });
    assert.equal(await automaat.meldWachtlijst(), 1);
    assert.equal(await automaat.meldWachtlijst(), 0, 'één seintje, niet elk uur opnieuw');
    assert.equal((await berichten('plek')).length, 1);
  });

  await t.test('klant kiest Engels, laat een opmerking achter en alles staat in de geschiedenis', async () => {
    assert.equal((await roep(`/api/plan/${tokW}/taal`, { body: { taal: 'en' } })).status, 200);
    const plan = (await roep(`/api/plan/${tokW}`)).data;
    assert.equal(plan.taal, 'en');
    assert.match(plan.dagen[0].tekst, /^Tuesday 17 November$/);
    assert.equal((await roep(`/api/plan/${tokW}/kies`, { body: { datum: '2026-11-17', tijdvak: 'ochtend' } })).status, 200);
    assert.equal((await roep(`/api/plan/${tokW}`)).data.afspraak.datum_tekst, 'Tuesday 17 November');
    const mail = (await berichten('bevestiging'))[0];
    assert.equal(mail.onderwerp, 'Appointment confirmed: Tuesday 17 November');
    assert.match(mail.tekst, /^Hi Wachter,/);
    assert.equal((await roep(`/api/plan/${tokW}/opmerking`, { body: { tekst: '  Bel aan bij nummer 3  ' } })).status, 200);
    assert.equal((await roep(`/api/plan/${tokW}`)).data.klant_opmerking, 'Bel aan bij nummer 3');
    assert.equal((await roep(`/api/plan/${tokW}`)).data.op_wachtlijst, false, 'na het kiezen is de wachtlijst leeg');

    const wo = (await roep('/api/beheer/werkorders?zoek=W-1', { als: 'piet' })).data[0];
    const details = (await roep(`/api/beheer/werkorders/${wo.id}/details`, { als: 'piet' })).data;
    assert.equal(details.klant_opmerking, 'Bel aan bij nummer 3');
    assert.equal(details.monteur_naam, 'Mo Monteur');
    const regels = details.geschiedenis.map(g => `${g.door}: ${g.tekst}`).reverse();
    assert.deepEqual(regels, [
      'portaal: Werkorder aangemaakt', 'klant: Klant wil een seintje als er plek komt', 'systeem: Seintje gestuurd: er is plek vrijgekomen',
      'klant: Klant koos 2026-11-17, ochtend', 'klant: Klant liet een opmerking voor de monteur achter',
    ]);
    assert.ok(details.berichten.some(b => b.soort === 'bevestiging'));
  });

  await t.test('spoed invoegen op een vastgezette rit', async () => {
    const s = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder('S-1', 'Spoedklant', 52.312, 4.944) });
    tokS = token(s);
    const spoed = (await roep('/api/beheer/werkorders?zoek=S-1', { als: 'piet' })).data[0];
    assert.equal((await roep(`/api/beheer/werkorders/${spoed.id}/invoegen`, { als: 'piet', body: { rit_id: rit17.id } })).status, 409, 'op een open rit zet je hem gewoon op de rit');
    await roep(`/api/beheer/ritten/${rit17.id}/optimaliseer`, { als: 'piet', method: 'POST' });
    assert.equal((await roep(`/api/beheer/ritten/${rit17.id}/vastzetten`, { als: 'piet', method: 'POST' })).status, 200);
    const uit = await roep(`/api/beheer/werkorders/${spoed.id}/invoegen`, { als: 'piet', body: { rit_id: rit17.id } });
    assert.equal(uit.status, 200);
    assert.match(uit.data.gepland, /^\d\d:\d\d$/);
    const dag = (await roep('/api/beheer/dag/2026-11-17', { als: 'piet' })).data;
    const stops = dag.ritten[0].stops;
    assert.deepEqual(stops.map(x => x.volgorde), [1, 2]);
    const ingevoegd = stops.find(x => x.extern_ref === 'S-1');
    assert.equal(ingevoegd.status, 'ingepland');
    assert.equal(ingevoegd.spoed, true);
    assert.equal(ingevoegd.tijdvak, 'spoed');
    assert.ok(ingevoegd.klant_venster, 'de spoedklant krijgt ook een tijdvak van een uur');
    assert.equal((await roep(`/api/volg/${tokS}`)).data.status, 'ingepland');
    assert.ok((await berichten('tijdvak')).some(b => b.extern_ref === 'S-1'));
    const details = (await roep(`/api/beheer/werkorders/${spoed.id}/details`, { als: 'piet' })).data;
    assert.ok(details.geschiedenis.some(g => g.door === 'Planner Piet' && g.tekst.startsWith('Met spoed ingevoegd')));
    // de geschiedenis van de andere klant noemt wie de rit vastzette
    const w = (await roep('/api/beheer/werkorders?zoek=W-1', { als: 'piet' })).data[0];
    assert.ok((await roep(`/api/beheer/werkorders/${w.id}/details`, { als: 'piet' })).data.geschiedenis.some(g => g.door === 'Planner Piet' && g.tekst.startsWith('Rit vastgezet')));
  });

  await t.test('niet gelukt en opnieuw plannen: het oude bezoek blijft, de klantlink blijft werken', async () => {
    tijd.zetKlok('2026-11-17T08:40');
    await logIn('monteur', { monteur_id: monteur.id, pincode: '2468' }, '/api/monteur/login');
    await roep('/api/monteur/rit/start', { als: 'monteur', method: 'POST' });
    const v = (await roep('/api/monteur/vandaag', { als: 'monteur' })).data;
    const stop = v.stops.find(x => x.klant_naam === 'Wachter');
    assert.equal(stop.klant_opmerking, 'Bel aan bij nummer 3', 'de monteur ziet de opmerking van de klant');
    await roep(`/api/monteur/stop/${stop.id}/niet_gelukt`, { als: 'monteur', body: { reden: 'Klant niet thuis' } });

    const nieuw = await roep(`/api/beheer/werkorders/${stop.id}/opnieuw`, { als: 'piet', method: 'POST' });
    assert.equal(nieuw.status, 201);
    assert.equal(nieuw.data.plan_url.split('/').pop(), tokW, 'dezelfde link als de klant al had');
    assert.equal((await roep(`/api/plan/${tokW}`)).data.status, 'planbaar');
    assert.equal((await roep('/api/v1/werkorders/W-1', { sleutel: 'test-sleutel' })).data.status, 'planbaar', 'het portaal ziet onder dezelfde referentie de nieuwe poging');
    const oud = (await roep(`/api/beheer/werkorders/${stop.id}/details`, { als: 'piet' })).data;
    assert.equal(oud.extern_ref, 'W-1~1');
    assert.equal(oud.status, 'niet_gelukt');
    assert.ok(oud.geschiedenis.some(g => g.door === 'Mo Monteur' && g.tekst.startsWith('Bezoek niet gelukt: Klant niet thuis')));
    assert.equal((await roep(`/api/beheer/werkorders/${nieuw.data.id}/opnieuw`, { als: 'piet', method: 'POST' })).status, 409);
    const rap = (await roep('/api/beheer/rapport?van=2026-11-17&tot=2026-11-17', { als: 'piet' })).data;
    assert.equal(rap.totaal.niet_gelukt, 1, 'het mislukte bezoek telt nog mee in de rapportage');
    const inrichting = (await roep('/api/beheer/inrichting', { als: 'piet' })).data;
    assert.equal(inrichting.monteurs, 1);
    assert.equal(inrichting.gebruikers, 2);
  });
});
