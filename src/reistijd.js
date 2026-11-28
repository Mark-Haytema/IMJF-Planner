// Reistijden tussen punten, in minuten.
// Standaard: schatting op basis van afstand hemelsbreed x omrijfactor / gemiddelde snelheid.
// Met OSRM_URL gezet: echte rijtijden via de OSRM table-API (valt terug op de schatting bij een fout).

export function afstandKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function reisMin(a, b, inst) {
  const km = afstandKm(a, b);
  if (km < 0.03) return 0; // zelfde adres
  return (km * inst.omrijfactor) / inst.snelheid_kmh * 60 + inst.parkeer_min;
}

/** Snelle matrix op basis van de schatting; gebruikt voor beschikbaarheid en live aankomsttijden. */
export function matrixSnel(punten, inst) {
  return punten.map(a => punten.map(b => (a === b ? 0 : reisMin(a, b, inst))));
}

/** Matrix voor het optimaliseren van een rit; gebruikt OSRM als die is ingesteld. */
export async function matrix(punten, inst) {
  const basis = process.env.OSRM_URL;
  if (!basis || punten.length < 2) return matrixSnel(punten, inst);
  try {
    const coords = punten.map(p => `${p.lon},${p.lat}`).join(';');
    const res = await fetch(`${basis.replace(/\/$/, '')}/table/v1/driving/${coords}?annotations=duration`, { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    if (data.code !== 'Ok') throw new Error(data.code);
    return data.durations.map((rij, i) => rij.map((sec, j) => (i === j ? 0 : sec == null ? reisMin(punten[i], punten[j], inst) : sec / 60 + inst.parkeer_min)));
  } catch (e) {
    console.warn('OSRM niet bereikbaar, schatting gebruikt:', e.message);
    return matrixSnel(punten, inst);
  }
}
