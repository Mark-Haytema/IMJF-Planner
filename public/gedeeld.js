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

// ==== v2: gedeelde bouwstenen voor de nieuwe schermen (aanvraag, account, partner, werkplaats, kantoor) ====
// Uitleg en voorbeelden: docs/v2-bouwstenen.md. De opmaak staat in public/stijl.css onder "== v2 gedeeld ==".
// Alles bouwt met h(); niets zet zelf HTML uit gegevens (alleen de vaste iconen hieronder).

/** Bedrag in centen als '€ 12,50' (of '€ 12' bij hele euro's met heel: false). */
export function euro(cent, { heel = true } = {}) {
  if (cent == null || !Number.isFinite(Number(cent))) return '';
  const v = Number(cent) / 100;
  return new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', minimumFractionDigits: heel || v % 1 ? 2 : 0 }).format(v);
}

// Lijniconen (24x24, de kleur volgt de tekst). Alleen deze vaste tekenreeksen gaan als HTML het scherm in.
const PAD = {
  fiets: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h6l3.5 8M9 9 7.5 6H5m7 11 3-8m-3 8H5.5"/>',
  locatie: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  bus: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  werkplaats: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17v3h3l5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  foto: '<rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  document: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  vink: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  kruis: '<path d="M6 6l12 12M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  persoon: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  uitloggen: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  bliksem: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  schild: '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6.5L20.5 7"/>',
  bericht: '<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  huis: '<path d="M4 11.5 12 4l8 7.5V20H4z"/><path d="M10 20v-5.5h4V20"/>',
  agenda: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  telefoon: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7 2 2 0 0 1 6.5 3.5z"/>',
};
export const ICONEN = Object.keys(PAD);

/** Een icoon als element: icoon('fiets'). Onbekende naam: een leeg vakje. */
export function icoon(naam, { klasse = '' } = {}) {
  const el = h('span', { class: `v2-icoon ${klasse}`.trim(), 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PAD[naam] || ''}</svg>`;
  return el;
}

/**
 * De kop van klant- en partnerpagina's: logo links; rechts wie is ingelogd en een knop om uit te loggen.
 * paginaKop({ merk: await merk(), wie: 'Sanne de Vries', opUitloggen: async () => {...}, extra: element })
 * Zonder `wie` alleen het logo (bv. op het aanvraagformulier).
 */
export function paginaKop({ merk: m = null, wie = null, opUitloggen = null, extra = null, thuis = '/' } = {}) {
  return h('header', { class: 'v2-kop' },
    // In de donkere modus het logo met lichte ondertitel (het gewone heeft donkergrijze letters, onleesbaar op zwart).
    // Een eigen logo uit de huisstijl blijft altijd staan: daar is geen donkere versie van.
    h('a', { class: 'v2-kop-logo', href: thuis }, m?.logo
      ? h('img', { src: logoVan(m), alt: m?.naam || 'IkMaakJeFiets' })
      : h('picture', {}, h('source', { srcset: logoVan(m, true), media: '(prefers-color-scheme: dark)' }), h('img', { src: logoVan(m), alt: m?.naam || 'IkMaakJeFiets' }))),
    h('div', { class: 'v2-kop-rechts' },
      extra,
      wie ? h('span', { class: 'v2-kop-wie' }, icoon('persoon'), h('span', {}, wie)) : null,
      opUitloggen ? h('button', { type: 'button', class: 'mini v2-kop-uit', onclick: opUitloggen }, icoon('uitloggen'), 'Uitloggen') : null));
}

/**
 * Stappenbalk boven een formulier in stappen: stappenbalk(['Fiets', 'Adres', 'Gegevens', 'Controleren'], 1)
 * (de tweede stap is bezig). Gedane stappen krijgen een vinkje.
 */
export function stappenbalk(stappen, huidig = 0) {
  return h('ol', { class: 'v2-stappen', 'aria-label': `Stap ${huidig + 1} van ${stappen.length}` },
    stappen.map((s, i) => h('li', { class: i < huidig ? 'klaar' : i === huidig ? 'huidig' : '', 'aria-current': i === huidig ? 'step' : null },
      h('span', { class: 'v2-stap-nr' }, i < huidig ? icoon('vink') : String(i + 1)), h('span', { class: 'v2-stap-tekst' }, s))));
}

let veldNr = 0;
/**
 * Een formulierveld met label, hulptekst en foutmelding (minstens 16px, ook op een telefoon).
 * const v = veld({ label: 'Postcode', naam: 'postcode', hulp: 'Bijvoorbeeld 1012 AB', autocomplete: 'postal-code', verplicht: true });
 * v.invoer.value, v.zetFout('Deze postcode bestaat niet') / v.zetFout(null).
 * type: 'text' (standaard), 'email', 'tel', 'password', 'number', 'textarea', 'select' (met opties: [{ waarde, tekst }]).
 * Overige sleutels (autocomplete, inputmode, placeholder, maxlength, ...) gaan als attribuut naar het invoerveld.
 */
export function veld({ label, naam, type = 'text', waarde = '', hulp = null, fout = null, verplicht = false, opties = [], ...rest } = {}) {
  const id = `v2-veld-${++veldNr}`;
  const hulpId = `${id}-hulp`, foutId = `${id}-fout`;
  const attrs = { id, name: naam, required: verplicht, 'aria-describedby': [hulp ? hulpId : null, foutId].filter(Boolean).join(' '), ...rest };
  const invoer = type === 'textarea' ? h('textarea', { ...attrs, rows: rest.rows || 4 }, waarde)
    : type === 'select' ? h('select', attrs, opties.map(o => h('option', { value: o.waarde, selected: String(o.waarde) === String(waarde) }, o.tekst)))
    : h('input', { ...attrs, type, value: waarde });
  const foutEl = h('p', { class: 'v2-veld-fout', id: foutId, role: 'alert' });
  const el = h('div', { class: 'v2-veld' },
    h('label', { for: id }, label, verplicht ? null : h('span', { class: 'v2-optioneel' }, ' (niet verplicht)')),
    hulp ? h('p', { class: 'v2-veld-hulp', id: hulpId }, hulp) : null, invoer, foutEl);
  el.invoer = invoer;
  el.zetFout = tekst => { foutEl.textContent = tekst || ''; el.classList.toggle('met-fout', !!tekst); invoer.setAttribute('aria-invalid', tekst ? 'true' : 'false'); };
  el.zetFout(fout);
  return el;
}

let keuzeNr = 0;
/**
 * Grote aanklikbare kaarten met een icoon; één keuze (radioknoppen, dus ook met het toetsenbord te bedienen).
 * keuzekaarten({ naam: 'soort', waarde: 'op_locatie', opKeuze: w => ..., opties: [
 *   { waarde: 'op_locatie', titel: 'Bij jou thuis', tekst: 'De monteur komt langs', icoon: 'locatie' }, ...] })
 */
export function keuzekaarten({ naam = `keuze-${++keuzeNr}`, opties = [], waarde = null, opKeuze = null, label = null } = {}) {
  return h('div', { class: 'v2-keuzes', role: 'radiogroup', 'aria-label': label },
    opties.map(o => h('label', { class: 'v2-keuze' + (o.uit ? ' uit' : '') },
      h('input', { type: 'radio', name: naam, value: o.waarde, checked: String(o.waarde) === String(waarde), disabled: o.uit, onchange: () => opKeuze?.(o.waarde) }),
      o.icoon ? icoon(o.icoon, { klasse: 'v2-keuze-icoon' }) : null,
      h('span', { class: 'v2-keuze-tekst' }, h('strong', {}, o.titel), o.tekst ? h('span', {}, o.tekst) : null),
      o.prijs ? h('span', { class: 'v2-keuze-prijs' }, o.prijs) : null)));
}

/**
 * De statuslijn voor klantStatus (src/aanvragen.js): de stap van nu groot, eronder de lijn met alle stappen.
 * statuslijn(aanvraag.klant_status)
 */
export function statuslijn(status) {
  if (!status) return null;
  const eind = ['afgewezen', 'geannuleerd'].includes(status.code);
  return h('section', { class: 'v2-status' + (eind ? ' eind' : '') },
    h('p', { class: 'v2-status-nu' }, status.tekst),
    status.afspraak ? h('p', { class: 'v2-status-afspraak' }, status.afspraak.datum_tekst, status.afspraak.van ? `, ${status.afspraak.van} - ${status.afspraak.tot}` : '') : null,
    status.toelichting ? h('p', { class: 'v2-status-toelichting' }, status.toelichting) : null,
    h('ol', { class: 'v2-statuslijn' }, status.stappen.map(s => h('li', { class: s.klaar ? 'klaar' : s.huidig ? 'huidig' : '', 'aria-current': s.huidig ? 'step' : null }, s.tekst))));
}

/** Een lege toestand: leeg({ icoon: 'fiets', titel: 'Nog geen reparaties', tekst: '...', knop: h('a', {...}) }) */
export function leeg({ icoon: ic = 'info', titel, tekst = null, knop = null } = {}) {
  return h('div', { class: 'v2-leeg' }, icoon(ic, { klasse: 'v2-leeg-icoon' }), h('p', { class: 'v2-leeg-titel' }, titel), tekst ? h('p', { class: 'zacht' }, tekst) : null, knop);
}

/**
 * Een korte melding die vanzelf verdwijnt (en voor schermlezers wordt voorgelezen).
 * toast('Opgeslagen'), toast('Dat lukte niet', { soort: 'fout' }); soort: 'goed' | 'fout' | 'let-op'.
 */
export function toast(tekst, { soort = 'goed', ms = 4000 } = {}) {
  let bak = document.getElementById('v2-meldingen');
  if (!bak) bak = h('div', { id: 'v2-meldingen', class: 'v2-meldingen', 'aria-live': 'polite', role: 'status' });
  // Een venster dat met showModal() open staat ligt boven alles in <body>; de meldingen gaan dan mee dat venster in, en
  // terug naar <body> als het sluit (anders verdwijnt een melding samen met het venster).
  const boven = [...document.querySelectorAll('dialog[open]')].filter(d => d.matches(':modal')).at(-1) || document.body;
  if (bak.parentElement !== boven) {
    boven.append(bak);
    if (boven !== document.body) boven.addEventListener('close', () => { if (bak.parentElement === boven) document.body.append(bak); }, { once: true });
  }
  const el = h('div', { class: `v2-toast ${soort}` }, icoon(soort === 'goed' ? 'vink' : 'info'), h('span', {}, tekst));
  bak.append(el);
  setTimeout(() => { el.classList.add('weg'); setTimeout(() => el.remove(), 300); }, ms);
  return el;
}

/**
 * Een bevestigvenster; geeft een Promise met true (ja) of false (nee, Esc, buiten het venster).
 * if (await bevestig({ titel: 'Aanvraag annuleren?', tekst: '...', ja: 'Annuleren', nee: 'Terug', gevaarlijk: true })) ...
 */
export function bevestig({ titel, tekst = null, ja = 'Ja', nee = 'Annuleren', gevaarlijk = false } = {}) {
  return new Promise(klaar => {
    const venster = h('dialog', { class: 'v2-venster', 'aria-labelledby': 'v2-venster-titel' },
      h('h2', { id: 'v2-venster-titel' }, titel), tekst ? h('p', {}, tekst) : null,
      h('div', { class: 'v2-venster-knoppen' },
        h('button', { type: 'button', value: 'nee', onclick: () => venster.close('nee') }, nee),
        h('button', { type: 'button', class: gevaarlijk ? 'primair gevaar-vol' : 'primair', onclick: () => venster.close('ja') }, ja)));
    venster.addEventListener('close', () => { klaar(venster.returnValue === 'ja'); venster.remove(); });
    venster.addEventListener('click', e => { if (e.target === venster) venster.close('nee'); });
    document.body.append(venster);
    venster.showModal();
  });
}

/**
 * Bestanden kiezen en meteen uploaden, met een voorvertoning en voortgang per bestand.
 * const kiezer = bestandskiezer({ uploadUrl: `/api/aanvraag/upload?concept=${concept}`, opGeupload: b => ..., opVerwijder: async b => ... });
 * Het bestand gaat als ruwe body (Content-Type van het bestand, naam in de kop X-Bestandsnaam); de server antwoordt met
 * de bijlage ({ id, soort, mime, grootte, naam }). kiezer.bijlagen() geeft wat er is geüpload. De server controleert
 * soort, grootte en aantal opnieuw (src/opslag.js); `accept` en `maxMb` hier zijn alleen voor het gemak van de gebruiker.
 */
export function bestandskiezer({ uploadUrl, accept = 'image/jpeg,image/png,image/webp,image/heic,.heic,video/mp4,video/quicktime,application/pdf', max = 12, maxMb = 100, tekst = "Foto's of video toevoegen", opGeupload = null, opVerwijder = null } = {}) {
  const lijst = h('ul', { class: 'v2-bestanden' });
  const klaar = [];
  const invoer = h('input', { type: 'file', multiple: true, accept, class: 'alleen-lezer', onchange: () => { [...invoer.files].forEach(stuur); invoer.value = ''; } });
  const knop = h('label', { class: 'v2-bestand-knop' }, invoer, icoon('upload'), h('span', {}, tekst));
  const el = h('div', { class: 'v2-bestandskiezer' }, knop, lijst);

  function stuur(bestand) {
    const balk = h('progress', { max: 100, value: 0 });
    const status = h('span', { class: 'v2-bestand-status' }, 'Bezig...');
    const beeld = bestand.type.startsWith('image/') && !/heic/i.test(bestand.type) ? h('img', { src: URL.createObjectURL(bestand), alt: '' })
      : icoon(bestand.type.startsWith('video/') ? 'video' : bestand.type === 'application/pdf' ? 'document' : 'foto');
    const rij = h('li', { class: 'v2-bestand bezig' }, h('span', { class: 'v2-bestand-beeld' }, beeld), h('span', { class: 'v2-bestand-naam' }, bestand.name, status), balk);
    lijst.append(rij);
    if (klaar.length + lijst.querySelectorAll('.bezig').length > max) return mislukt(`Hooguit ${max} bestanden.`);
    if (bestand.size > maxMb * 1024 * 1024) return mislukt(`Te groot (hooguit ${maxMb} MB).`);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl);
    xhr.setRequestHeader('Content-Type', bestand.type || 'application/octet-stream');
    xhr.setRequestHeader('X-Bestandsnaam', encodeURIComponent(bestand.name).slice(0, 200));
    xhr.upload.onprogress = e => { if (e.lengthComputable) balk.value = Math.round((e.loaded / e.total) * 100); };
    xhr.onerror = () => mislukt('Geen verbinding.');
    xhr.onload = () => {
      let data = null; try { data = JSON.parse(xhr.responseText); } catch { /* geen json */ }
      if (xhr.status < 200 || xhr.status >= 300) return mislukt(data?.fout || `Fout ${xhr.status}`);
      klaar.push(data);
      rij.classList.remove('bezig'); balk.remove(); status.textContent = 'Toegevoegd';
      rij.append(h('button', { type: 'button', class: 'mini v2-bestand-weg', 'aria-label': `${bestand.name} verwijderen`, onclick: async () => {
        if (opVerwijder) { try { await opVerwijder(data); } catch (e) { return toast(e.message, { soort: 'fout' }); } }
        klaar.splice(klaar.indexOf(data), 1); rij.remove();
      } }, icoon('kruis')));
      opGeupload?.(data);
    };
    xhr.send(bestand);
    function mislukt(reden) { rij.classList.remove('bezig'); rij.classList.add('mislukt'); balk.remove(); status.textContent = reden; rij.append(h('button', { type: 'button', class: 'mini v2-bestand-weg', 'aria-label': 'Weghalen', onclick: () => rij.remove() }, icoon('kruis'))); }
  }
  el.bijlagen = () => [...klaar];
  return el;
}

/**
 * De vaste opbouw van een v2-pagina die nog leeg is: kop en een "in aanbouw"-melding. Voor de modules in
 * public/aanvraag/, account/, partner/ en werkplaats/ totdat het echte scherm er staat.
 */
export async function inAanbouw(titel) {
  const m = await merk();
  const app = document.getElementById('app');
  app.replaceChildren(paginaKop({ merk: m }),
    h('section', { class: 'held' }, h('p', { class: 'oogje' }, 'In aanbouw'), h('h1', {}, titel), h('p', {}, 'Dit onderdeel van IkMaakJeFiets wordt op dit moment gebouwd.')),
    leeg({ icoon: 'werkplaats', titel: 'Hier komt binnenkort meer', tekst: 'Kom later nog eens terug.' }));
}
