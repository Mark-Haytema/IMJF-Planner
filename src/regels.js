// Boekregels: welke tijdvakken mag een klant kiezen, en vanaf welke dag?
// De regels staan bij een werksoort (bv. ophalen en afleveren) of, als die geen eigen regels heeft, bij de instellingen.
// Zonder regels geldt het eenvoudige model: alle standaardtijdvakken, elke dag, sluiten op het sluituur van de dag ervoor.
//
// regels = {
//   per_dag:  { "1": ["ochtend_laat", "middag"], "2": ["ochtend", "middag"], ... }   // weekdag van de afspraak (0 = zondag); ontbreekt een dag, dan is hij dicht
//   sluiting: { "1": { min: 1140, voor: 1, na: 2 }, ... }                             // weekdag van vandaag: voor 19:00 is morgen de eerste dag, daarna overmorgen
//   max_dagen: 14
// }
import { datumPlus, weekdag } from './tijd.js';

export const SOORTEN = { stop: 'Op locatie', ophalen: 'Ophalen', afleveren: 'Afleveren' };
/** Past dit soort werk op een rit die voor 'alles', 'stop' of 'transport' (ophalen en afleveren) is opengezet? */
export const pastOpRit = (ritWerk, soort = 'stop') => !ritWerk || ritWerk === 'alles' || (ritWerk === 'stop' ? soort === 'stop' : soort !== 'stop');

export function regelsVoor(inst, werksoort = null) {
  const r = werksoort?.regels || inst.regels || {};
  const register = inst.tijdvakken || [];
  const standaard = register.filter(t => t.standaard !== false).map(t => t.code);
  const sluit = n => r.sluiting?.[weekdag(n.datum)] || { min: inst.sluit_uur * 60, voor: inst.min_dagen_vooruit, na: inst.min_dagen_vooruit + 1 };
  return {
    /** De tijdvakken die op deze datum te kiezen zijn. */
    tijdvakken: datum => (r.per_dag ? r.per_dag[weekdag(datum)] || [] : standaard).map(c => register.find(t => t.code === c)).filter(Boolean),
    /** Alle tijdvakken die deze regels kennen, voor de kolommen op de klantpagina. */
    alle: () => register.filter(t => (r.per_dag ? Object.values(r.per_dag).some(l => l.includes(t.code)) : t.standaard !== false)),
    /** De eerste dag die nu nog te boeken (en te verzetten) is. */
    eersteDag: n => { const s = sluit(n); return datumPlus(n.datum, n.min < s.min ? s.voor : s.na); },
    laatsteDag: n => datumPlus(n.datum, r.max_dagen ?? inst.max_dagen_vooruit),
  };
}

/** Controleert en schoont regels die van het scherm of uit een script komen. Geeft null voor "geen eigen regels". */
export function schoonRegels(regels, inst) {
  if (!regels || typeof regels !== 'object') return null;
  const codes = new Set(inst.tijdvakken.map(t => t.code));
  const uit = {};
  if (regels.per_dag) {
    uit.per_dag = {};
    for (let d = 0; d < 7; d++) {
      const lijst = (regels.per_dag[d] || []).map(String).filter(c => codes.has(c));
      if (lijst.length) uit.per_dag[d] = lijst;
    }
  }
  if (regels.sluiting) {
    uit.sluiting = {};
    for (let d = 0; d < 7; d++) {
      const s = regels.sluiting[d];
      if (!s) continue;
      const min = Number(s.min), voor = Number(s.voor), na = Number(s.na);
      if (!(min >= 0 && min <= 1440) || !(voor >= 0 && voor <= 14) || !(na >= voor && na <= 15)) throw new Error('Ongeldige sluittijd in de boekregels');
      uit.sluiting[d] = { min, voor, na };
    }
  }
  if (regels.max_dagen != null && regels.max_dagen !== '') {
    const m = Number(regels.max_dagen);
    if (!(m >= 1 && m <= 120)) throw new Error('Maximaal aantal dagen vooruit moet tussen 1 en 120 liggen');
    uit.max_dagen = m;
  }
  return Object.keys(uit).length ? uit : null;
}
