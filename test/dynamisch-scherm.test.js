// 0.22: de routes achter het scherm Dynamisch plannen (src/routes/kantoor-dynamisch.js): toegang per rol, de grenzen van
// de instellingen, een ronde met de hand en een voorstel goedkeuren als de planner niet zelf mag openzetten.
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg. Claude staat uit
// (er is geen sleutel), dus de ingebouwde regels beslissen; er gaat niets naar buiten.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
delete process.env.OSRM_URL;
delete process.env.PORTAAL_BRON;
for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'INTEGRATIE_CLAUDE']) delete process.env[k];

let server, basis, db, tijd, dyn;
const cookies = {};

async function roep(pad, { method, body, als, sleutel } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  if (sleutel) headers.Authorization = `Bearer ${sleutel}`;
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
async function logIn(naam, body) {
  const res = await roep('/api/beheer/login', { body });
  if (res.cookie) cookies[naam] = res.cookie;
  return res;
}
const zet = (inst, als = 'baas') => roep('/api/beheer/dynamisch/instellingen', { method: 'PUT', body: { instellingen: inst }, als });
const werkorder = (referentie, postcode, lat, lon) => ({
  referentie, klant: { naam: `Klant ${referentie}`, email: `${referentie.toLowerCase()}@example.com` },
  adres: { straat: 'Proefstraat', huisnummer: '1', postcode, plaats: 'Amsterdam', lat, lon },
});

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  dyn = await import('../src/dynamisch.js');
  await db.db().query('DROP TABLE IF EXISTS dynamiek_rondes, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen, toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE');
  tijd.zetKlok('2026-11-16T10:00'); // maandag
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (!heeftDb) return;
  await dyn.rustig();
  server?.close();
  await db.sluit();
});

test('dynamisch plannen: routes van het kantoorscherm', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {
  let tokenOost;

  await t.test('toegang per rol', async () => {
    assert.equal((await logIn('baas', { wachtwoord: 'test-wachtwoord' })).status, 200);
    for (const [naam, rol] of [['Plan Proef', 'planner'], ['Werk Plaats', 'werkplaats']]) {
      const email = `${rol}@example.com`;
      assert.equal((await roep('/api/beheer/gebruikers', { als: 'baas', body: { naam, email, wachtwoord: 'een-lang-wachtwoord', rol } })).status, 201);
      assert.equal((await logIn(rol, { email, wachtwoord: 'een-lang-wachtwoord' })).status, 200);
    }
    assert.equal((await roep('/api/beheer/dynamisch')).status, 401, 'zonder sessie');
    assert.equal((await roep('/api/beheer/dynamisch', { als: 'werkplaats' })).status, 403, 'de werkplaats niet');
    assert.equal((await roep('/api/beheer/dynamisch/ronde', { als: 'werkplaats', body: {} })).status, 403);
    assert.equal((await roep('/api/beheer/dynamisch/ronde', { body: {} })).status, 401);
    const o = await roep('/api/beheer/dynamisch', { als: 'planner' });
    assert.equal(o.status, 200, 'een planner mag kijken');
    assert.equal(o.data.beslisser, 'regels', 'zonder sleutel beslist Claude niet');
    for (const k of ['aan', 'zelf', 'regels', 'venster', 'rooster_dagen', 'tellers', 'regios', 'dagen', 'ritten', 'rondes', 'voorstellen']) assert.ok(k in o.data, `veld ${k}`);
    assert.equal((await zet({ dynamisch_min_per_rit: 4 }, 'planner')).status, 403, 'een planner wijzigt de instellingen niet');
    assert.equal((await zet({ dynamisch_min_per_rit: 4 }, 'werkplaats')).status, 403);
  });

  await t.test('grenzen van de instellingen', async () => {
    const fout = [
      { dynamisch_min_per_rit: 0 }, { dynamisch_min_per_rit: 31 }, { dynamisch_min_per_rit: 2.5 }, { dynamisch_min_per_rit: 'veel' }, { dynamisch_min_per_rit: '' },
      { dynamisch_dagen_vooraf: -1 }, { dynamisch_dagen_vooraf: 15 }, { dynamisch_dagen_vooruit: 0 }, { dynamisch_dagen_vooruit: 61 },
      { dynamisch_dagen_vooraf: 5, dynamisch_dagen_vooruit: 5 }, { dynamisch_dagen_vooruit: 2 }, // standaard vooraf is 2: vooruit moet groter zijn
      { dynamisch_max_wacht_dagen: 0 }, { dynamisch_max_wacht_dagen: 61 }, { dynamisch_combineer_km: -0.5 }, { dynamisch_combineer_km: 50.5 },
      { dynamisch_reis_min: -1 }, { dynamisch_reis_min: 61 }, { dynamisch_aan: 2 }, { dynamisch_zelf: 'ja' }, { dynamisch_tel_nieuw: null },
    ];
    for (const inst of fout) {
      const r = await zet(inst);
      assert.equal(r.status, 400, `${JSON.stringify(inst)} hoort geweigerd te worden`);
      assert.match(r.data.fout, /\S/);
    }
    assert.equal((await roep('/api/beheer/dynamisch/instellingen', { method: 'PUT', body: { instellingen: [1, 2] }, als: 'baas' })).status, 400);
    // Randwaarden mogen; onbekende sleutels worden genegeerd en komen niet in de database.
    const goed = await zet({ dynamisch_aan: 0, dynamisch_zelf: false, dynamisch_tel_nieuw: '1', dynamisch_min_per_rit: 30, dynamisch_dagen_vooraf: 0, dynamisch_dagen_vooruit: 60,
      dynamisch_max_wacht_dagen: 60, dynamisch_combineer_km: 2.5, dynamisch_reis_min: 0, sluit_uur: 3, onbekend: 'x' });
    assert.equal(goed.status, 200);
    assert.equal(goed.data.opgeslagen.length, 9);
    assert.ok(!goed.data.opgeslagen.includes('onbekend') && !goed.data.opgeslagen.includes('sluit_uur'));
    assert.equal(goed.data.aan, false);
    assert.equal(goed.data.zelf, false);
    assert.deepEqual(goed.data.regels, { min_per_rit: 30, dagen_vooraf: 0, dagen_vooruit: 60, max_wacht_dagen: 60, combineer_km: 2.5, reis_min: 0, tel_nieuw: true });
    const [o] = await db.q('SELECT instellingen FROM organisaties WHERE id=1');
    assert.equal(o.instellingen.onbekend, undefined);
    assert.notEqual(o.instellingen.sluit_uur, 3, 'andere instellingen gaan via PUT /instellingen');
    assert.equal(o.instellingen.dynamisch_reis_min, 0);
    // Terug naar werkbare waarden (nog uit, en de planner doet alleen voorstellen).
    assert.equal((await zet({ dynamisch_min_per_rit: 5, dynamisch_dagen_vooraf: 2, dynamisch_dagen_vooruit: 14, dynamisch_max_wacht_dagen: 7, dynamisch_combineer_km: 6, dynamisch_reis_min: 12, dynamisch_tel_nieuw: 0 })).status, 200);
  });

  await t.test('rooster, regio\'s en wachtenden', async () => {
    const m = await roep('/api/beheer/monteurs', { als: 'baas', body: { naam: 'Proefmonteur', pincode: '1357', actief: true } });
    assert.equal(m.status, 201);
    assert.equal((await roep('/api/beheer/regios', { als: 'baas', body: { naam: 'Zuid', postcodes: '1077-1079' } })).status, 201);
    assert.equal((await roep('/api/beheer/regios', { als: 'baas', body: { naam: 'Oost', postcodes: '1094' } })).status, 201);
    const w = await roep('/api/beheer/weekindeling', { als: 'baas', body: { monteur_id: m.data.id, weekdagen: [3], dynamisch: true, pauze_min: 0 } });
    assert.equal(w.status, 201);
    assert.equal(w.data.ritten, 0, 'een dynamische werkdag zet zelf geen vaste ritten open');
    for (let i = 1; i <= 5; i++) assert.equal((await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder(`Z-${i}`, '1077 AB', 52.35 + i / 1000, 4.87) })).status, 201);
    for (let i = 1; i <= 2; i++) {
      const r = await roep('/api/v1/werkorders', { sleutel: 'test-sleutel', body: werkorder(`O-${i}`, '1094 CD', 52.36, 4.93 + i / 1000) });
      assert.equal(r.status, 201);
      tokenOost = r.data.plan_url.split('/').pop();
    }
    // Uit: de klant ziet de gewone tekst; een ronde met de hand verandert niets.
    assert.equal((await roep(`/api/plan/${tokenOost}`)).data.dynamisch, false);
    const uit = await roep('/api/beheer/dynamisch/ronde', { als: 'planner', body: {} });
    assert.equal(uit.status, 200);
    assert.equal(uit.data.uitslag.overgeslagen, 'uit');
  });

  await t.test('een ronde met de hand doet een voorstel; kantoor zet het open', async () => {
    const aan = await zet({ dynamisch_aan: 1 });
    assert.equal(aan.status, 200);
    assert.equal(aan.data.aan, true);
    assert.equal(aan.data.rooster_dagen, 1);
    assert.equal((await roep(`/api/plan/${tokenOost}`)).data.dynamisch, true, 'de planpagina zegt "we plannen per buurt"');

    const r = await roep('/api/beheer/dynamisch/ronde', { als: 'planner', body: {} });
    assert.equal(r.status, 200);
    assert.equal(r.data.uitslag.bron, 'regels');
    assert.equal(r.data.uitslag.opengezet, 0, 'met zelf uit zet de planner niets open');
    assert.ok(r.data.uitslag.voorstellen >= 1);
    const zuid = r.data.regios.find(x => x.naam === 'Zuid'), oost = r.data.regios.find(x => x.naam === 'Oost');
    assert.equal(zuid.wachtend, 5);
    assert.equal(oost.wachtend, 2);
    assert.equal(oost.stand, 'tekort');
    assert.equal(r.data.rondes[0].aanleiding, 'hand');
    assert.equal(r.data.rondes[0].door, 'Plan Proef');
    const v = r.data.voorstellen.find(x => x.regio_namen.includes('Zuid'));
    assert.ok(v, 'een voorstel voor Zuid');
    assert.equal(v.monteur_naam, 'Proefmonteur');

    assert.equal((await roep(`/api/beheer/dynamisch/voorstel/${v.ronde_id}/${v.index}/openzetten`, { als: 'werkplaats', body: {} })).status, 403);
    assert.equal((await roep(`/api/beheer/dynamisch/voorstel/${v.ronde_id}/x/openzetten`, { als: 'planner', body: {} })).status, 400);
    assert.equal((await roep(`/api/beheer/dynamisch/voorstel/${v.ronde_id + 50}/${v.index}/openzetten`, { als: 'planner', body: {} })).status, 409, 'een verlopen ronde');
    const open = await roep(`/api/beheer/dynamisch/voorstel/${v.ronde_id}/${v.index}/openzetten`, { als: 'planner', body: {} });
    assert.equal(open.status, 200, JSON.stringify(open.data));
    assert.equal(open.data.rit.uitkomst, 'opengezet');
    assert.equal(open.data.rit.goedgekeurd_door, 'Plan Proef');
    const nogEens = await roep(`/api/beheer/dynamisch/voorstel/${v.ronde_id}/${v.index}/openzetten`, { als: 'planner', body: {} });
    assert.equal(nogEens.status, 409);
    assert.match(nogEens.data.fout, /al verwerkt/);

    const rit = open.data.ritten.find(x => x.dynamisch);
    assert.ok(rit, 'de rit staat bij de open ritten');
    assert.equal(rit.opengezet_door, 'Plan Proef', 'na goedkeuren staat wie het goedkeurde bij de rit');
    assert.match(rit.reden, /Zuid/);
    // Het planbord en de rittenlijst krijgen de velden mee (SELECT r.*).
    const lijst = (await roep('/api/beheer/ritten', { als: 'planner' })).data.find(x => x.id === rit.id);
    assert.equal(lijst.dynamisch, true);
    assert.equal(lijst.reden, rit.reden);
    const dag = (await roep(`/api/beheer/dag/${rit.datum}`, { als: 'planner' })).data.ritten.find(x => x.id === rit.id);
    assert.equal(dag.dynamisch, true);
    assert.equal(dag.opengezet_door, 'Plan Proef');
  });

  await t.test('zelf openzetten aan: de ronde zet het zelf open', async () => {
    // Na het opslaan kijkt de planner meteen opnieuw (naWijziging): Oost (2 wachtenden) haalt nu het minimum en de
    // volgende vrije woensdag gaat voor Oost open.
    const z = await zet({ dynamisch_zelf: 1, dynamisch_min_per_rit: 2 });
    assert.equal(z.status, 200);
    assert.equal(z.data.rondes[0].aanleiding, 'wijziging');
    assert.equal(z.data.rondes[0].ritten.filter(x => x.uitkomst === 'opengezet').length, 1);
    const r = await roep('/api/beheer/dynamisch/ronde', { als: 'baas', body: {} });
    assert.equal(r.status, 200);
    assert.equal(r.data.uitslag.opengezet, 0, 'een tweede keer is er niets meer open te zetten');
    assert.equal(r.data.regios.find(x => x.naam === 'Oost').stand, 'rit');
    assert.equal(r.data.ritten.filter(x => x.dynamisch).length, 2);
    assert.deepEqual(r.data.voorstellen, [], 'met zelf aan blijven er geen voorstellen staan');
  });
});
