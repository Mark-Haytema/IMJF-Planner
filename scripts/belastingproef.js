// Belastingproef: vult een lege database met een realistische maand (3 monteurs, ~30 werkorders per dag)
// en meet hoe lang de klant op zijn planpagina wacht en hoe lang optimaliseren duurt.
// Gebruik een aparte database:  DATABASE_URL=postgresql://.../planner_proef node scripts/belastingproef.js
import { init, q, sluit } from '../src/db.js';
import { beschikbareOpties, kiesOptie, optimaliseerRit, verdeelDag } from '../src/planning.js';
import { motorStatus } from '../src/rekenmotor.js';
import { nu, datumPlus, weekdag } from '../src/tijd.js';
import { nieuwToken } from '../src/auth.js';

if (!/proef|test/.test(process.env.DATABASE_URL || '')) { console.error('Gebruik een database met "proef" of "test" in de naam; deze proef vult hem met nepdata.'); process.exit(1); }
const PER_DAG = Number(process.env.PER_DAG || 30), DAGEN = Number(process.env.DAGEN || 20);
let zaad = 42; const rnd = () => (zaad = (zaad * 1664525 + 1013904223) % 4294967296) / 4294967296;
const ms = async fn => { const t = performance.now(); const uit = await fn(); return [Math.round(performance.now() - t), uit]; };

await init();
if ((await q('SELECT count(*)::int AS n FROM werkorders'))[0].n) { console.error('De database is niet leeg.'); process.exit(1); }
for (const naam of ['Proef A', 'Proef B', 'Proef C']) await q(`INSERT INTO monteurs (organisatie_id, naam, pincode) VALUES (1,$1,'0000')`, [naam]);
const monteurs = await q('SELECT id FROM monteurs ORDER BY id');
const dagen = [];
for (let d = datumPlus(nu().datum, 2); dagen.length < DAGEN; d = datumPlus(d, 1)) if (![0, 6].includes(weekdag(d))) dagen.push(d);
for (const d of dagen) for (const m of monteurs) await q(`INSERT INTO ritten (organisatie_id, datum, monteur_id, start_min, eind_min, pauze_min) VALUES (1,$1,$2,510,1110,30)`, [d, m.id]);
await q(`UPDATE organisaties SET instellingen = instellingen || '{"max_dagen_vooruit": 60}'::jsonb`).catch(() => {});

console.log(`Rekenmotor: ${JSON.stringify(await motorStatus())}`);
console.log(`${dagen.length} werkdagen, ${monteurs.length} monteurs, doel ${PER_DAG} werkorders per dag\n`);
const wacht = [], vol = [];
let n = 0, geplaatst = 0, geenPlek = 0;
for (const dag of dagen) {
  for (let i = 0; i < PER_DAG; i++) {
    // Adressen verspreid over Amsterdam en omstreken (ruwweg 14 bij 12 km rond het centrum).
    const lat = 52.37 + (rnd() - 0.5) * 0.11, lon = 4.90 + (rnd() - 0.5) * 0.2, duur = [20, 30, 30, 45, 60][Math.floor(rnd() * 5)];
    const [wo] = await q(`INSERT INTO werkorders (organisatie_id, extern_ref, klant_naam, postcode, lat, lon, duur_min, status, token) VALUES (1,$1,$2,'1000AA',$3,$4,$5,'planbaar',$6) RETURNING *`,
      [`P-${++n}`, `Proefklant ${n}`, lat, lon, duur, nieuwToken()]);
    const [t, opties] = await ms(() => beschikbareOpties(wo));
    wacht.push(t);
    const wens = rnd() < 0.5 ? 'ochtend' : 'middag';
    const keus = opties.find(o => o.datum === dag && o.tijdvak === wens) || opties.find(o => o.datum === dag);
    if (!keus) { geenPlek++; continue; }
    try { await kiesOptie(wo.id, keus.datum, keus.tijdvak); geplaatst++; } catch { geenPlek++; }
  }
  const [{ k }] = await q(`SELECT count(*)::int AS k FROM werkorders w JOIN ritten r ON r.id=w.rit_id WHERE r.datum=$1`, [dag]);
  vol.push(k);
  if (dagen.indexOf(dag) % 5 === 0) console.log(`${dag}: ${k} afspraken op de dag, laatste wachttijd planpagina ${wacht.at(-1)} ms`);
}
const srt = [...wacht].sort((a, b) => a - b), p = f => srt[Math.floor(srt.length * f)];
console.log(`\nPlanpagina (alle dagen en tijdvakken doorrekenen): mediaan ${p(0.5)} ms, 95% onder ${p(0.95)} ms, traagste ${srt.at(-1)} ms`);
console.log(`Geplaatst: ${geplaatst} van ${n}; geen plek op de gewenste dag: ${geenPlek}. Gemiddeld ${Math.round(vol.reduce((a, b) => a + b, 0) / vol.length)} afspraken per dag (max ${Math.max(...vol)}).`);
const ritten = await q('SELECT id FROM ritten WHERE datum=$1', [dagen[0]]);
const [tOpt] = await ms(async () => { for (const r of ritten) await optimaliseerRit(r.id); });
const [tVerdeel, uit] = await ms(() => verdeelDag(dagen[0]));
const stops = await q(`SELECT r.monteur_id, count(*)::int AS n, count(*) FILTER (WHERE w.volgorde IS NULL)::int AS zonder FROM werkorders w JOIN ritten r ON r.id=w.rit_id WHERE r.datum=$1 GROUP BY 1 ORDER BY 1`, [dagen[0]]);
console.log(`Eerste dag optimaliseren (3 ritten): ${tOpt} ms; verdelen over monteurs: ${tVerdeel} ms -> ${JSON.stringify(uit).slice(0, 200)}`);
console.log(`Stops per monteur: ${stops.map(s => `${s.n}${s.zonder ? ` (${s.zonder} zonder plek)` : ''}`).join(', ')}`);
await sluit();
