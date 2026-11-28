// Route-optimalisatie met tijdvensters en een pauze.
// jobs:  [{ van, tot, duur }]  - aankomst moet tussen van en tot liggen (minuten na middernacht)
// M:     reistijdmatrix in minuten; index 0 = vertrekpunt, job i staat op index i + 1
// pauze: { van, tot, duur } of null - de pauze begint tussen twee stops, zo vroeg mogelijk vanaf 'van',
//        en in elk geval voordat een klus over 'tot' heen zou lopen.
// De rekenmotor zit achter optimaliseer() en verdeel(), zodat hij later te vervangen is door VROOM.

/** Rekent een gegeven volgorde door. streng = stoppen zodra een venster of de eindtijd niet gehaald wordt. */
export function plan(volgorde, jobs, M, start, eind, streng = true, pauze = null) {
  let t = start, vorige = 0, reis = 0, ok = true;
  let pauzeStart = null;
  const moetPauze = !!pauze && pauze.duur > 0;
  const tijden = [];
  for (const i of volgorde) {
    const j = jobs[i];
    const r = M[vorige][i + 1];
    if (moetPauze && pauzeStart == null) {
      const klaar = Math.max(t + r, j.van) + j.duur;
      // Pauze nu als het venster open is, of als deze klus anders over het einde van het pauzevenster loopt.
      if (t >= pauze.van || klaar > pauze.tot) {
        pauzeStart = Math.max(t, pauze.van);
        t = pauzeStart + pauze.duur;
      }
    }
    reis += r;
    t += r;
    const aankomst = Math.max(t, j.van);
    const teLaat = aankomst > j.tot + 1e-6;
    if (teLaat) { if (streng) return { ok: false }; ok = false; }
    t = aankomst + j.duur;
    tijden.push({ aankomst, vertrek: t, teLaat });
    vorige = i + 1;
  }
  // Na de laatste stop: alleen nog pauze als de dag tot in het pauzevenster loopt.
  if (moetPauze && pauzeStart == null && volgorde.length && t >= pauze.van) {
    pauzeStart = t;
    t += pauze.duur;
  }
  const terug = M[vorige][0];
  reis += terug;
  const einde = t + terug;
  if (einde > eind + 1e-6) { if (streng) return { ok: false }; ok = false; }
  return { ok, tijden, reis, einde, pauzeStart };
}

function kosten(route, jobs, M, start, eind, pauze) {
  if (!route.length) return 0;
  const p = plan(route, jobs, M, start, eind, true, pauze);
  return p.ok ? p.reis + 0.05 * p.einde : Infinity;
}

function voegIn(route, open, jobs, M, start, eind, pauze, kiesVolgende) {
  route = [...route];
  open = [...open];
  const over = [];
  while (open.length) {
    const kandidaten = kiesVolgende(open);
    let beste = null;
    for (const i of kandidaten) {
      for (let pos = 0; pos <= route.length; pos++) {
        const r = [...route.slice(0, pos), i, ...route.slice(pos)];
        const k = kosten(r, jobs, M, start, eind, pauze);
        if (k < Infinity && (!beste || k < beste.k)) beste = { k, i, r };
      }
    }
    if (!beste) {
      // Geen van de kandidaten past: leg ze opzij en ga door met de rest.
      over.push(...kandidaten);
      open = open.filter(x => !kandidaten.includes(x));
      continue;
    }
    route = beste.r;
    open = open.filter(x => x !== beste.i);
  }
  return { route, open: over };
}

function verbeter(route, jobs, M, start, eind, pauze) {
  let huidig = kosten(route, jobs, M, start, eind, pauze);
  let beter = true, rondes = 0;
  while (beter && rondes++ < 200) {
    beter = false;
    const n = route.length;
    // verplaatsen
    for (let a = 0; a < n && !beter; a++) for (let b = 0; b < n && !beter; b++) {
      if (a === b) continue;
      const r = [...route]; const [x] = r.splice(a, 1); r.splice(b, 0, x);
      const k = kosten(r, jobs, M, start, eind, pauze);
      if (k < huidig - 1e-6) { route = r; huidig = k; beter = true; }
    }
    // omdraaien van een stuk (2-opt) en wisselen
    for (let a = 0; a < n - 1 && !beter; a++) for (let b = a + 1; b < n && !beter; b++) {
      const r = [...route.slice(0, a), ...route.slice(a, b + 1).reverse(), ...route.slice(b + 1)];
      let k = kosten(r, jobs, M, start, eind, pauze);
      if (k < huidig - 1e-6) { route = r; huidig = k; beter = true; continue; }
      const w = [...route]; [w[a], w[b]] = [w[b], w[a]];
      k = kosten(w, jobs, M, start, eind, pauze);
      if (k < huidig - 1e-6) { route = w; huidig = k; beter = true; }
    }
  }
  return route;
}

/**
 * Zoekt een goede volgorde voor één rit. Geeft { volgorde, nietToegewezen, tijden, reis, einde, pauzeStart }.
 * nietToegewezen bevat de indexen van jobs die binnen vensters en werktijd niet passen.
 */
export function optimaliseer({ jobs, M, start, eind, pauze = null }) {
  const alle = jobs.map((_, i) => i);
  if (!alle.length) return { volgorde: [], nietToegewezen: [], tijden: [], reis: 0, einde: start, pauzeStart: null };
  const strategieen = [
    open => open,                                                        // goedkoopste invoeging over alles
    open => [[...open].sort((a, b) => jobs[a].tot - jobs[b].tot)[0]],     // krapste eindtijd eerst
    open => [[...open].sort((a, b) => jobs[a].van - jobs[b].van)[0]],     // vroegste start eerst
    open => [[...open].sort((a, b) => M[0][b + 1] - M[0][a + 1])[0]],     // verste adres eerst
  ];
  let beste = null;
  for (const s of strategieen) {
    let { route, open } = voegIn([], alle, jobs, M, start, eind, pauze, s);
    route = verbeter(route, jobs, M, start, eind, pauze);
    if (open.length) {
      const opnieuw = voegIn(route, open, jobs, M, start, eind, pauze, o => o);
      route = verbeter(opnieuw.route, jobs, M, start, eind, pauze);
      open = opnieuw.open;
    }
    const k = kosten(route, jobs, M, start, eind, pauze);
    if (!beste || open.length < beste.open.length || (open.length === beste.open.length && k < beste.k)) beste = { route, open, k };
  }
  const p = plan(beste.route, jobs, M, start, eind, true, pauze);
  return { volgorde: beste.route, nietToegewezen: beste.open, tijden: p.tijden || [], reis: p.reis || 0, einde: p.einde ?? start, pauzeStart: p.pauzeStart ?? null };
}

/**
 * Verdeelt jobs over meerdere ritten (monteurs) en bepaalt per rit de volgorde.
 * ritten: [{ start, eind, pauze, mag: i => boolean, max? }]  - mag zegt of job i op deze rit mag (regio, vaardigheid);
 *          max is het hoogste aantal stops op die rit
 * Geeft { routes: [[jobindex, ...], ...], nietToegewezen: [jobindex, ...] }.
 */
export function verdeel({ jobs, M, ritten }) {
  const k = (r, route) => kosten(route, jobs, M, ritten[r].start, ritten[r].eind, ritten[r].pauze);
  let routes = ritten.map(() => []);
  const vol = r => ritten[r].max != null && routes[r].length >= ritten[r].max;
  let open = jobs.map((_, i) => i);
  const over = [];
  // Invoegen: steeds de job met de minste keuze eerst (krapste venster), op de goedkoopste plek over alle ritten.
  open.sort((a, b) => (jobs[a].tot - jobs[a].van) - (jobs[b].tot - jobs[b].van) || jobs[a].tot - jobs[b].tot);
  for (const i of open) {
    let beste = null;
    for (let r = 0; r < ritten.length; r++) {
      if (!ritten[r].mag(i) || vol(r)) continue;
      const basis = k(r, routes[r]);
      for (let pos = 0; pos <= routes[r].length; pos++) {
        const nieuw = [...routes[r].slice(0, pos), i, ...routes[r].slice(pos)];
        const extra = k(r, nieuw) - basis;
        if (extra < Infinity && (!beste || extra < beste.extra)) beste = { extra, r, nieuw };
      }
    }
    if (beste) routes[beste.r] = beste.nieuw; else over.push(i);
  }
  // Verbeteren: per rit de volgorde, daarna jobs tussen ritten verplaatsen zolang dat reistijd scheelt.
  routes = routes.map((route, r) => verbeter(route, jobs, M, ritten[r].start, ritten[r].eind, ritten[r].pauze));
  let beter = true, rondes = 0;
  while (beter && rondes++ < 100) {
    beter = false;
    for (let a = 0; a < routes.length && !beter; a++) for (let ia = 0; ia < routes[a].length && !beter; ia++) {
      const i = routes[a][ia];
      const zonder = routes[a].filter(x => x !== i);
      const winst = k(a, routes[a]) - k(a, zonder);
      for (let b = 0; b < routes.length && !beter; b++) {
        if (b === a || !ritten[b].mag(i) || vol(b)) continue;
        const basis = k(b, routes[b]);
        for (let pos = 0; pos <= routes[b].length; pos++) {
          const nieuw = [...routes[b].slice(0, pos), i, ...routes[b].slice(pos)];
          if (k(b, nieuw) - basis < winst - 1e-6) {
            routes[a] = verbeter(zonder, jobs, M, ritten[a].start, ritten[a].eind, ritten[a].pauze);
            routes[b] = verbeter(nieuw, jobs, M, ritten[b].start, ritten[b].eind, ritten[b].pauze);
            beter = true;
            break;
          }
        }
      }
    }
  }
  // Laatste poging voor wat eerder niet paste.
  const nietToegewezen = [];
  for (const i of over) {
    let geplaatst = false;
    for (let r = 0; r < ritten.length && !geplaatst; r++) {
      if (!ritten[r].mag(i) || vol(r)) continue;
      for (let pos = 0; pos <= routes[r].length && !geplaatst; pos++) {
        const nieuw = [...routes[r].slice(0, pos), i, ...routes[r].slice(pos)];
        if (k(r, nieuw) < Infinity) { routes[r] = nieuw; geplaatst = true; }
      }
    }
    if (!geplaatst) nietToegewezen.push(i);
  }
  return { routes, nietToegewezen };
}
