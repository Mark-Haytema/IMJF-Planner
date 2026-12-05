// Monteur-app (v0.15), gedeelde bouwstenen: de toestand van het scherm, iconen, korte meldingen,
// de wachtrij voor afmeldingen zonder bereik en de keuze van de navigatie-app.
import { api, h } from '/gedeeld.js';
export { api, h };

// Eén plek voor wat alle onderdelen moeten weten. `vandaag` is het laatste antwoord van /monteur/vandaag
// (of de bewaarde route zonder bereik), `offline` het tijdstip van die bewaarde route.
export const staat = { ingelogd: false, vandaag: null, offline: null, verbonden: false, eigenPlek: null, tab: 'vandaag', sub: '', ongelezen: 0, gpsTekst: '' };
// De onderdelen roepen elkaar aan via deze lijst (laad, doe, naarTab, naarStop, toonLogin, uitloggen, tekenVandaag),
// zodat de bestanden elkaar niet over en weer hoeven te laden. app.js vult hem.
export const acties = {};

// ---- Iconen ---------------------------------------------------------------------------------------
// Kleine lijn-iconen; ze nemen de kleur van de tekst over.
const ICONEN = {
  navigeer: '<path d="M3 11.2 21 3l-8.2 18-2.3-7.5z"/>',
  bel: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  whatsapp: '<path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5z"/><path d="M9.2 8.8c.2 3 2.9 5.7 6 6"/>',
  foto: '<path d="M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.4"/>',
  ververs: '<path d="M20 11a8 8 0 0 0-14.3-4.2L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.2L20 15"/><path d="M20 20v-5h-5"/>',
  pijl: '<path d="m6 9 6 6 6-6"/>',
  rechts: '<path d="m9 6 6 6-6 6"/>',
  links: '<path d="m15 6-6 6 6 6"/>',
  vink: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  kruis: '<path d="M6 6l12 12M18 6 6 18"/>',
  huis: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10v9.5h11V10"/>',
  ik: '<circle cx="12" cy="12" r="4" fill="currentColor"/>',
  agenda: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  pin: '<path d="M12 21.5s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10.5" r="2.4"/>',
  praat: '<path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5z"/>',
  puntjes: '<circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
  klok: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  fiets: '<circle cx="5.5" cy="16.5" r="3.5"/><circle cx="18.5" cy="16.5" r="3.5"/><path d="M5.5 16.5 9 8.5h6l3.5 8M9 8.5l3.5 8h-7M15 8.5l-1-3h2.5M7.5 8.5h3"/>',
  stuur: '<path d="M3.5 20.5 21.5 12 3.5 3.5l-.2 6.6L14.5 12 3.3 13.9z" fill="currentColor" stroke="none"/>',
  cijfers: '<path d="M5 20V11M11 20V4M17 20v-6M21 20H3"/>',
  uit: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  ballon: '<path d="M20.5 15a2 2 0 0 1-2 2H9l-5.5 4V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/>',
  route: '<circle cx="6" cy="18.5" r="2.5"/><circle cx="18" cy="5.5" r="2.5"/><path d="M8.5 18.5H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5"/>',
  ster: '<path d="m12 3.2 2.7 5.5 6 .9-4.4 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6-4.4-4.2 6-.9z"/>',
};
export const svg = naam => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">${ICONEN[naam]}</svg>`;
export function icoon(naam, klasse = '') {
  const el = document.createElement('span');
  el.className = `m-icoon ${klasse}`.trim();
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = svg(naam);
  return el;
}

// ---- Kleine hulpjes -------------------------------------------------------------------------------
export const aantalStops = n => `${n} ${n === 1 ? 'stop' : 'stops'}`;
export const klokTekst = (tijd = Date.now()) => new Date(tijd).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
export const rustig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const OPEN = ['ingepland', 'onderweg', 'aangekomen'];
// Afgemeld is afgerond of niet gelukt. Een stop op een rit die kantoor nog niet heeft vastgezet is geen van beide.
export const isAf = s => s.status === 'afgerond' || s.status === 'niet_gelukt';
/** De stop die aan de beurt is: waar de monteur is of naartoe rijdt, anders de eerste die nog niet is afgemeld. */
export const aanDeBeurt = stops => stops.find(s => s.status === 'aangekomen') || stops.find(s => s.status === 'onderweg') || stops.find(s => !isAf(s)) || null;
export const adresVan = s => `${s.straat || ''} ${s.huisnummer || ''}, ${s.postcode || ''} ${s.plaats || ''}`.trim();
export function nuMin() {
  const d = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return Number(d.hour) * 60 + Number(d.minute);
}
// Opslag op het toestel; in een privévenster of met een volle opslag mag dat stil mislukken.
export const lees = sleutel => { try { return JSON.parse(localStorage.getItem(sleutel)); } catch { return null; } };
export const schrijf = (sleutel, waarde) => { try { localStorage.setItem(sleutel, JSON.stringify(waarde)); return true; } catch { return false; } };
export const wis = sleutel => { try { localStorage.removeItem(sleutel); } catch { /* opslag niet beschikbaar */ } };

// De iPhone-app (zie de map app/) is te herkennen aan de Capacitor-brug of aan de toevoeging in de browserkenmerken.
export const cap = window.Capacitor;
export const inApp = !!(cap && (cap.isNativePlatform?.() || cap.isNative)) || navigator.userAgent.includes('IMJFMonteurApp');

// ---- Wachtrij voor afmeldingen en berichten zonder bereik -----------------------------------------
// Lukt een afmelding niet door een wegvallende verbinding, dan wordt hij op het toestel bewaard,
// met het tijdstip van drukken, en verstuurd zodra er weer bereik is. Sinds 0.15 gaan berichten aan kantoor
// die niet verstuurd konden worden dezelfde weg.
export const BERICHT_PAD = '/monteur/berichten';
export const wachtrij = () => { const lijst = lees('imjf-wachtrij'); return Array.isArray(lijst) ? lijst : []; };
export const bewaarWachtrij = lijst => schrijf('imjf-wachtrij', lijst);
export const isAfmelding = w => /\/stop\/\d+\/\w+$/.test(w.pad || '');
// Geen antwoord, een storing bij de planner (5xx) of een verlopen login: bewaren en later opnieuw proberen.
// Alleen een inhoudelijke weigering (4xx) haalt iets uit de wachtrij.
export const wachtEven = e => !e.status || e.status >= 500 || [401, 408, 429].includes(e.status);
/** Zet iets achteraan in de wachtrij. Past het niet meer in de opslag, dan nog één keer zonder de handtekening
 *  (verreweg het grootste deel). Geeft 'bewaard', 'zonder-handtekening' of null (niet bewaard) terug. */
export function zetInWachtrij(item) {
  if (bewaarWachtrij([...wachtrij(), item])) return 'bewaard';
  if (item.body?.akkoord?.handtekening) {
    const { handtekening, ...rest } = item.body.akkoord;
    if (bewaarWachtrij([...wachtrij(), { ...item, body: { ...item.body, akkoord: rest } }])) return 'zonder-handtekening';
  }
  return null;
}

// ---- Korte meldingen ------------------------------------------------------------------------------
// Onder in beeld (boven de tabbalk): een bevestiging die vanzelf verdwijnt; een nieuwe vervangt de vorige.
const toast = h('div', { class: 'm-toast', role: 'status', 'aria-live': 'polite' });
let toastKlok = null;
export function alertje(tekst, soort = 'vink') {
  if (!toast.isConnected) document.body.append(toast);
  toast.replaceChildren(h('div', { class: soort === 'let-op' ? 'm-toast-let-op' : '' }, icoon(soort === 'let-op' ? 'kruis' : 'vink'), h('span', {}, tekst)));
  clearTimeout(toastKlok);
  toastKlok = setTimeout(() => toast.replaceChildren(), soort === 'let-op' ? 6000 : 4000);
}
// Bovenin beeld: iets dat van buiten komt (een bericht van kantoor, een aangepaste route). Tikken brengt je erheen.
const bovenin = h('div', { class: 'm-bovenin', 'aria-live': 'polite' });
let boveninKlok = null;
export function topmelding({ kop, tekst = '', beeld = 'praat', actie, duur = 9000 }) {
  if (!bovenin.isConnected) document.body.append(bovenin);
  const sluit = () => { clearTimeout(boveninKlok); bovenin.replaceChildren(); };
  bovenin.replaceChildren(h('div', { class: 'm-bovenin-kaart' },
    h('button', { type: 'button', class: 'm-bovenin-tekst', onclick: () => { sluit(); actie?.(); } }, icoon(beeld), h('span', {}, h('strong', {}, kop), tekst ? h('span', {}, tekst) : null)),
    h('button', { type: 'button', class: 'm-bovenin-weg', 'aria-label': 'Melding sluiten', onclick: sluit }, icoon('kruis'))));
  clearTimeout(boveninKlok);
  boveninKlok = setTimeout(sluit, duur);
}
export const sluitTopmelding = () => { clearTimeout(boveninKlok); bovenin.replaceChildren(); };

// ---- Navigeren met ---------------------------------------------------------------------------------
// De monteur kiest zelf zijn navigatie-app (tabblad Meer); elke knop "Navigeer" volgt die keuze.
export const NAVIGATIE = [['apple', 'Apple Kaarten'], ['google', 'Google Maps'], ['waze', 'Waze']];
export const navKeuze = () => { const k = lees('imjf-navigatie'); return NAVIGATIE.some(([c]) => c === k) ? k : 'apple'; };
export const zetNavKeuze = k => schrijf('imjf-navigatie', k);
export function navAdres(s, keuze = navKeuze()) {
  if (keuze === 'google') return `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}&travelmode=driving`;
  if (keuze === 'waze') return `https://waze.com/ul?ll=${s.lat},${s.lon}&navigate=yes`;
  return `https://maps.apple.com/?daddr=${s.lat},${s.lon}&dirflg=d`;
}

// ---- Het toetsenbord van de telefoon ---------------------------------------------------------------
// Op de iPhone schuift het toetsenbord over de pagina heen. --toets is de hoogte die het van onderen afsnoept,
// zodat het invoerveld van Berichten en de bladen van onderaf erboven blijven (zie stijl.css).
const zicht = window.visualViewport;
function meetToetsenbord() {
  // Ingezoomd (knijpen) is het zichtbare deel ook kleiner; dat is geen toetsenbord.
  const t = zicht && Math.abs(zicht.scale - 1) < 0.01 ? Math.max(0, Math.round(window.innerHeight - zicht.height - zicht.offsetTop)) : 0;
  document.documentElement.style.setProperty('--toets', `${t}px`);
  document.body.classList.toggle('m-toetsen', t > 120);
}
if (zicht) { zicht.addEventListener('resize', meetToetsenbord); zicht.addEventListener('scroll', meetToetsenbord); }
