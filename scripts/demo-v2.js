// Voorbeeldgegevens voor Portaal v2, voor alle schermen:
//   DATABASE_URL=postgresql://.../planner_demo npm run demo2
// Vult een lege of bestaande demodatabase aan met: kantoorgebruikers (ook een met de tweede stap aan en een voor de
// werkplaats), twee actieve partners met een gebruiker en een aangemelde partner, kortingscodes, voorrijkosten op de
// regio's, tien klanten (twee met een account) met hun fietsen, een abonnement, achttien aanvragen in alle statussen en
// soorten (ook van een partner, met Fast Lane, met garantie en met foto's), werkplaatsfietsen in verschillende fases en
// een garantieaanvraag, en (sinds 0.22) twee monteurs met een rooster waarin de planner zelf de regio's kiest, met wachtende
// werkorders in vier buurten buiten Amsterdam. Opnieuw draaien geeft geen dubbelen: alles van dit script heeft een vaste sleutel (oud_id
// 'demo2-...', of het e-mailadres) en wat er al is wordt overgeslagen.
// Alle namen zijn verzonnen en alle e-mailadressen eindigen op @example.com. De adressen bestaan echt (openbare gebouwen
// en straten in Amsterdam, nagezocht bij PDOK) en hebben hun coördinaten erbij, zodat het script zonder internet werkt.
// Alleen voor een demo- of testdatabase: de naam van de database moet 'demo' of 'test' bevatten, of DEMO_TOEGESTAAN=1 staat
// aan (zo doet de lokale testopstelling van docker-compose.lokaal.yml het). Nooit op een database met echte gegevens.
import zlib from 'node:zlib';
import { init, q, sluit } from '../src/db.js';
import { hashWachtwoord, nieuwToken } from '../src/auth.js';
import { verberg } from '../src/totp.js';
import { nu, datumPlus, weekdag } from '../src/tijd.js';
import { vindOfMaakKlant, maakFiets, fietsenVan } from '../src/klanten.js';
import { zetWachtwoord } from '../src/accounts.js';
import { bewaarBijlage } from '../src/opslag.js';
import { beschikbareOpties, boekOptie } from '../src/planning.js';
import * as A from '../src/aanvragen.js';
import { draaiRonde } from '../src/dynamisch.js';
import { meldWachtlijst } from '../src/automaat.js';

const dbNaam = (() => { try { return new URL(process.env.DATABASE_URL || '').pathname.slice(1); } catch { return ''; } })();
if (!/demo|test/i.test(dbNaam) && process.env.DEMO_TOEGESTAAN !== '1') {
  console.error(`Niet uitgevoerd: dit script is alleen voor een demo- of testdatabase (naam met 'demo' of 'test'); nu: "${dbNaam || 'geen DATABASE_URL'}".`);
  process.exit(1);
}

await init();
const gemaakt = {};
const tel = wat => { gemaakt[wat] = (gemaakt[wat] || 0) + 1; };

// ---- Plaatjes: eenvoudige PNG's (een fiets als twee wielen en een frame op een gekleurde achtergrond) ----------------
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function blok(soort, data) {
  const lengte = Buffer.alloc(4); lengte.writeUInt32BE(data.length);
  const sd = Buffer.concat([Buffer.from(soort), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(sd));
  return Buffer.concat([lengte, sd, c]);
}
function fietsPlaatje(achtergrond, accent, w = 320, h = 220) {
  const rij = w * 3 + 1, raw = Buffer.alloc(rij * h);
  const wielen = [[95, 140], [225, 140]], r = 50;
  const lijn = (x, y, x1, y1, x2, y2) => { const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) < 4; };
  for (let y = 0; y < h; y++) {
    raw[y * rij] = 0;
    for (let x = 0; x < w; x++) {
      const wiel = wielen.some(([cx, cy]) => Math.abs(Math.hypot(x - cx, y - cy) - r) < 4);
      const frame = lijn(x, y, 95, 140, 150, 80) || lijn(x, y, 150, 80, 225, 140) || lijn(x, y, 150, 80, 160, 140) || lijn(x, y, 160, 140, 95, 140) || lijn(x, y, 150, 80, 200, 70) || lijn(x, y, 200, 70, 225, 140);
      const [cr, cg, cb] = wiel ? [20, 20, 20] : frame ? accent : achtergrond;
      raw.set([cr, cg, cb], y * rij + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), blok('IHDR', ihdr), blok('IDAT', zlib.deflateSync(raw)), blok('IEND', Buffer.alloc(0))]);
}
const ORANJE = [241, 140, 37], ZWART = [30, 30, 30];
const PLAATJES = [fietsPlaatje([246, 245, 243], ORANJE), fietsPlaatje([220, 235, 250], ZWART), fietsPlaatje([235, 245, 225], [27, 127, 78]), fietsPlaatje([250, 230, 225], [194, 50, 31])];
const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% Verzonnen aankoopnota voor de demo\ntrailer << /Root 1 0 R >>\n%%EOF\n');

// ---- De planner: regio's met voorrijkosten, werksoorten voor ophalen en afleveren, een monteur met ritten ---------------
if (!(await q('SELECT 1 FROM regios LIMIT 1')).length) {
  await q(`INSERT INTO regios (organisatie_id, naam, postcodes) VALUES (1,'Amsterdam Zuidoost en Oost','1090-1109'), (1,'Amsterdam Centrum, West en Zuid','1011-1089')`);
  tel("regio's");
}
// Voorrijkosten per regio (alleen waar nog niets is ingesteld): de eerste regio iets goedkoper, als voorbeeld.
const regios = await q('SELECT id FROM regios WHERE organisatie_id=1 ORDER BY id');
for (const [i, r] of regios.entries()) await q('UPDATE regios SET voorrijkosten_cent=COALESCE(voorrijkosten_cent, $2) WHERE id=$1', [r.id, i === 0 ? 2495 : 2995]);
await q(`INSERT INTO werksoorten (organisatie_id, code, naam, duur_min, soort) VALUES (1,'ophalen','Fiets ophalen',15,'ophalen'), (1,'afleveren','Fiets terugbrengen',15,'afleveren') ON CONFLICT DO NOTHING`);
let [monteur] = await q('SELECT id FROM monteurs WHERE organisatie_id=1 AND actief ORDER BY id LIMIT 1');
if (!monteur) { [monteur] = await q(`INSERT INTO monteurs (organisatie_id, naam, pincode) VALUES (1,'Demo Monteur A','1234') RETURNING id`); tel('monteurs'); }
for (let i = 1; i <= 14; i++) {
  const d = datumPlus(nu().datum, i);
  if ([0, 6].includes(weekdag(d))) continue;
  // Monteur A rijdt als vanouds vaste ritten door de stad (de eerste twee regio's); de buurten daarbuiten gaan dynamisch (zie onderaan).
  if ((await q('INSERT INTO ritten (organisatie_id, datum, monteur_id, regio_id, extra_regio_ids) VALUES (1,$1,$2,$3,$4) ON CONFLICT (datum, monteur_id) DO NOTHING RETURNING id',
    [d, monteur.id, regios[0]?.id ?? null, regios.slice(1, 2).map(r => r.id)])).length) tel('ritten');
}

// ---- Kantoor: een planner, een beheerder met de tweede stap, en de werkplaats ------------------------------------------
// Het TOTP-geheim van Tom is vast en staat hieronder, zodat iedereen die de demo bekijkt de code kan uitrekenen (of het
// geheim in een app zet). Alleen voor de demo: in het echt maakt de gebruiker zijn eigen geheim aan.
const DEMO_TOTP_GEHEIM = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
for (const [naam, email, rol, ww, tweestap] of [
  ['Karin Kantoor', 'karin@example.com', 'planner', 'demo-kantoor-1', false],
  ['Tom Tweestap', 'tom@example.com', 'beheerder', 'demo-kantoor-2', true],
  ['Wim Werkplaats', 'wim@example.com', 'werkplaats', 'demo-werkplaats', false],
]) {
  const r = await q(`INSERT INTO gebruikers (organisatie_id, naam, email, wachtwoord_hash, rol, totp_geheim, totp_actief) VALUES (1,$1,$2,$3,$4,$5,$6)
                     ON CONFLICT (email) DO NOTHING RETURNING id`, [naam, email, hashWachtwoord(ww), rol, tweestap ? verberg(DEMO_TOTP_GEHEIM) : null, tweestap]);
  if (r.length) tel('kantoorgebruikers');
}
// Het geheim staat versleuteld met een sleutel uit SESSION_SECRET (src/totp.js). Draai dit script daarom met dezelfde
// SESSION_SECRET als de planner; bij elke run wordt het opnieuw versleuteld, zodat een eerdere run met een ander geheim niet blijft hangen.
await q('UPDATE gebruikers SET totp_geheim=$2 WHERE email=$1 AND totp_actief', ['tom@example.com', verberg(DEMO_TOTP_GEHEIM)]);
if (!process.env.SESSION_SECRET) console.warn('Let op: SESSION_SECRET is niet gezet. De tweede stap van tom@example.com werkt alleen als de planner ook zonder SESSION_SECRET draait.');

// ---- Partners ---------------------------------------------------------------------------------------------------------
async function partnerMet(sleutel, naam, status, gebruiker) {
  let [p] = await q('SELECT id FROM partners WHERE oud_id=$1', [sleutel]);
  if (!p) {
    [p] = await q(`INSERT INTO partners (naam, kvk, contact_naam, contact_email, status, oud_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [naam, String(10000000 + Math.floor(Math.random() * 89999999)), gebruiker.naam, gebruiker.email, status, sleutel]);
    tel('partners');
  }
  let [g] = await q('SELECT id FROM partner_gebruikers WHERE email=$1', [gebruiker.email]);
  if (!g) {
    [g] = await q(`INSERT INTO partner_gebruikers (partner_id, naam, email, email_bevestigd_op) VALUES ($1,$2,$3,now()) RETURNING id`, [p.id, gebruiker.naam, gebruiker.email]);
    await zetWachtwoord('partner', g.id, gebruiker.wachtwoord);
    tel('partnergebruikers');
  }
  return { partner_id: p.id, gebruiker_id: g.id, naam: gebruiker.naam };
}
const ketting = await partnerMet('demo2-partner-1', 'Fietsenzaak De Ketting', 'actief', { naam: 'Petra Partner', email: 'petra@example.com', wachtwoord: 'demo-partner-1' });
const lease = await partnerMet('demo2-partner-2', 'Leasefiets Noord', 'actief', { naam: 'Lars Lease', email: 'lars@example.com', wachtwoord: 'demo-partner-2' });
await partnerMet('demo2-partner-3', 'Bakfietsverhuur Oost', 'aangevraagd', { naam: 'Bo Bakfiets', email: 'bo@example.com', wachtwoord: 'demo-partner-3' });

// ---- Kortingscodes ----------------------------------------------------------------------------------------------------
for (const [code, omschrijving, soort, waarde, van, tot, max, gebruikt] of [
  ['WELKOM10', 'Tien procent voor nieuwe klanten', 'procent', 10, null, null, null, 0],
  ['VOORJAAR', 'Vijf euro van de voorrijkosten in het voorjaar', 'bedrag', 500, '2026-12-01', '2027-05-31', 200, 12],
  ['ZOMER2026', 'Verlopen zomeractie', 'procent', 15, '2026-06-01', '2026-08-31', null, 48],
  ['BIJNAOP', 'Nog maar een paar keer te gebruiken', 'bedrag', 1000, null, null, 25, 24],
]) {
  if ((await q(`INSERT INTO kortingscodes (code, omschrijving, soort, waarde, geldig_van, geldig_tot, maximum, gebruikt) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
    [code, omschrijving, soort, waarde, van, tot, max, gebruikt])).length) tel('kortingscodes');
}

// ---- Klanten en fietsen -----------------------------------------------------------------------------------------------
const ADRES = {
  dam: { straat: 'Dam', huisnummer: '1', postcode: '1012JS', plaats: 'Amsterdam', lat: 52.37329259, lon: 4.8937175 },
  museum: { straat: 'Museumstraat', huisnummer: '1', postcode: '1071XX', plaats: 'Amsterdam', lat: 52.35994229, lon: 4.88538628 },
  arena: { straat: 'Johan Cruijff Boulevard', huisnummer: '1', postcode: '1101AX', plaats: 'Amsterdam', lat: 52.31375494, lon: 4.94052942 },
  anton: { straat: 'Anton de Komplein', huisnummer: '150', postcode: '1102CW', plaats: 'Amsterdam', lat: 52.31624077, lon: 4.95647541 },
  artis: { straat: 'Plantage Kerklaan', huisnummer: '38', postcode: '1018CZ', plaats: 'Amsterdam', lat: 52.36696148, lon: 4.91258158 },
  pietheine: { straat: 'Piet Heinkade', huisnummer: '1', postcode: '1019BR', plaats: 'Amsterdam', lat: 52.3781444, lon: 4.91313747 },
  overtoom: { straat: 'Overtoom', huisnummer: '301', postcode: '1054HW', plaats: 'Amsterdam', lat: 52.36014026, lon: 4.86569228 },
  middenweg: { straat: 'Middenweg', huisnummer: '72', postcode: '1097BS', plaats: 'Amsterdam', lat: 52.35115329, lon: 4.93351899 },
  java: { straat: 'Javaplein', huisnummer: '21', postcode: '1095CJ', plaats: 'Amsterdam', lat: 52.36355363, lon: 4.93989605 },
  stadion: { straat: 'Stadionplein', huisnummer: '20', postcode: '1076CM', plaats: 'Amsterdam', lat: 52.34438702, lon: 4.85565793 },
  ijdok: { straat: 'IJdok', huisnummer: '1', postcode: '1013MM', plaats: 'Amsterdam', lat: 52.38505567, lon: 4.89421295 },
  haarlem: { straat: 'Grote Markt', huisnummer: '2', postcode: '2011RD', plaats: 'Haarlem', lat: 52.38139151, lon: 4.63500291 },
};
const KLANTEN = {
  sanne: { naam: 'Sanne de Vries', email: 'sanne@example.com', telefoon: '0612345601', adres: 'java', wachtwoord: 'demo-klant-1', fietsen: [['Gazelle', 'Orange C7', 'stadsfiets', 'zwart'], ['Urban Arrow', 'Family', 'bakfiets', 'grijs']] },
  emily: { naam: 'Emily Carter', email: 'emily@example.com', telefoon: '0612345602', adres: 'ijdok', taal: 'en', wachtwoord: 'demo-klant-2', fietsen: [['VanMoof', 'S5', 'e-bike', 'donkergrijs']] },
  daan: { naam: 'Daan Bakker', email: 'daan@example.com', telefoon: '0612345603', adres: 'dam', fietsen: [['Batavus', 'Finez', 'e-bike', 'blauw']] },
  fatima: { naam: 'Fatima El Amrani', email: 'fatima@example.com', telefoon: '0612345604', adres: 'middenweg', fietsen: [['Cortina', 'U4', 'stadsfiets', 'groen'], ['Giant', 'Escape', 'hybride', 'wit']] },
  noor: { naam: 'Noor Jansen', email: 'noor@example.com', telefoon: '0612345605', adres: 'museum', fietsen: [['Sparta', 'Pick-Up', 'stadsfiets', 'rood']] },
  bram: { naam: 'Bram Visser', email: 'bram@example.com', telefoon: '0612345606', adres: 'artis', fietsen: [['Trek', 'FX 3', 'racefiets', 'zwart']] },
  lisa: { naam: 'Lisa Smit', email: 'lisa@example.com', telefoon: '0612345607', adres: 'pietheine', fietsen: [['Babboe', 'Curve', 'bakfiets', 'naturel']] },
  mohamed: { naam: 'Mohamed Yilmaz', email: 'mohamed@example.com', telefoon: '0612345608', adres: 'stadion', fietsen: [['Stromer', 'ST3', 'speed pedelec', 'zilver']] },
  ruud: { naam: 'Ruud Rijnders', email: 'ruud@example.com', telefoon: '0612345609', adres: 'overtoom', zakelijk: true, bedrijfsnaam: 'Koeriersdienst Rijnders', fietsen: [['Bullitt', 'Cargo', 'bakfiets', 'oranje'], ['Bullitt', 'Cargo', 'bakfiets', 'oranje']] },
  joris: { naam: 'Joris de Graaf', email: 'joris@example.com', telefoon: '0612345610', adres: 'anton', fietsen: [['Gazelle', 'Paris', 'kinderfiets', 'blauw']] },
};
const klant = {};
for (const [sleutel, k] of Object.entries(KLANTEN)) {
  const rij = await vindOfMaakKlant({ ...k, ...ADRES[k.adres], whatsapp_toestemming: true });
  if (rij.nieuw) tel('klanten');
  await q('UPDATE klanten SET oud_id=COALESCE(oud_id, $2), email_bevestigd_op=COALESCE(email_bevestigd_op, now()) WHERE id=$1', [rij.id, `demo2-${sleutel}`]);
  if (k.wachtwoord && !rij.wachtwoord_hash) { await zetWachtwoord('klant', rij.id, k.wachtwoord); tel('accounts'); }
  if (!(await fietsenVan(rij.id)).length) for (const [merk, model, type, kleur] of k.fietsen) { await maakFiets(rij.id, { merk, model, type, kleur }); tel('fietsen'); }
  klant[sleutel] = { ...rij, fietsen: await fietsenVan(rij.id) };
}
// Abonnementen.
for (const [k, plan, bron, extern] of [['sanne', 'Onderhoud Plus', 'kantoor', null], ['emily', 'Lease all-in', 'plugandpay', 'PNP-DEMO-0001']]) {
  if (!(await q('SELECT 1 FROM abonnementen WHERE klant_id=$1', [klant[k].id])).length) {
    await q(`INSERT INTO abonnementen (klant_id, plan, status, bron, extern_id, sinds) VALUES ($1,$2,'actief',$3,$4,'2026-03-01')`, [klant[k].id, plan, bron, extern]);
    tel('abonnementen');
  }
}

// ---- Aanvragen ----------------------------------------------------------------------------------------------------------
const KANTOOR = { door: 'Karin Kantoor', rol: 'kantoor' };
const fietsVan = (k, i = 0, klacht) => ({ fiets_id: klant[k].fietsen[i]?.id, merk: klant[k].fietsen[i]?.merk, model: klant[k].fietsen[i]?.model, type: klant[k].fietsen[i]?.type, klacht });
const formulier = (k, soort, fietsen, over = {}) => ({
  soort, klant: { naam: klant[k].naam, email: klant[k].email, telefoon: klant[k].telefoon, zakelijk: klant[k].zakelijk, bedrijfsnaam: klant[k].bedrijfsnaam },
  adres: soort === 'werkplaats' ? {} : ADRES[KLANTEN[k].adres], fietsen, whatsapp_toestemming: true, taal: KLANTEN[k].taal || 'nl', ...over,
});
async function fotos(aanvraag, n, { pdfErbij = false } = {}) {
  for (let i = 0; i < n; i++) await bewaarBijlage(PLAATJES[(aanvraag.id + i) % PLAATJES.length], { aanvraagId: aanvraag.id, naam: `foto-${i + 1}.png`, door: aanvraag.naam, rol: 'klant' });
  if (pdfErbij) await bewaarBijlage(pdf, { aanvraagId: aanvraag.id, naam: 'aankoopnota.pdf', door: aanvraag.naam, rol: 'klant' });
}
const fases = async (a, per) => { for (const [i, lijst] of per.entries()) for (const f of lijst) await A.zetFase(a.fietsen[i].id, f, { door: 'Wim Werkplaats', rol: 'werkplaats' }); };
const keur = (a, over = {}) => A.zetStatus(a.id, 'goedgekeurd', { ...KANTOOR, ...over });

/** Eén aanvraag: alleen als hij er nog niet is (oud_id). `daarna` zet hem in de gewenste stand. `minuten`: zo lang geleden binnengekomen. */
async function aanvraag(sleutel, invoer, opties, minuten, daarna = async () => {}) {
  const oud = `demo2-${sleutel}`;
  if ((await q('SELECT 1 FROM aanvragen WHERE oud_id=$1', [oud])).length) return;
  const a = await A.maakAanvraag(invoer, opties);
  await q(`UPDATE aanvragen SET oud_id=$2, aangemaakt_op=now() - make_interval(mins => $3), bijgewerkt_op=now() - make_interval(mins => $3) WHERE id=$1`, [a.id, oud, minuten]);
  await q(`UPDATE aanvraag_logboek SET op=now() - make_interval(mins => $2) WHERE aanvraag_id=$1 AND soort='aangemaakt'`, [a.id, minuten]);
  await daarna(a);
  tel('aanvragen');
}
const alsKlant = k => ({ bron: 'klant', klantId: KLANTEN[k].wachtwoord ? klant[k].id : null });
const alsPartner = p => ({ bron: 'partner', rol: 'partner', door: p.naam, partner: p });

// Nieuw binnen: wacht op beoordeling.
await aanvraag('a01', formulier('sanne', 'op_locatie', [fietsVan('sanne', 0, 'Achterrem piept en remt slecht; de remkabel lijkt los te zitten.')], { fast_lane: true, kortingscode: 'WELKOM10', klant_opmerking: 'Ik werk thuis, bel gerust aan.' }), alsKlant('sanne'), 25, a => fotos(a, 2));
await aanvraag('a02', formulier('daan', 'op_locatie', [fietsVan('daan', 0, 'Accu laadt niet meer op, lampje knippert rood.')]), alsKlant('daan'), 190, a => fotos(a, 1));
await aanvraag('a03', formulier('fatima', 'ophalen_brengen', [fietsVan('fatima', 0, 'Versnellingen slaan over.'), fietsVan('fatima', 1, 'Voorwiel slingert.')]), alsKlant('fatima'), 70);
await aanvraag('a04', formulier('emily', 'werkplaats', [fietsVan('emily', 0, 'Motor makes a grinding noise since the last repair.')], { garantie: true, klant_opmerking: 'Repaired by you in October.' }), alsKlant('emily'), 400, a => fotos(a, 1, { pdfErbij: true }));
await aanvraag('a05', { ...formulier('joris', 'op_locatie', [{ merk: 'Gazelle', type: 'kinderfiets', klacht: 'Ketting eraf en zijwieltjes los.' }]), klant: { naam: 'Kees Klant', email: 'kees.klant@example.com', telefoon: '0612345699' }, adres: ADRES.anton, instructies: 'Klant van De Ketting; sleutel ligt bij de buren op 152.' },
  alsPartner(ketting), 15);
await aanvraag('a06', formulier('ruud', 'op_locatie', [fietsVan('ruud', 0, 'Jaarlijkse onderhoudsbeurt.'), fietsVan('ruud', 1, 'Jaarlijkse onderhoudsbeurt.')], { instructies: 'Zakelijke klant, factuur op naam van het bedrijf.', duur_min: 90 }), { bron: 'kantoor', ...KANTOOR }, 45);

// In afwachting.
await aanvraag('a07', formulier('lisa', 'op_locatie', [fietsVan('lisa', 0, 'Huif gescheurd en trapas kraakt.')]), alsKlant('lisa'), 2 * 1440,
  a => A.zetStatus(a.id, 'afwachting', { ...KANTOOR, afwachting_reden: 'onderdelen', reden: 'Nieuwe huif besteld bij Babboe, levertijd een week.' }));
await aanvraag('a08', formulier('mohamed', 'op_locatie', [fietsVan('mohamed', 0, 'Foutcode op het display.')]), alsKlant('mohamed'), 3 * 1440,
  a => A.zetStatus(a.id, 'afwachting', { ...KANTOOR, afwachting_reden: 'informatie', reden: 'Welke foutcode precies? Gevraagd om een foto van het display.' }));

// Goedgekeurd, op locatie: de klant kiest zelf, en een die al is ingepland.
await aanvraag('a09', formulier('noor', 'op_locatie', [fietsVan('noor', 0, 'Band lek achter.')]), alsKlant('noor'), 1440, async a => {
  await keur(a);
  await A.maakWerkorderVoorAanvraag(a.id, { stuur_planlink: false }, 'Karin Kantoor');
});
await aanvraag('a10', formulier('bram', 'op_locatie', [fietsVan('bram', 0, 'Derailleur afstellen, ketting vervangen.')], { fast_lane: true }), alsKlant('bram'), 1500, async a => {
  await keur(a);
  const wo = await A.maakWerkorderVoorAanvraag(a.id, { stuur_planlink: false }, 'Karin Kantoor');
  const [optie] = await beschikbareOpties(wo).catch(() => []);
  if (optie) await boekOptie(wo.id, optie.datum, optie.tijdvak);
});

// Goedgekeurd, werkplaats: fietsen in verschillende fases.
await aanvraag('a11', formulier('ruud', 'werkplaats', [fietsVan('ruud', 0, 'Remmen vervangen.'), fietsVan('ruud', 1, 'Naaf maakt geluid.'), { merk: 'Bullitt', type: 'bakfiets', klacht: 'Bak losgeraakt.' }]),
  alsPartner(lease), 4 * 1440, async a => { await keur(a); await fases(a, [['ingenomen'], ['ingenomen', 'diagnose'], ['ingenomen', 'diagnose', 'wacht_op_onderdelen']]); });
await aanvraag('a12', formulier('fatima', 'werkplaats', [fietsVan('fatima', 1, 'Spaken gebroken.')]), alsKlant('fatima'), 3 * 1440,
  async a => { await keur(a); await fases(a, [['ingenomen', 'diagnose', 'in_reparatie']]); });
await aanvraag('a13', formulier('mohamed', 'werkplaats', [fietsVan('mohamed', 0, 'Nieuwe banden.')], { fast_lane: true }), alsKlant('mohamed'), 2 * 1440,
  async a => { await keur(a); await fases(a, [['ingenomen', 'diagnose', 'in_reparatie', 'klaar']]); });
await aanvraag('a14', formulier('joris', 'werkplaats', [fietsVan('joris', 0, 'Trapper afgebroken.')]), alsKlant('joris'), 1440, keur); // verwacht: nog niet binnen

// Goedgekeurd, ophalen en brengen: opgehaald en in reparatie.
await aanvraag('a15', formulier('lisa', 'ophalen_brengen', [fietsVan('lisa', 0, 'Grote beurt.')]), alsKlant('lisa'), 5 * 1440, async a => {
  await keur(a);
  const wo = await A.maakWerkorderVoorAanvraag(a.id, { soort: 'ophalen', stuur_planlink: false }, 'Karin Kantoor');
  await q(`UPDATE werkorders SET status='afgerond' WHERE id=$1`, [wo.id]);
  await A.werkorderAfgerond(wo.id);
  await fases(a, [['ingenomen', 'diagnose', 'in_reparatie']]);
});

// Afgewezen, geannuleerd, afgerond.
await aanvraag('a16', { ...formulier('daan', 'op_locatie', [fietsVan('daan', 0, 'Fiets stuk in Haarlem.')]), adres: ADRES.haarlem }, { bron: 'kantoor', ...KANTOOR }, 6 * 1440,
  a => A.zetStatus(a.id, 'afgewezen', { ...KANTOOR, reden: 'Dit adres ligt buiten ons werkgebied. Je kunt je fiets naar onze werkplaats brengen.' }));
await aanvraag('a17', formulier('noor', 'op_locatie', [fietsVan('noor', 0, 'Licht doet het niet.')]), alsKlant('noor'), 7 * 1440,
  a => A.zetStatus(a.id, 'geannuleerd', { ...KANTOOR, reden: 'Klant heeft het zelf opgelost.' }));
await aanvraag('a18', formulier('sanne', 'op_locatie', [fietsVan('sanne', 1, 'Rem van de bak afstellen.')]), alsKlant('sanne'), 20 * 1440, async a => {
  await keur(a);
  const wo = await A.maakWerkorderVoorAanvraag(a.id, { stuur_planlink: false }, 'Karin Kantoor');
  await q(`UPDATE werkorders SET status='afgerond' WHERE id=$1`, [wo.id]);
  await A.werkorderAfgerond(wo.id);
});
await aanvraag('a19', formulier('emily', 'werkplaats', [fietsVan('emily', 0, 'Annual service.')]), alsKlant('emily'), 40 * 1440,
  async a => { await keur(a); await fases(a, [['ingenomen', 'diagnose', 'in_reparatie', 'klaar', 'opgehaald']]); });

// Een garantieaanvraag op de afgeronde reparatie van Sanne.
const [eerder] = await q(`SELECT id FROM aanvragen WHERE oud_id='demo2-a18'`);
if (eerder && !(await q('SELECT 1 FROM garantieaanvragen WHERE aanvraag_id=$1', [eerder.id])).length) {
  await q(`INSERT INTO garantieaanvragen (klant_id, aanvraag_id, fiets_id, omschrijving) VALUES ($1,$2,$3,$4)`,
    [klant.sanne.id, eerder.id, klant.sanne.fietsen[1]?.id ?? null, 'De rem van de bak piept weer, twee weken na de reparatie.']);
  tel('garantieaanvragen');
}

// ---- Dynamisch plannen (0.22): de planner zet zelf een rit open waar genoeg werkorders wachten -----------------------------
// Twee monteurs met een rooster zonder vaste regio, vier buurten buiten de stad, en werkorders die daar op een rit wachten.
// De namen en straten zijn verzonnen; de coördinaten zijn het midden van de buurt, bij benadering (niet nagezocht).
const BUURTEN = [
  { naam: 'Amstelveen', postcodes: '1180-1189', postcode: '1181', plaats: 'Amstelveen', lat: 52.3030, lon: 4.8590, aantal: 6, dagen: 3 },
  { naam: 'Diemen en Duivendrecht', postcodes: '1110-1115', postcode: '1111', plaats: 'Diemen', lat: 52.3410, lon: 4.9620, aantal: 3, dagen: 2 },
  { naam: 'Hoofddorp', postcodes: '2130-2135', postcode: '2132', plaats: 'Hoofddorp', lat: 52.3030, lon: 4.6890, aantal: 2, dagen: 1 },
  { naam: 'Zaandam', postcodes: '1500-1509', postcode: '1506', plaats: 'Zaandam', lat: 52.4390, lon: 4.8260, aantal: 2, dagen: 9 },
];
const DYN_NAMEN = ['Noor Demo', 'Ravi Voorbeeld', 'Fenna Proef', 'Joris Test', 'Mila Demo', 'Daan Voorbeeld', 'Yara Proef', 'Sem Test', 'Lotte Demo', 'Finn Voorbeeld', 'Saar Proef', 'Luuk Test', 'Evi Demo'];
if (!(await q(`SELECT 1 FROM werkorders WHERE extern_ref LIKE 'demo2-dyn-%' LIMIT 1`)).length) {
  for (const [naam, pincode, dagen] of [['Demo Monteur B', '2345', [1, 2, 3, 4, 5]], ['Demo Monteur C', '3456', [2, 4]]]) {
    let [m] = await q('SELECT id FROM monteurs WHERE organisatie_id=1 AND naam=$1', [naam]);
    if (!m) { [m] = await q('INSERT INTO monteurs (organisatie_id, naam, pincode) VALUES (1,$1,$2) RETURNING id', [naam, pincode]); tel('monteurs'); }
    for (const dag of dagen) await q('INSERT INTO weekindeling (organisatie_id, monteur_id, weekdag, dynamisch) VALUES (1,$1,$2,true) ON CONFLICT (monteur_id, weekdag) DO NOTHING', [m.id, dag]);
  }
  // Stonden er al ritten zonder regio (van `npm run demo`, het oudere demoscript)? Daar past iedereen in, dus dan zou er
  // nooit een rit open hoeven. Die krijgen de twee stadsregio's, net als de ritten van Monteur A hierboven.
  if (regios.length) await q(`UPDATE ritten SET regio_id=$1, extra_regio_ids=$2 WHERE organisatie_id=1 AND regio_id IS NULL AND extra_regio_ids='{}' AND NOT dynamisch AND status='open' AND datum >= $3`,
    [regios[0].id, regios.slice(1, 2).map(r => r.id), nu().datum]);
  const [reparatie] = await q(`SELECT id, duur_min FROM werksoorten WHERE organisatie_id=1 AND code='reparatie'`);
  let nr = 0;
  for (const b of BUURTEN) {
    if (!(await q('SELECT 1 FROM regios WHERE organisatie_id=1 AND naam=$1', [b.naam])).length) { await q('INSERT INTO regios (organisatie_id, naam, postcodes, voorrijkosten_cent) VALUES (1,$1,$2,3495)', [b.naam, b.postcodes]); tel("regio's"); }
    for (let i = 0; i < b.aantal; i++) {
      const naam = DYN_NAMEN[nr % DYN_NAMEN.length]; nr++;
      await q(
        `INSERT INTO werkorders (organisatie_id, extern_ref, klant_naam, email, straat, huisnummer, postcode, plaats, lat, lon, werksoort_id, omschrijving, duur_min, status, token, prioriteit, aangemaakt_op)
         VALUES (1,$1,$2,$3,'Voorbeeldstraat',$4,$5,$6,$7,$8,$9,$10,$11,'planbaar',$12,$13, now() - make_interval(days => $14, hours => $15))`,
        [`demo2-dyn-${nr}`, naam, `dyn${nr}@example.com`, String(10 + nr), `${b.postcode}${'ABCDEFGH'[i]}${'KLMNPRST'[i]}`, b.plaats, b.lat + (i - 1) * 0.0021, b.lon + ((i * 7) % 5 - 2) * 0.0028,
          reparatie?.id ?? null, ['Trapondersteuning valt weg', 'Remmen afstellen', 'Lekke achterband', 'Accu laadt niet', 'Versnelling hapert', 'Onderhoudsbeurt'][i % 6], reparatie?.duur_min ?? 45, nieuwToken(),
          b.naam === 'Amstelveen' && i === 0 ? 1 : 0, b.dagen - Math.min(i, b.dagen), i]);
      tel('wachtende werkorders');
    }
  }
  // De planner kijkt één keer: Amstelveen heeft genoeg voor een rit, de andere buurten nog niet.
  const uit = await draaiRonde(1, { aanleiding: 'hand', door: 'demo' });
  if (uit.opengezet) { gemaakt['ritten (dynamisch opengezet)'] = uit.opengezet; await meldWachtlijst(1); }
}

const telling = Object.fromEntries((await q(`SELECT status, count(*)::int AS n FROM aanvragen WHERE oud_id LIKE 'demo2-%' GROUP BY status ORDER BY status`)).map(r => [r.status, r.n]));
console.log(`\nToegevoegd: ${Object.entries(gemaakt).map(([k, n]) => `${n} ${k}`).join(', ') || 'niets (alles stond er al)'}.`);
console.log(`Aanvragen van de demo per status: ${JSON.stringify(telling)}`);
console.log(`
Inloggen in de demo (planner gestart met PORTAAL_BRON=eigen of zonder PORTAAL_BRON, en met dezelfde SESSION_SECRET als dit script):
  Kantoor            /beheer       wachtwoord = ADMIN_PASSWORD (gedeeld, zonder tweede stap)
                                   karin@example.com / demo-kantoor-1 (planner)
  Kantoor, 2e stap   /beheer       tom@example.com / demo-kantoor-2 (beheerder), daarna de code bij geheim ${DEMO_TOTP_GEHEIM}
                                   (node -e "import('./src/totp.js').then(t => console.log(t.code('${DEMO_TOTP_GEHEIM}')))")
  Werkplaats         /werkplaats   wim@example.com / demo-werkplaats (inloggen via POST /api/beheer/login)
  Klant              /account      sanne@example.com / demo-klant-1, emily@example.com / demo-klant-2 (Engels)
  Partner            /partner      petra@example.com / demo-partner-1 (De Ketting), lars@example.com / demo-partner-2 (Leasefiets Noord),
                                   bo@example.com / demo-partner-3 (aangemeld, nog geen rechten)
  Monteur            /monteur      zoals in de planner (Demo Monteur A: 1234; B: 2345 en C: 3456 hebben een rooster zonder vaste regio)
`);
await sluit();
