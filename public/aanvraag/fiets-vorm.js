// De fiets van het aanvraagformulier, één keer beschreven en twee keer getekend: als stilstaand beeld (SVG, hieronder,
// staat er meteen) en als 3D-scène (/aanvraag/podium3d.js, wordt later geladen). Zo lijken ze op elkaar en verspringt er
// niets als de 3D-scène het overneemt. Eenheden: meters; x naar voren, y omhoog, z opzij; de assen liggen op y = 0.
// Ook de getekende fietsjes voor de tegels "soort fiets" staan hier. Alles hier zijn vaste tekenreeksen: er gaat geen
// invoer van een bezoeker in (dat mag dan als HTML het scherm in, zoals de iconen in /gedeeld.js).

export const R = 0.34;                       // straal van het wiel (band)
export const AS_ACHTER = [-0.53, 0, 0];
export const AS_VOOR = [0.53, 0, 0];
export const TRAPAS = [-0.07, -0.05, 0];
const ONDERBUIS_TOP = [0.405, 0.33, 0];

/** Buizen: een lijn of kromme door `punten`, met straal r (of een straal per punt). spiegel: ook aan de andere kant (z * -1). */
export const BUIZEN = [
  { punten: [TRAPAS, [-0.22, 0.47, 0]], r: 0.02, mat: 'frame' },                       // zitbuis
  { punten: [[-0.215, 0.42, 0], [0.37, 0.47, 0]], r: 0.019, mat: 'frame' },            // bovenbuis
  { punten: [TRAPAS, ONDERBUIS_TOP], r: 0.026, mat: 'frame' },                         // onderbuis
  { punten: [[0.413, 0.3, 0], [0.362, 0.53, 0]], r: 0.027, mat: 'frame' },             // balhoofd
  { punten: [[-0.06, -0.05, 0.03], [-0.53, 0, 0.062]], r: 0.012, mat: 'frame', spiegel: true },   // liggende achtervork
  { punten: [[-0.215, 0.41, 0.022], [-0.53, 0, 0.062]], r: 0.011, mat: 'frame', spiegel: true },  // staande achtervork
  { punten: [[0.41, 0.31, 0.03], [0.465, 0.15, 0.058], [0.53, 0, 0.062]], r: 0.013, mat: 'frame', spiegel: true, krom: true }, // voorvork
  { punten: [[0.362, 0.53, 0], [0.35, 0.625, 0], [0.31, 0.648, 0]], r: 0.015, mat: 'metaal', krom: true },                  // stuurpen
  { punten: [[0.31, 0.648, 0], [0.305, 0.655, 0.15], [0.2, 0.635, 0.25]], r: 0.012, mat: 'metaal', spiegel: true, krom: true }, // stuur
  { punten: [[0.215, 0.637, 0.24], [0.15, 0.628, 0.285]], r: 0.02, mat: 'donker', spiegel: true },                         // handvat
  { punten: [[-0.22, 0.47, 0], [-0.255, 0.6, 0]], r: 0.013, mat: 'metaal' },          // zadelpen
  { punten: [[-0.37, 0.628, 0], [-0.3, 0.645, 0], [-0.17, 0.628, 0]], r: [0.042, 0.036, 0.012], mat: 'donker', krom: true, breed: 1.5 }, // zadel
  { punten: [[0.02, 0.05, 0], [0.24, 0.19, 0]], r: 0.036, mat: 'accu' },               // accu op de onderbuis
  { punten: [[-0.07, 0.05, 0.045], [-0.53, 0.042, 0.045]], r: 0.004, mat: 'metaal' },  // ketting boven
  { punten: [[-0.07, -0.15, 0.045], [-0.53, -0.042, 0.045]], r: 0.004, mat: 'metaal' }, // ketting onder
];

/** Een kwadratische kromme door drie punten (de middelste trekt), als lijst van n+1 punten. */
export function kromme(a, b, c, n = 10) {
  const uit = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    uit.push([0, 1, 2].map(k => u * u * a[k] + 2 * u * t * b[k] + t * t * c[k]));
  }
  return uit;
}
export const puntenVan = b => (b.krom && b.punten.length === 3 ? kromme(...b.punten, 12) : b.punten);

/** Het pad van een tandwiel (2D): n tanden tussen straal ri en ro. */
export function tandwielPunten(ro, ri, n) {
  const uit = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, s = (Math.PI * 2) / n;
    uit.push([a, ri], [a + s * 0.12, ro], [a + s * 0.42, ro], [a + s * 0.54, ri]);
  }
  return uit.map(([a, r]) => [Math.cos(a) * r, Math.sin(a) * r]);
}

// ---- Het stilstaande beeld (SVG) -----------------------------------------------------------------------------------
const f = v => (Math.round(v * 1000) / 1000).toString();
/** De fiets van opzij, met de zwevende onderdelen eromheen en de gloed van het podium eronder. */
export function fietsSvg() {
  const lijn = (p, r, klasse) => `<path class="${klasse}" stroke-width="${f(r * 2)}" d="M${p.map(q => `${f(q[0])} ${f(-q[1])}`).join(' L')}"/>`;
  const buizen = BUIZEN.map(b => {
    const r = Array.isArray(b.r) ? b.r[1] : b.r;
    return lijn(puntenVan(b), r, `fv-${b.mat}`);
  }).join('');
  const spaken = as => Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return `M${f(as[0] + Math.cos(a) * 0.02)} ${f(-as[1] - Math.sin(a) * 0.02)} L${f(as[0] + Math.cos(a + 0.5) * 0.3)} ${f(-as[1] - Math.sin(a + 0.5) * 0.3)}`;
  }).join(' ');
  const wiel = as => `<circle class="fv-band" cx="${f(as[0])}" cy="${f(-as[1])}" r="${f(R - 0.012)}" stroke-width="0.034"/>`
    + `<circle class="fv-velg" cx="${f(as[0])}" cy="${f(-as[1])}" r="0.305" stroke-width="0.016"/>`
    + `<path class="fv-spaak" stroke-width="0.004" d="${spaken(as)}"/>`
    + `<circle class="fv-naaf" cx="${f(as[0])}" cy="${f(-as[1])}" r="0.022"/>`;
  const tw = (cx, cy, ro, ri, n, klasse) => `<path class="${klasse}" d="M${tandwielPunten(ro, ri, n).map(([x, y]) => `${f(cx + x)} ${f(cy + y)}`).join(' L')}Z M${f(cx + ri * 0.45)} ${f(cy)} A${f(ri * 0.45)} ${f(ri * 0.45)} 0 1 0 ${f(cx - ri * 0.45)} ${f(cy)} A${f(ri * 0.45)} ${f(ri * 0.45)} 0 1 0 ${f(cx + ri * 0.45)} ${f(cy)}Z" fill-rule="evenodd"/>`;
  return `<svg class="fv" viewBox="-1.15 -1.05 2.3 1.52" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
<defs><radialGradient id="fv-vloer"><stop offset="0" stop-color="#F18C25" stop-opacity=".55"/><stop offset=".55" stop-color="#F18C25" stop-opacity=".12"/><stop offset="1" stop-color="#F18C25" stop-opacity="0"/></radialGradient>
<filter id="fv-gloed" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation=".014" result="w"/><feMerge><feMergeNode in="w"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<ellipse cx="0" cy="${f(R + 0.01)}" rx="1.05" ry="0.13" fill="url(#fv-vloer)"/>
<ellipse class="fv-podiumrand" cx="0" cy="${f(R + 0.02)}" rx="0.98" ry="0.1" stroke-width="0.008"/>
<g class="fv-onderdelen">${tw(0.86, -0.72, 0.12, 0.1, 18, 'fv-tw')}${tw(-0.88, -0.56, 0.07, 0.056, 12, 'fv-tw fv-tw-klein')}
<path class="fv-bout" d="M-0.52 -0.93 l0.05 -0.03 l0.05 0.03 l0 0.05 l-0.05 0.03 l-0.05 -0.03Z M-0.485 -0.87 l0.03 0 l0 0.16 l-0.03 0Z"/>
<path class="fv-ketting" stroke-width="0.01" d="M-0.98 0.02 h0.07 a0.022 0.022 0 0 1 0 0.044 h-0.07 a0.022 0.022 0 0 1 0 -0.044Z M-0.86 0.06 h0.07 a0.022 0.022 0 0 1 0 0.044 h-0.07 a0.022 0.022 0 0 1 0 -0.044Z M-0.74 0.1 h0.07 a0.022 0.022 0 0 1 0 0.044 h-0.07 a0.022 0.022 0 0 1 0 -0.044Z"/></g>
<g class="fv-fiets" filter="url(#fv-gloed)">${wiel(AS_ACHTER)}${wiel(AS_VOOR)}
<circle class="fv-blad" cx="${f(TRAPAS[0])}" cy="${f(-TRAPAS[1])}" r="0.1" stroke-width="0.016"/>${buizen}
<path class="fv-metaal" stroke-width="0.016" d="M${f(TRAPAS[0])} ${f(-TRAPAS[1])} L${f(TRAPAS[0] + 0.07)} ${f(-TRAPAS[1] + 0.15)}"/></g>
</svg>`;
}

// ---- De tegels "soort fiets": een getekend fietsje per soort (64 × 40, lijnen in de tekstkleur, accent in oranje) ----
const W = (x, r = 9) => `<circle cx="${x}" cy="29" r="${r}"/>`;
const TEKENING = {
  stadsfiets: `${W(13)}${W(51)}<path d="M13 29 L24 16 L40 16 M30 29 L24 16 M30 29 L46 13 M51 29 L45 11 L41 9 M30 29 L13 29 M22 12 L27 12"/><path class="acc" d="M24 16 L30 29 L44 15"/>`,
  'e-bike': `${W(13)}${W(51)}<path d="M13 29 L24 16 M30 29 L24 16 M30 29 L13 29 M51 29 L45 11 L41 9 M22 12 L27 12 M24 16 L44 14"/><path class="acc" d="M30 29 L45 14"/><rect class="acc-vlak" x="31" y="18" width="9" height="5" rx="1.5" transform="rotate(-42 35 21)"/>`,
  bakfiets: `${W(11)}${W(55, 7)}<path d="M11 29 L22 15 L30 29 L11 29 M22 15 L22 11 M19 11 L25 11 M30 29 L36 21 L55 29 M30 12 L33 21"/><path class="acc" d="M36 20 L53 20 L50 28 L39 28Z"/>`,
  racefiets: `${W(13)}${W(51)}<path d="M13 29 L25 15 L30 29 L13 29 M25 15 L45 14 L30 29 M45 14 L51 29 M45 14 L44 10 L48 10 Q51 12 48 15 M23 12 L28 12"/><path class="acc" d="M25 15 L45 14"/>`,
  mountainbike: `${W(13)}${W(51)}<circle cx="13" cy="29" r="6.5"/><circle cx="51" cy="29" r="6.5"/><path d="M13 29 L25 16 L30 29 L13 29 M25 16 L44 13 L30 29 M47 21 L51 29 M43 11 L49 11 M23 12 L28 12"/><path class="acc" d="M44 13 L47 21"/>`,
  kinderfiets: `${W(19, 6)}${W(45, 6)}<path d="M19 29 L27 21 L32 29 L19 29 M27 21 L40 20 L32 29 M40 20 L45 29 M40 20 L39 15 L43 14 M25 18 L29 18"/><path class="acc" d="M27 21 L40 20"/>`,
  vouwfiets: `${W(17, 6)}${W(47, 6)}<path d="M17 29 L30 29 L44 13 M30 29 L26 15 M47 29 L44 13 L44 9 M41 9 L47 9 M23 15 L29 15"/><path class="acc" d="M21 27 L38 22"/><circle class="acc-vlak" cx="30" cy="25" r="1.8"/>`,
  'speed pedelec': `${W(13)}${W(51)}<path d="M13 29 L24 16 L30 29 L13 29 M24 16 L44 14 L30 29 M51 29 L45 11 L41 9 M22 12 L27 12 M45 11 L49 8"/><path class="acc" d="M30 29 L45 14"/><rect class="acc-vlak" x="2" y="13" width="8" height="5" rx="1"/>`,
  anders: `${W(13)}${W(51)}<path d="M13 29 L24 16 L30 29 L13 29 M24 16 L44 14 L30 29 M44 14 L51 29 M44 14 L43 10 L47 10 M22 12 L27 12"/><path class="acc" d="M29 6 Q29 2 32 2 Q35 2 35 5 Q35 7 32 8 L32 10"/><circle class="acc-vlak" cx="32" cy="12.5" r="1"/>`,
};
/** Het fietsje voor een soort als SVG-tekenreeks (vast; onbekende soort: het fietsje van "anders"). */
export const fietsTekening = soort => `<svg viewBox="0 0 64 40" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${TEKENING[soort] || TEKENING.anders}</svg>`;

/** Het fietsje dat over de voortgangslijn rijdt (24 × 16). */
export const rijdendFietsje = `<svg viewBox="0 0 26 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle class="rf-wiel" cx="5" cy="11" r="4"/><circle class="rf-wiel" cx="21" cy="11" r="4"/><path d="M5 11 L10 4 L13 11 L5 11 M10 4 L18 4 L13 11 M18 4 L21 11 M17 1.5 L18 4 M8.5 2 L12 2"/></svg>`;

/** De tekeningen op de twee grote keuzekaarten (zolang er geen eigen foto is, zie /aanvraag/beelden.js). */
export const KAART_TEKENING = {
  op_locatie: `<svg viewBox="0 0 120 96" aria-hidden="true" focusable="false"><ellipse cx="60" cy="84" rx="34" ry="8" class="kt-schaduw"/><ellipse cx="60" cy="80" rx="30" ry="7" class="kt-sokkel"/>
<path class="kt-speld" d="M60 76 C44 58 34 47 34 33 A26 26 0 0 1 86 33 C86 47 76 58 60 76Z"/><path class="kt-glans" d="M44 26 A18 18 0 0 1 58 13"/>
<path class="kt-huis" d="M48 37 L60 26 L72 37 L72 48 L48 48Z"/><rect class="kt-deur" x="56" y="39" width="8" height="9" rx="1"/></svg>`,
  werkplaats: `<svg viewBox="0 0 120 96" aria-hidden="true" focusable="false"><ellipse cx="60" cy="84" rx="40" ry="8" class="kt-schaduw"/>
<path class="kt-gebouw" d="M22 40 L60 22 L98 40 L98 82 L22 82Z"/><path class="kt-dak" d="M18 41 L60 20 L102 41"/>
<rect class="kt-raam" x="30" y="52" width="16" height="12" rx="1.5"/><rect class="kt-raam" x="74" y="52" width="16" height="12" rx="1.5"/>
<rect class="kt-deur-donker" x="51" y="54" width="18" height="28" rx="1.5"/><rect class="kt-bord" x="40" y="31" width="40" height="11" rx="2"/>
<path class="kt-sleutel" d="M57 36.5 h10 M55 34 l-2 2.5 l2 2.5 M69 34 l2 2.5 l-2 2.5"/></svg>`,
  ophalen_brengen: `<svg viewBox="0 0 120 96" aria-hidden="true" focusable="false"><ellipse cx="60" cy="84" rx="42" ry="7" class="kt-schaduw"/>
<path class="kt-gebouw" d="M16 44 L70 44 L70 76 L16 76Z"/><path class="kt-speld" d="M70 52 L88 52 L102 64 L102 76 L70 76Z"/><circle class="kt-deur-donker" cx="32" cy="78" r="8"/><circle class="kt-deur-donker" cx="88" cy="78" r="8"/><rect class="kt-raam" x="78" y="56" width="10" height="8" rx="1"/></svg>`,
};
