// Vult een lege database met voorbeeldgegevens om de planner uit te proberen:
//   npm run demo
// Maakt twee monteurs, twee regio's, ritten voor de komende twee weken en acht werkorders.
// De namen en adressen zijn verzonnen; de coördinaten liggen in Amsterdam.
import { init, q, sluit } from '../src/db.js';
import { nu, datumPlus, weekdag } from '../src/tijd.js';
import { slaWerkorderOp } from '../src/routes/portaal.js';
import { planUrl } from '../src/berichten.js';

await init();
const [{ n }] = await q('SELECT count(*)::int AS n FROM monteurs');
if (n > 0) {
  console.log('Er staan al monteurs in de database; demo-gegevens zijn niet opnieuw toegevoegd.');
  await sluit();
  process.exit(0);
}

const [m1] = await q(`INSERT INTO monteurs (organisatie_id, naam, pincode, vaardigheden) VALUES (1,'Demo Monteur A','1234','{e-bike}') RETURNING id`);
const [m2] = await q(`INSERT INTO monteurs (organisatie_id, naam, pincode) VALUES (1,'Demo Monteur B','5678') RETURNING id`);
const [zo] = await q(`INSERT INTO regios (organisatie_id, naam, postcodes) VALUES (1,'Amsterdam Zuidoost en Oost','1090-1109') RETURNING id`);
const [ce] = await q(`INSERT INTO regios (organisatie_id, naam, postcodes) VALUES (1,'Amsterdam Centrum, West en Zuid','1011-1089') RETURNING id`);
await q(`INSERT INTO werksoorten (organisatie_id, code, naam, duur_min, vaardigheden) VALUES (1,'ebike','E-bike reparatie',60,'{e-bike}'), (1,'band','Band plakken of vervangen',30,'{}') ON CONFLICT DO NOTHING`);

const vandaag = nu().datum;
let ritten = 0;
for (let i = 1; i <= 14; i++) {
  const d = datumPlus(vandaag, i);
  const wd = weekdag(d);
  if (wd === 0 || wd === 6) continue;
  // Monteur A rijdt om en om Zuidoost en Centrum; monteur B rijdt di en do alle regio's.
  await q('INSERT INTO ritten (organisatie_id, datum, monteur_id, regio_id) VALUES (1,$1,$2,$3)', [d, m1.id, wd % 2 ? zo.id : ce.id]);
  ritten++;
  if (wd === 2 || wd === 4) { await q('INSERT INTO ritten (organisatie_id, datum, monteur_id) VALUES (1,$1,$2)', [d, m2.id]); ritten++; }
}

const klanten = [
  ['Demo Klant 1', 'Bijlmerdreef', '100', '1102CT', 52.3186, 4.9545, 'reparatie'],
  ['Demo Klant 2', 'Hoogoorddreef', '5', '1101BA', 52.3120, 4.9440, 'band'],
  ['Demo Klant 3', 'Gooiseweg', '10', '1104AA', 52.3090, 4.9790, 'ebike'],
  ['Demo Klant 4', 'Middenweg', '200', '1098AV', 52.3470, 4.9390, 'reparatie'],
  ['Demo Klant 5', 'Linnaeusstraat', '50', '1093EM', 52.3600, 4.9260, 'band'],
  ['Demo Klant 6', 'Overtoom', '300', '1054JC', 52.3605, 4.8620, 'reparatie'],
  ['Demo Klant 7', 'Ceintuurbaan', '150', '1072GC', 52.3530, 4.8950, 'ebike'],
  ['Demo Klant 8', 'Haarlemmerdijk', '80', '1013JG', 52.3840, 4.8880, 'band'],
];
console.log(`\n${ritten} ritten opengezet. Planlinks van de voorbeeldklanten:\n`);
for (const [i, k] of klanten.entries()) {
  const wo = await slaWerkorderOp({
    referentie: `DEMO-${i + 1}`, klant: { naam: k[0], email: `klant${i + 1}@example.com`, telefoon: '0600000000' },
    adres: { straat: k[1], huisnummer: k[2], postcode: k[3], plaats: 'Amsterdam', lat: k[4], lon: k[5] }, werksoort: k[6],
  });
  console.log(`  ${k[0]}: ${planUrl(wo)}`);
}
console.log('\nMonteur-pagina: /monteur  (Demo Monteur A = pincode 1234, Demo Monteur B = 5678)');
console.log('Planbord:       /beheer   (wachtwoord = ADMIN_PASSWORD)\n');
await sluit();
