// Wat de planner zelf bijhoudt: ritten openzetten volgens de vaste weekindeling,
// en klanten op de wachtlijst een seintje geven zodra er plek is.
import { q, organisatie } from './db.js';
import { nu, datumPlus, weekdag, feestdag } from './tijd.js';
import { beschikbareOpties } from './planning.js';
import { stuurKlantbericht } from './berichten.js';
import { log } from './logboek.js';

export async function isAfwezig(monteurId, datum) {
  const [{ n }] = await q('SELECT count(*)::int AS n FROM afwezigheid WHERE monteur_id=$1 AND $2::date BETWEEN van AND tot', [monteurId, datum]);
  return n > 0;
}

/**
 * Zet ritten open volgens de vaste weekindeling, van morgen tot het ingestelde aantal weken vooruit.
 * Feestdagen en dagen waarop de monteur afwezig is worden overgeslagen; bestaande ritten blijven ongemoeid.
 */
export async function vulWeekindeling(orgId = 1) {
  const o = await organisatie(orgId);
  const weken = o.instellingen.weken_vooruit;
  if (!(weken > 0)) return 0;
  const regels = await q('SELECT w.* FROM weekindeling w JOIN monteurs m ON m.id = w.monteur_id WHERE w.organisatie_id=$1 AND m.actief', [orgId]);
  if (!regels.length) return 0;
  const vandaag = nu().datum;
  const dicht = new Set((await q('SELECT datum FROM geblokkeerd WHERE organisatie_id=$1 AND datum >= $2', [orgId, vandaag])).map(x => x.datum));
  let gemaakt = 0;
  for (let d = datumPlus(vandaag, 1); d <= datumPlus(vandaag, Math.round(weken * 7)); d = datumPlus(d, 1)) {
    if (feestdag(d) || dicht.has(d)) continue;
    for (const r of regels.filter(x => x.weekdag === weekdag(d) && (x.weken === 'alle' || (x.weken === 'even') === (weeknummer(d) % 2 === 0)))) {
      if (await isAfwezig(r.monteur_id, d)) continue;
      const nieuw = await q(
        `INSERT INTO ritten (organisatie_id, datum, monteur_id, regio_id, start_min, eind_min, alleen_zakelijk, pauze_min, werk, extra_regio_ids, voertuig_id, naam)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (datum, monteur_id) DO NOTHING RETURNING id`,
        [orgId, d, r.monteur_id, r.regio_id, r.start_min, r.eind_min, r.alleen_zakelijk, r.pauze_min, r.werk, r.extra_regio_ids, r.voertuig_id, r.naam]);
      gemaakt += nieuw.length;
    }
  }
  return gemaakt;
}

/** Klanten die om een seintje vroegen krijgen één e-mail zodra er voor hen een moment te kiezen is. */
export async function meldWachtlijst(orgId = 1) {
  const wachtenden = await q(
    `SELECT * FROM werkorders WHERE organisatie_id=$1 AND status='planbaar' AND lat IS NOT NULL
        AND wachtlijst_sinds IS NOT NULL AND wachtlijst_gemeld_op IS NULL ORDER BY wachtlijst_sinds`, [orgId]);
  let gemeld = 0;
  for (const wo of wachtenden) {
    if (!(await beschikbareOpties(wo)).length) continue;
    await q('UPDATE werkorders SET wachtlijst_gemeld_op=now() WHERE id=$1', [wo.id]);
    await stuurKlantbericht(wo, 'plek');
    await log(wo.id, 'Seintje gestuurd: er is plek vrijgekomen');
    gemeld++;
  }
  return gemeld;
}

/** Beide na elkaar; gebruikt door de uurronde en na wijzigingen in ritten of weekindeling. */
export async function werkPlanningBij(orgId = 1) {
  const ritten = await vulWeekindeling(orgId);
  const seintjes = await meldWachtlijst(orgId);
  return { ritten, seintjes };
}

/** ISO-weeknummer (week 1 bevat de eerste donderdag van het jaar), voor ritten die om de week rijden. */
export function weeknummer(datum) {
  const d = new Date(datum + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}
