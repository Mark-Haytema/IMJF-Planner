// Adres naar coördinaten via PDOK Locatieserver (Kadaster, gratis, geen sleutel nodig).
const PDOK = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free';

const schoon = s => String(s || '').replace(/\s/g, '').toUpperCase();

/**
 * Geeft { lat, lon, weergave } of null als het adres niet gevonden wordt.
 * PDOK zoekt "zo goed mogelijk" en geeft bij een onbekend adres gerust iets anders terug;
 * daarom telt een resultaat alleen als de postcode exact klopt (of, zonder postcode, de plaats).
 */
export async function zoekAdres({ straat, huisnummer, postcode, plaats, vrij }) {
  const pc = schoon(postcode);
  const zoek = vrij || (pc ? [pc, huisnummer] : [straat, huisnummer, plaats]).filter(Boolean).join(' ');
  if (!zoek.trim()) return null;
  try {
    const url = `${PDOK}?q=${encodeURIComponent(zoek)}&fq=type:adres&rows=5&fl=centroide_ll,weergavenaam,postcode,huisnummer,woonplaatsnaam`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const docs = (await res.json()).response?.docs || [];
    const nr = parseInt(huisnummer, 10);
    const passend = docs.filter(d => (vrij ? true : pc ? schoon(d.postcode) === pc : schoon(d.woonplaatsnaam) === schoon(plaats)));
    const doc = passend.find(d => !nr || Number(d.huisnummer) === nr) || passend[0];
    const m = doc?.centroide_ll?.match(/POINT\(([-\d.]+) ([-\d.]+)\)/);
    return m ? { lon: Number(m[1]), lat: Number(m[2]), weergave: doc.weergavenaam } : null;
  } catch (e) {
    console.warn('PDOK niet bereikbaar:', e.message);
    return null;
  }
}
