// Portaal v2: berichten rond een aanvraag (src/aanvraagberichten.js) en de bescherming van een bestaande klantkaart.
// Zonder mailserver: de berichten komen in de tabel `berichten` met de status 'niet verzonden (geen SMTP ingesteld)'.
// Draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const heeftDb = !!process.env.DATABASE_URL;
process.env.SESSION_SECRET = 'test-geheim';
process.env.BASE_URL = 'https://planner.example';
delete process.env.SMTP_URL;
delete process.env.PORTAL_WEBHOOK_URL;
for (const d of ['WILMAR', 'MONEYBIRD', 'PAYNL', 'PLUGANDPAY', 'AIRCALL', 'GA4']) delete process.env[`INTEGRATIE_${d}`];
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'imjf-uploads-'));
process.env.UPLOAD_MAP = UPLOADS;

let db, A, K, B;
const ADRES = { straat: 'Bijlmerdreef', huisnummer: '100', postcode: '1102 CT', plaats: 'Amsterdam', lat: 52.3186, lon: 4.9545 };
const formulier = (over = {}) => ({
  soort: 'werkplaats', klant: { naam: 'Sanne de Vries', email: 'sanne@example.com', telefoon: '06-12345678' },
  fietsen: [{ merk: 'Gazelle', model: 'Orange', type: 'stadsfiets', klacht: 'Achterrem piept' }], ...over,
});
const berichten = id => db.q('SELECT soort, aan, onderwerp, tekst, status FROM berichten WHERE aanvraag_id=$1 ORDER BY id', [id]);

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  const tijd = await import('../src/tijd.js');
  await db.db().query(`DROP TABLE IF EXISTS integratie_log, eenmalige_codes, abonnementen, kortingscodes, memos, aanvraag_logboek, bijlagen, garantieaanvragen,
    aanvraag_fietsen, aanvragen, partner_gebruikers, partners, fietsen, klanten, proeftickets, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen,
    toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE;
    DROP SEQUENCE IF EXISTS aanvraag_nummer`);
  tijd.zetKlok('2026-11-16T10:00');
  await db.init();
  [A, K, B] = await Promise.all(['aanvragen', 'klanten', 'aanvraagberichten'].map(m => import(`../src/${m}.js`)));
});
after(async () => {
  if (!heeftDb) return;
  await db.sluit();
  fs.rmSync(UPLOADS, { recursive: true, force: true });
});

test('v2: berichten rond een aanvraag', { skip: !heeftDb && 'geen DATABASE_URL' }, async t => {
  await t.test('werkplaats: bevestiging, je kunt brengen, en klaar pas als alle fietsen klaar zijn', async () => {
    const a = await A.maakAanvraag(formulier({ fietsen: [{ merk: 'Gazelle', klacht: 'Rem' }, { merk: 'Cortina', model: 'U4', klacht: 'Band' }] }), { bron: 'klant' });
    let b = await berichten(a.id);
    assert.deepEqual(b.map(x => [x.soort, x.aan, x.onderwerp, x.status]), [['aanvraag_ingediend', 'sanne@example.com', 'We hebben je aanvraag ontvangen', 'niet verzonden (geen SMTP ingesteld)']]);
    assert.match(b[0].tekst, /^Hoi Sanne,/);
    assert.ok(b[0].tekst.includes(a.nummer) && b[0].tekst.includes(`https://planner.example/status/${a.token}`), 'nummer en link naar de statuspagina');

    const goed = await A.zetStatus(a.id, 'goedgekeurd', { door: 'Karin' });
    assert.equal(goed.klant_bericht, 'niet verzonden (geen SMTP ingesteld)');
    b = await berichten(a.id);
    assert.equal(b.at(-1).onderwerp, 'Je kunt je fiets brengen');

    const fietsen = await db.q('SELECT id FROM aanvraag_fietsen WHERE aanvraag_id=$1 ORDER BY id', [a.id]);
    const naarKlaar = async id => { let r; for (const f of ['ingenomen', 'diagnose', 'in_reparatie', 'klaar']) r = await A.zetFase(id, f, { door: 'Wim' }); return r; };
    assert.equal((await naarKlaar(fietsen[0].id)).klant_bericht, null, 'één van de twee klaar: nog geen bericht');
    assert.equal((await naarKlaar(fietsen[1].id)).klant_bericht, 'niet verzonden (geen SMTP ingesteld)');
    b = await berichten(a.id);
    assert.equal(b.at(-1).onderwerp, 'Je fietsen staan klaar');
    assert.match(b.at(-1).tekst, /Gazelle en Cortina U4 zijn klaar/);
    assert.ok(!b.at(-1).tekst.includes('/status/'), 'bij klaar geen link: er valt niets meer te volgen');
    assert.equal((await B.berichtenVanAanvraag(a.id)).length, 3);
  });

  await t.test('het adres en de openingstijden van de werkplaats komen uit de instellingen', async () => {
    await db.q(`UPDATE organisaties SET instellingen = instellingen || '{"werkplaats_adres":"Lemelerbergweg 48, Amsterdam","werkplaats_open":"maandag tot en met vrijdag van 9 tot 17 uur"}' WHERE id=1`);
    const a = await A.maakAanvraag(formulier({ klant: { naam: 'Emily Clark', email: 'emily@example.com', telefoon: '0612345678' }, taal: 'en' }), { bron: 'klant' });
    await A.zetStatus(a.id, 'goedgekeurd', { door: 'Karin' });
    const b = await berichten(a.id);
    assert.deepEqual(b.map(x => x.onderwerp), ['We have received your request', 'You can bring your bike']);
    assert.match(b[1].tekst, /The address: Lemelerbergweg 48, Amsterdam/);
    assert.match(b[1].tekst, /Opening hours: maandag/);
  });

  await t.test('op locatie: geen eigen bericht bij goedkeuren (de planlink komt van de planner); wel bij afwachting, afwijzen en annuleren', async () => {
    const a = await A.maakAanvraag(formulier({ soort: 'op_locatie', adres: ADRES }), { bron: 'klant' });
    assert.equal((await A.zetStatus(a.id, 'afwachting', { door: 'Karin', afwachting_reden: 'anders', reden: 'Kun je een foto van de versnelling sturen?' })).klant_bericht, 'niet verzonden (geen SMTP ingesteld)');
    assert.equal((await A.zetStatus(a.id, 'goedgekeurd', { door: 'Karin' })).klant_bericht, null);
    assert.equal((await A.zetStatus(a.id, 'geannuleerd', { door: 'Karin', reden: 'Op verzoek van de klant' })).klant_bericht, 'niet verzonden (geen SMTP ingesteld)');
    const b = await berichten(a.id);
    assert.deepEqual(b.map(x => x.soort), ['aanvraag_ingediend', 'aanvraag_afwachting', 'aanvraag_geannuleerd']);
    assert.match(b[1].tekst, /Kun je een foto van de versnelling sturen\?/);

    const c = await A.maakAanvraag(formulier({ soort: 'op_locatie', adres: ADRES }), { bron: 'klant' });
    await A.zetStatus(c.id, 'afgewezen', { door: 'Karin', reden: 'Dit type fiets repareren we niet.' });
    assert.match((await berichten(c.id)).at(-1).tekst, /De reden: Dit type fiets repareren we niet\./);
  });

  await t.test('uit te zetten, en zonder e-mailadres geen bericht', async () => {
    await db.q(`UPDATE organisaties SET instellingen = instellingen || '{"aanvraag_berichten":0}' WHERE id=1`);
    const a = await A.maakAanvraag(formulier(), { bron: 'klant' });
    assert.deepEqual(await berichten(a.id), []);
    await db.q(`UPDATE organisaties SET instellingen = instellingen || '{"aanvraag_berichten":1}' WHERE id=1`);
    const zonder = await A.maakAanvraag(formulier({ klant: { naam: 'Balieklant', telefoon: '0612345678' } }), { bron: 'kantoor', rol: 'kantoor', door: 'Karin' });
    assert.deepEqual(await berichten(zonder.id), []);
    assert.equal(await B.stuurAanvraagbericht(999999, 'ingediend'), null, 'een onbekende aanvraag gooit niet');
  });

  await t.test('partner: geen bevestiging, wel bericht aan de contactpersoon bij een besluit', async () => {
    const [p] = await db.q(`INSERT INTO partners (organisatie_id, naam, status) VALUES (1, 'De Ketting', 'actief') RETURNING id`);
    const [g] = await db.q(`INSERT INTO partner_gebruikers (partner_id, naam, email) VALUES ($1, 'Petra Jansen', 'petra@example.com') RETURNING id`, [p.id]);
    const a = await A.maakAanvraag(formulier({ klant: { naam: 'Eindklant Bos', email: 'bos@example.com', telefoon: '0612345678' } }), { bron: 'partner', partner: { partner_id: p.id, gebruiker_id: g.id } });
    assert.deepEqual(await berichten(a.id), [], 'de partner ziet de werkorder in het portaal');
    await A.zetStatus(a.id, 'afgewezen', { door: 'Karin', reden: 'Dubbel aangemeld.' });
    const [b] = await berichten(a.id);
    assert.deepEqual([b.aan, b.onderwerp], ['petra@example.com', `Werkorder ${a.nummer} is afgewezen`]);
    assert.ok(b.tekst.includes('https://planner.example/partner') && !b.tekst.includes('/status/'), 'link naar het partnerportaal, niet naar de statuspagina van de klant');
  });

  await t.test('een bestaande klantkaart wordt via het openbare formulier of een partner niet aangevuld; door kantoor wel', async () => {
    const voor = await K.vindOfMaakKlant({ email: 'kaart@example.com', naam: 'Kaart Houder' });
    assert.deepEqual([voor.telefoon, voor.whatsapp_toestemming], [null, false]);
    // Iemand anders vult het e-mailadres in met een eigen telefoonnummer en vinkt WhatsApp aan.
    const a = await A.maakAanvraag(formulier({ klant: { naam: 'Iemand Anders', email: 'kaart@example.com', telefoon: '0611111111' }, whatsapp_toestemming: true }), { bron: 'klant' });
    let k = await K.klantBijEmail('kaart@example.com');
    assert.deepEqual([k.naam, k.telefoon, k.whatsapp_toestemming], ['Kaart Houder', null, false], 'de klantkaart is niet aangeraakt');
    assert.deepEqual([a.klant_id ?? a.klant?.id, a.telefoon], [k.id, '0611111111'], 'de aanvraag hangt wel aan de klant en houdt zijn eigen gegevens');
    await A.maakAanvraag(formulier({ klant: { naam: 'Kaart Houder', email: 'kaart@example.com', telefoon: '0622222222' } }), { bron: 'kantoor', rol: 'kantoor', door: 'Karin' });
    k = await K.klantBijEmail('kaart@example.com');
    assert.equal(k.telefoon, '0622222222', 'kantoor vult een lege telefoon wel aan');
  });
});

// De aanhef is in alle mails de voornaam (planner en v2 gelijk); een aanspreekvorm vooraan geeft de hele naam.
test('aanhef: voornaam, ook in de mails van de planner', async () => {
  const { voornaam } = await import('../src/berichten.js');
  assert.equal(voornaam('Nina Nieuw'), 'Nina');
  assert.equal(voornaam('  Jan   de  Vries '), 'Jan');
  assert.equal(voornaam('Dhr. Jansen'), 'Dhr. Jansen');
  assert.equal(voornaam('fam de Vries'), 'fam de Vries');
  assert.equal(voornaam('Mevrouw Bakker'), 'Mevrouw Bakker');
  assert.equal(voornaam('Mark'), 'Mark');
  assert.equal(voornaam(''), '');
  assert.equal(voornaam(null), '');
});

// Ophalen en brengen: de mail om het terugbrengen te plannen zegt ook dat de fiets klaar is (een aparte "klaar"-mail
// komt er bij deze soort niet); de bevestiging zegt waarvoor de afspraak is.
test('ophalen en brengen: terugbreng-mail meldt dat de fiets klaar is', { skip: !heeftDb && 'geen DATABASE_URL' }, async () => {
  for (const soort of ['ophalen', 'afleveren']) await db.q("INSERT INTO werksoorten (organisatie_id, code, naam, soort, duur_min) VALUES (1, $1, $1, $1, 15) ON CONFLICT DO NOTHING", [soort]);
  const a = await A.maakAanvraag(formulier({ soort: 'ophalen_brengen', adres: ADRES, klant: { naam: 'Nina Nieuw', email: 'nina@example.com' } }), { bron: 'kantoor', rol: 'kantoor', door: 'Karin' });
  await A.zetStatus(a.id, 'goedgekeurd', { door: 'Karin', rol: 'kantoor' });
  const haal = await A.maakWerkorderVoorAanvraag(a.id, {}, 'Karin');
  const terug = await A.maakWerkorderVoorAanvraag(a.id, { soort: 'afleveren' }, 'Karin');
  const mails = await db.q('SELECT werkorder_id, onderwerp, tekst FROM berichten WHERE werkorder_id = ANY($1) ORDER BY id', [[haal.id, terug.id]]);
  const h = mails.find(m => m.werkorder_id === haal.id), t = mails.find(m => m.werkorder_id === terug.id);
  assert.equal(h.onderwerp, 'Plan jouw afspraak eenvoudig in!');
  assert.match(h.tekst, /^Hoi Nina,\n\nJe kunt nu zelf een dag en tijdvak kiezen voor het ophalen van je fiets:/);
  assert.equal(t.onderwerp, 'Je fiets is klaar: kies wanneer we hem terugbrengen');
  assert.match(t.tekst, /Goed nieuws: je fiets is klaar\. Je kunt nu zelf een dag en tijdvak kiezen voor het bezorgen van je fiets:/);
  // Kantoor ziet bij de aanvraag ook de berichten van de planner over de werkorders (niet alleen die van de aanvraag zelf).
  const bij = await B.berichtenVanAanvraag(a.id);
  assert.deepEqual(bij.map(b => b.onderwerp), [t.onderwerp, h.onderwerp, 'We hebben je aanvraag ontvangen']);
  assert.equal(bij[0].werkorder, `${a.nummer}-T`);
});
