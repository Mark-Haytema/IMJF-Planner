// Kleine hulpfuncties die alle schermen delen.
export async function api(pad, opties = {}) {
  const res = await fetch('/api' + pad, {
    method: opties.method || (opties.body ? 'POST' : 'GET'),
    headers: opties.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opties.body ? JSON.stringify(opties.body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* geen inhoud */ }
  if (!res.ok) {
    const fout = new Error(data?.fout || `Fout ${res.status}`);
    fout.status = res.status;
    throw fout;
  }
  return data;
}

/** Maakt een element: h('button', { class: 'primair', onclick: fn }, 'Tekst') */
export function h(tag, attrs = {}, ...kinderen) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinderen.flat(Infinity)) {
    if (kind == null || kind === false) continue;
    el.append(kind instanceof Node ? kind : document.createTextNode(String(kind)));
  }
  return el;
}

export const tokenUitPad = () => location.pathname.split('/').filter(Boolean).pop();

const STATUS = {
  adres_onbekend: ['Adres niet gevonden', 'fout'], planbaar: ['Nog in te plannen', 'let-op'], dag_gekozen: ['Dag gekozen', ''],
  ingepland: ['Ingepland', 'goed'], onderweg: ['Monteur onderweg', 'live'], aangekomen: ['Monteur aanwezig', 'live'],
  afgerond: ['Afgerond', 'goed'], niet_gelukt: ['Niet gelukt', 'fout'], geannuleerd: ['Geannuleerd', ''],
  open: ['Open', 'goed'], gesloten: ['Gesloten', ''], vastgezet: ['Vastgezet', 'goed'], klaar: ['Klaar', ''],
};
export const statusTekst = s => STATUS[s]?.[0] || s;
export const statusLabel = s => h('span', { class: 'label ' + (STATUS[s]?.[1] || '') }, statusTekst(s));

export const speld = (tekst, extra = '') => window.L.divIcon({ className: '', html: `<div class="speld ${extra}">${tekst}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] });

export function maakKaart(el, midden, zoom = 12) {
  // Rustige kaart: de tegels van OpenStreetMap, in de stijl van de planner gedempt (zie .kaart-modern in stijl.css),
  // zodat routes en stops opvallen. De knoppen staan rechtsonder, uit de weg van de inhoud.
  el.classList.add('kaart-modern');
  const kaart = window.L.map(el, { scrollWheelZoom: false, zoomControl: false }).setView([midden.lat, midden.lon], zoom);
  window.L.control.zoom({ position: 'bottomright' }).addTo(kaart);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(kaart);
  return kaart;
}

/** Wit of zwart op de gegeven achtergrondkleur; op het oranje van de huisstijl is dat wit. */
function tekstOp(kleur) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(kleur.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#1F1F1F' : '#FFFFFF';
}

/** Haalt de huisstijl op (naam, kleur, logo) en zet de merkkleur op de pagina. */
export async function merk() {
  try {
    const m = await (await fetch('/api/merk')).json();
    if (/^#[0-9a-f]{6}$/i.test(m.kleur || '')) {
      document.documentElement.style.setProperty('--merk', m.kleur);
      document.documentElement.style.setProperty('--op-merk', tekstOp(m.kleur));
    }
    return m;
  } catch { return { naam: '', kleur: null, logo: null }; }
}

/** Het logo: het adres uit Instellingen, anders het meegeleverde logo van IkMaakJeFiets.
 *  Op een zwart vlak (donker) altijd het meegeleverde lichte logo: een eigen logo is daar mogelijk onleesbaar. */
export const logoVan = (m, donker = false) => donker ? '/logo-donker.svg' : m?.logo || '/logo.svg';

/** De kop bovenaan klant- en monteurpagina's: het logo. */
export function merkKop(m, donker = false) {
  return h('header', { class: 'kop met-logo' + (donker ? ' op-donker' : '') }, h('img', { src: logoVan(m, donker), alt: m?.naam || 'IkMaakJeFiets' }));
}
