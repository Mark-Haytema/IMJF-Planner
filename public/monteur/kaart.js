// Monteur-app (v0.15), de kaart: het tabblad Kaart met de hele route, en de strook kaart bij de stop die aan de beurt is.
// Leaflet wordt pas geladen als het nodig is (en na het eerste laden alvast op de achtergrond), zodat de pagina
// er zonder bereik niet op wacht. Lukt het laden niet, dan zegt het tabblad dat; de lijst blijft gewoon werken.
import { maakKaart, speld, statusLabel } from '/gedeeld.js';
import { h, staat, acties, svg, OPEN } from './kern.js';

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet';
let leafletLaadt = null;
export function laadLeaflet() {
  if (window.L) return Promise.resolve();
  leafletLaadt = leafletLaadt || new Promise((ok, fout) => {
    if (!document.querySelector('link[data-leaflet]')) document.head.append(h('link', { rel: 'stylesheet', href: `${LEAFLET}.css`, 'data-leaflet': '' }));
    const s = document.createElement('script');
    s.src = `${LEAFLET}.js`;
    s.onload = () => (window.L ? ok() : fout(new Error('Leaflet ontbreekt')));
    s.onerror = () => { s.remove(); fout(new Error('Leaflet niet geladen')); };
    document.head.append(s);
  }).catch(e => { leafletLaadt = null; throw e; });
  return leafletLaadt;
}
const bekend = s => Number.isFinite(s?.lat) && Number.isFinite(s?.lon);

// ---- Het tabblad Kaart ----------------------------------------------------------------------------
let vlak = null, uitleg = null, legenda = null, heelKnop = null;
let kaart = null, laag = null, ikSpeld = null, lijn = [], ingepast = '';

export function bouwKaart(paneel) {
  vlak = h('div', { class: 'kaartvlak m-kaartvlak' });
  uitleg = h('p', { class: 'm-kaartuitleg', role: 'status' }, 'De kaart wordt geladen...');
  const stip = (klasse, tekst) => h('span', {}, h('i', { class: `speld ${klasse}` }), tekst);
  legenda = h('div', { class: 'm-legenda', 'aria-hidden': 'true' }, stip('m-nu', 'aan de beurt'), stip('m-open', 'nog te doen'), stip('m-gedaan', 'gedaan'), stip('m-mislukt', 'niet gelukt'), stip('bus', 'jij'));
  heelKnop = h('button', { type: 'button', class: 'm-heel', hidden: true, onclick: pasIn }, 'Hele route');
  paneel.replaceChildren(h('div', { class: 'm-tabkop' }, h('h1', {}, 'Kaart'), heelKnop), vlak, uitleg, legenda);
}

function geenKaart(tekst) {
  for (const el of [vlak, legenda]) el.classList.add('verborgen');
  heelKnop.hidden = true;
  uitleg.textContent = tekst;
}
function pasIn() {
  if (!kaart || !lijn.length) return;
  const ik = staat.eigenPlek;
  kaart.fitBounds(window.L.latLngBounds([...lijn, ...(ik ? [[ik.lat, ik.lon]] : [])]).pad(0.15), { maxZoom: 16 });
}
function zetIk() {
  const ik = staat.eigenPlek;
  if (!ik || !kaart || !laag) return;
  if (ikSpeld) ikSpeld.setLatLng([ik.lat, ik.lon]);
  else ikSpeld = window.L.marker([ik.lat, ik.lon], { icon: speld(svg('ik'), 'bus'), title: 'Jij bent hier', alt: 'Jij bent hier', keyboard: false, interactive: false, zIndexOffset: 600 }).addTo(laag);
}

/** Tekent de route van vandaag op het tabblad. Wordt aangeroepen als het tabblad open gaat en na elke keer verversen. */
export async function toonKaart() {
  if (!vlak) return;
  const d = staat.vandaag;
  if (!d?.rit || !d.stops.length) return geenKaart('Er staat vandaag geen route op de kaart. Zodra kantoor een rit voor je vastzet, zie je hem hier.');
  if (!window.L) {
    uitleg.textContent = 'De kaart wordt geladen...';
    try { await laadLeaflet(); }
    catch { return geenKaart('De kaart kan nu niet worden geladen. Zonder bereik werkt de kaart niet; je route op Vandaag wel.'); }
  }
  if (staat.tab !== 'kaart' || staat.vandaag !== d) return;
  try {
    const L = window.L;
    const punten = d.stops.filter(bekend);
    if (!punten.length) return geenKaart('Van deze stops is geen plek op de kaart bekend.');
    for (const el of [vlak, legenda]) el.classList.remove('verborgen');
    heelKnop.hidden = false;
    if (!kaart) { kaart = maakKaart(vlak, punten[0], 13); laag = L.layerGroup().addTo(kaart); }
    kaart.invalidateSize();
    laag.clearLayers(); ikSpeld = null;
    const aanDeBeurt = d.stops.find(s => s.status === 'aangekomen') || d.stops.find(s => s.status === 'onderweg') || d.stops.find(s => OPEN.includes(s.status));
    const depot = bekend(d.depot) ? [d.depot.lat, d.depot.lon] : null;
    lijn = [depot, ...punten.map(s => [s.lat, s.lon]), depot].filter(Boolean);
    // De volgorde als stippellijn in vogelvlucht; de echte weg wijst de navigatie.
    L.polyline(lijn, { color: getComputedStyle(document.body).getPropertyValue('--inkt').trim() || '#141414', weight: 2, opacity: .6, dashArray: '3 7', interactive: false }).addTo(laag);
    if (depot) L.marker(depot, { icon: speld(svg('huis'), 'depot'), title: 'Start en einde', alt: 'Start en einde', keyboard: false, zIndexOffset: -200 }).addTo(laag);
    for (const s of punten) {
      const soort = s.status === 'afgerond' ? 'm-gedaan' : s.status === 'niet_gelukt' ? 'm-mislukt' : s === aanDeBeurt || s.status !== 'ingepland' ? 'm-nu' : 'm-open';
      const titel = `Stop ${s.volgorde ?? ''}: ${s.klant_naam || ''}, ${statusLabel(s.status).textContent.toLowerCase()}`;
      L.marker([s.lat, s.lon], { icon: speld(s.volgorde ?? '', soort), title: titel, alt: titel, zIndexOffset: soort === 'm-nu' ? 400 : soort === 'm-open' ? 200 : 0 })
        .on('click', () => acties.naarStop(s.id)).addTo(laag);
    }
    zetIk();
    // Alleen bij een andere route opnieuw inpassen: wie heeft ingezoomd, houdt zijn uitsnede als de lijst ververst.
    const sleutel = lijn.join('|');
    if (sleutel !== ingepast) { ingepast = sleutel; pasIn(); }
    uitleg.textContent = `${navigator.onLine === false ? 'Geen verbinding: de ondergrond van de kaart kan ontbreken. ' : ''}Tik op een nummer om naar die stop op Vandaag te gaan.${staat.eigenPlek ? '' : ' Je eigen plek staat erop zodra je dienst loopt en je locatie bekend is.'}`;
  } catch (e) {
    console.warn('De kaart kan niet worden getoond:', e);
    geenKaart('De kaart kan nu niet worden getoond. Je route op Vandaag werkt gewoon.');
  }
}

// ---- De strook kaart bij de stop die aan de beurt is ------------------------------------------------
// Eén klein kaartje dat blijft bestaan en bij elke keer verversen opnieuw in de kaart van de stop wordt gezet,
// zodat het niet knippert. Er komt alleen een strook als Leaflet al geladen is; niets wacht hierop.
let strook = null;
export function maakStrook(s) {
  const L = window.L;
  if (!L || navigator.onLine === false || !bekend(s)) return null;
  try {
    if (!strook) {
      const el = h('div', { class: 'm-strook kaart-modern' });
      const k = L.map(el, { zoomControl: false, attributionControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0.25, zoomAnimation: false, fadeAnimation: false }).setView([s.lat, s.lon], 15);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(k);
      strook = { el, kaart: k, laag: L.layerGroup().addTo(k), stop: null };
    }
    strook.stop = s;
    // Tikken op de strook opent het tabblad Kaart; de strook zelf is een plaatje en doet niets.
    return h('a', { class: 'm-strooklink', href: '#kaart', 'aria-label': 'De hele route op de kaart bekijken' }, strook.el, h('small', { 'aria-hidden': 'true' }, '© OpenStreetMap'));
  } catch (e) { console.warn('De strook kaart kan niet worden getoond:', e); return null; }
}
/** Zet de spelden en de uitsnede van de strook; aanroepen zodra de strook in beeld staat (en als je eigen plek verandert). */
export function pasStrook() {
  if (!strook?.stop || !strook.el.isConnected || !strook.el.offsetWidth) return;
  try {
    const L = window.L, s = strook.stop, ik = staat.eigenPlek;
    strook.kaart.invalidateSize();
    strook.laag.clearLayers();
    L.marker([s.lat, s.lon], { icon: speld(s.volgorde ?? '', 'm-nu'), interactive: false, keyboard: false }).addTo(strook.laag);
    if (ik) L.marker([ik.lat, ik.lon], { icon: speld(svg('ik'), 'bus'), interactive: false, keyboard: false, zIndexOffset: 600 }).addTo(strook.laag);
    if (ik) strook.kaart.fitBounds(L.latLngBounds([[s.lat, s.lon], [ik.lat, ik.lon]]), { padding: [34, 34], maxZoom: 16, animate: false });
    else strook.kaart.setView([s.lat, s.lon], 15, { animate: false });
  } catch (e) { console.warn('De strook kaart kan niet worden bijgewerkt:', e); }
}

/** De eigen positie: alleen op het toestel, voor de kaart en de strook. */
export function zetPlek(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  staat.eigenPlek = { lat, lon };
  try { zetIk(); pasStrook(); } catch { /* de kaart is bijzaak */ }
}
