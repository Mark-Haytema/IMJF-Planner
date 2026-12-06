// Versie 0.16 (proef): Nieuw binnen. Tickets uit het (nagebootste) portaal staan op het startscherm van kantoor;
// kantoor beoordeelt ze en plant ze in dezelfde beweging in. Getest wordt de serverkant: de bron (src/portaalbron.js),
// de routes (src/routes/beheer5.js), de mogelijkheden zonder dat er al een werkorder bestaat, en de toestemming voor WhatsApp.
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
process.env.TESTONTVANGER = '1';
process.env.PORTAAL_BRON = 'nagebootst';
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.WHATSAPP_WEBHOOK_URL;
delete process.env.WATI_API_URL;
delete process.env.WATI_TOKEN;
delete process.env.OSRM_URL;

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
const haal = pad => roep(pad, { als: 'baas' });
const post = (pad, body) => roep(pad, { als: 'baas', method: 'POST', body: body || {} });
const zet = (pad, body) => roep(pad, { als: 'baas', method: 'PUT', body });

/** Zet een ticket in het nagebootste portaal. Het adres heeft coördinaten, zodat de test het internet niet nodig heeft. */
let volgnr = 100;
async function maakTicket(over = {}) {
  const nr = ++volgnr;
  const t = {
    nummer: `T-${nr}`, binnen: tijd.vanLokaal('2026-11-16', 600 - 30).toISOString(), bron: 'klant', partner: null, soort: 'op_locatie',
    klant: { naam: `Proefklant ${nr}`, email: `klant${nr}@example.com`, telefoon: '0600000001', zakelijk: false },
    adres: { straat: 'Teststraat', huisnummer: '1', postcode: '1102AB', plaats: 'Amsterdam', lat: 52.318, lon: 4.954 },
    fietsen: [{ merk: 'Gazelle', model: 'Orange', type: 'E-bike', klacht: 'Achterrem piept' }], fotos: ['/proef/rem.svg'],
    instructies: null, duur_min: 45, prijsindicatie_cent: 8900, abonnement: null, fast_lane: false, whatsapp_toestemming: true, taal: 'nl', ...over,
  };
  const [rij] = await db.q('INSERT INTO proeftickets (gegevens) VALUES ($1) RETURNING id', [JSON.stringify(t)]);
  return { ...t, id: rij.id };
}
const stand = async id => (await db.q('SELECT * FROM proeftickets WHERE id=$1', [id]))[0];
const werkorder = async ref => (await db.q('SELECT * FROM werkorders WHERE extern_ref=$1', [ref]))[0];
const berichtenVan = async woId => db.q('SELECT soort, aan, onderwerp, status FROM berichten WHERE werkorder_id=$1 ORDER BY id', [woId]);
const inLijst = async id => (await haal('/api/beheer/nieuw')).data.tickets.some(t => t.id === id);

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  await db.db().query('DROP TABLE IF EXISTS dynamiek_rondes, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen, toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE');
  tijd.zetKlok('2026-11-16T10:00'); // maandag; de eerste dag die te boeken is, is dinsdag 17 november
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

test('portaalbron: de bron volgt PORTAAL_BRON, en een ticket komt in de afgesproken vorm', async () => {
  const bron = await import('../src/portaalbron.js');
  const oud = process.env.PORTAAL_BRON;
  for (const [waarde, naam] of [['', 'eigen'], ['uit', 'uit'], ['iets anders', 'uit'], ['Nagebootst', 'nagebootst'], ['portaal', 'portaal'], ['eigen', 'eigen']]) {
    process.env.PORTAAL_BRON = waarde;
    assert.equal(bron.bronNaam(), naam, `PORTAAL_BRON="${waarde}"`);
  }
  delete process.env.PORTAAL_BRON;
  assert.equal(bron.bronNaam(), 'eigen', 'zonder instelling: de eigen aanvragen van v2');
  process.env.PORTAAL_BRON = 'uit';
  assert.deepEqual(await bron.nieuweTickets(), []);
  assert.equal(await bron.aantalNieuw(), 0);
  process.env.PORTAAL_BRON = oud;
  const t = bron.normaliseer({ nummer: 4821, soort: 'onzin', klant: { naam: ' Sanne ' }, adres: { postcode: '1094 HH' }, fietsen: [{ merk: 'Gazelle', klacht: 'rem' }], whatsapp_toestemming: false, taal: 'en' }, 7, 'nieuw');
  assert.deepEqual([t.id, t.nummer, t.soort, t.bron, t.klant.naam, t.klant.zakelijk, t.fast_lane, t.whatsapp_toestemming, t.taal, t.duur_min, t.fietsen[0].model],
    [7, '4821', 'op_locatie', 'klant', 'Sanne', false, false, false, 'en', null, null]);
  assert.equal(bron.AFWACHTING_REDENEN.length, 5);
});

test('Nieuw binnen', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let anne, ritten, t1, tBuiten, tWerkplaats, tKiest, tWacht, tAf, tStil, tOphalen, tZonderAdres;
  const ritOp = datum => ritten.find(r => r.datum === datum);

  await t.test('inrichting: kantoor, een monteur met ritten in één regio, en tickets in het nagebootste portaal', async () => {
    const login = await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } });
    assert.equal(login.status, 200);
    cookies.baas = login.cookie;
    process.env.WHATSAPP_WEBHOOK_URL = `${basis}/api/testontvanger`; // WhatsApp-berichten komen bij de testontvanger terecht
    anne = (await post('/api/beheer/monteurs', { naam: 'Anne', pincode: '1357', actief: true })).data;
    const regio = (await post('/api/beheer/regios', { naam: 'Zuidoost', postcodes: '1100-1109' })).data;
    // Anne rijdt dinsdag 17 tot en met vrijdag 20 november, alleen in Zuidoost.
    assert.equal((await post('/api/beheer/ritten', { van: '2026-11-17', tot: '2026-11-20', monteur_id: anne.id, regio_id: regio.id })).data.gemaakt, 4);
    ritten = (await haal('/api/beheer/ritten?van=2026-11-17')).data;
    tWacht = await maakTicket({ binnen: tijd.vanLokaal('2026-11-15', 600).toISOString() });           // wacht het langst: een dag
    tBuiten = await maakTicket({ adres: { straat: 'Grote Markt', huisnummer: '2', postcode: '2011RD', plaats: 'Haarlem', lat: 52.3814, lon: 4.635 } });
    tWerkplaats = await maakTicket({ soort: 'werkplaats', duur_min: null });
    tKiest = await maakTicket({ instructies: 'Bel aan bij de buren', partner: 'Demo Fietslease', bron: 'partner', abonnement: 'Lease all-in' });
    tAf = await maakTicket();
    t1 = await maakTicket({ binnen: tijd.vanLokaal('2026-11-16', 600 - 12).toISOString() });           // 12 minuten geleden
    tStil = await maakTicket({ binnen: tijd.vanLokaal('2026-11-16', 600 - 5).toISOString(), fast_lane: true, whatsapp_toestemming: false, taal: 'en', klant: { naam: 'Emily Carter', email: 'emily@example.com', telefoon: '0600000006', zakelijk: true } });
    tOphalen = await maakTicket({ soort: 'ophalen', duur_min: 20 });
    tZonderAdres = await maakTicket({ adres: {} });
  });

  await t.test('niet ingelogd: geen toegang', async () => {
    assert.equal((await roep('/api/beheer/nieuw')).status, 401);
    assert.equal((await roep(`/api/beheer/nieuw/${t1.id}`)).status, 401);
    assert.equal((await roep(`/api/beheer/nieuw/${t1.id}/goedkeuren`, { body: { wijze: 'klant_kiest' } })).status, 401);
    assert.equal((await roep(`/api/beheer/nieuw/${t1.id}/afwijzen`, { body: { reden: 'x' } })).status, 401);
  });

  await t.test('de lijst: Fast Lane bovenaan, daarna wie het langst wacht; de teller in het menu telt mee', async () => {
    const res = await haal('/api/beheer/nieuw');
    assert.equal(res.status, 200);
    assert.equal(res.data.bron, 'nagebootst');
    assert.equal(res.data.tickets.length, 9);
    assert.equal(res.data.tickets[0].id, tStil.id, 'Fast Lane staat bovenaan, ook al kwam hij het laatst binnen');
    assert.equal(res.data.tickets[1].id, tWacht.id, 'daarna de oudste');
    assert.equal(res.data.tickets.at(-1).id, t1.id, 'het jongste gewone ticket staat onderaan');
    const eerste = res.data.tickets.find(x => x.id === t1.id);
    assert.equal(eerste.wachtend_min, 12);
    assert.equal(res.data.tickets[1].wachtend_min, 24 * 60);
    assert.deepEqual([eerste.nummer, eerste.status, eerste.soort, eerste.klant.email, eerste.adres.postcode, eerste.fietsen[0].klacht, eerste.fotos[0], eerste.prijsindicatie_cent],
      [t1.nummer, 'nieuw', 'op_locatie', t1.klant.email, '1102AB', 'Achterrem piept', '/proef/rem.svg', 8900]);
    assert.deepEqual(res.data.afwachting_redenen.map(r => r.code), ['onderdelen', 'akkoord_klant', 'betaling', 'informatie', 'anders']);
    assert.equal((await haal('/api/beheer/tellers')).data.nieuw, 9);
  });

  await t.test('mogelijkheden voor een adres binnen de regio, zonder dat er een werkorder bestaat', async () => {
    const res = await haal(`/api/beheer/nieuw/${t1.id}`);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const d = res.data;
    assert.equal(d.ticket.id, t1.id);
    assert.deepEqual([d.in_gebied, d.regio, d.werksoort, d.duur_min], [true, 'Zuidoost', 'reparatie', 45]);
    assert.deepEqual(d.punt, { lat: 52.318, lon: 4.954 });
    assert.deepEqual(d.waarschuwingen, []);
    // Hooguit zes, in hele dagen: dinsdag, woensdag en donderdag, elk ochtend en middag. Vrijdag komt met "Meer dagen".
    assert.deepEqual(d.mogelijkheden.map(m => `${m.datum} ${m.tijdvak}`), ['2026-11-17 ochtend', '2026-11-17 middag', '2026-11-18 ochtend', '2026-11-18 middag', '2026-11-19 ochtend', '2026-11-19 middag']);
    const m = d.mogelijkheden[0];
    assert.deepEqual([m.datum_tekst, m.tijdvak_label, m.rit_id, m.monteur, m.stops, m.past], ['dinsdag 17 november', '09:00 - 14:00', ritOp('2026-11-17').id, 'Anne', 0, true]);
    assert.ok(Number.isInteger(m.extra_min) && m.extra_min > 0, `de extra rijtijd op een lege rit is heen en terug vanaf het depot (${m.extra_min})`);
    assert.equal(d.meer_vanaf, '2026-11-20');
    const meer = (await haal(`/api/beheer/nieuw/${t1.id}?vanaf=${d.meer_vanaf}`)).data;
    assert.deepEqual(meer.mogelijkheden.map(x => `${x.datum} ${x.tijdvak}`), ['2026-11-20 ochtend', '2026-11-20 middag']);
    assert.equal(meer.meer_vanaf, null);
    assert.equal((await db.q('SELECT count(*)::int AS n FROM werkorders'))[0].n, 0, 'er is niets aangemaakt door alleen te kijken');
  });

  await t.test('buiten de regio: geen mogelijkheden en een waarschuwing', async () => {
    const d = (await haal(`/api/beheer/nieuw/${tBuiten.id}`)).data;
    assert.deepEqual([d.in_gebied, d.regio, d.mogelijkheden.length], [false, null, 0]);
    assert.ok(d.waarschuwingen.some(w => /buiten/.test(w)), JSON.stringify(d.waarschuwingen));
  });

  await t.test('een andere werksoort of duur: de mogelijkheden worden daarmee berekend', async () => {
    assert.equal((await post('/api/beheer/werksoorten', { code: 'ebike', naam: 'E-bike reparatie', soort: 'stop', duur_min: 60, vaardigheden: 'e-bike' })).status, 201);
    const d = (await haal(`/api/beheer/nieuw/${t1.id}?werksoort=ebike&duur_min=75`)).data;
    assert.deepEqual([d.werksoort, d.duur_min, d.mogelijkheden.length], ['ebike', 75, 0], 'Anne heeft de vaardigheid niet: geen rit past');
    assert.ok(d.waarschuwingen.some(w => /vaardigheid/.test(w) && /e-bike/.test(w)), JSON.stringify(d.waarschuwingen));
    assert.equal((await haal(`/api/beheer/nieuw/${t1.id}?werksoort=bestaatniet`)).status, 400);
    assert.equal((await haal(`/api/beheer/nieuw/${t1.id}?duur_min=3`)).status, 400);
    // Een klus die de hele dag duurt past op geen enkele rit.
    const lang = (await haal(`/api/beheer/nieuw/${t1.id}?duur_min=600`)).data;
    assert.equal(lang.mogelijkheden.length, 0);
    assert.ok(lang.waarschuwingen.some(w => /geen rit met ruimte/.test(w)));
  });

  await t.test('adres niet gevonden: waarschuwing, niet in te plannen, wel in afwachting te zetten', async () => {
    const d = (await haal(`/api/beheer/nieuw/${tZonderAdres.id}`)).data;
    assert.deepEqual([d.punt, d.mogelijkheden.length], [null, 0]);
    assert.ok(d.waarschuwingen.some(w => /adres is niet gevonden/.test(w)));
    const res = await post(`/api/beheer/nieuw/${tZonderAdres.id}/goedkeuren`, { wijze: 'klant_kiest' });
    assert.equal(res.status, 409);
    assert.match(res.data.fout, /adres/i);
    assert.equal((await stand(tZonderAdres.id)).status, 'nieuw');
  });

  await t.test('goedkeuren en de klant laten kiezen: werkorder met de bestaande uitnodiging', async () => {
    const res = await post(`/api/beheer/nieuw/${tKiest.id}/goedkeuren`, { wijze: 'klant_kiest' });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.ok, true);
    const wo = await werkorder(tKiest.nummer);
    assert.deepEqual(res.data.werkorder, { id: wo.id, extern_ref: tKiest.nummer, plan_url: `${process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`}/plan/${wo.token}`, status: 'planbaar' });
    assert.deepEqual([wo.klant_naam, wo.email, wo.postcode, wo.lat, wo.duur_min, wo.status, wo.whatsapp_toestemming, wo.prioriteit, wo.taal],
      [tKiest.klant.naam, tKiest.klant.email, '1102AB', 52.318, 45, 'planbaar', true, 0, 'nl']);
    assert.equal(wo.omschrijving, 'Gazelle Orange (E-bike): Achterrem piept');
    assert.match(wo.kantoor_notitie, /Instructies uit het portaal: Bel aan bij de buren/);
    assert.match(wo.kantoor_notitie, /Demo Fietslease/);
    // De klant krijgt de uitnodiging met de planlink: per e-mail (zonder SMTP bewaard) en via WhatsApp.
    const b = await berichtenVan(wo.id);
    assert.deepEqual(b.map(x => x.soort), ['planlink', 'whatsapp']);
    assert.equal(b[0].aan, tKiest.klant.email);
    assert.equal(b[1].status, 'verzonden');
    // In het logboek van de werkorder staat wie het besloot.
    const details = (await haal(`/api/beheer/werkorders/${wo.id}/details`)).data;
    assert.ok(details.geschiedenis.some(g => /Goedgekeurd; de klant kiest zelf/.test(g.tekst) && g.door === 'Beheer'), JSON.stringify(details.geschiedenis));
    assert.ok(details.whatsapp_url, 'met toestemming is er een WhatsApp-link voor kantoor');
    // Bij de bron staat het besluit, en het ticket is uit de lijst.
    const rij = await stand(tKiest.id);
    assert.deepEqual([rij.status, rij.beslist_door, rij.werkorder_id, rij.besluit.wijze, rij.besluit.werkorder.extern_ref], ['goedgekeurd', 'Beheer', wo.id, 'klant_kiest', tKiest.nummer]);
    assert.equal(tijd.lokaal(rij.beslist_op).datum, '2026-11-16', 'het moment van beslissen volgt de klok van de planner');
    assert.equal(await inLijst(tKiest.id), false);
    assert.equal((await haal('/api/beheer/tellers')).data.nieuw, 8);
    // De klant kan daarna gewoon zelf kiezen via de planlink.
    const plan = (await roep(`/api/plan/${wo.token}`)).data;
    assert.equal(plan.mag_kiezen, true);
    assert.equal(plan.dagen[0].datum, '2026-11-17');
  });

  await t.test('een ticket twee keer beslissen wordt geweigerd', async () => {
    for (const [pad, body] of [['goedkeuren', { wijze: 'klant_kiest' }], ['goedkeuren', { wijze: 'afwachting', reden: 'onderdelen' }], ['afwijzen', { reden: 'dubbel' }]]) {
      const res = await post(`/api/beheer/nieuw/${tKiest.id}/${pad}`, body);
      assert.equal(res.status, 409, `${pad} ${JSON.stringify(body)}`);
      assert.match(res.data.fout, /al beoordeeld/);
    }
    assert.equal((await haal(`/api/beheer/nieuw/${tKiest.id}`)).status, 409);
    assert.equal((await db.q('SELECT count(*)::int AS n FROM werkorders WHERE extern_ref=$1', [tKiest.nummer]))[0].n, 1);
    assert.equal((await post('/api/beheer/nieuw/99999/goedkeuren', { wijze: 'klant_kiest' })).status, 404);
    assert.equal((await post('/api/beheer/nieuw/geen-getal/afwijzen', { reden: 'x' })).status, 404);
  });

  await t.test('goedkeuren en direct inplannen: het gekozen moment wordt geboekt en de klant krijgt de bevestiging', async () => {
    assert.equal((await post(`/api/beheer/nieuw/${t1.id}/goedkeuren`, { wijze: 'onzin' })).status, 400);
    assert.equal((await post(`/api/beheer/nieuw/${t1.id}/goedkeuren`, { wijze: 'inplannen' })).status, 400, 'zonder dag en tijdvak');
    assert.equal((await post(`/api/beheer/nieuw/${t1.id}/goedkeuren`, { wijze: 'zonder_planning' })).status, 400, 'alleen voor werkplaats');
    const m = (await haal(`/api/beheer/nieuw/${t1.id}`)).data.mogelijkheden[1]; // dinsdag 17 november, middag
    const res = await post(`/api/beheer/nieuw/${t1.id}/goedkeuren`, { wijze: 'inplannen', datum: m.datum, tijdvak: m.tijdvak, duur_min: 50 });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const wo = await werkorder(t1.nummer);
    assert.deepEqual(res.data.werkorder, { id: wo.id, extern_ref: t1.nummer, plan_url: res.data.werkorder.plan_url, status: 'dag_gekozen' });
    assert.deepEqual([wo.status, wo.rit_id, wo.tijdvak_code, wo.venster_van, wo.venster_tot, wo.duur_min], ['dag_gekozen', m.rit_id, 'middag', 720, 1080, 50]);
    // Op het planbord staat hij op de rit van Anne.
    const dag = (await haal('/api/beheer/dag/2026-11-17')).data;
    assert.ok(dag.ritten.find(r => r.id === m.rit_id).stops.some(s => s.extern_ref === t1.nummer));
    assert.equal(dag.wachtrij.some(w => w.extern_ref === t1.nummer), false);
    // De klant krijgt de bestaande bevestiging, geen uitnodiging om zelf te kiezen.
    const b = await berichtenVan(wo.id);
    assert.deepEqual(b.map(x => x.soort), ['bevestiging', 'whatsapp']);
    assert.match(b[0].onderwerp, /dinsdag 17 november/);
    const details = (await haal(`/api/beheer/werkorders/${wo.id}/details`)).data;
    assert.ok(details.geschiedenis.some(g => /Goedgekeurd en ingepland op dinsdag 17 november, \d\d:\d\d/.test(g.tekst) && g.door === 'Beheer'));
    assert.equal(details.geschiedenis.some(g => /Klant koos/.test(g.tekst)), false, 'het logboek zegt niet dat de klant koos');
    const rij = await stand(t1.id);
    assert.deepEqual([rij.status, rij.besluit.wijze, rij.besluit.datum, rij.besluit.tijdvak, rij.besluit.duur_min, rij.werkorder_id], ['goedgekeurd', 'inplannen', '2026-11-17', 'middag', 50, wo.id]);
    // De klant kan de afspraak daarna zelf nog verzetten, net als na zelf kiezen.
    assert.equal((await roep(`/api/plan/${wo.token}`)).data.afspraak.datum, '2026-11-17');
    // Voor het volgende ticket telt deze stop mee: de rit heeft nu één stop, en een adres om de hoek kost weinig extra rijtijd.
    const volgende = (await haal(`/api/beheer/nieuw/${tAf.id}`)).data.mogelijkheden.find(x => x.datum === '2026-11-17' && x.tijdvak === 'middag');
    assert.deepEqual([volgende.stops, volgende.extra_min], [1, 0]);
  });

  await t.test('het moment is intussen vol: 409, geen werkorder, en het ticket blijft onbeslist', async () => {
    const m = (await haal(`/api/beheer/nieuw/${tWacht.id}`)).data.mogelijkheden.find(x => x.datum === '2026-11-18');
    // Terwijl kantoor kijkt, gaat de rit van woensdag dicht.
    assert.equal((await zet(`/api/beheer/ritten/${m.rit_id}`, { status: 'gesloten' })).status, 200);
    const res = await post(`/api/beheer/nieuw/${tWacht.id}/goedkeuren`, { wijze: 'inplannen', datum: m.datum, tijdvak: m.tijdvak });
    assert.equal(res.status, 409);
    assert.match(res.data.fout, /niet meer beschikbaar/);
    assert.equal(await werkorder(tWacht.nummer), undefined, 'geen halve toestand: er is geen werkorder');
    assert.equal((await db.q('SELECT count(*)::int AS n FROM berichten b JOIN werkorders w ON w.id=b.werkorder_id WHERE w.extern_ref=$1', [tWacht.nummer]))[0].n, 0);
    assert.equal((await stand(tWacht.id)).status, 'nieuw');
    assert.equal(await inLijst(tWacht.id), true);
    assert.equal((await haal(`/api/beheer/nieuw/${tWacht.id}`)).data.mogelijkheden.some(x => x.datum === '2026-11-18'), false, 'de dichte dag wordt niet meer aangeboden');
    assert.equal((await zet(`/api/beheer/ritten/${m.rit_id}`, { status: 'open' })).status, 200);
  });

  await t.test('er staat al een werkorder met dit nummer: geweigerd, het ticket blijft staan', async () => {
    const dubbel = await maakTicket();
    assert.equal((await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: { referentie: dubbel.nummer, klant: { naam: 'Al bekend' }, adres: { postcode: '1102AB', huisnummer: '1', lat: 52.318, lon: 4.954 }, werksoort: 'reparatie' } })).status, 201);
    const res = await post(`/api/beheer/nieuw/${dubbel.id}/goedkeuren`, { wijze: 'klant_kiest' });
    assert.equal(res.status, 409);
    assert.match(res.data.fout, /al een werkorder/);
    assert.equal((await stand(dubbel.id)).status, 'nieuw');
    assert.equal((await werkorder(dubbel.nummer)).klant_naam, 'Al bekend', 'de bestaande werkorder is niet overschreven');
    assert.equal((await post(`/api/beheer/nieuw/${dubbel.id}/afwijzen`, { reden: 'Staat er al in' })).status, 200);
  });

  await t.test('in afwachting: alleen het besluit bij de bron, met een reden uit de vaste lijst', async () => {
    assert.equal((await post(`/api/beheer/nieuw/${tWacht.id}/goedkeuren`, { wijze: 'afwachting' })).status, 400, 'reden verplicht');
    assert.equal((await post(`/api/beheer/nieuw/${tWacht.id}/goedkeuren`, { wijze: 'afwachting', reden: 'zomaar' })).status, 400, 'alleen de vaste redenen');
    assert.equal((await post(`/api/beheer/nieuw/${tWacht.id}/goedkeuren`, { wijze: 'afwachting', reden: 'anders' })).status, 400, 'bij anders hoort een toelichting');
    assert.equal((await stand(tWacht.id)).status, 'nieuw');
    const res = await post(`/api/beheer/nieuw/${tWacht.id}/goedkeuren`, { wijze: 'afwachting', reden: 'onderdelen', toelichting: 'Remschijf besteld, komt donderdag' });
    assert.deepEqual([res.status, res.data], [200, { ok: true, werkorder: null }]);
    const rij = await stand(tWacht.id);
    assert.deepEqual([rij.status, rij.besluit.wijze, rij.besluit.reden, rij.besluit.toelichting, rij.beslist_door, rij.werkorder_id], ['afwachting', 'afwachting', 'onderdelen', 'Remschijf besteld, komt donderdag', 'Beheer', null]);
    assert.equal(await werkorder(tWacht.nummer), undefined, 'er komt geen werkorder in de planner');
    assert.equal(await inLijst(tWacht.id), false);
    // Ook een ticket zonder vindbaar adres kan in afwachting.
    assert.equal((await post(`/api/beheer/nieuw/${tZonderAdres.id}/goedkeuren`, { wijze: 'afwachting', reden: 'informatie', toelichting: 'Adres navragen' })).status, 200);
  });

  await t.test('afwijzen: reden verplicht', async () => {
    assert.equal((await post(`/api/beheer/nieuw/${tAf.id}/afwijzen`, {})).status, 400);
    assert.equal((await post(`/api/beheer/nieuw/${tAf.id}/afwijzen`, { reden: '   ' })).status, 400);
    assert.equal((await stand(tAf.id)).status, 'nieuw');
    const res = await post(`/api/beheer/nieuw/${tAf.id}/afwijzen`, { reden: 'Buiten onze dienstverlening' });
    assert.deepEqual([res.status, res.data], [200, { ok: true }]);
    const rij = await stand(tAf.id);
    assert.deepEqual([rij.status, rij.besluit.reden, rij.beslist_door], ['afgewezen', 'Buiten onze dienstverlening', 'Beheer']);
    assert.equal(await werkorder(tAf.nummer), undefined);
    assert.equal((await post(`/api/beheer/nieuw/${tAf.id}/afwijzen`, { reden: 'nog een keer' })).status, 409);
  });

  await t.test('werkplaats: geen mogelijkheden, alleen goedkeuren zonder planning', async () => {
    const d = (await haal(`/api/beheer/nieuw/${tWerkplaats.id}`)).data;
    assert.equal(d.mogelijkheden.length, 0);
    assert.ok(d.waarschuwingen.some(w => /werkplaats/.test(w)));
    for (const wijze of ['inplannen', 'klant_kiest']) {
      const res = await post(`/api/beheer/nieuw/${tWerkplaats.id}/goedkeuren`, { wijze, datum: '2026-11-17', tijdvak: 'ochtend' });
      assert.equal(res.status, 400, wijze);
      assert.match(res.data.fout, /werkplaats/);
    }
    const res = await post(`/api/beheer/nieuw/${tWerkplaats.id}/goedkeuren`, { wijze: 'zonder_planning' });
    assert.deepEqual([res.status, res.data], [200, { ok: true, werkorder: null }]);
    assert.deepEqual([(await stand(tWerkplaats.id)).status, await werkorder(tWerkplaats.nummer)], ['goedgekeurd', undefined]);
  });

  await t.test('ophalen: eerst een werksoort in de planner, daarna in te plannen als ophaalklus', async () => {
    const zonder = (await haal(`/api/beheer/nieuw/${tOphalen.id}`)).data;
    assert.equal(zonder.mogelijkheden.length, 0);
    assert.ok(zonder.waarschuwingen.some(w => /nog geen werksoort voor ophalen/.test(w)));
    assert.equal((await post(`/api/beheer/nieuw/${tOphalen.id}/goedkeuren`, { wijze: 'klant_kiest' })).status, 409);
    assert.equal((await post('/api/beheer/werksoorten', { code: 'ophalen', naam: 'Fiets ophalen', soort: 'ophalen', duur_min: 25, vaardigheden: '' })).status, 201);
    const met = (await haal(`/api/beheer/nieuw/${tOphalen.id}`)).data;
    assert.deepEqual([met.werksoort, met.duur_min, met.waarschuwingen.length], ['ophalen', 20, 0], 'de duur van het ticket gaat voor die van de werksoort');
    assert.ok(met.mogelijkheden.length > 0);
    const res = await post(`/api/beheer/nieuw/${tOphalen.id}/goedkeuren`, { wijze: 'inplannen', datum: met.mogelijkheden[0].datum, tijdvak: met.mogelijkheden[0].tijdvak });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const wo = await werkorder(tOphalen.nummer);
    assert.equal((await db.q('SELECT soort FROM werksoorten WHERE id=$1', [wo.werksoort_id]))[0].soort, 'ophalen');
    assert.match((await berichtenVan(wo.id))[0].onderwerp, /Bevestiging/);
  });

  await t.test('WhatsApp alleen met toestemming van de klant; de bestaande portaal-API merkt er niets van', async () => {
    const res = await post(`/api/beheer/nieuw/${tStil.id}/goedkeuren`, { wijze: 'klant_kiest' });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const wo = await werkorder(tStil.nummer);
    assert.deepEqual([wo.whatsapp_toestemming, wo.taal, wo.prioriteit, wo.klanttype], [false, 'en', 1, 'zakelijk'], 'geen WhatsApp, Engels, Fast Lane als voorrang, zakelijk');
    let b = await berichtenVan(wo.id);
    assert.deepEqual(b.map(x => [x.soort, x.status]), [['planlink', 'niet verzonden (geen SMTP ingesteld)'], ['whatsapp', 'niet verzonden (geen toestemming voor WhatsApp)']]);
    assert.equal(b[0].onderwerp, 'Schedule your appointment');
    assert.equal((await haal(`/api/beheer/werkorders/${wo.id}/details`)).data.whatsapp_url, null, 'kantoor krijgt ook geen WhatsApp-link');
    // Ook een later bericht (de klant kiest zelf een dag) gaat niet via WhatsApp.
    assert.equal((await roep(`/api/plan/${wo.token}/kies`, { body: { datum: '2026-11-19', tijdvak: 'ochtend' } })).status, 200);
    b = await berichtenVan(wo.id);
    assert.equal(b.filter(x => x.soort === 'whatsapp' && x.status === 'verzonden').length, 0);
    assert.equal(b.filter(x => x.soort === 'bevestiging').length, 1);
    // Wordt het bezoek opnieuw gepland, dan komt er een nieuwe werkorder: ook die krijgt geen WhatsApp.
    assert.equal((await post(`/api/beheer/werkorders/${wo.id}/annuleren`)).status, 200);
    const opnieuw = await post(`/api/beheer/werkorders/${wo.id}/opnieuw`);
    assert.equal(opnieuw.status, 201);
    assert.deepEqual((await berichtenVan(opnieuw.data.id)).map(x => [x.soort, x.status]), [['planlink', 'niet verzonden (geen SMTP ingesteld)'], ['whatsapp', 'niet verzonden (geen toestemming voor WhatsApp)']]);
    // Een werkorder die het portaal zelf aanmeldt via de bestaande API: toestemming staat standaard aan, WhatsApp gaat uit zoals altijd.
    assert.equal((await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: { referentie: 'API-1', klant: { naam: 'Via de API', email: 'api@example.com', telefoon: '0600000009' }, adres: { postcode: '1102AB', huisnummer: '1', lat: 52.318, lon: 4.954 }, werksoort: 'reparatie' } })).status, 201);
    const api = await werkorder('API-1');
    assert.equal(api.whatsapp_toestemming, true);
    assert.deepEqual((await berichtenVan(api.id)).map(x => [x.soort, x.status]), [['planlink', 'niet verzonden (geen SMTP ingesteld)'], ['whatsapp', 'verzonden']]);
  });

  await t.test('PORTAAL_BRON=uit: het onderdeel bestaat niet en de rest van de planner werkt zoals altijd', async () => {
    const over = await maakTicket();
    assert.equal(await inLijst(over.id), true);
    process.env.PORTAAL_BRON = 'uit';
    try {
      assert.deepEqual((await haal('/api/beheer/nieuw')).data, { bron: 'uit', tickets: [], afwachting_redenen: [] });
      const tellers = (await haal('/api/beheer/tellers')).data;
      assert.equal(tellers.nieuw, 0);
      assert.ok('meldingen' in tellers && 'berichten' in tellers && 'aandacht' in tellers, 'de andere tellers blijven');
      assert.equal((await haal(`/api/beheer/nieuw/${over.id}`)).status, 404);
      assert.equal((await post(`/api/beheer/nieuw/${over.id}/goedkeuren`, { wijze: 'klant_kiest' })).status, 404);
      assert.equal((await post(`/api/beheer/nieuw/${over.id}/afwijzen`, { reden: 'x' })).status, 404);
      assert.equal((await stand(over.id)).status, 'nieuw', 'er is niets beslist');
      assert.equal((await haal('/api/beheer/dag/2026-11-17')).status, 200);
      // Het echte portaal, maar zonder adres en sleutel: de lijst is leeg met een duidelijke reden erbij, en de teller
      // blijft op 0. Het startscherm en het menu breken daar niet van. (De koppeling zelf: test/portaalkoppeling.test.js.)
      process.env.PORTAAL_BRON = 'portaal';
      const res = await haal('/api/beheer/nieuw');
      assert.deepEqual([res.status, res.data.bron, res.data.tickets], [200, 'portaal', []]);
      assert.match(res.data.fout, /niet ingesteld \(PORTAAL_API_URL en PORTAAL_API_SLEUTEL\)/);
      assert.equal((await haal('/api/beheer/tellers')).data.nieuw, 0);
      assert.equal((await post(`/api/beheer/nieuw/${over.id}/afwijzen`, { reden: 'x' })).status, 424);
      assert.equal((await stand(over.id)).status, 'nieuw');
    } finally { process.env.PORTAAL_BRON = 'nagebootst'; }
    assert.equal(await inLijst(over.id), true);
  });
});
