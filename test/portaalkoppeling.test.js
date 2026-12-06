// De koppeling met het echte portaal (PORTAAL_BRON=portaal): de uitvoering 'portaal' in src/portaalbron.js, de routes in
// src/routes/beheer5.js en de statusmelding terug (meldPortaal). Het portaal zelf is hier een kleine HTTP-server in de
// test, die zich gedraagt zoals de API onder /api/planner van het portaal: dezelfde adressen, dezelfde controle van
// sleutel, gebruiker en ondertekening. Er is geen echt portaal nodig en er gaat niets naar buiten.
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';

const heeftDb = !!process.env.DATABASE_URL;
const SLEUTEL = 'test-sleutel-voor-het-portaal-0001', GEHEIM = 'test-geheim-voor-de-statusmelding-01';
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
process.env.PORTAAL_BRON = 'portaal';
process.env.PORTAAL_API_SLEUTEL = SLEUTEL;
process.env.PORTAAL_GEBRUIKER = 'kantoor@example.com';
process.env.PORTAL_WEBHOOK_SECRET = GEHEIM;
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.WHATSAPP_WEBHOOK_URL;
delete process.env.WATI_API_URL;
delete process.env.WATI_TOKEN;
delete process.env.OSRM_URL;

let server, basis, db, tijd, nep, nepAdres;
const cookies = {};

// ---- Het nagebootste portaal ------------------------------------------------------------------------
// tickets: id -> ticket in de vorm die het portaal levert (met `status`). `gedrag` stuurt wat er misgaat.
const portaal = { tickets: new Map(), aanroepen: [], meldingen: [], gedrag: {}, beheerders: ['kantoor@example.com', 'sanne@example.com'] };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

function nepPortaal() {
  return http.createServer(async (req, res) => {
    const delen = [];
    for await (const d of req) delen.push(d);
    const ruw = Buffer.concat(delen), url = new URL(req.url, 'http://x');
    const antwoord = (status, data, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
    const g = portaal.gedrag;

    // De statusmelding: geen sleutel, wel een handtekening over precies de verstuurde tekst.
    if (req.method === 'POST' && url.pathname === '/api/planner/status') {
      const verwacht = crypto.createHmac('sha256', GEHEIM).update(ruw).digest('hex');
      const klopt = req.headers['x-planner-signature'] === verwacht;
      portaal.meldingen.push({ klopt, inhoud: JSON.parse(ruw.toString() || '{}') });
      return antwoord(klopt ? 200 : 401, klopt ? { ok: true, bekend: true } : { message: 'Invalid signature' });
    }
    if (!url.pathname.startsWith('/api/planner/')) return antwoord(404, { message: 'Not found' });

    const body = ruw.length ? JSON.parse(ruw.toString()) : null;
    portaal.aanroepen.push({ methode: req.method, pad: url.pathname, sleutel: req.headers.authorization, gebruiker: req.headers['x-planner-gebruiker'], body });
    if (g.koppelingUit) return antwoord(200, '<!doctype html><html><body>Portaal</body></html>', 'text/html');
    if (g.verbreek?.(req.method, url.pathname)) return void req.socket.destroy();
    if (req.headers.authorization !== `Bearer ${SLEUTEL}`) return antwoord(401, { message: 'Invalid or missing planner key', code: 'invalid_key' });
    if (!portaal.beheerders.includes(req.headers['x-planner-gebruiker'])) return antwoord(403, { message: 'not an active admin', code: 'user_not_allowed' });

    const m = url.pathname.match(/^\/api\/planner\/tickets(?:\/([^/]+)(?:\/(goedkeuren|afwijzen|fotos)(?:\/(\d+))?)?)?$/);
    if (!m) return antwoord(404, { message: 'Not found' });
    const [, id, deel, nr] = m;
    if (!id) return antwoord(200, { tickets: [...portaal.tickets.values()].filter(t => t.status === 'nieuw') });
    const t = portaal.tickets.get(Number(id));
    if (!t) return antwoord(404, { message: 'Work order not found', code: 'not_found' });
    if (!deel) return antwoord(200, t);
    if (deel === 'fotos') {
      if (g.foto) return antwoord(200, g.foto.data, g.foto.type);
      return Number(nr) < t.fotos.length ? antwoord(200, PNG, 'image/png') : antwoord(404, { message: 'Photo not found' });
    }
    if (t.status !== 'nieuw') return antwoord(409, { message: 'This work order has already been reviewed', code: 'already_reviewed' });
    if (g.weiger) return antwoord(g.weiger.status, g.weiger.data);
    if (deel === 'afwijzen') t.status = 'afgewezen';
    else t.status = body.wijze === 'afwachting' ? 'afwachting' : 'goedgekeurd';
    t.besluit = body;
    // Het besluit is verwerkt, maar het antwoord komt nooit aan.
    if (g.verwerkZonderAntwoord) return void req.socket.destroy();
    antwoord(200, { ok: true, nummer: String(t.id), status: t.status });
  });
}

let volgnr = 4800;
/** Zet een ticket in het nagebootste portaal, in de vorm die het echte portaal levert (id is het werkordernummer). */
function maakTicket(over = {}) {
  const id = ++volgnr;
  const t = {
    id, nummer: String(id), status: 'nieuw', binnen: tijd.vanLokaal('2026-11-16', 600 - 30).toISOString(), bron: 'klant', partner: null, soort: 'op_locatie',
    klant: { naam: `Proefklant ${id}`, email: `klant${id}@example.com`, telefoon: '+31600000001', zakelijk: false },
    adres: { straat: 'Teststraat', huisnummer: '1', postcode: '1102AB', plaats: 'Amsterdam', lat: 52.318, lon: 4.954 },
    fietsen: [{ merk: 'Gazelle', model: 'Orange', type: null, klacht: 'Achterrem piept' }],
    fotos: [`/api/planner/tickets/${id}/fotos/0`, `/api/planner/tickets/${id}/fotos/1`],
    instructies: null, duur_min: null, prijsindicatie_cent: null, abonnement: null, fast_lane: false, whatsapp_toestemming: true, taal: 'nl', ...over,
  };
  portaal.tickets.set(id, t);
  return t;
}

async function roep(pad, { method, body, als } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, data: type.includes('json') ? await res.json().catch(() => null) : Buffer.from(await res.arrayBuffer()), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const haal = (pad, als = 'baas') => roep(pad, { als });
const post = (pad, body, als = 'baas') => roep(pad, { als, method: 'POST', body: body || {} });
const werkorder = async ref => (await db.q('SELECT * FROM werkorders WHERE extern_ref=$1', [String(ref)]))[0];
const berichtenVan = async woId => db.q('SELECT soort, aan, onderwerp, tekst, status FROM berichten WHERE werkorder_id=$1 ORDER BY id', [woId]);
const laatste = pad => portaal.aanroepen.filter(a => a.pad === pad).at(-1);
async function wachtOp(haalOp, uitleg) {
  for (let i = 0; i < 80; i++) {
    const uit = await haalOp();
    if (uit) return uit;
    await new Promise(klaar => setTimeout(klaar, 50));
  }
  assert.fail(`niet gekomen: ${uitleg}`);
}
/** De eerste mogelijkheid die de planner voor een ticket voorstelt. */
async function eersteMoment(id) {
  const res = await haal(`/api/beheer/nieuw/${id}`);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.ok(res.data.mogelijkheden.length, 'er is een moment om in te plannen');
  return res.data.mogelijkheden[0];
}

before(async () => {
  if (!heeftDb) return;
  nep = nepPortaal();
  await new Promise(klaar => nep.listen(0, '127.0.0.1', klaar));
  nepAdres = `http://127.0.0.1:${nep.address().port}`;
  process.env.PORTAAL_API_URL = `${nepAdres}/`; // een schuine streep te veel mag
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
  nep?.close();
  await db.sluit();
});

test('Koppeling met het portaal', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let t1, tFoto, anne;

  await t.test('inrichting: kantoor met het gedeelde wachtwoord en met een eigen account, een monteur met ritten', async () => {
    const login = await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } });
    assert.equal(login.status, 200);
    cookies.baas = login.cookie;
    assert.equal((await post('/api/beheer/gebruikers', { naam: 'Sanne van Kantoor', email: 'sanne@example.com', wachtwoord: 'een-lang-wachtwoord', rol: 'planner' })).status, 201);
    assert.equal((await post('/api/beheer/gebruikers', { naam: 'Vreemde Vogel', email: 'vreemd@example.com', wachtwoord: 'een-lang-wachtwoord', rol: 'planner' })).status, 201);
    cookies.sanne = (await roep('/api/beheer/login', { body: { email: 'sanne@example.com', wachtwoord: 'een-lang-wachtwoord' } })).cookie;
    cookies.vreemd = (await roep('/api/beheer/login', { body: { email: 'vreemd@example.com', wachtwoord: 'een-lang-wachtwoord' } })).cookie;
    anne = (await post('/api/beheer/monteurs', { naam: 'Anne', pincode: '1357', actief: true })).data;
    const regio = (await post('/api/beheer/regios', { naam: 'Zuidoost', postcodes: '1100-1109' })).data;
    assert.equal((await post('/api/beheer/ritten', { van: '2026-11-17', tot: '2026-11-20', monteur_id: anne.id, regio_id: regio.id })).data.gemaakt, 4);
    t1 = maakTicket();
    tFoto = maakTicket({ bron: 'partner', partner: 'Fietswinkel Proef', instructies: 'Bel aan bij de buren', fast_lane: true });
    maakTicket({ status: 'goedgekeurd' });
  });

  await t.test('de lijst komt uit het portaal, met de sleutel en met wie er handelt', async () => {
    portaal.aanroepen = [];
    const res = await haal('/api/beheer/nieuw');
    assert.deepEqual([res.status, res.data.bron, res.data.fout], [200, 'portaal', undefined]);
    assert.deepEqual(res.data.tickets.map(x => x.id), [tFoto.id, t1.id], 'Fast Lane bovenaan; wat al beoordeeld is staat er niet bij');
    const eerste = res.data.tickets[0];
    assert.deepEqual([eerste.nummer, eerste.status, eerste.bron, eerste.partner, eerste.soort, eerste.klant.telefoon, eerste.instructies, eerste.wachtend_min],
      [String(tFoto.id), 'nieuw', 'partner', 'Fietswinkel Proef', 'op_locatie', '+31600000001', 'Bel aan bij de buren', 30]);
    // Met het gedeelde wachtwoord is er geen e-mailadres: dan handelt PORTAAL_GEBRUIKER.
    assert.deepEqual([laatste('/api/planner/tickets').sleutel, laatste('/api/planner/tickets').gebruiker], [`Bearer ${SLEUTEL}`, 'kantoor@example.com']);
    // Met een eigen account gaat het eigen e-mailadres mee.
    assert.equal((await haal('/api/beheer/nieuw', 'sanne')).data.tickets.length, 2);
    assert.equal(laatste('/api/planner/tickets').gebruiker, 'sanne@example.com');
    // De sleutel komt nooit in wat de browser krijgt.
    assert.ok(!JSON.stringify(res.data).includes(SLEUTEL));
  });

  await t.test('wie in het portaal geen beheerder is ziet een duidelijke melding, geen uitlogscherm', async () => {
    const res = await haal('/api/beheer/nieuw', 'vreemd');
    assert.deepEqual([res.status, res.data.tickets], [200, []]);
    assert.match(res.data.fout, /vreemd@example\.com mag in het portaal geen werkorders beoordelen/);
    const besluit = await post(`/api/beheer/nieuw/${t1.id}/afwijzen`, { reden: 'x' }, 'vreemd');
    assert.equal(besluit.status, 403);
    assert.equal(portaal.tickets.get(t1.id).status, 'nieuw');
  });

  await t.test("foto's lopen via de planner: alleen ingelogd, alleen plaatjes, en de sleutel blijft op de server", async () => {
    const lijst = (await haal('/api/beheer/nieuw')).data.tickets.find(x => x.id === tFoto.id);
    assert.deepEqual(lijst.fotos, [`/api/beheer/nieuw/${tFoto.id}/foto/0`, `/api/beheer/nieuw/${tFoto.id}/foto/1`]);
    const foto = await haal(lijst.fotos[0]);
    assert.deepEqual([foto.status, foto.type], [200, 'image/png']);
    assert.ok(foto.data.equals(PNG));
    assert.equal(laatste(`/api/planner/tickets/${tFoto.id}/fotos/0`).sleutel, `Bearer ${SLEUTEL}`);
    assert.equal((await roep(lijst.fotos[0])).status, 401, 'zonder inlog geen foto');
    assert.equal((await haal(`/api/beheer/nieuw/${tFoto.id}/foto/7`)).status, 404);
    assert.equal((await haal(`/api/beheer/nieuw/${tFoto.id}/foto/abc`)).status, 404);
    // Wat geen gewoon plaatje is (een svg kan script bevatten, een webpagina helemaal) wordt niet doorgegeven.
    for (const type of ['image/svg+xml', 'text/html', 'application/json']) {
      portaal.gedrag = { foto: { type, data: '<svg onload="alert(1)"/>' } };
      assert.equal((await haal(lijst.fotos[0])).status, 404, type);
    }
    portaal.gedrag = {};
  });

  await t.test('goedkeuren en inplannen: eerst de werkorder en de afspraak, dan het besluit naar het portaal, dan pas het bericht', async () => {
    process.env.PORTAL_WEBHOOK_URL = `${nepAdres}/api/planner/status`;
    portaal.meldingen = [];
    const moment = await eersteMoment(t1.id);
    const res = await post(`/api/beheer/nieuw/${t1.id}/goedkeuren`, { wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak }, 'sanne');
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const wo = await werkorder(t1.id);
    assert.deepEqual([wo.status, wo.tijdvak_code, wo.portaal_onzeker, res.data.werkorder.id], ['dag_gekozen', moment.tijdvak, false, wo.id]);

    // Wat het portaal kreeg: het besluit, de werkorder die er al staat, en wie het nam.
    const naarPortaal = laatste(`/api/planner/tickets/${t1.id}/goedkeuren`);
    assert.equal(naarPortaal.gebruiker, 'sanne@example.com');
    assert.deepEqual(naarPortaal.body, {
      wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak, tijdvak_van: '09:00', tijdvak_tot: '14:00', werksoort: 'reparatie', duur_min: 45,
      werkorder: { id: wo.id, extern_ref: String(t1.id), plan_url: naarPortaal.body.werkorder.plan_url },
    });
    assert.match(naarPortaal.body.werkorder.plan_url, new RegExp(`^https?://.+/plan/${wo.token}$`));
    assert.equal(portaal.tickets.get(t1.id).status, 'goedgekeurd');
    assert.deepEqual((await berichtenVan(wo.id)).filter(b => b.soort !== 'webhook').map(b => b.soort), ['bevestiging']);

    // De statusmelding terug: ondertekend, met de afspraak erin.
    const melding = await wachtOp(async () => portaal.meldingen.find(m => m.inhoud.referentie === String(t1.id)), 'statusmelding aan het portaal');
    assert.equal(melding.klopt, true, 'de handtekening klopt met het gedeelde geheim');
    assert.deepEqual([melding.inhoud.status, melding.inhoud.datum, melding.inhoud.tijdvak, melding.inhoud.tijdvak_van, melding.inhoud.tijdvak_tot, melding.inhoud.verwacht_van],
      ['dag_gekozen', moment.datum, moment.tijdvak, '09:00', '14:00', null]);
    assert.match(melding.inhoud.volg_url, /\/volg\//);
    assert.match(melding.inhoud.plan_url, /\/plan\//);
    const inLog = await wachtOp(async () => (await berichtenVan(wo.id)).find(b => b.soort === 'webhook'), 'de melding staat onder Berichten');
    assert.equal(inLog.status, 'verzonden');

    // Het ticket is uit de lijst; een tweede besluit weigert het portaal.
    assert.ok(!(await haal('/api/beheer/nieuw')).data.tickets.some(x => x.id === t1.id));
    assert.equal((await post(`/api/beheer/nieuw/${t1.id}/goedkeuren`, { wijze: 'klant_kiest' })).status, 409);
  });

  await t.test('de statusmelding volgt de afspraak: vastgezet met een uur, onderweg, afgerond', async t2 => {
    t2.after(() => { delete process.env.PORTAL_WEBHOOK_URL; tijd.zetKlok('2026-11-16T10:00'); });
    const wo = await werkorder(t1.id);
    const [rit] = await db.q('SELECT * FROM ritten WHERE id=$1', [wo.rit_id]);
    const statussen = () => portaal.meldingen.filter(m => m.inhoud.referentie === String(t1.id)).map(m => m.inhoud.status);
    tijd.zetKlok(`${rit.datum}T07:30`);
    assert.equal((await post(`/api/beheer/ritten/${rit.id}/optimaliseer`)).status, 200);
    assert.equal((await post(`/api/beheer/ritten/${rit.id}/vastzetten`)).status, 200);
    const vast = await wachtOp(async () => portaal.meldingen.find(m => m.inhoud.referentie === String(t1.id) && m.inhoud.status === 'ingepland'), 'melding na vastzetten');
    assert.match(vast.inhoud.verwacht_van, /^\d\d:\d\d$/);
    assert.match(vast.inhoud.verwacht_tot, /^\d\d:\d\d$/);
    cookies.anne = (await roep('/api/monteur/login', { body: { monteur_id: anne.id, pincode: '1357' } })).cookie;
    assert.equal((await roep('/api/monteur/rit/start', { als: 'anne', method: 'POST' })).status, 200);
    for (const [actie, body] of [['onderweg', {}], ['aangekomen', {}], ['klaar', { notitie: 'Rem afgesteld' }]]) {
      assert.equal((await roep(`/api/monteur/stop/${wo.id}/${actie}`, { als: 'anne', body })).status, 200, actie);
    }
    await wachtOp(async () => statussen().includes('afgerond'), 'melding na afronden');
    assert.deepEqual(statussen(), ['dag_gekozen', 'ingepland', 'onderweg', 'aangekomen', 'afgerond']);
    assert.ok(portaal.meldingen.every(m => m.klopt), 'elke melding is geldig ondertekend');
  });

  await t.test('klant laten kiezen, in afwachting en afwijzen gaan als besluit naar het portaal', async () => {
    const kiest = maakTicket(), wacht = maakTicket(), af = maakTicket(), werkplaats = maakTicket({ soort: 'werkplaats' });
    const res = await post(`/api/beheer/nieuw/${kiest.id}/goedkeuren`, { wijze: 'klant_kiest' });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const wo = await werkorder(kiest.id);
    assert.equal(wo.status, 'planbaar');
    const body = laatste(`/api/planner/tickets/${kiest.id}/goedkeuren`).body;
    assert.deepEqual([body.wijze, body.datum, body.tijdvak, body.tijdvak_van, body.werkorder.id, body.werkorder.extern_ref], ['klant_kiest', null, null, null, wo.id, String(kiest.id)]);
    assert.deepEqual((await berichtenVan(wo.id)).map(b => b.soort), ['planlink']);

    assert.equal((await post(`/api/beheer/nieuw/${wacht.id}/goedkeuren`, { wijze: 'afwachting', reden: 'betaling', toelichting: 'Aanbetaling staat open' })).status, 200);
    assert.deepEqual(laatste(`/api/planner/tickets/${wacht.id}/goedkeuren`).body, { wijze: 'afwachting', reden: 'betaling', toelichting: 'Aanbetaling staat open' });
    assert.equal(await werkorder(wacht.id), undefined, 'in afwachting: geen werkorder in de planner');

    assert.equal((await post(`/api/beheer/nieuw/${af.id}/afwijzen`, { reden: 'Buiten ons werkgebied' })).status, 200);
    assert.deepEqual(laatste(`/api/planner/tickets/${af.id}/afwijzen`).body, { reden: 'Buiten ons werkgebied' });
    assert.equal(portaal.tickets.get(af.id).status, 'afgewezen');

    assert.equal((await post(`/api/beheer/nieuw/${werkplaats.id}/goedkeuren`, { wijze: 'zonder_planning' })).status, 200);
    assert.deepEqual(laatste(`/api/planner/tickets/${werkplaats.id}/goedkeuren`).body, { wijze: 'zonder_planning' });
  });

  await t.test('weigert het portaal het besluit, dan verdwijnt de werkorder weer en blijft het ticket onbeslist', async () => {
    const tk = maakTicket();
    const moment = await eersteMoment(tk.id);
    for (const [gedrag, status, patroon] of [
      [{ weiger: { status: 409, data: { message: 'already', code: 'already_reviewed' } } }, 409, /al beoordeeld/],
      [{ weiger: { status: 409, data: { message: 'busy', code: 'in_progress' } } }, 409, /op dit moment al beoordeeld/],
      [{ weiger: { status: 503, data: { error: 'Wilmar is niet geconfigureerd; goedkeuren is niet mogelijk.' } } }, 424, /Het portaal meldt: Wilmar is niet geconfigureerd/],
      [{ weiger: { status: 400, data: { message: 'werkorder.id is required' } } }, 400, /Het portaal weigert dit besluit: werkorder\.id is required/],
      [{ weiger: { status: 500, data: { message: 'Failed to approve service request' } } }, 424, /Het portaal meldt: Failed to approve/],
    ]) {
      portaal.gedrag = gedrag;
      const res = await post(`/api/beheer/nieuw/${tk.id}/goedkeuren`, { wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak });
      assert.equal(res.status, status, JSON.stringify(res.data));
      assert.match(res.data.fout, patroon);
      assert.equal(await werkorder(tk.id), undefined, 'de werkorder is weer weg');
      assert.equal(portaal.tickets.get(tk.id).status, 'nieuw');
    }
    portaal.gedrag = {};
    // Daarna lukt het gewoon, op hetzelfde moment: de plek is niet bezet gebleven.
    assert.equal((await post(`/api/beheer/nieuw/${tk.id}/goedkeuren`, { wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak })).status, 200);
    assert.equal((await berichtenVan((await werkorder(tk.id)).id)).filter(b => b.soort === 'bevestiging').length, 1);
  });

  await t.test('antwoord kwijt, besluit wel verwerkt: de planner vraagt het na en werkt de goedkeuring gewoon af', async () => {
    const tk = maakTicket();
    const moment = await eersteMoment(tk.id);
    portaal.gedrag = { verwerkZonderAntwoord: true };
    const res = await post(`/api/beheer/nieuw/${tk.id}/goedkeuren`, { wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak });
    portaal.gedrag = {};
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const wo = await werkorder(tk.id);
    assert.deepEqual([wo.status, wo.portaal_onzeker], ['dag_gekozen', false]);
    assert.deepEqual((await berichtenVan(wo.id)).map(b => b.soort), ['bevestiging']);
  });

  await t.test('antwoord kwijt, besluit niet verwerkt: de werkorder gaat weg en opnieuw proberen kan', async () => {
    const tk = maakTicket();
    const moment = await eersteMoment(tk.id);
    portaal.gedrag = { verbreek: (methode, pad) => methode === 'POST' && pad.endsWith('/goedkeuren') };
    const res = await post(`/api/beheer/nieuw/${tk.id}/goedkeuren`, { wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak });
    portaal.gedrag = {};
    assert.equal(res.status, 424);
    assert.match(res.data.fout, /het besluit is niet vastgelegd/);
    assert.equal(await werkorder(tk.id), undefined);
    assert.equal(portaal.tickets.get(tk.id).status, 'nieuw');
  });

  await t.test('portaal helemaal weg tijdens het besluit: de werkorder blijft gemerkt staan, zonder bericht, en wordt later uitgezocht', async () => {
    const landt = maakTicket(), landtNiet = maakTicket();
    for (const [tk, verwerkt] of [[landt, true], [landtNiet, false]]) {
      portaal.gedrag = {};
      const moment = await eersteMoment(tk.id);
      // Het besluit komt wel of niet aan; daarna antwoordt het portaal nergens meer op.
      let besluitGezien = false;
      portaal.gedrag = { verbreek: (methode, pad) => {
        if (methode === 'POST' && pad.endsWith('/goedkeuren') && !besluitGezien) { besluitGezien = true; if (verwerkt) portaal.tickets.get(tk.id).status = 'goedgekeurd'; }
        return besluitGezien;
      } };
      const res = await post(`/api/beheer/nieuw/${tk.id}/goedkeuren`, { wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak });
      assert.equal(res.status, 424, JSON.stringify(res.data));
      assert.match(res.data.fout, /niet bekend of de goedkeuring van werkorder \d+ is vastgelegd/);
      const wo = await werkorder(tk.id);
      assert.deepEqual([wo.status, wo.portaal_onzeker], ['dag_gekozen', true], 'de werkorder staat er nog, gemerkt');
      assert.deepEqual(await berichtenVan(wo.id), [], 'de klant heeft nog niets gekregen');
      // Zolang het portaal weg is verandert er niets; de lijst meldt dat het portaal niet bereikbaar is.
      const weg = await haal('/api/beheer/nieuw');
      assert.match(weg.data.fout, /niet bereikbaar/);
      assert.equal((await werkorder(tk.id)).portaal_onzeker, true);
    }
    // Het portaal is terug: bij het ophalen van de lijst wordt het uitgezocht.
    portaal.gedrag = {};
    const lijst = await haal('/api/beheer/nieuw');
    assert.equal(lijst.data.fout, undefined);
    const goed = await werkorder(landt.id);
    assert.deepEqual([goed.status, goed.portaal_onzeker], ['dag_gekozen', false]);
    assert.deepEqual((await berichtenVan(goed.id)).map(b => b.soort), ['bevestiging'], 'de klant krijgt alsnog de bevestiging');
    assert.equal(await werkorder(landtNiet.id), undefined, 'niet aangekomen: de voorlopige afspraak is weg');
    assert.ok(lijst.data.tickets.some(x => x.id === landtNiet.id), 'het ticket staat er nog en kan opnieuw beoordeeld worden');
    const [fout] = await db.q(`SELECT tekst FROM fouten WHERE plek='Nieuw binnen' ORDER BY id DESC LIMIT 1`);
    assert.match(fout.tekst, new RegExp(`werkorder ${landtNiet.id} is niet bij het portaal aangekomen`));
    // En opnieuw beoordelen lukt.
    const moment = await eersteMoment(landtNiet.id);
    assert.equal((await post(`/api/beheer/nieuw/${landtNiet.id}/goedkeuren`, { wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak })).status, 200);
  });

  await t.test('een gemerkte werkorder houdt een nieuwe poging niet tegen', async () => {
    const tk = maakTicket();
    const moment = await eersteMoment(tk.id);
    let weg = false;
    portaal.gedrag = { verbreek: (methode, pad) => { if (methode === 'POST' && pad.endsWith('/goedkeuren')) weg = true; return weg; } };
    assert.equal((await post(`/api/beheer/nieuw/${tk.id}/goedkeuren`, { wijze: 'inplannen', datum: moment.datum, tijdvak: moment.tijdvak })).status, 424);
    const eerste = await werkorder(tk.id);
    assert.equal(eerste.portaal_onzeker, true);
    portaal.gedrag = {};
    // Kantoor klikt meteen opnieuw, zonder de lijst te verversen: het ticket is nog nieuw, dus de oude poging vervalt.
    const res = await post(`/api/beheer/nieuw/${tk.id}/goedkeuren`, { wijze: 'klant_kiest' });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const nu = await werkorder(tk.id);
    assert.notEqual(nu.id, eerste.id);
    assert.deepEqual([nu.status, nu.portaal_onzeker], ['planbaar', false]);
    // Een gewone werkorder met hetzelfde nummer houdt het wel tegen, zoals altijd.
    const dubbel = maakTicket();
    await db.q(`INSERT INTO werkorders (klant_naam, token, organisatie_id, extern_ref, status, duur_min) VALUES ('Al aanwezig', 'tok-dubbel', 1, $1, 'planbaar', 45)`, [String(dubbel.id)]);
    assert.equal((await post(`/api/beheer/nieuw/${dubbel.id}/goedkeuren`, { wijze: 'klant_kiest' })).status, 409);
  });

  await t.test('portaal niet bereikbaar, verkeerde sleutel of koppeling uit: een leesbare melding in de lijst, het startscherm blijft werken', async () => {
    const oudAdres = process.env.PORTAAL_API_URL, oudeSleutel = process.env.PORTAAL_API_SLEUTEL;
    const lijst = async () => (await haal('/api/beheer/nieuw')).data;
    try {
      process.env.PORTAAL_API_SLEUTEL = 'een-andere-sleutel-die-niet-klopt';
      let res = await lijst();
      assert.deepEqual([res.bron, res.tickets], ['portaal', []]);
      assert.match(res.fout, /weigert de sleutel van de planner/);
      assert.equal((await post(`/api/beheer/nieuw/${tFoto.id}/afwijzen`, { reden: 'x' })).status, 424, 'nooit 401: dat is het uitlogscherm van de planner');
      process.env.PORTAAL_API_SLEUTEL = oudeSleutel;

      portaal.gedrag = { koppelingUit: true };
      assert.match((await lijst()).fout, /kent de koppeling met de planner niet/);
      portaal.gedrag = {};

      process.env.PORTAAL_API_URL = 'http://127.0.0.1:9'; // daar luistert niets
      res = await lijst();
      assert.match(res.fout, /Het portaal is niet bereikbaar/);
      assert.equal((await haal(`/api/beheer/nieuw/${tFoto.id}`)).status, 424);
      assert.equal((await haal('/api/beheer/dag/2026-11-17')).status, 200, 'de rest van de planner werkt');

      for (const [adres, sleutel] of [['', oudeSleutel], [oudAdres, ''], ['portal.example.com', oudeSleutel]]) {
        process.env.PORTAAL_API_URL = adres; process.env.PORTAAL_API_SLEUTEL = sleutel;
        assert.match((await lijst()).fout, /niet ingesteld \(PORTAAL_API_URL en PORTAAL_API_SLEUTEL\)/);
      }
      process.env.PORTAAL_API_URL = oudAdres; process.env.PORTAAL_API_SLEUTEL = oudeSleutel;

      // Zonder eigen e-mailadres en zonder PORTAAL_GEBRUIKER is er niemand om als te handelen.
      delete process.env.PORTAAL_GEBRUIKER;
      assert.match((await lijst()).fout, /stel PORTAAL_GEBRUIKER in/);
      assert.equal((await haal('/api/beheer/nieuw', 'sanne')).data.fout, undefined, 'een eigen account heeft dat niet nodig');
    } finally {
      process.env.PORTAAL_API_URL = oudAdres; process.env.PORTAAL_API_SLEUTEL = oudeSleutel; process.env.PORTAAL_GEBRUIKER = 'kantoor@example.com';
      portaal.gedrag = {};
    }
  });

  await t.test('de teller in het menu vraagt het portaal niet bij elke verversing opnieuw', async () => {
    const open = (await haal('/api/beheer/nieuw')).data.tickets.length;
    portaal.aanroepen = [];
    for (let i = 0; i < 4; i++) assert.equal((await haal('/api/beheer/tellers')).data.nieuw, open);
    assert.equal(portaal.aanroepen.length, 0, 'het aantal van de lijst van zojuist wordt hergebruikt');
    // Na een besluit klopt de teller meteen weer.
    const tk = maakTicket();
    assert.equal((await haal('/api/beheer/nieuw')).data.tickets.length, open + 1);
    assert.equal((await post(`/api/beheer/nieuw/${tk.id}/afwijzen`, { reden: 'Dubbel' })).status, 200);
    assert.equal((await haal('/api/beheer/tellers')).data.nieuw, open);
  });
});
