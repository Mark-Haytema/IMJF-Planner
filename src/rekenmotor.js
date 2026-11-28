// De rekenmotor: lost één planprobleem op (één of meer ritten, werkorders met tijdvakken, pauzes).
// Met VROOM_URL gezet rekent VROOM (via vroom-express); de planner levert zelf de reistijdmatrix aan,
// zodat VROOM en de live aankomsttijden met dezelfde reistijden werken.
// Zonder VROOM_URL, of als VROOM even niet bereikbaar is, neemt de ingebouwde rekenmotor het over.
//
// Invoer:  { jobs: [{ van, tot, duur }], M, ritten: [{ start, eind, pauze, mag?, max? }] }   (minuten na middernacht)
//          max = hoogste aantal stops op die rit (om werk gelijk te verdelen)
//          M = reistijden in minuten, index 0 = depot, job i = index i + 1; mag(i) = mag job i op deze rit
// Uitvoer: { motor, routes: [{ volgorde, tijden: [{ aankomst, vertrek }], pauzeStart, reis, einde }], nietToegewezen }
import { optimaliseer, verdeel, plan } from './optimizer.js';

const sec = min => Math.round(min * 60);
const vroomUrl = () => (process.env.VROOM_URL || '').replace(/\/+$/, '');

export const motorNaam = () => (vroomUrl() ? 'VROOM' : 'ingebouwd');

function ingebouwd({ jobs, M, ritten }) {
  if (ritten.length === 1) {
    const r = ritten[0];
    const uit = optimaliseer({ jobs, M, start: r.start, eind: r.eind, pauze: r.pauze });
    return { routes: [{ volgorde: uit.volgorde, tijden: uit.tijden, pauzeStart: uit.pauzeStart, reis: uit.reis, einde: uit.einde }], nietToegewezen: uit.nietToegewezen };
  }
  const uit = verdeel({ jobs, M, ritten: ritten.map(r => ({ ...r, mag: r.mag || (() => true) })) });
  return {
    routes: uit.routes.map((volgorde, k) => {
      const p = plan(volgorde, jobs, M, ritten[k].start, ritten[k].eind, false, ritten[k].pauze);
      return { volgorde, tijden: p.tijden, pauzeStart: p.pauzeStart, reis: p.reis, einde: p.einde };
    }),
    nietToegewezen: uit.nietToegewezen,
  };
}

/** Vertaalt het probleem naar de invoer van VROOM (tijden in seconden). */
export function naarVroom({ jobs, M, ritten }) {
  // "Mag deze job op deze rit" wordt een vaardigheid per combinatie van toegestane ritten.
  const groepen = new Map();
  const jobSkill = jobs.map((_, i) => {
    const sleutel = ritten.map(r => (!r.mag || r.mag(i) ? '1' : '0')).join('');
    if (!sleutel.includes('0')) return null;
    if (!groepen.has(sleutel)) groepen.set(sleutel, groepen.size + 1);
    return groepen.get(sleutel);
  });
  const overgeslagen = [];
  const vroomJobs = [];
  jobs.forEach((j, i) => {
    if (j.van > j.tot) { overgeslagen.push(i); return; } // venster ligt buiten de werktijd: kan nooit
    vroomJobs.push({ id: i, location_index: i + 1, service: sec(j.duur), time_windows: [[sec(j.van), sec(j.tot)]], ...(j.prioriteit > 0 ? { priority: 80 } : {}), ...(jobSkill[i] ? { skills: [jobSkill[i]] } : {}) });
  });
  const vehicles = ritten.map((r, k) => {
    const pauzePast = r.pauze && r.pauze.duur > 0 && r.start <= r.pauze.tot && r.eind >= r.pauze.van + r.pauze.duur;
    return {
      id: k, profile: 'car', start_index: 0, end_index: 0, time_window: [sec(r.start), sec(r.eind)],
      ...(r.max ? { max_tasks: r.max } : {}),
      skills: [...groepen].filter(([sleutel]) => sleutel[k] === '1').map(([, id]) => id),
      ...(pauzePast ? { breaks: [{ id: 1, time_windows: [[sec(Math.max(r.pauze.van, r.start)), sec(r.pauze.tot)]], service: sec(r.pauze.duur) }] } : {}),
    };
  });
  return { invoer: { vehicles, jobs: vroomJobs, matrices: { car: { durations: M.map(rij => rij.map(sec)) } } }, overgeslagen };
}

/** Vertaalt de oplossing van VROOM terug naar routes in minuten. */
export function vanVroom(oplossing, { jobs, M, ritten }, overgeslagen = []) {
  if (oplossing.code !== 0) throw new Error(oplossing.error || `VROOM gaf code ${oplossing.code}`);
  const routes = ritten.map(r => ({ volgorde: [], tijden: [], pauzeStart: null, reis: 0, einde: r.start }));
  for (const route of oplossing.routes || []) {
    const uit = routes[route.vehicle], rit = ritten[route.vehicle];
    let pauze = null;
    for (const stap of route.steps) {
      const begin = (stap.arrival + (stap.waiting_time || 0) + (stap.setup || 0)) / 60;
      if (stap.type === 'job') {
        uit.volgorde.push(stap.id);
        uit.tijden.push({ aankomst: begin, vertrek: begin + (stap.service || 0) / 60, teLaat: false });
      } else if (stap.type === 'break') {
        pauze = { start: begin, naStops: uit.volgorde.length };
      } else if (stap.type === 'end') {
        uit.einde = stap.arrival / 60;
      }
    }
    uit.reis = route.duration / 60;
    // VROOM plant de pauze altijd in. Valt hij na de laatste stop terwijl de monteur al voor het
    // pauzevenster klaar is, dan is het geen pauze maar wachten: die laten we weg.
    const laatste = uit.tijden.at(-1);
    if (pauze && laatste && pauze.naStops === uit.volgorde.length && laatste.vertrek < rit.pauze.van) {
      uit.einde = laatste.vertrek + M[uit.volgorde.at(-1) + 1][0];
    } else if (pauze) {
      uit.pauzeStart = pauze.start;
    }
  }
  return { routes, nietToegewezen: [...(oplossing.unassigned || []).map(u => u.id), ...overgeslagen].sort((a, b) => a - b) };
}

async function viaVroom(probleem) {
  const { invoer, overgeslagen } = naarVroom(probleem);
  if (!invoer.jobs.length) return vanVroom({ code: 0, routes: [], unassigned: [] }, probleem, overgeslagen);
  const res = await fetch(`${vroomUrl()}/`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(invoer), signal: AbortSignal.timeout(15000),
  });
  const oplossing = await res.json();
  return vanVroom(oplossing, probleem, overgeslagen);
}

export async function losOp(probleem) {
  if (!probleem.jobs.length) return { motor: motorNaam(), routes: probleem.ritten.map(r => ({ volgorde: [], tijden: [], pauzeStart: null, reis: 0, einde: r.start })), nietToegewezen: [] };
  if (vroomUrl()) {
    try {
      return { motor: 'VROOM', ...(await viaVroom(probleem)) };
    } catch (e) {
      console.warn('VROOM niet bruikbaar, ingebouwde rekenmotor gebruikt:', e.message);
      return { motor: 'ingebouwd (VROOM niet bereikbaar)', ...ingebouwd(probleem) };
    }
  }
  return { motor: 'ingebouwd', ...ingebouwd(probleem) };
}

/** Voor het beheerscherm: welke rekenmotor is ingesteld en reageert hij? */
export async function motorStatus() {
  if (!vroomUrl()) return { motor: 'ingebouwd', ingesteld: false, bereikbaar: null };
  try {
    const res = await fetch(`${vroomUrl()}/health`, { signal: AbortSignal.timeout(4000) });
    return { motor: 'VROOM', ingesteld: true, bereikbaar: res.ok, adres: vroomUrl() };
  } catch {
    return { motor: 'VROOM', ingesteld: true, bereikbaar: false, adres: vroomUrl() };
  }
}
