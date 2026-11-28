// Zet een complete testdag klaar voor VANDAAG, zodat je monteur-pagina en track & trace direct kunt proberen:
//   npm run testdag            (of: docker compose -f docker-compose.lokaal.yml exec planner node scripts/testdag.js)
// Maakt een monteur "Testmonteur" (pincode 1111), een rit voor vandaag die nu begint, vijf verzonnen
// werkorders in Amsterdam Zuidoost, berekent de route en zet de rit vast. Opnieuw draaien begint opnieuw.
// De tijdvakken van deze testwerkorders lopen van nu tot middernacht, zodat het op elk moment van de dag werkt.
import { init, q, sluit, organisatie } from '../src/db.js';
import { nu, minTekst } from '../src/tijd.js';
import { nieuwToken } from '../src/auth.js';
import { optimaliseerRit, zetVast } from '../src/planning.js';
import { volgUrl, basisUrl } from '../src/berichten.js';

await init();
const o = await organisatie(1);
const n = nu();
if (n.min > 23 * 60) { console.log('Het is na 23:00; er is vandaag te weinig tijd over voor een testdag. Probeer het morgen.'); await sluit(); process.exit(1); }

let [m] = await q(`SELECT * FROM monteurs WHERE naam='Testmonteur'`);
if (!m) [m] = await q(`INSERT INTO monteurs (organisatie_id, naam, pincode) VALUES (1,'Testmonteur','1111') RETURNING *`);

// Vorige testdag van vandaag opruimen.
const [oud] = await q('SELECT id FROM ritten WHERE monteur_id=$1 AND datum=$2', [m.id, n.datum]);
if (oud) {
  await q('DELETE FROM werkorders WHERE rit_id=$1', [oud.id]);
  await q('DELETE FROM ritten WHERE id=$1', [oud.id]);
}
await q(`DELETE FROM werkorders WHERE extern_ref LIKE 'TEST-%' AND rit_id IS NULL`);
await q('DELETE FROM posities WHERE monteur_id=$1', [m.id]);

const start = n.min;
const [rit] = await q(
  `INSERT INTO ritten (organisatie_id, datum, monteur_id, start_min, eind_min, pauze_min, status, auto_verwerkt) VALUES (1,$1,$2,$3,1439,0,'gesloten',true) RETURNING *`,
  [n.datum, m.id, start]);

const adressen = [
  ['Testklant Bijlmerdreef', 'Bijlmerdreef', '100', '1102CT', 52.3186, 4.9545],
  ['Testklant Hoogoorddreef', 'Hoogoorddreef', '5', '1101BA', 52.3120, 4.9440],
  ['Testklant Gooiseweg', 'Gooiseweg', '10', '1104AA', 52.3090, 4.9790],
  ['Testklant Karspeldreef', 'Karspeldreef', '8', '1101CJ', 52.3075, 4.9560],
  ['Testklant Daalwijkdreef', 'Daalwijkdreef', '47', '1103AD', 52.3225, 4.9660],
];
const tv = o.instellingen.tijdvakken[0];
for (const [i, a] of adressen.entries()) {
  await q(
    `INSERT INTO werkorders (organisatie_id, extern_ref, klant_naam, email, telefoon, straat, huisnummer, postcode, plaats, lat, lon, omschrijving, duur_min,
            status, token, rit_id, tijdvak_code, venster_van, venster_tot)
     VALUES (1,$1,$2,$3,'0600000000',$4,$5,$6,'Amsterdam',$7,$8,'Testklus',5,'dag_gekozen',$9,$10,$11,$12,1439)`,
    [`TEST-${n.datum}-${i + 1}`, a[0], `testklant${i + 1}@example.com`, a[1], a[2], a[3], a[4], a[5], nieuwToken(), rit.id, tv.code, start]);
}

const uit = await optimaliseerRit(rit.id);
if (uit.nietToegewezen.length) { console.log(`Let op: ${uit.nietToegewezen.length} testwerkorders passen niet meer in vandaag.`); await sluit(); process.exit(1); }
await zetVast(rit.id);

const stops = await q('SELECT * FROM werkorders WHERE rit_id=$1 ORDER BY volgorde', [rit.id]);
console.log(`\nTestdag klaar (route berekend met ${uit.motor}, ${uit.reis_min} min rijden, klaar rond ${minTekst(uit.terug_min)}).\n`);
console.log(`Monteur-pagina:  ${basisUrl()}/monteur   ->  Testmonteur, pincode 1111`);
console.log(`Planbord:        ${basisUrl()}/beheer    ->  kies de dag van vandaag\n`);
console.log('Track & trace per klant, in rijvolgorde:');
for (const s of stops) console.log(`  ${s.volgorde}. ${s.klant_naam.padEnd(26)} ${volgUrl(s)}`);
console.log('\nZelf rijden: log in op de monteur-pagina en meld de stops af.');
console.log('Of laat de monteur gesimuleerd rijden:  npm run simuleer\n');
await new Promise(klaar => setTimeout(klaar, 1500)); // statusmeldingen naar het portaal eerst laten uitgaan
await sluit();
