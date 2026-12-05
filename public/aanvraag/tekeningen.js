// De getekende fietsjes van het aanvraagformulier: één per soort fiets (de tegels in stap 2) en het fietsje dat over de
// voortgangslijn rijdt. Alles hier zijn vaste tekenreeksen: er gaat geen invoer van een bezoeker in (dat mag dan als
// HTML het scherm in, zoals de iconen in /gedeeld.js).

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
