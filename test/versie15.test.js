// Versie 0.15: de monteur-pagina als app (week vooruit, dagoverzicht, berichten met kantoor, eerder bij deze klant,
// handtekening bij de akkoordverklaring), en voor kantoor en klant: tellers, zoeken overal, uitnodiging voor een review
// en opvolging van een lage beoordeling. Draait tegen een echte PostgreSQL-database.
// Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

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
delete process.env.OSRM_URL;
process.env.PORTAAL_BRON = 'uit'; // Nieuw binnen (0.16) staat hier uit; zie test/nieuwbinnen.test.js (zonder instelling is het sinds v2 'eigen')

let server, basis, db, tijd, planning;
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
const post = (pad, body) => roep(pad, { als: 'baas', method: 'POST', body: body || {} });
const zet = (pad, body) => roep(pad, { als: 'baas', method: 'PUT', body });

/** Het portaal levert een werkorder aan; terug komen de referentie, het token van de klant en het id. */
async function klant(ref, naam, { email, telefoon, postcode = '1102AB', huisnummer = '1', plaats = 'Amsterdam', lat = 52.318, lon = 4.954 } = {}) {
  const res = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: { referentie: ref, klant: { naam, email, telefoon },
    adres: { straat: 'Teststraat', huisnummer, postcode, plaats, lat, lon }, werksoort: 'reparatie', omschrijving: `Klus ${ref}` } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return { ref, token: res.data.plan_url.split('/').pop(), id: (await roep(`/api/beheer/werkorders?zoek=${ref}`, { als: 'baas' })).data.find(w => w.extern_ref === ref).id };
}
/** Meldingen aan kantoor en aan het portaal gaan op de achtergrond: even wachten tot ze er staan. */
async function wachtOp(haal, uitleg) {
  for (let i = 0; i < 60; i++) {
    const uit = await haal();
    if (uit) return uit;
    await new Promise(klaar => setTimeout(klaar, 50));
  }
  assert.fail(`Niet op tijd gebeurd: ${uitleg}`);
}
const berichten = async soort => (await roep('/api/beheer/berichten', { als: 'baas' })).data.filter(b => b.soort === soort);
const klok = (datum, min) => tijd.zetKlok(`${datum}T${tijd.minTekst(min)}`);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  planning = await import('../src/planning.js');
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

test('tijd: tijdstip van de nepklok en korte tijdsaanduiding', async () => {
  const t = await import('../src/tijd.js');
  assert.equal(t.vanLokaal('2026-11-17', 600).toISOString(), '2026-11-17T09:00:00.000Z', 'wintertijd: een uur verschil');
  assert.equal(t.vanLokaal('2026-07-01', 600).toISOString(), '2026-07-01T08:00:00.000Z', 'zomertijd: twee uur verschil');
  assert.deepEqual(t.lokaal(new Date('2026-07-01T22:30:00Z')), { datum: '2026-07-02', min: 30 });
  t.zetKlok('2026-11-25T18:00');
  assert.equal(t.nuMoment().toISOString(), '2026-11-25T17:00:00.000Z');
  assert.equal(t.momentTekst(t.vanLokaal('2026-11-25', 14 * 60 + 5)), 'vandaag 14:05');
  assert.equal(t.momentTekst(t.vanLokaal('2026-11-24', 9 * 60 + 10)), 'gisteren 09:10');
  assert.equal(t.momentTekst(t.vanLokaal('2026-11-18', 16 * 60 + 20)), 'wo 18 nov 16:20');
  t.zetKlok('2026-11-16T10:00');
});

test('versie 0.15', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let anne, bas, oud, rit17, rit17Bas, rit18, k1, k2, k3, k4, b1, piet;

  await t.test('inrichting: kantoor, monteurs, ritten en werkorders', async () => {
    assert.equal((await logIn('baas', { wachtwoord: 'test-wachtwoord' })).status, 200);
    piet = (await post('/api/beheer/gebruikers', { naam: 'Planner Piet', email: 'piet@example.com', wachtwoord: 'een-lang-wachtwoord', rol: 'planner' })).data;
    assert.equal((await logIn('piet', { email: 'piet@example.com', wachtwoord: 'een-lang-wachtwoord' })).status, 200);
    assert.equal((await zet('/api/beheer/instellingen', { instellingen: { kantoor_email: 'kantoor@example.com' } })).status, 200);
    anne = (await post('/api/beheer/monteurs', { naam: 'Anne', pincode: '1357', actief: true })).data;
    bas = (await post('/api/beheer/monteurs', { naam: 'Bas', pincode: '2468', actief: true })).data;
    oud = (await post('/api/beheer/monteurs', { naam: 'Oud Monteur', pincode: '0000', actief: false })).data;
    const regio = (await post('/api/beheer/regios', { naam: 'Zuidoost', postcodes: '1100-1109' })).data;
    // Anne rijdt dinsdag 17, woensdag 18 en vrijdag 20 november; donderdag is ze afwezig. Bas rijdt alleen dinsdag.
    assert.equal((await post('/api/beheer/ritten', { van: '2026-11-17', tot: '2026-11-20', weekdagen: [2, 3, 5], monteur_id: anne.id, regio_id: regio.id })).data.gemaakt, 3);
    assert.equal((await post('/api/beheer/ritten', { van: '2026-11-17', tot: '2026-11-17', monteur_id: bas.id })).data.gemaakt, 1);
    assert.equal((await post('/api/beheer/afwezigheid', { monteur_id: anne.id, van: '2026-11-19', tot: '2026-11-19', reden: 'tandarts' })).status, 201);
    const ritten = (await roep('/api/beheer/ritten?van=2026-11-17', { als: 'baas' })).data;
    rit17 = ritten.find(r => r.datum === '2026-11-17' && r.monteur_id === anne.id);
    rit17Bas = ritten.find(r => r.datum === '2026-11-17' && r.monteur_id === bas.id);
    rit18 = ritten.find(r => r.datum === '2026-11-18');
    const rit20 = ritten.find(r => r.datum === '2026-11-20');

    k1 = await klant('K-1', 'Karin de Vries', { email: 'Karin@Example.com' });
    k2 = await klant('K-2', 'Lars Jansen', { email: 'lars@example.com', telefoon: '06 1234 5678', postcode: '1111CD', huisnummer: '7', plaats: 'Diemen', lat: 52.339, lon: 4.962 });
    b1 = await klant('B-1', 'Bram Bakker', { email: 'bram@example.com', lat: 52.312, lon: 4.944 });
    // Woensdag: Karin opnieuw (zelfde e-mailadres), en iemand zonder e-mailadres op het adres van Lars.
    k3 = await klant('K-3', 'Karin de Vries', { email: 'karin@example.com' });
    k4 = await klant('K-4', 'Nieuwe Bewoner', { postcode: '1111 cd', huisnummer: '7', plaats: 'Diemen', lat: 52.339, lon: 4.962 });
    for (const [k, rit, tijdvak] of [[k1, rit17, 'ochtend'], [k2, rit17, 'middag'], [b1, rit17Bas, 'ochtend'], [k3, rit18, 'ochtend'], [k4, rit18, 'middag']]) {
      assert.equal((await post(`/api/beheer/werkorders/${k.id}/toewijzen`, { rit_id: rit.id, tijdvak })).status, 200);
    }
    // Vrijdag: negen stops in vijf plaatsen (waarvan één twee keer, anders geschreven).
    const plaatsen = ['Amsterdam', 'amsterdam', 'Diemen', 'Weesp', 'Duivendrecht'];
    for (let i = 0; i < 9; i++) {
      const v = await klant(`VUL-${i}`, `Vuller ${i}`, { email: `vul${i}@example.com`, plaats: plaatsen[i % 5], lat: 52.31 + i * 0.002 });
      assert.equal((await post(`/api/beheer/werkorders/${v.id}/toewijzen`, { rit_id: rit20.id, tijdvak: 'ochtend' })).status, 200);
    }
    cookies.anne = (await roep('/api/monteur/login', { body: { monteur_id: anne.id, pincode: '1357' } })).cookie;
    cookies.bas = (await roep('/api/monteur/login', { body: { monteur_id: bas.id, pincode: '2468' } })).cookie;
  });

  await t.test('monteur kijkt een week vooruit', async () => {
    assert.equal((await roep('/api/monteur/vooruit')).status, 401);
    const { dagen } = (await roep('/api/monteur/vooruit', { als: 'anne' })).data;
    assert.deepEqual(dagen.map(d => d.datum), ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23']);
    assert.deepEqual(dagen[0], { datum: '2026-11-17', datum_tekst: 'dinsdag 17 november', afwezig: false,
      rit: { id: rit17.id, status: 'open', start: '08:30', eind: '18:30', regio: 'Zuidoost', stops: 2, eerste: null, definitief: false, plaatsen: ['Amsterdam', 'Diemen'] } });
    assert.deepEqual([dagen[2].afwezig, dagen[2].rit], [true, null], 'donderdag afwezig');
    assert.deepEqual([dagen[3].rit.stops, dagen[3].rit.plaatsen], [9, ['Amsterdam', 'Diemen', 'Weesp']], 'hooguit drie verschillende plaatsen');
    assert.deepEqual([dagen[4].afwezig, dagen[4].rit], [false, null]);
    // Bas ziet alleen zijn eigen rit, zonder regio.
    const vanBas = (await roep('/api/monteur/vooruit', { als: 'bas' })).data.dagen;
    assert.deepEqual([vanBas[0].rit.id, vanBas[0].rit.regio, vanBas[0].rit.stops, vanBas[0].rit.plaatsen], [rit17Bas.id, null, 1, ['Amsterdam']]);
    assert.ok(vanBas.slice(1).every(d => d.rit === null && d.afwezig === false));

    // Na optimaliseren en vastzetten is de rit definitief en is het eerste tijdstip bekend.
    for (const r of [rit17, rit17Bas]) {
      await post(`/api/beheer/ritten/${r.id}/optimaliseer`);
      assert.equal((await post(`/api/beheer/ritten/${r.id}/vastzetten`)).status, 200);
    }
    const na = (await roep('/api/monteur/vooruit', { als: 'anne' })).data.dagen[0].rit;
    assert.deepEqual([na.status, na.definitief], ['vastgezet', true]);
    assert.match(na.eerste, /^(09|10):\d\d$/);
  });

  await t.test('berichten tussen monteur en kantoor, twee kanten op', async () => {
    // De monteur schrijft: tekst verplicht, hooguit 2000 tekens, en alleen een werkorder van een eigen rit telt.
    assert.equal((await roep('/api/monteur/berichten', { body: { tekst: 'Hallo' } })).status, 401);
    assert.equal((await roep('/api/monteur/berichten', { als: 'anne', body: { tekst: '   ' } })).status, 400);
    const teLang = await roep('/api/monteur/berichten', { als: 'anne', body: { tekst: 'x'.repeat(2001) } });
    assert.equal(teLang.status, 400);
    assert.match(teLang.data.fout, /te lang/);
    const eerste = await roep('/api/monteur/berichten', { als: 'anne', body: { tekst: 'Kan ik morgen een half uur later beginnen?', werkorder_id: k1.id } });
    assert.equal(eerste.status, 201);
    assert.deepEqual(Object.keys(eerste.data), ['ok', 'id']);
    assert.equal((await roep('/api/monteur/berichten', { als: 'anne', body: { tekst: 'En dit gaat over een stop van Bas', werkorder_id: b1.id } })).status, 201);
    const mail = await wachtOp(async () => (await berichten('kantoor')).find(b => b.onderwerp === 'Bericht van Anne' && b.tekst.includes('half uur later')), 'e-mail aan kantoor over het bericht');
    assert.match(mail.tekst, /Over Karin de Vries \(K-1\)/);

    let mijn = (await roep('/api/monteur/berichten', { als: 'anne' })).data;
    assert.equal(mijn.ongelezen, 0);
    assert.deepEqual(mijn.berichten.map(b => [b.van, b.afzender, b.tijd_tekst, b.werkorder, b.gelezen]), [
      ['monteur', 'Anne', 'vandaag 10:00', { id: k1.id, klant_naam: 'Karin de Vries' }, false],
      ['monteur', 'Anne', 'vandaag 10:00', null, false],
    ]);
    assert.equal(mijn.berichten[0].tijd, '2026-11-16T09:00:00.000Z');
    assert.equal(mijn.berichten[0].id, eerste.data.id);
    assert.deepEqual((await roep('/api/monteur/berichten', { als: 'bas' })).data, { berichten: [], ongelezen: 0 }, 'Bas ziet het gesprek van Anne niet');

    // Kantoor: de gesprekken, met wie iets nieuws schreef bovenaan. Ook een planner mag erbij.
    assert.equal((await roep('/api/beheer/monteurberichten')).status, 401);
    assert.equal((await roep('/api/beheer/tellers', { als: 'baas' })).data.berichten, 2);
    let lijst = (await roep('/api/beheer/monteurberichten', { als: 'piet' })).data.gesprekken;
    assert.deepEqual(lijst, [
      { monteur_id: anne.id, naam: 'Anne', actief: true, laatste: { van: 'monteur', tekst: 'En dit gaat over een stop van Bas', tijd_tekst: 'vandaag 10:00' }, ongelezen: 2 },
      { monteur_id: bas.id, naam: 'Bas', actief: true, laatste: null, ongelezen: 0 },
    ]);
    // Het gesprek openen zet de berichten van de monteur op gelezen; in dat antwoord zie je nog wat nieuw was.
    const open = (await roep(`/api/beheer/monteurberichten/${anne.id}`, { als: 'piet' })).data;
    assert.deepEqual(open.monteur, { id: anne.id, naam: 'Anne' });
    assert.deepEqual(open.berichten.map(b => b.gelezen), [false, false]);
    assert.deepEqual(Object.keys(open.berichten[0]), ['id', 'van', 'afzender', 'tekst', 'tijd', 'tijd_tekst', 'werkorder', 'gelezen']);
    assert.deepEqual((await roep(`/api/beheer/monteurberichten/${anne.id}`, { als: 'piet' })).data.berichten.map(b => b.gelezen), [true, true]);
    assert.equal((await roep('/api/beheer/tellers', { als: 'baas' })).data.berichten, 0);
    assert.equal((await roep('/api/monteur/berichten', { als: 'anne' })).data.berichten[0].gelezen, true, 'de monteur ziet dat kantoor het heeft gelezen');

    // Kantoor antwoordt; de afzender is wie er is ingelogd.
    assert.equal((await roep(`/api/beheer/monteurberichten/${anne.id}`, { body: { tekst: 'Hoi' } })).status, 401);
    assert.equal((await roep('/api/beheer/monteurberichten/99999', { als: 'piet', body: { tekst: 'Is daar iemand?' } })).status, 404, 'onbekende monteur');
    assert.equal((await roep('/api/beheer/monteurberichten/geen-nummer', { als: 'piet' })).status, 404);
    assert.equal((await roep(`/api/beheer/monteurberichten/${anne.id}`, { als: 'piet', body: { tekst: '' } })).status, 400);
    assert.equal((await roep(`/api/beheer/monteurberichten/${oud.id}`, { als: 'piet', body: { tekst: 'Ben je er nog?' } })).status, 409, 'een niet-actieve monteur kan niets lezen');
    const antwoord = await roep(`/api/beheer/monteurberichten/${anne.id}`, { als: 'piet', body: { tekst: 'Prima, 9 uur is goed.', werkorder_id: 99999 } });
    assert.equal(antwoord.status, 201);
    assert.equal((await roep(`/api/beheer/monteurberichten/${anne.id}`, { als: 'baas', body: { tekst: 'Denk je aan de sleutel?', werkorder_id: k2.id } })).status, 201);

    // De monteur ziet twee nieuwe berichten, ook op het beginscherm, en zet ze op gelezen.
    const vandaag = (await roep('/api/monteur/vandaag', { als: 'anne' })).data;
    assert.deepEqual([vandaag.rit, vandaag.ongelezen_berichten], [null, 2]);
    assert.equal((await roep('/api/monteur/vandaag', { als: 'bas' })).data.ongelezen_berichten, 0);
    mijn = (await roep('/api/monteur/berichten', { als: 'anne' })).data;
    assert.equal(mijn.ongelezen, 2);
    assert.deepEqual(mijn.berichten.slice(2).map(b => [b.van, b.afzender, b.tekst, b.werkorder, b.gelezen]), [
      ['kantoor', 'Planner Piet', 'Prima, 9 uur is goed.', null, false],
      ['kantoor', 'Beheer', 'Denk je aan de sleutel?', { id: k2.id, klant_naam: 'Lars Jansen' }, false],
    ]);
    assert.equal((await roep('/api/monteur/berichten/gelezen', { method: 'POST' })).status, 401);
    assert.deepEqual((await roep('/api/monteur/berichten/gelezen', { als: 'anne', method: 'POST' })).data, { ok: true });
    assert.equal((await roep('/api/monteur/berichten', { als: 'anne' })).data.ongelezen, 0);
    assert.equal((await roep('/api/monteur/vandaag', { als: 'anne' })).data.ongelezen_berichten, 0);
    assert.equal((await roep('/api/beheer/tellers', { als: 'baas' })).data.berichten, 0, 'gelezen door de monteur verandert niets aan wat kantoor nog moet lezen');

    // De bestaande melding blijft werken en staat nu ook in het gesprek.
    assert.equal((await roep('/api/monteur/melding', { als: 'bas', body: { tekst: 'De app loopt vast bij foto maken', werkorder_id: b1.id } })).status, 201);
    assert.ok((await roep('/api/beheer/meldingen', { als: 'baas' })).data.some(m => m.van === 'Bas' && m.tekst === 'De app loopt vast bij foto maken'));
    const vanBas = (await roep('/api/monteur/berichten', { als: 'bas' })).data.berichten;
    assert.deepEqual(vanBas.map(b => [b.van, b.tekst, b.werkorder?.klant_naam]), [['monteur', 'De app loopt vast bij foto maken', 'Bram Bakker']]);
    lijst = (await roep('/api/beheer/monteurberichten', { als: 'baas' })).data.gesprekken;
    assert.deepEqual(lijst.map(g => [g.naam, g.ongelezen, g.laatste?.van]), [['Bas', 1, 'monteur'], ['Anne', 0, 'kantoor']], 'ongelezen eerst, dan het nieuwste bericht');
  });

  await t.test('tellers voor het menu', async () => {
    assert.equal((await roep('/api/beheer/tellers')).status, 401);
    const tellers = (await roep('/api/beheer/tellers', { als: 'piet' })).data;
    const punten = (await roep('/api/beheer/aandacht', { als: 'piet' })).data;
    // nieuw (sinds 0.16): tickets uit het portaal die op beoordeling wachten; 0 zolang PORTAAL_BRON uit staat, zoals hier.
    assert.deepEqual(tellers, { meldingen: 1, berichten: 1, aandacht: punten.length, nieuw: 0 });
    assert.ok(punten.some(p => p.soort === 'melding'));
  });

  await t.test('review-uitnodiging instellen: leeg of een https-adres, en 1 tot 5 sterren', async () => {
    const inst = (await roep('/api/beheer/instellingen', { als: 'baas' })).data.instellingen;
    assert.deepEqual([inst.review_url, inst.review_min_sterren], ['', 4]);
    const fout = await zet('/api/beheer/instellingen', { instellingen: { review_url: 'http://g.page/r/imjf/review' } });
    assert.equal(fout.status, 400);
    assert.match(fout.data.fout, /https/);
    assert.equal((await zet('/api/beheer/instellingen', { instellingen: { review_url: 'javascript:alert(1)' } })).status, 400);
    for (const sterren of [0, 6, 2.5, 'veel']) assert.equal((await zet('/api/beheer/instellingen', { instellingen: { review_min_sterren: sterren } })).status, 400, `review_min_sterren ${sterren}`);
    assert.equal((await roep('/api/beheer/instellingen', { als: 'piet', method: 'PUT', body: { instellingen: { review_url: 'https://g.page/r/imjf/review' } } })).status, 403, 'een planner mag geen instellingen wijzigen');
  });

  await t.test('monteur rondt af met handtekening; de handtekening staat alleen bij de details', async () => {
    klok('2026-11-17', 8 * 60 + 30);
    process.env.PORTAL_WEBHOOK_URL = `${basis}/api/testontvanger`;
    assert.equal((await roep('/api/monteur/rit/start', { als: 'anne', method: 'POST' })).status, 200);
    const stops = (await roep('/api/monteur/vandaag', { als: 'anne' })).data.stops;
    assert.deepEqual(stops.map(s => s.id), [k1.id, k2.id]);
    const [s1, s2] = stops;
    await roep(`/api/monteur/stop/${k1.id}/onderweg`, { als: 'anne', body: {} });
    klok('2026-11-17', s1.gepland_aankomst_min);
    await roep(`/api/monteur/stop/${k1.id}/aangekomen`, { als: 'anne', body: {} });
    const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]).toString('base64')}`;
    assert.equal((await roep(`/api/monteur/stop/${k1.id}/foto`, { als: 'anne', body: { data: jpeg } })).status, 201);

    klok('2026-11-17', s1.gepland_aankomst_min + 40);
    const akkoord = { uitgevoerd: true, werkt: true, naam: 'K. de Vries', verklaard: true };
    const teGroot = await roep(`/api/monteur/stop/${k1.id}/klaar`, { als: 'anne', body: { akkoord: { ...akkoord, handtekening: `data:image/png;base64,${'A'.repeat(80_000)}` } } });
    assert.equal(teGroot.status, 400);
    assert.match(teGroot.data.fout, /handtekening is te groot/);
    for (const geen of [jpeg, 'data:image/png;base64,<svg onload=alert(1)>', 'https://example.com/handtekening.png', 12345]) {
      const res = await roep(`/api/monteur/stop/${k1.id}/klaar`, { als: 'anne', body: { akkoord: { ...akkoord, handtekening: geen } } });
      assert.equal(res.status, 400, `geweigerd: ${String(geen).slice(0, 30)}`);
      assert.match(res.data.fout, /handtekening is niet geldig/);
    }
    assert.equal((await roep('/api/monteur/vandaag', { als: 'anne' })).data.stops[0].status, 'aangekomen', 'na een geweigerde handtekening is er niets afgemeld');
    assert.equal((await roep(`/api/monteur/stop/${k1.id}/klaar`, { als: 'anne', body: { notitie: 'Band geplakt', akkoord: { ...akkoord, handtekening: PNG } } })).status, 200);

    // Details: de hele verklaring, met handtekening.
    const d = (await roep(`/api/beheer/werkorders/${k1.id}/details`, { als: 'baas' })).data;
    assert.deepEqual([d.akkoord.naam, d.akkoord.verklaard, d.akkoord.handtekening], ['K. de Vries', true, PNG]);
    // Lijsten, het portaal en de statusmelding: hoogstens dát er getekend is.
    const lijst = (await roep('/api/beheer/werkorders', { als: 'baas' })).data, dag = (await roep('/api/beheer/dag/2026-11-17', { als: 'baas' })).data;
    assert.equal(lijst.find(w => w.id === k1.id).akkoord.handtekening, true);
    assert.equal(lijst.find(w => w.id === k1.id).akkoord.naam, 'K. de Vries');
    assert.equal(lijst.find(w => w.id === k2.id).akkoord, null);
    assert.equal(dag.ritten.find(r => r.id === rit17.id).stops.find(s => s.id === k1.id).akkoord.handtekening, true);
    const viaPortaal = await roep('/api/v1/werkorders/K-1', { sleutel: 'test-sleutel' });
    assert.equal(viaPortaal.data.status, 'afgerond');
    const melding = await wachtOp(async () => (await berichten('webhook')).find(b => b.extern_ref === 'K-1' && b.onderwerp.includes('afgerond')), 'statusmelding naar het portaal');
    assert.equal(melding.status, 'verzonden');
    assert.equal(JSON.parse(melding.tekst).referentie, 'K-1');
    for (const [waar, inhoud] of [['werkorderlijst', lijst], ['planbord', dag], ['portaal', viaPortaal.data], ['statusmelding', melding.tekst]]) {
      assert.ok(!JSON.stringify(inhoud).includes('data:image'), `geen handtekening in ${waar}`);
    }
    delete process.env.PORTAL_WEBHOOK_URL;

    // Bas: een handtekening van precies de grootste toegestane lengte mag.
    klok('2026-11-17', 9 * 60 + 30);
    await roep('/api/monteur/rit/start', { als: 'bas', method: 'POST' });
    await roep(`/api/monteur/stop/${b1.id}/aangekomen`, { als: 'bas', body: {} });
    const opDeGrens = `data:image/png;base64,${'A'.repeat(80_000 - 22)}`;
    assert.equal(opDeGrens.length, 80_000);
    assert.equal((await roep(`/api/monteur/stop/${b1.id}/klaar`, { als: 'bas', body: { akkoord: { ...akkoord, naam: 'B. Bakker', handtekening: opDeGrens } } })).status, 200);
    assert.equal((await roep(`/api/beheer/werkorders/${b1.id}/details`, { als: 'baas' })).data.akkoord.handtekening.length, 80_000);

    // De tweede stop van Anne: ruim te laat aangekomen en niet gelukt.
    klok('2026-11-17', s2.gepland_aankomst_min + 120);
    await roep(`/api/monteur/stop/${k2.id}/aangekomen`, { als: 'anne', body: {} });
    // Tussenstand: één stop klaar en op tijd, één nog bezig.
    const tussen = (await roep('/api/monteur/dagoverzicht', { als: 'anne' })).data;
    assert.deepEqual([tussen.stops, tussen.afgerond, tussen.niet_gelukt, tussen.open, tussen.op_tijd, tussen.werk_min, tussen.fotos], [2, 1, 0, 1, 1, 40, 1]);
    klok('2026-11-17', s2.gepland_aankomst_min + 125);
    assert.equal((await roep(`/api/monteur/stop/${k2.id}/niet_gelukt`, { als: 'anne', body: { reden: 'Klant niet thuis' } })).status, 200);
  });

  await t.test('beoordeling: uitnodiging voor een review vanaf genoeg sterren, kantoor hoort een lage beoordeling', async () => {
    // Zonder ingesteld adres: nooit een uitnodiging.
    assert.deepEqual((await roep(`/api/volg/${k1.token}/beoordeling`, { body: { score: 5 } })).data, { ok: true, review_url: null });
    assert.equal((await roep(`/api/volg/${k1.token}`)).data.review_url, null);
    assert.equal((await zet('/api/beheer/instellingen', { instellingen: { review_url: ' https://g.page/r/imjf/review ', review_min_sterren: 4 } })).status, 200);
    assert.equal((await roep('/api/beheer/instellingen', { als: 'baas' })).data.instellingen.review_url, 'https://g.page/r/imjf/review');
    assert.equal((await roep(`/api/volg/${k1.token}`)).data.review_url, 'https://g.page/r/imjf/review', 'op basis van de al gegeven beoordeling');
    // Onder de grens geen uitnodiging; op de grens wel.
    assert.deepEqual((await roep(`/api/volg/${k1.token}/beoordeling`, { body: { score: 3, tekst: 'Ging wel' } })).data, { ok: true, review_url: null });
    assert.equal((await roep(`/api/volg/${k1.token}`)).data.review_url, null);
    assert.deepEqual((await roep(`/api/volg/${k1.token}/beoordeling`, { body: { score: 4 } })).data, { ok: true, review_url: 'https://g.page/r/imjf/review' });
    assert.equal((await zet('/api/beheer/instellingen', { instellingen: { review_min_sterren: 5 } })).status, 200);
    assert.equal((await roep(`/api/volg/${k1.token}`)).data.review_url, null, 'vier sterren is niet meer genoeg');
    assert.equal((await roep(`/api/volg/${k1.token}/beoordeling`, { body: { score: 5, tekst: 'Top geholpen' } })).data.review_url, 'https://g.page/r/imjf/review');
    assert.equal((await roep(`/api/volg/${k1.token}`)).data.review_url, 'https://g.page/r/imjf/review');
    assert.equal((await berichten('kantoor')).filter(b => b.onderwerp.startsWith('Lage beoordeling')).length, 0, 'drie sterren of meer: geen melding aan kantoor');
    // Weigeringen blijven zoals ze waren.
    assert.equal((await roep(`/api/volg/${k1.token}/beoordeling`, { body: { score: 0 } })).status, 400);
    assert.equal((await roep(`/api/volg/${k3.token}/beoordeling`, { body: { score: 5 } })).status, 409, 'nog niet afgerond');
    assert.equal((await roep(`/api/volg/${k3.token}`)).data.review_url, null);

    // Eén ster voor Bas: kantoor krijgt bericht met de tekst van de klant.
    assert.deepEqual((await roep(`/api/volg/${b1.token}/beoordeling`, { body: { score: 1, tekst: 'Rem doet het nog steeds niet' } })).data, { ok: true, review_url: null });
    const laag = await wachtOp(async () => (await berichten('kantoor')).find(b => b.onderwerp === 'Lage beoordeling: Bram Bakker'), 'melding aan kantoor over de lage beoordeling');
    assert.match(laag.tekst, /Bram Bakker \(B-1\) gaf 1 ster na het bezoek van Bas op dinsdag 17 november\./);
    assert.match(laag.tekst, /Rem doet het nog steeds niet/);
    assert.equal(laag.aan, 'kantoor@example.com');
  });

  await t.test('dagoverzicht van de monteur', async () => {
    assert.equal((await roep('/api/monteur/dagoverzicht')).status, 401);
    const dag = (await roep('/api/monteur/dagoverzicht', { als: 'anne' })).data;
    assert.deepEqual(dag, {
      datum_tekst: 'dinsdag 17 november', rit: { status: 'onderweg', gestart: '08:30' },
      stops: 2, afgerond: 1, niet_gelukt: 1, open: 0, op_tijd: 1, werk_min: 45, fotos: 1,
      beoordelingen: [{ klant: 'Karin', score: 5, tekst: 'Top geholpen' }],
      laatste_30_dagen: { gemiddelde: 5, aantal: 1 },
    });
    // Bas ziet zijn eigen dag en zijn eigen (lage) beoordeling, niet die van Anne.
    const vanBas = (await roep('/api/monteur/dagoverzicht', { als: 'bas' })).data;
    assert.deepEqual([vanBas.rit, vanBas.stops, vanBas.afgerond, vanBas.op_tijd, vanBas.fotos], [{ status: 'onderweg', gestart: '09:30' }, 1, 1, 1, 0]);
    assert.deepEqual(vanBas.beoordelingen, [{ klant: 'Bram', score: 1, tekst: 'Rem doet het nog steeds niet' }]);
    assert.deepEqual(vanBas.laatste_30_dagen, { gemiddelde: 1, aantal: 1 });
    // Gisteren geschreven berichten heten nu 'gisteren'.
    assert.equal((await roep('/api/monteur/berichten', { als: 'anne' })).data.berichten[0].tijd_tekst, 'gisteren 10:00');
  });

  await t.test('eerder bij deze klant, en een dag zonder afgemelde stops', async () => {
    tijd.zetKlok('2026-11-18T08:30');
    assert.equal((await roep(`/api/monteur/stop/${k3.id}/historie`)).status, 401);
    // Zelfde e-mailadres (hoofdletters maken niet uit): het bezoek van gisteren, niet de werkorder zelf.
    assert.deepEqual((await roep(`/api/monteur/stop/${k3.id}/historie`, { als: 'anne' })).data, { eerder: [
      { datum_tekst: 'dinsdag 17 november', werksoort: 'Reparatie op locatie', omschrijving: 'Klus K-1', status: 'afgerond', monteur: 'Anne', notitie: 'Band geplakt', reden: null },
    ] });
    // Geen e-mailadres: dan op postcode en huisnummer.
    assert.deepEqual((await roep(`/api/monteur/stop/${k4.id}/historie`, { als: 'anne' })).data.eerder.map(e => [e.status, e.reden, e.omschrijving]), [['niet_gelukt', 'Klant niet thuis', 'Klus K-2']]);
    // Alleen voor een stop op de eigen rit van vandaag.
    assert.equal((await roep(`/api/monteur/stop/${k3.id}/historie`, { als: 'bas' })).status, 404, 'vreemde monteur');
    assert.equal((await roep(`/api/monteur/stop/${k1.id}/historie`, { als: 'anne' })).status, 404, 'stop van gisteren');
    assert.equal((await roep('/api/monteur/stop/geen-nummer/historie', { als: 'anne' })).status, 404);

    // De rit van vandaag is nog niet gestart: alles staat open. Bas heeft vandaag geen rit.
    const dag = (await roep('/api/monteur/dagoverzicht', { als: 'anne' })).data;
    assert.deepEqual([dag.datum_tekst, dag.rit, dag.stops, dag.afgerond, dag.open, dag.op_tijd, dag.werk_min], ['woensdag 18 november', { status: 'open', gestart: null }, 2, 0, 2, 0, 0]);
    const vanBas = (await roep('/api/monteur/dagoverzicht', { als: 'bas' })).data;
    assert.deepEqual([vanBas.rit, vanBas.stops, vanBas.open, vanBas.beoordelingen], [null, 0, 0, []]);
    assert.deepEqual(vanBas.laatste_30_dagen, { gemiddelde: 1, aantal: 1 });

    // Anne rondt K-3 af en krijgt vier sterren; Karin past vandaag ook haar beoordeling van gisteren aan.
    await post(`/api/beheer/ritten/${rit18.id}/optimaliseer`);
    assert.equal((await post(`/api/beheer/ritten/${rit18.id}/vastzetten`)).status, 200);
    await roep('/api/monteur/rit/start', { als: 'anne', method: 'POST' });
    klok('2026-11-18', 9 * 60 + 15);
    await roep(`/api/monteur/stop/${k3.id}/aangekomen`, { als: 'anne', body: {} });
    klok('2026-11-18', 9 * 60 + 50);
    assert.equal((await roep(`/api/monteur/stop/${k3.id}/klaar`, { als: 'anne', body: {} })).status, 200);
    assert.equal((await roep(`/api/volg/${k3.token}/beoordeling`, { body: { score: 4 } })).status, 200);
    assert.equal((await roep(`/api/volg/${k1.token}/beoordeling`, { body: { score: 5, tekst: 'Nog steeds top' } })).status, 200);
    const na = (await roep('/api/monteur/dagoverzicht', { als: 'anne' })).data;
    assert.deepEqual([na.afgerond, na.open, na.werk_min], [1, 1, 35]);
    assert.deepEqual(na.beoordelingen, [{ klant: 'Karin', score: 4, tekst: null }, { klant: 'Karin', score: 5, tekst: 'Nog steeds top' }], 'ook wat vandaag binnenkwam over een eerdere rit');
    assert.deepEqual(na.laatste_30_dagen, { gemiddelde: 4.5, aantal: 2 });
    // Het afronden van K-3 verandert niets aan de historie van het andere adres.
    assert.equal((await roep(`/api/monteur/stop/${k4.id}/historie`, { als: 'anne' })).data.eerder.length, 1);
  });

  await t.test('kantoor zoekt overal', async () => {
    assert.equal((await roep('/api/beheer/zoek?q=karin')).status, 401);
    const zoek = async q => (await roep(`/api/beheer/zoek?q=${encodeURIComponent(q)}`, { als: 'piet' })).data;
    const leeg = { werkorders: [], monteurs: [], ritten: [] };
    assert.deepEqual(await zoek('k'), leeg, 'minder dan twee tekens');
    assert.deepEqual(await zoek(''), leeg);
    assert.deepEqual(await zoek('%%'), leeg, 'een procentteken is geen jokerteken');
    assert.deepEqual(await zoek('31-2'), leeg, '31 februari bestaat niet');

    // Werkorders op naam (nieuwste eerst), referentie, straat, postcode, e-mail en telefoon.
    const opNaam = await zoek('KARIN');
    assert.deepEqual(opNaam.werkorders, [
      { id: k3.id, extern_ref: 'K-3', klant_naam: 'Karin de Vries', adres: 'Teststraat 1, 1102AB Amsterdam', status: 'afgerond', datum: '2026-11-18' },
      { id: k1.id, extern_ref: 'K-1', klant_naam: 'Karin de Vries', adres: 'Teststraat 1, 1102AB Amsterdam', status: 'afgerond', datum: '2026-11-17' },
    ]);
    const refs = async q => (await zoek(q)).werkorders.map(w => w.extern_ref);
    assert.deepEqual(await refs('k-2'), ['K-2']);
    assert.deepEqual(await refs('teststraat 7'), ['K-4', 'K-2']);
    assert.deepEqual(await refs('1111 cd'), ['K-4', 'K-2']);
    assert.deepEqual(await refs('lars@example'), ['K-2']);
    assert.deepEqual(await refs('0612345678'), ['K-2']);
    assert.deepEqual(await refs('+31 6 1234 5678'), ['K-2']);
    assert.equal((await zoek('vuller')).werkorders.length, 8, 'hooguit acht per soort');
    assert.equal((await zoek('vuller')).werkorders[0].extern_ref, 'VUL-8');

    // Monteurs op naam; op een naam ook de komende ritten van die monteur.
    const opMonteur = await zoek('ann');
    assert.deepEqual(opMonteur.monteurs, [{ id: anne.id, naam: 'Anne' }]);
    assert.deepEqual(opMonteur.ritten.map(r => [r.datum, r.datum_tekst, r.monteur, r.status]), [['2026-11-18', 'woensdag 18 november', 'Anne', 'onderweg'], ['2026-11-20', 'vrijdag 20 november', 'Anne', 'open']]);
    assert.deepEqual(Object.keys(opMonteur.ritten[0]), ['id', 'datum', 'datum_tekst', 'monteur', 'status']);
    assert.deepEqual((await zoek('monteur')).monteurs, [{ id: oud.id, naam: 'Oud Monteur' }]);
    // Een datum geeft de ritten van die dag, hoe hij ook is geschreven.
    for (const datum of ['2026-11-17', '17-11', '17-11-2026', '17/11']) {
      assert.deepEqual((await zoek(datum)).ritten.map(r => [r.id, r.monteur]), [[rit17.id, 'Anne'], [rit17Bas.id, 'Bas']], datum);
    }
    assert.deepEqual((await zoek('19-11')).ritten, []);
  });

  await t.test('berichten ouder dan veertien dagen staan niet meer in het gesprek; bewaartermijn wist handtekening en berichten', async () => {
    assert.equal((await roep('/api/monteur/berichten', { als: 'anne' })).data.berichten[0].tijd_tekst, 'ma 16 nov 10:00');
    tijd.zetKlok('2026-11-30T09:00');
    assert.equal((await roep('/api/monteur/berichten', { als: 'anne' })).data.berichten.length, 4, 'precies veertien dagen terug telt nog mee');
    tijd.zetKlok('2026-12-01T09:00');
    assert.deepEqual((await roep('/api/monteur/berichten', { als: 'anne' })).data.berichten, []);
    assert.deepEqual((await roep(`/api/beheer/monteurberichten/${anne.id}`, { als: 'baas' })).data.berichten, []);
    // In het overzicht van kantoor blijft het laatste bericht wel zichtbaar.
    assert.equal((await roep('/api/beheer/monteurberichten', { als: 'baas' })).data.gesprekken.find(g => g.naam === 'Anne').laatste.tijd_tekst, 'ma 16 nov 10:00');

    await zet('/api/beheer/instellingen', { instellingen: { bewaar_maanden: 1 } });
    tijd.zetKlok('2027-03-01T10:00');
    assert.ok(await planning.ruimOp() >= 3);
    const d = (await roep(`/api/beheer/werkorders/${k1.id}/details`, { als: 'baas' })).data;
    assert.deepEqual([d.klant_naam, d.akkoord.naam, d.akkoord.handtekening, d.akkoord.verklaard], ['(gewist)', '(gewist)', undefined, true]);
    const [{ n }] = await db.q('SELECT count(*)::int AS n FROM monteurberichten');
    assert.equal(n, 0);
    assert.deepEqual((await roep('/api/beheer/monteurberichten', { als: 'baas' })).data.gesprekken.map(g => [g.naam, g.laatste]), [['Anne', null], ['Bas', null]]);
  });
});
