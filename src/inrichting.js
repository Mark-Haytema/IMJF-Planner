// De inrichting van IkMaakJeFiets zoals die op 16-11-2026 in Bumbal stond: zones, soorten werk, tijdvakken en sluittijden.
// Draaien met `npm run inrichting`. Veilig om te herhalen: bestaande regio's en werksoorten met dezelfde naam of code
// worden bijgewerkt, de rest blijft staan. Monteurs en ritten maak je zelf aan.
import { q, organisatie } from './db.js';

const uur = (u, m = 0) => u * 60 + m;
const TIJDVAKKEN = [
  { code: 'ochtend', label: '09:00 - 14:00', van: uur(9), tot: uur(14) },
  { code: 'middag', label: '12:00 - 18:00', van: uur(12), tot: uur(18) },
  { code: 'ochtend_ma', label: '10:00 - 14:00', van: uur(10), tot: uur(14), standaard: false },   // maandag begint een uur later
  { code: 'dag', label: '10:00 - 18:00', van: uur(10), tot: uur(18), standaard: false },          // ophalen en afleveren
];
// Sluittijden per weekdag van vandaag (0 = zondag): voor dit tijdstip is `voor` dagen verder de eerste dag, daarna `na`.
export const REGELS_REPARATIE = {
  per_dag: { 1: ['ochtend_ma', 'middag'], 2: ['ochtend', 'middag'], 3: ['ochtend', 'middag'], 4: ['ochtend', 'middag'], 5: ['ochtend', 'middag'] },
  sluiting: { 1: { min: uur(19), voor: 1, na: 2 }, 2: { min: uur(19), voor: 1, na: 2 }, 3: { min: uur(19), voor: 1, na: 2 }, 4: { min: uur(19), voor: 1, na: 4 },
    5: { min: uur(19), voor: 3, na: 4 }, 6: { min: uur(18), voor: 2, na: 3 }, 0: { min: uur(19), voor: 1, na: 2 } },
  max_dagen: 14,
};
export const REGELS_TRANSPORT = {
  per_dag: { 1: ['dag'], 2: ['dag'], 3: ['dag'], 4: ['dag'], 5: ['dag'] },
  sluiting: { 1: { min: uur(22), voor: 1, na: 2 }, 2: { min: uur(18), voor: 1, na: 2 }, 3: { min: uur(22), voor: 1, na: 2 }, 4: { min: uur(22), voor: 1, na: 4 },
    5: { min: uur(22), voor: 3, na: 4 }, 6: { min: uur(22), voor: 3, na: 3 }, 0: { min: uur(22), voor: 2, na: 2 } },
  max_dagen: 14,
};
const ZONES = {
  'Zone A': '1000-1109, 1110-1165, 1166-1188, 1190-1199, 1349-1399',
  'Zone B1': '1931-1991, 1412-1461, 1500-1567, 1901-2199, 1141-1165',
  'Zone B2': '3400-3499, 3500-3599, 3600-3699, 3700-3799, 3800-3899, 3900-4132, 1200-1411',
  'Zone B3': '1600-1699, 1700-1739, 1740-1779, 1756-1780, 1800-1899',   // in Bumbal stond hier "1780 - 1756"
  'Zuid-Holland': '2200-3111',
  Zeeland: '4200-4700',
  Overig: '3101-3309, 4201-9999',
};
const WERKSOORTEN = [
  { code: 'reparatie', naam: 'Maintenance & Repair', duur_min: 45, soort: 'stop', regels: null },   // volgt de standaardregels
  { code: 'ophalen', naam: 'Fiets ophalen', duur_min: 20, soort: 'ophalen', regels: REGELS_TRANSPORT },
  { code: 'afleveren', naam: 'Fiets afleveren', duur_min: 20, soort: 'afleveren', regels: REGELS_TRANSPORT },
];
const INSTELLINGEN = {
  tijdvakken: TIJDVAKKEN, regels: REGELS_REPARATIE, sluit_uur: 19, max_dagen_vooruit: 14, herinnering_dagen: 1,
  standaard_duur_min: 45, pauze_min: 0, laad_start_min: 10, laad_eind_min: 10, akkoord_verplicht: 1, bedankmail: 1,
};

export async function richtIn(orgId = 1) {
  await organisatie(orgId);
  await q(`UPDATE organisaties SET instellingen = COALESCE(instellingen, '{}'::jsonb) || $2::jsonb WHERE id=$1`, [orgId, JSON.stringify(INSTELLINGEN)]);
  for (const [naam, postcodes] of Object.entries(ZONES)) {
    const [bestaat] = await q('SELECT id FROM regios WHERE organisatie_id=$1 AND naam=$2', [orgId, naam]);
    if (bestaat) await q('UPDATE regios SET postcodes=$2 WHERE id=$1', [bestaat.id, postcodes]);
    else await q('INSERT INTO regios (organisatie_id, naam, postcodes) VALUES ($1,$2,$3)', [orgId, naam, postcodes]);
  }
  for (const w of WERKSOORTEN) {
    await q(`INSERT INTO werksoorten (organisatie_id, code, naam, duur_min, soort, regels) VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (organisatie_id, code) DO UPDATE SET naam=$3, duur_min=$4, soort=$5, regels=$6`, [orgId, w.code, w.naam, w.duur_min, w.soort, w.regels ? JSON.stringify(w.regels) : null]);
  }
  if (!(await q('SELECT 1 FROM voertuigen WHERE organisatie_id=$1', [orgId])).length) await q(`INSERT INTO voertuigen (organisatie_id, naam, kenteken) VALUES ($1,'IMJF Bus 1','VRX66S')`, [orgId]);
  return { regios: Object.keys(ZONES).length, werksoorten: WERKSOORTEN.length };
}
