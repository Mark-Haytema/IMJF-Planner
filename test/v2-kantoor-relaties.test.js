// Portaal v2, kantoor deel B: klanten, partners, kortingscodes, garantie en servicegebied
// (src/routes/kantoor-klanten.js, kantoor-partners.js, kantoor-instellingen.js).
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
delete process.env.PORTAAL_BRON;
for (const k of ['SMTP_URL', 'PORTAL_WEBHOOK_URL', 'WHATSAPP_WEBHOOK_URL', 'WATI_API_URL', 'WATI_TOKEN', 'OSRM_URL']) delete process.env[k];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-relaties-'));
process.env.UPLOAD_MAP = UPLOADS;

let server, basis, db, tijd, aanvragen, prijs;
const cookies = {};

async function roep(pad, { method, body, als } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, kop: res.headers, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const haal = (pad, als = 'baas') => roep(pad, { als });
const post = (pad, body, als = 'baas') => roep(pad, { als, method: 'POST', body: body || {} });
const put = (pad, body, als = 'baas') => roep(pad, { als, method: 'PUT', body: body || {} });
const weg = (pad, als = 'baas') => roep(pad, { als, method: 'DELETE' });

const ADRES = { straat: 'Bijlmerdreef', huisnummer: '100', postcode: '1102 CT', plaats: 'Amsterdam', lat: 52.3186, lon: 4.9545 };
const formulier = (over = {}) => ({
  soort: 'op_locatie', klant: { naam: 'Sanne de Vries', email: 'sanne@example.com', telefoon: '06-12345678' }, adres: ADRES,
  fietsen: [{ merk: 'Gazelle', model: 'Orange', klacht: 'Achterrem piept' }], whatsapp_toestemming: true, ...over,
});

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS dynamiek_rondes, integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-11-16T10:00');
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
  aanvragen = await import('../src/aanvragen.js');
  prijs = await import('../src/prijs.js');

  cookies.baas = (await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).cookie;
  for (const [sleutel, naam, email, rol] of [['karin', 'Karin Kantoor', 'karin@example.com', 'planner'], ['wim', 'Wim Werkplaats', 'wim@example.com', 'werkplaats']]) {
    const g = await post('/api/beheer/gebruikers', { naam, email, wachtwoord: `${sleutel}-wachtwoord-1`, rol }, 'baas');
    assert.equal(g.status, 201, JSON.stringify(g.data));
    cookies[sleutel] = (await roep('/api/beheer/login', { body: { email, wachtwoord: `${sleutel}-wachtwoord-1` } })).cookie;
  }
});
after(async () => {
  if (!heeftDb) return;
  server?.close();
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('kantoor, relaties en instellingen', { skip: !heeftDb && 'geen DATABASE_URL' }, async t => {
  const a1 = await aanvragen.maakAanvraag(formulier());
  const a2 = await aanvragen.maakAanvraag(formulier({ klant: { naam: 'Sanne de Vries', email: 'sanne.devries@example.com', telefoon: '06 1234 5678' }, fietsen: [{ merk: 'Batavus', klacht: 'Lekke band' }] }));
  const a3 = await aanvragen.maakAanvraag(formulier({ klant: { naam: 'Joost Smit', email: 'joost@example.com', telefoon: '0611112222' } }));
  const [regio] = await db.q(`INSERT INTO regios (organisatie_id, naam, postcodes) VALUES (1, 'Zuidoost', '1100-1109') RETURNING id`);

  await t.test('toegang: zonder sessie 401, de werkplaats 403, de planner mag lezen maar geen beheerderswerk', async () => {
    const lezen = ['/api/beheer/klanten', `/api/beheer/klanten/${a1.klant_id}`, `/api/beheer/klanten/${a1.klant_id}/inzage`, '/api/beheer/partners', '/api/beheer/partners/teller',
      '/api/beheer/kortingscodes', '/api/beheer/garantie', '/api/beheer/servicegebied', '/api/beheer/servicegebied/proef?postcode=1102CT'];
    for (const pad of lezen) {
      assert.equal((await roep(pad)).status, 401, pad);
      assert.equal((await haal(pad, 'wim')).status, 403, pad);
      assert.equal((await haal(pad, 'karin')).status, 200, pad);
    }
    for (const [m, pad] of [['POST', '/api/beheer/klanten'], ['PUT', `/api/beheer/klanten/${a1.klant_id}`], ['POST', '/api/beheer/partners'], ['POST', '/api/beheer/kortingscodes'], ['POST', '/api/beheer/garantie/1/besluit']]) {
      assert.equal((await roep(pad, { method: m, body: {} })).status, 401, pad);
      assert.equal((await roep(pad, { method: m, body: {}, als: 'wim' })).status, 403, pad);
    }
    // Beheerderswerk: de planner krijgt 403.
    for (const [m, pad] of [['POST', `/api/beheer/klanten/${a1.klant_id}/samenvoegen`], ['POST', '/api/beheer/partners'], ['POST', '/api/beheer/partners/1/besluit'],
      ['POST', '/api/beheer/kortingscodes'], ['PUT', '/api/beheer/kortingscodes/1'], ['DELETE', '/api/beheer/kortingscodes/1'],
      ['PUT', '/api/beheer/servicegebied/bedragen'], ['PUT', `/api/beheer/servicegebied/regios/${regio.id}`], ['PUT', '/api/beheer/servicegebied/werkplaats']]) {
      assert.equal((await roep(pad, { method: m, body: { weg_id: a3.klant_id }, als: 'karin' })).status, 403, `${m} ${pad}`);
    }
  });

  await t.test('klanten: zoeken, kaart, wijzigen, dubbel e-mailadres', async () => {
    let r = await haal('/api/beheer/klanten?zoek=sanne', 'karin');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.klanten.map(k => k.id).sort(), [a1.klant_id, a2.klant_id].sort());
    r = await haal('/api/beheer/klanten?zoek=1102%20ct');
    assert.equal(r.data.totaal, 3, 'op postcode');
    r = await haal(`/api/beheer/klanten?zoek=${a3.nummer}`);
    assert.deepEqual(r.data.klanten.map(k => k.id), [a3.klant_id], 'op aanvraagnummer');
    r = await haal('/api/beheer/klanten?zoek=0611112222');
    assert.deepEqual(r.data.klanten.map(k => k.id), [a3.klant_id], 'op telefoon');
    r = await haal('/api/beheer/klanten?limiet=1&vanaf=1');
    assert.equal(r.data.klanten.length, 1);
    assert.equal(r.data.totaal, 3);

    const kaart = await haal(`/api/beheer/klanten/${a1.klant_id}`, 'karin');
    assert.equal(kaart.status, 200);
    assert.equal(kaart.data.klant.email, 'sanne@example.com');
    assert.equal(kaart.data.aanvragen.length, 1);
    assert.equal(kaart.data.fietsen.length, 0, 'een aanvraag zonder fiets_id maakt geen fiets op de klantkaart');
    // Fietsen op de kaart: toevoegen, QR-code maken (één keer).
    let f = await post(`/api/beheer/klanten/${a1.klant_id}/fietsen`, { merk: 'Gazelle', model: 'Orange', type: 'stadsfiets' }, 'karin');
    assert.equal(f.status, 201, JSON.stringify(f.data));
    const qr = await post(`/api/beheer/klanten/${a1.klant_id}/fietsen/${f.data.id}/qr`, {}, 'karin');
    assert.equal(qr.status, 200, JSON.stringify(qr.data));
    assert.ok(qr.data.qr_token);
    assert.equal((await post(`/api/beheer/klanten/${a3.klant_id}/fietsen/${f.data.id}/qr`, {}, 'karin')).status, 404, 'fiets van een andere klant');
    f = await post(`/api/beheer/klanten/${a2.klant_id}/fietsen`, { merk: 'Batavus' }, 'karin');
    assert.equal(f.status, 201);
    assert.ok(kaart.data.dubbelen.some(x => x.id === a2.klant_id), 'zelfde telefoonnummer: mogelijk dubbel');
    assert.ok(Array.isArray(kaart.data.aanvraagberichten), 'berichten rond zijn aanvragen');
    assert.ok(kaart.data.aanvraagberichten.every(b => b.tekst === undefined), 'zonder de tekst');
    assert.equal((await haal('/api/beheer/klanten/999999')).status, 404);

    r = await put(`/api/beheer/klanten/${a3.klant_id}`, { naam: 'Joost Smit', telefoon: 'bel me' }, 'karin');
    assert.equal(r.status, 400);
    assert.equal(r.data.veld, 'telefoon');
    r = await put(`/api/beheer/klanten/${a3.klant_id}`, { email: 'SANNE@example.com' }, 'karin');
    assert.equal(r.status, 409, 'het e-mailadres hoort al bij een andere klant');
    assert.equal(r.data.veld, 'email');
    assert.equal(r.data.klant_id, a1.klant_id);
    r = await put(`/api/beheer/klanten/${a3.klant_id}`, { naam: 'Joost Smit-Bakker', bedrijfsnaam: 'Smit Koeriers', zakelijk: true, straat: 'Kruitberg', huisnummer: '5' }, 'karin');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const [k3] = await db.q('SELECT naam, bedrijfsnaam, zakelijk, lat FROM klanten WHERE id=$1', [a3.klant_id]);
    assert.deepEqual(k3, { naam: 'Joost Smit-Bakker', bedrijfsnaam: 'Smit Koeriers', zakelijk: true, lat: null }, 'een ander adres: de oude coördinaten vervallen');

    r = await post('/api/beheer/klanten', { naam: 'Nieuwe Klant', email: 'joost@example.com' }, 'karin');
    assert.equal(r.status, 409);
    r = await post('/api/beheer/klanten', { naam: 'Nieuwe Klant', email: 'nieuw@example.com', telefoon: '0699998888' }, 'karin');
    assert.equal(r.status, 201, JSON.stringify(r.data));

    // Inzage (AVG): een JSON-download zonder interne memo's.
    r = await haal(`/api/beheer/klanten/${a1.klant_id}/inzage`, 'karin');
    assert.equal(r.status, 200);
    assert.match(r.kop.get('content-disposition') || '', /attachment/);
  });

  await t.test('klanten: samenvoegen met eerst een voorbeeld', async () => {
    const plan = await haal(`/api/beheer/klanten/${a1.klant_id}/samenvoegen/${a2.klant_id}`, 'karin');
    assert.equal(plan.status, 200, JSON.stringify(plan.data));
    assert.equal(plan.data.ruw, undefined, 'het voorbeeld geeft geen ruwe rijen mee');
    assert.equal((await haal(`/api/beheer/klanten/${a1.klant_id}/samenvoegen/${a1.klant_id}`)).status, 400, 'niet met zichzelf');
    const r = await post(`/api/beheer/klanten/${a1.klant_id}/samenvoegen`, { weg_id: a2.klant_id });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.verplaatste_aanvragen, 1);
    assert.equal((await db.q('SELECT 1 FROM klanten WHERE id=$1', [a2.klant_id])).length, 0, 'de andere klant is weg');
    const rij = await db.q('SELECT klant_id FROM aanvragen WHERE id=$1', [a2.id]);
    assert.equal(rij[0].klant_id, a1.klant_id);
    assert.equal((await db.q('SELECT count(*)::int AS n FROM fietsen WHERE klant_id=$1', [a1.klant_id]))[0].n, 2);
    const log = await db.q(`SELECT tekst FROM aanvraag_logboek WHERE aanvraag_id=$1 AND tekst LIKE 'Klant samengevoegd%'`, [a2.id]);
    assert.equal(log.length, 1);
    assert.equal((await post(`/api/beheer/klanten/${a1.klant_id}/samenvoegen`, { weg_id: a2.klant_id })).status, 404, 'tweede keer: de klant bestaat niet meer');
  });

  await t.test('partners: aanmelding goedkeuren, afwijzen vraagt een reden, blokkeren en weer aan', async () => {
    const [p] = await db.q(`INSERT INTO partners (naam, contact_email, status) VALUES ('Bakfietsverhuur Oost', 'bo@example.com', 'aangevraagd') RETURNING id`);
    await db.q(`INSERT INTO partner_gebruikers (partner_id, naam, email) VALUES ($1, 'Bo Bakfiets', 'bo@example.com')`, [p.id]);
    let r = await haal('/api/beheer/partners/teller', 'karin');
    assert.equal(r.data.aangemeld, 1);
    r = await post(`/api/beheer/partners/${p.id}/besluit`, { besluit: 'afwijzen' });
    assert.equal(r.status, 400);
    assert.equal(r.data.veld, 'bericht');
    r = await post(`/api/beheer/partners/${p.id}/besluit`, { besluit: 'goedkeuren', bericht: 'Welkom!' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    let [rij] = await db.q('SELECT status, notitie FROM partners WHERE id=$1', [p.id]);
    assert.equal(rij.status, 'actief');
    assert.match(rij.notitie, /goedgekeurd/);
    assert.equal((await post(`/api/beheer/partners/${p.id}/besluit`, { besluit: 'goedkeuren' })).status, 409, 'al actief');
    assert.equal((await post(`/api/beheer/partners/${p.id}/besluit`, { besluit: 'blokkeren', bericht: 'Openstaande facturen' })).status, 200);
    assert.equal((await post(`/api/beheer/partners/${p.id}/besluit`, { besluit: 'deblokkeren' })).status, 200);
    [rij] = await db.q('SELECT status FROM partners WHERE id=$1', [p.id]);
    assert.equal(rij.status, 'actief');

    // Kantoor maakt een partner aan, met een contactpersoon; hetzelfde e-mailadres kan geen tweede keer.
    r = await post('/api/beheer/partners', { naam: 'Fietsfabriek Noord', kvk: '1234', gebruiker: { naam: 'Fenna', email: 'fenna@example.com' } });
    assert.equal(r.status, 400);
    assert.equal(r.data.veld, 'kvk');
    r = await post('/api/beheer/partners', { naam: 'Fietsfabriek Noord', kvk: '12345678', gebruiker: { naam: 'Fenna', email: 'fenna@example.com' } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.partner.status, 'actief');
    r = await post(`/api/beheer/partners/${r.data.partner.id}/gebruikers`, { naam: 'Bo', email: 'bo@example.com' });
    assert.equal(r.status, 409);
    // De planner mag bedrijfsgegevens wijzigen, maar niet besluiten.
    assert.equal((await put(`/api/beheer/partners/${p.id}`, { plaats: 'Amsterdam' }, 'karin')).status, 200);
    assert.equal((await haal('/api/beheer/partners/999999', 'karin')).status, 404);
  });

  await t.test('kortingscodes: aanmaken, ongeldige invoer, een gebruikte code niet weggooien', async () => {
    for (const [body, veld] of [[{ code: 'a b', soort: 'procent', waarde: 10 }, 'code'], [{ code: 'ZOMER', soort: 'gratis', waarde: 10 }, 'soort'],
      [{ code: 'ZOMER', soort: 'procent', waarde: 150 }, 'waarde'], [{ code: 'ZOMER', soort: 'bedrag', waarde: 0 }, 'waarde'],
      [{ code: 'ZOMER', soort: 'procent', waarde: 10, geldig_van: '2026-12-01', geldig_tot: '2026-11-01' }, 'geldig_tot'],
      [{ code: 'ZOMER', soort: 'procent', waarde: 10, maximum: -1 }, 'maximum']]) {
      const r = await post('/api/beheer/kortingscodes', body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.data.veld, veld, JSON.stringify(body));
    }
    let r = await post('/api/beheer/kortingscodes', { code: 'welkom10', soort: 'procent', waarde: 10, maximum: 5, omschrijving: 'Nieuwe klanten' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const id = r.data.id;
    assert.equal(r.data.code, 'WELKOM10', 'in hoofdletters');
    assert.equal((await post('/api/beheer/kortingscodes', { code: 'WELKOM10', soort: 'procent', waarde: 5 })).status, 409, 'bestaat al');
    r = await haal('/api/beheer/kortingscodes', 'karin');
    assert.equal(r.data.kortingscodes.find(c => c.id === id).stand, 'geldig');
    // Gebruikt: niet meer weggooien, niet hernoemen, maximum niet onder het gebruik; wel uitzetten.
    await db.q('UPDATE kortingscodes SET gebruikt=3 WHERE id=$1', [id]);
    assert.equal((await weg(`/api/beheer/kortingscodes/${id}`)).status, 409);
    assert.equal((await put(`/api/beheer/kortingscodes/${id}`, { code: 'ANDERS' })).status, 409);
    r = await put(`/api/beheer/kortingscodes/${id}`, { maximum: 2 });
    assert.equal(r.status, 400);
    assert.equal(r.data.veld, 'maximum');
    assert.equal((await put(`/api/beheer/kortingscodes/${id}`, { actief: false })).status, 200);
    r = await haal('/api/beheer/kortingscodes');
    assert.equal(r.data.kortingscodes.find(c => c.id === id).stand, 'uit');
    // Een ongebruikte code mag weg.
    r = await post('/api/beheer/kortingscodes', { code: 'PROEF', soort: 'bedrag', waarde: 500 });
    assert.equal((await weg(`/api/beheer/kortingscodes/${r.data.id}`)).status, 200);
  });

  await t.test('garantie: afwijzen vraagt uitleg, toekennen maakt een nieuwe aanvraag (bron kantoor)', async () => {
    const [g1] = await db.q(`INSERT INTO garantieaanvragen (klant_id, aanvraag_id, omschrijving) VALUES ($1,$2,'De rem piept weer') RETURNING id`, [a1.klant_id, a1.id]);
    const [g2] = await db.q(`INSERT INTO garantieaanvragen (klant_id, aanvraag_id, omschrijving) VALUES ($1,$2,'Band weer lek') RETURNING id`, [a3.klant_id, a3.id]);
    let r = await haal('/api/beheer/garantie?status=open', 'karin');
    assert.equal(r.status, 200);
    r = await haal(`/api/beheer/garantie/${g1.id}`, 'karin');
    assert.equal(r.status, 200);
    assert.equal(r.data.garantie?.omschrijving ?? r.data.omschrijving, 'De rem piept weer');

    r = await post(`/api/beheer/garantie/${g2.id}/besluit`, { besluit: 'afwijzen' }, 'karin');
    assert.equal(r.status, 400);
    assert.equal(r.data.veld, 'uitleg');
    r = await post(`/api/beheer/garantie/${g2.id}/besluit`, { besluit: 'afwijzen', uitleg: 'Dit is een nieuwe lekke band, geen fout van ons.' }, 'karin');
    assert.equal(r.status, 200, JSON.stringify(r.data));

    r = await post(`/api/beheer/garantie/${g1.id}/besluit`, { besluit: 'toekennen', uitleg: 'We komen het kosteloos verhelpen.' }, 'karin');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const [g] = await db.q('SELECT status, nieuwe_aanvraag_id, beslist_door FROM garantieaanvragen WHERE id=$1', [g1.id]);
    assert.equal(g.status, 'goedgekeurd');
    assert.equal(g.beslist_door, 'Karin Kantoor');
    assert.ok(g.nieuwe_aanvraag_id);
    const [n] = await db.q('SELECT bron, garantie, klant_id, soort FROM aanvragen WHERE id=$1', [g.nieuwe_aanvraag_id]);
    assert.deepEqual(n, { bron: 'kantoor', garantie: true, klant_id: a1.klant_id, soort: 'op_locatie' });
    // De klant krijgt één mail over het besluit, niet ook nog "we hebben je aanvraag ontvangen" voor de nieuwe aanvraag.
    const ontvangst = await db.q(`SELECT soort FROM berichten WHERE aanvraag_id=$1 AND soort='aanvraag_ingediend'`, [g.nieuwe_aanvraag_id]);
    assert.equal(ontvangst.length, 0, 'geen aparte ontvangstmail bij een toegekende garantie');
    assert.equal((await post(`/api/beheer/garantie/${g1.id}/besluit`, { besluit: 'toekennen' }, 'karin')).status, 409, 'al besloten: geen tweede aanvraag');
    assert.equal((await post('/api/beheer/garantie/999999/besluit', { besluit: 'toekennen' }, 'karin')).status, 404);
  });

  await t.test('servicegebied: voorrijkosten per regio komen in berekenIndicatie', async () => {
    let r = await haal('/api/beheer/servicegebied', 'karin');
    assert.equal(r.status, 200);
    assert.equal(r.data.vastgesteld, null, 'nog voorbeeldbedragen');
    const algemeen = r.data.bedragen.voorrijkosten_cent;
    let ind = await prijs.berekenIndicatie({ soort: 'op_locatie', postcode: '1102CT' });
    assert.equal(ind.regels[0].bedrag_cent, algemeen);

    r = await put(`/api/beheer/servicegebied/regios/${regio.id}`, { voorrijkosten_cent: -5 });
    assert.equal(r.status, 400);
    r = await put(`/api/beheer/servicegebied/regios/${regio.id}`, { voorrijkosten_cent: 1995 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    ind = await prijs.berekenIndicatie({ soort: 'op_locatie', postcode: '1102CT' });
    assert.equal(ind.regels[0].bedrag_cent, 1995);
    assert.equal(ind.totaal_cent, 1995);
    r = await haal('/api/beheer/servicegebied/proef?postcode=1102%20CT', 'karin');
    assert.equal(r.data.uitkomsten.op_locatie.totaal_cent, 1995);
    assert.equal(r.data.regio.naam, 'Zuidoost');
    r = await haal('/api/beheer/servicegebied/proef?postcode=abc', 'karin');
    assert.equal(r.status, 400);
    assert.equal(r.data.veld, 'postcode');

    // Algemene bedragen: vastgesteld door kantoor.
    r = await put('/api/beheer/servicegebied/bedragen', { voorrijkosten_cent: 3495, fast_lane_cent: 'veel' });
    assert.equal(r.status, 400);
    assert.equal(r.data.veld, 'fast_lane_cent');
    r = await put('/api/beheer/servicegebied/bedragen', { voorrijkosten_cent: 3495 });
    assert.equal(r.status, 200);
    assert.equal(r.data.vastgesteld.door, 'Beheer');
    await put(`/api/beheer/servicegebied/regios/${regio.id}`, { voorrijkosten_cent: null });
    ind = await prijs.berekenIndicatie({ soort: 'op_locatie', postcode: '1102CT' });
    assert.equal(ind.regels[0].bedrag_cent, 3495, 'zonder eigen bedrag: het algemene');

    // Werkplaats: adres en openingstijden voor de e-mail.
    r = await put('/api/beheer/servicegebied/werkplaats', { adres: 'Kruitberg 5, Amsterdam', open: 'ma-vr 9-17 uur' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const o = await db.organisatie(1);
    assert.equal(o.instellingen.werkplaats_adres, 'Kruitberg 5, Amsterdam');
    assert.equal(o.instellingen.werkplaats_open, 'ma-vr 9-17 uur');
  });
});
