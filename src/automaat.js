// Wat de planner zelf bijhoudt: ritten openzetten (volgens vaste regels in het rooster, en sinds 0.22 dynamisch: zie
// src/dynamisch.js), en klanten op de wachtlijst een seintje geven zodra er plek is.
import { q, organisatie } from './db.js';
import { nu, datumPlus, weekdag, feestdag } from './tijd.js';
import { beschikbareOpties } from './planning.js';
import { stuurKlantbericht } from './berichten.js';
import { log } from './logboek.js';
import { draaiRonde, naWijziging } from './dynamisch.js';

export async function isAfwezig(monteurId, datum) {
  const [{ n }] = await q('SELECT count(*)::int AS n FROM afwezigheid WHERE monteur_id=$1 AND $2::date BETWEEN van AND tot', [monteurId, datum]);
  return n > 0;
}

/**
 * Zet ritten open volgens de vaste regels in het rooster (een monteur die op een weekdag altijd dezelfde regio rijdt), van
 * morgen tot het ingestelde aantal weken vooruit. Werkdagen waarop de planner zelf de regio kiest (`dynamisch`) doen hier niet mee.
 * Feestdagen en dagen waarop de monteur afwezig is worden overgeslagen; bestaande ritten blijven ongemoeid.
 */
export async function vulWeekindeling(orgId = 1) {
  const o = await organisatie(orgId);
  const weken = o.instellingen.weken_vooruit;
  if (!(weken > 0)) return 0;
  const regels = await q('SELECT w.* FROM weekindeling w JOIN monteurs m ON m.id = w.monteur_id WHERE w.organisatie_id=$1 AND m.actief AND NOT w.dynamisch', [orgId]);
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
    // Lopen er twee rondes tegelijk, dan stuurt alleen de eerste het bericht.
    if (!(await q('UPDATE werkorders SET wachtlijst_gemeld_op=now() WHERE id=$1 AND wachtlijst_gemeld_op IS NULL RETURNING id', [wo.id])).length) continue;
    await stuurKlantbericht(wo, 'plek');
    await log(wo.id, 'Seintje gestuurd: er is plek vrijgekomen');
    gemeld++;
  }
  return gemeld;
}

/**
 * Alles na elkaar: de vaste ritten, een seintje voor wie nu kan kiezen, het dynamisch openzetten en dan nog een keer de
 * seintjes. Gebruikt door de uurronde (aanleiding 'uur') en na wijzigingen in ritten, rooster of afwezigheid ('wijziging').
 * `ritten` telt de ritten uit vaste regels, `opengezet` de ritten die de planner zelf opende.
 */
export async function werkPlanningBij(orgId = 1, aanleiding = 'uur') {
  const ritten = await vulWeekindeling(orgId);
  let seintjes = await meldWachtlijst(orgId);
  let dynamisch = null;
  try {
    dynamisch = aanleiding === 'wijziging' ? await naWijziging(orgId) : await draaiRonde(orgId, { aanleiding });
  } catch (e) {
    console.error('Dynamisch openzetten mislukt:', e.message);
    await q('INSERT INTO fouten (plek, tekst, detail) VALUES ($1,$2,$3)', ['dynamisch openzetten', String(e.message).slice(0, 500), String(e.stack || '').slice(0, 4000)]).catch(() => {});
  }
  if (dynamisch?.opengezet && dynamisch.seintjes == null) seintjes += await meldWachtlijst(orgId);
  else if (dynamisch?.seintjes) seintjes += dynamisch.seintjes;
  return { ritten, seintjes, opengezet: dynamisch?.opengezet || 0, dynamisch };
}

/** ISO-weeknummer (week 1 bevat de eerste donderdag van het jaar), voor ritten die om de week rijden. */
export function weeknummer(datum) {
  const d = new Date(datum + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}
