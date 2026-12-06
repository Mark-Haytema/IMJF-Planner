// Zet de inrichting van IkMaakJeFiets klaar zoals die in Bumbal stond.  npm run inrichting
import { init, sluit } from '../src/db.js';
import { richtIn } from '../src/inrichting.js';

await init();
const uit = await richtIn();
console.log(`Klaar: ${uit.regios} zones, ${uit.werksoorten} soorten werk, tijdvakken en sluittijden ingesteld.`);
console.log('Voeg nu monteurs toe en leg onder Ritten het werkrooster vast (per monteur de werkdagen; de planner kiest zelf de zones, of kies ze per dag vast).');
await sluit();
