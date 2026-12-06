import { api, h, statusLabel, statusTekst, maakKaart, speld, merk, logoVan } from '/gedeeld.js';
import { maakZoek } from '/beheer/zoek.js';
import { maakChat } from '/beheer/gesprek.js';
import { maakNieuwBinnen } from '/beheer/nieuwbinnen.js';
import { toast } from '/gedeeld.js';
import { inlogScherm, mijnAccount } from '/beheer/inloggen.js';
import { laadKoppelingen } from '/beheer/koppelingen.js';
import { laadAchtergronden } from '/beheer/achtergronden.js';
import { zetAchtergrond, wisAchtergrond } from '/achtergrond.js';
let huis = null; // huisstijl uit Instellingen (naam, kleur, logo); komt binnen terwijl het scherm al wordt opgebouwd
const huisKlaar = merk().then(m => { huis = m; });

const app = document.getElementById('app'), balk = document.getElementById('balk');
const TABS = [['vandaag', 'Vandaag'], ['aanvragen', 'Aanvragen'], ['planning', 'Planning'], ['ritten', 'Ritten'], ['dynamisch', 'Dynamisch plannen'], ['werkorders', 'Werkorders'],
  ['klanten', 'Klanten'], ['partners', 'Partners'], ['gesprekken', 'Gesprekken'], ['berichten', 'Klantberichten'],
  ['regios', "Regio's"], ['monteurs', 'Monteurs'], ['werksoorten', 'Werksoorten'], ['kortingscodes', 'Kortingscodes'], ['garantie', 'Garantie'], ['rapport', 'Rapportage'], ['meldingen', 'Meldingen'], ['gebruikers', 'Gebruikers'], ['instellingen', 'Instellingen'], ['systeem', 'Systeem'],
  ['account', 'Mijn account']];
// v2: het menu in drie groepen. Werkplaats is een eigen pagina (/werkplaats) en staat als link in de groep Werk.
// Mijn account staat onderaan bij de naam van wie is ingelogd, niet in een groep.
const GROEPEN = [['werk', 'Werk', ['vandaag', 'aanvragen', 'planning', 'ritten', 'dynamisch', 'werkorders', '/werkplaats']],
  ['relaties', 'Relaties', ['klanten', 'partners', 'gesprekken', 'berichten']],
  ['beheer', 'Beheer', ['regios', 'monteurs', 'werksoorten', 'kortingscodes', 'garantie', 'rapport', 'meldingen', 'gebruikers', 'instellingen', 'systeem']]];
// Op de telefoon staan deze in de strook bovenaan; de rest zit achter de knop Menu.
const SNEL = ['vandaag', 'aanvragen', 'planning'];
let ik = null, portaalUrl, ticketUrl = ''; // wie is er ingelogd: { naam, rol }
let tab = 'vandaag', datum = vandaag(), timer = null, kaart = null, laag = null, melding = null;
// Het kaartvlak blijft bestaan tussen verversingen; alleen de spelden worden opnieuw getekend.
const kaartEl = h('div', { class: 'kaartvlak' });

function vandaag() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date()); }
function plusDag(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
const dagNaam = d => new Date(d + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const naarMin = t => { const [u, m] = t.split(':').map(Number); return u * 60 + m; };
const naarTijd = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const veld = (tekst, el) => h('label', {}, tekst, el);

// Lijn-iconen voor het menu en de ronde knoppen: eigen tekeningen op een raster van 24, in de kleur van de tekst.
const ICOON = {
  vandaag: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/><circle cx="12" cy="15" r="1.3" fill="currentColor" stroke="none"/>',
  planning: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H14a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h5.5"/>',
  ritten: '<path d="M2.5 6.5h11v10h-11zM13.5 10h4l3.5 3v3.5h-7.5"/><circle cx="7" cy="17.5" r="1.9"/><circle cx="17" cy="17.5" r="1.9"/>',
  // 0.22: dynamisch plannen: een rit (lijn met haltes) met een vonk erboven
  dynamisch: '<path d="M3 18.5h4.5l3-5 3 3 3.5-6h4"/><circle cx="3" cy="18.5" r="1.2" fill="currentColor" stroke="none"/><path d="M15 3.5v3M13.5 5h3M19.5 7v2M18.5 8h2"/>',
  werkorders: '<rect x="5" y="4.5" width="14" height="16" rx="2.5"/><path d="M9 4.5v-1h6v1M9 10.5h6M9 14.5h6"/>',
  regios: '<path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.3"/>',
  monteurs: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/>',
  werksoorten: '<path d="M14.6 6.4a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a5.6 5.6 0 0 1-7.4 7.4l-6.6 6.6a2 2 0 0 1-2.9-2.9l6.6-6.6a5.6 5.6 0 0 1 7.4-7.4z"/>',
  rapport: '<path d="M4 20h16M7 20v-6M12 20V6M17 20v-9"/>',
  gesprekken: '<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5z"/>',
  berichten: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M4.5 8l7.5 5.5L19.5 8"/>',
  meldingen: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
  gebruikers: '<circle cx="9" cy="8.5" r="3"/><path d="M3 19.5c0-3 2.6-5 6-5s6 2 6 5M16 5.8a3 3 0 0 1 0 5.4M17.5 14.8c2 .6 3.5 2.2 3.5 4.7"/>',
  instellingen: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  systeem: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
  portaal: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  telefoon: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
  uit: '<path d="M10 4H6a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 6 20h4M15 8l4 4-4 4M19 12H9"/>',
  vorige: '<path d="M14.5 6l-6 6 6 6"/>', volgende: '<path d="M9.5 6l6 6-6 6"/>', omhoog: '<path d="M6 14.5l6-6 6 6"/>', omlaag: '<path d="M6 9.5l6 6 6-6"/>', kruis: '<path d="M7 7l10 10M17 7L7 17"/>',
  zoek: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>', vink: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  verstuur: '<path d="M20.5 3.5L10 14M20.5 3.5l-6.3 17-4.2-6.5-6.5-4.2z"/>',
  // v2
  aanvragen: '<path d="M4 13.5l2.2-7.2A1.5 1.5 0 0 1 7.6 5.2h8.8a1.5 1.5 0 0 1 1.4 1.1L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z"/><path d="M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20"/>',
  klanten: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><circle cx="12" cy="10" r="2.5"/><path d="M8.5 16.5c.6-1.7 1.9-2.6 3.5-2.6s2.9.9 3.5 2.6M3 8h2M3 12h2M3 16h2"/>',
  partners: '<path d="M3.5 20V8l5-3 5 3v12M13.5 20v-9l4-2.5 3 2V20M2.5 20h19M6.5 11h2M6.5 14.5h2M16.5 13h1.5M16.5 16h1.5"/>',
  kortingscodes: '<path d="M3.5 12.2V5.5a2 2 0 0 1 2-2h6.7l8.3 8.3a1.6 1.6 0 0 1 0 2.2l-6.5 6.5a1.6 1.6 0 0 1-2.2 0z"/><circle cx="8.2" cy="8.2" r="1.3"/>',
  garantie: '<path d="M12 3.5l7 2.8v5.4c0 4.3-2.9 7.3-7 8.8-4.1-1.5-7-4.5-7-8.8V6.3z"/><path d="M8.8 12.2l2.2 2.2 4.2-4.4"/>',
  '/werkplaats': '<path d="M3 10.5h18M5 10.5V20M19 10.5V20M8 10.5v-4h3v4M13.5 10.5V5H17v5.5"/>',
  account: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="10" r="2.8"/><path d="M6.6 18.2c1.1-2 3-3.1 5.4-3.1s4.3 1.1 5.4 3.1"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', plus: '<path d="M12 5v14M5 12h14"/>',
};
function icoon(naam) {
  const el = h('span', { class: 'icoon', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" focusable="false">${ICOON[naam]}</svg>`; // vaste tekeningen uit de lijst hierboven, geen invoer van buiten
  return el;
}
const merkBlok = () => h('div', { class: 'balk-merk' }, h('img', { src: logoVan(huis, true), alt: huis?.naam || 'IkMaakJeFiets' }), h('span', {}, 'planner'));

function zeg(tekst, soort = '') { melding = h('div', { class: 'melding ' + soort }, tekst); }
async function doe(fn, klaar) {
  try { const uit = await fn(); if (klaar) zeg(typeof klaar === 'function' ? klaar(uit) : klaar); }
  catch (e) { if (e.status === 401) return toonLogin(); zeg(e.message, 'fout'); }
  haalTellers(); // een melding afhandelen of vastleggen verandert de teller in het menu
  // Een werkorder die via "Zoek overal" is geopend terwijl Instellingen nog niet-opgeslagen wijzigingen heeft: het scherm
  // niet opnieuw opbouwen (dan zouden die wijzigingen weg zijn), alleen de melding tonen.
  if (tab === 'instellingen' && instVuil) { if (melding) { app.querySelector(':scope > .melding')?.remove(); app.prepend(melding); melding = null; } return; }
  toon();
}

// Een planner ziet de schermen voor de beheerder niet: niet in het menu en niet in "Zoek overal".
const mag = id => ik?.rol === 'beheerder' || !['gebruikers', 'instellingen', 'systeem'].includes(id);
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

// v2: het menu. Op een breed scherm een zijbalk met groepen; op de telefoon een strook met de vaakst gebruikte schermen
// en een knop Menu die de rest als paneel opent. menuDicht: welke groepen zijn ingeklapt (standaard alleen Beheer).
let menuOpen = false;
const menuDicht = (() => { try { return JSON.parse(localStorage.getItem('kant-menu-dicht') || 'null') || { beheer: true }; } catch { return { beheer: true }; } })();
function zetMenu(open) {
  menuOpen = open;
  balk.querySelector('.kant-menu')?.classList.toggle('open', open);
  const k = balk.querySelector('.kant-menuknop');
  if (k) { k.setAttribute('aria-expanded', String(open)); k.querySelector('.icoon')?.replaceWith(icoon(open ? 'kruis' : 'menu')); }
  if (open) balk.querySelector('.kant-menu [aria-current="page"], .kant-menu button')?.focus({ preventScroll: true });
}
addEventListener('keydown', e => { if (e.key === 'Escape' && menuOpen) { zetMenu(false); balk.querySelector('.kant-menuknop')?.focus(); } });
addEventListener('pointerdown', e => { if (menuOpen && !balk.contains(e.target)) zetMenu(false); });

function tekenBalk() {
  balk.classList.remove('verborgen');
  document.body.classList.remove('uitgelogd');
  wisAchtergrond();
  const schuif = balk.scrollLeft;
  // Stond de focus op een knop in het menu, dan staat hij daar na het opnieuw tekenen weer.
  const metFocus = balk.contains(document.activeElement) ? document.activeElement.dataset : null;
  balk.setAttribute('aria-label', 'Hoofdmenu');
  const naamVan = id => TABS.find(t => t[0] === id)?.[1] || id;
  const kies = id => {
    zetMenu(false);
    // Via het menu begin je een scherm altijd bij het begin: Aanvragen bij de lijst, Klanten zonder klant open.
    if (id === 'aanvragen') aanv = { weergave: 'lijst' };
    if (id === 'klanten') klantOpen = null;
    tab = id; melding = null; toon();
  };
  const knop = id => (id === '/werkplaats'
    ? h('a', { class: 'knop', href: '/werkplaats', target: '_blank', rel: 'noopener', title: 'Het werkplaatsbord opent in een nieuw tabblad' }, icoon(id), h('span', {}, 'Werkplaats'))
    : h('button', { class: id === tab ? 'actief' : '', 'data-tab': id, 'aria-current': id === tab ? 'page' : null, onclick: () => kies(id) }, icoon(id), h('span', {}, naamVan(id))));
  // Een groep is in te klappen (onthouden in deze browser); de groep met het scherm van nu staat altijd open.
  const groepen = GROEPEN.map(([gid, kop, ids]) => {
    const zichtbaar = ids.filter(id => id.startsWith('/') || mag(id));
    if (!zichtbaar.length) return null;
    const open = !menuDicht[gid] || zichtbaar.includes(tab);
    const lijst = h('div', { class: 'kant-groep-lijst', id: `kant-groep-${gid}`, hidden: !open }, zichtbaar.map(knop));
    return h('div', { class: 'kant-groep' }, h('button', { class: 'kant-groep-kop', 'aria-expanded': String(open), 'aria-controls': `kant-groep-${gid}`, 'data-fk': `groep-${gid}`,
      onclick: e => { const nu = lijst.hidden; lijst.hidden = !nu; e.currentTarget.setAttribute('aria-expanded', String(nu)); menuDicht[gid] = !nu; try { localStorage.setItem('kant-menu-dicht', JSON.stringify(menuDicht)); } catch { /* geen opslag */ } } },
      h('span', {}, kop), icoon('omlaag')), lijst);
  });
  const menuKnop = h('button', { class: 'kant-menuknop', 'data-fk': 'menu', 'aria-expanded': String(menuOpen), 'aria-controls': 'kant-menu', onclick: () => zetMenu(!menuOpen) }, icoon(menuOpen ? 'kruis' : 'menu'), h('span', {}, 'Menu'));
  balk.replaceChildren(merkBlok(),
    h('button', { class: 'zoekknop', 'data-fk': 'zoek', 'aria-haspopup': 'dialog', 'aria-keyshortcuts': MAC ? 'Meta+K' : 'Control+K', title: 'Zoek een aanvraag, klant, werkorder, rit, monteur of scherm (ook met de toets /)', 'aria-label': 'Zoek overal', onclick: () => zoek.open() }, icoon('zoek'), h('span', {}, 'Zoek overal'), h('kbd', { 'aria-hidden': 'true' }, MAC ? '⌘K' : 'Ctrl K')),
    // Telefoon: de drie schermen die het meest worden gebruikt, en de knop Menu voor de rest.
    h('div', { class: 'kant-snel' }, SNEL.filter(mag).map(id => h('button', { class: id === tab ? 'actief' : '', 'data-snel': id, 'aria-current': id === tab ? 'page' : null, onclick: () => kies(id) }, icoon(id), h('span', {}, naamVan(id))))),
    menuKnop,
    h('div', { class: 'kant-menu' + (menuOpen ? ' open' : ''), id: 'kant-menu' },
      portaalUrl ? h('a', { class: 'knop portaal', href: portaalUrl, target: '_blank', rel: 'noopener', title: 'Werkbonnen beoordelen in het portaal' }, icoon('portaal'), 'Naar het portaal') : null,
      groepen,
      h('span', { class: 'balk-rek' }),
      ik ? h('button', { class: 'kant-wie' + (tab === 'account' ? ' actief' : ''), 'data-tab': 'account', 'aria-current': tab === 'account' ? 'page' : null, title: 'Mijn account en de tweede stap bij het inloggen', onclick: () => kies('account') },
        icoon('account'), h('span', {}, h('span', { class: 'kant-wie-naam' }, ik.naam), h('span', { class: 'kant-wie-rol' }, { beheerder: 'Beheerder', planner: 'Planner' }[ik.rol] || ik.rol))) : null,
      h('a', { class: 'knop', href: '/monteur', target: '_blank' }, icoon('telefoon'), 'Monteur-pagina'),
      h('button', { onclick: async () => { await api('/beheer/uitloggen', { method: 'POST' }); ik = null; toonLogin(); } }, icoon('uit'), 'Uitloggen')));
  toonTellers();
  if (metFocus?.tab || metFocus?.fk || metFocus?.snel) balk.querySelector(metFocus.tab ? `[data-tab="${metFocus.tab}"]` : metFocus.snel ? `[data-snel="${metFocus.snel}"]` : `[data-fk="${metFocus.fk}"]`)?.focus({ preventScroll: true });
  // Op een smal scherm is het menu een strook die opzij schuift: houd de plek vast en zorg dat de actieve keuze in beeld staat.
  balk.scrollLeft = schuif;
  const actief = balk.querySelector('.actief');
  if (actief && balk.scrollWidth > balk.clientWidth) {
    const a = actief.getBoundingClientRect(), b = balk.getBoundingClientRect();
    if (a.left < b.left + 8 || a.right > b.right - 8) balk.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  }
}

// Volgnummer: komt er tijdens het opbouwen een nieuwe toon() (hashchange, klik), dan tekent alleen de laatste.
let toonNr = 0, toonBezig = false;
async function toon() {
  clearInterval(timer); timer = null;
  const nr = ++toonNr;
  toonBezig = true;
  try {
    if (!ik) { ik = await api('/beheer/ik'); haalTellers(); }
    await huisKlaar;
    if (portaalUrl === undefined) { const o = await api('/beheer/instellingen'); portaalUrl = o.instellingen.portaal_url || ''; ticketUrl = o.instellingen.portaal_ticket_url || ''; }
    tekenBalk();
    if (!mag(tab)) tab = 'vandaag';
    zetAdres();
    const inhoud = await ({ planning, ritten, werkorders, berichten, gesprekken: chat.scherm, vandaag: vandaagScherm, instellingen, rapport, gebruikers, meldingen, systeem,
      regios: async () => [...await regioScherm(), ...await deelB('servicegebied', { binnen: true })], monteurs: async () => [...await stam('monteurs'), ...await stam('voertuigen')], werksoorten: () => stam('werksoorten'),
      aanvragen: aanvragenScherm, account: () => mijnAccount(schermCtx()),
      dynamisch: () => deelB('dynamisch'),
      klanten: () => deelB('klanten'), partners: () => deelB('partners'), kortingscodes: () => deelB('kortingscodes'), garantie: () => deelB('garantie') })[tab]();
    // Knoppen met een vaste sleutel (data-fk) houden de focus als het scherm opnieuw wordt opgebouwd, zodat je met het toetsenbord kunt doorwerken.
    // Alleen als de focus in het werkvlak stond: wie in het gespreks-paneel of in het menu bezig is, blijft daar.
    if (nr !== toonNr) return; // ingehaald door een nieuwere toon()
    const fk = app.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    app.replaceChildren(...[melding, ...inhoud].filter(Boolean));
    // Is de knop zelf nu uitgeschakeld (de onderste regel kan niet verder omlaag), dan gaat de focus naar zijn tegenhanger.
    if (fk) (app.querySelector(`[data-fk="${fk}"]:not(:disabled)`) || app.querySelector(`[data-fk="${fk.replace(/^(op|neer)-/, m => (m === 'op-' ? 'neer-' : 'op-'))}"]:not(:disabled)`))?.focus({ preventScroll: true });
    melding = null;
    toonTellers(); // ook de knoppen "Bericht aan ..." in het werkvlak krijgen hun teller terug
    if (naToon) { const fn = naToon; naToon = null; fn(); }
    if (tab === 'planning') { tekenKaart(); legTijdlijn(); licht(); timer = setInterval(() => { if (!document.hidden && !sleep && !document.querySelector('select:focus, input:focus, textarea:focus, dialog[open]')) toon(); }, 30000); }
  } catch (e) {
    if (nr !== toonNr) return;
    if (e.status === 401) return toonLogin();
    // v2: een account met de rol werkplaats komt hier niet in; wijs de weg naar het werkplaatsbord.
    if (e.status === 403 && !ik) return app.replaceChildren(h('div', { class: 'smal inlog' }, h('div', { class: 'kaart' }, h('h2', {}, 'Alleen de werkplaats'), h('p', {}, e.message),
      h('div', { class: 'rij' }, h('a', { class: 'knop primair', href: '/werkplaats' }, 'Naar het werkplaatsbord'), h('button', { onclick: async () => { await api('/beheer/uitloggen', { method: 'POST' }).catch(() => {}); toonLogin(); } }, 'Uitloggen')))));
    app.replaceChildren(h('div', { class: 'melding fout' }, e.message));
  } finally { if (nr === toonNr) toonBezig = false; }
}

function toonLogin() {
  clearInterval(timer);
  ik = null;
  zoek.dicht(); chat.sluitPaneel(false); zetMenu(false);
  document.title = 'Inloggen - IMJF planner';
  balk.classList.add('verborgen');
  document.body.classList.add('uitgelogd');
  zetAchtergrond('kantoor', { inlog: true });   // de foto met de lus achter het inlogscherm
  const kop = h('header', { class: 'inlog-kop' }, merkBlok());
  huisKlaar.then(() => kop.replaceChildren(merkBlok()));
  // v2: het inlogscherm met de tweede stap staat in public/beheer/inloggen.js. Daarna verder waar je was (ook het adres).
  inlogScherm({ app, kop, klaar: () => { ik = null; vanAdres(); toon(); } });
}

// ================= v2: aanvragen, deel B (klanten, partners, ...) en het adres in de balk ==========
// Aanvragen: de lijst (public/beheer/aanvragen.js), één aanvraag (aanvraag.js) en aanmaken (aanvraag-nieuw.js).
// Het adres volgt het scherm, zodat een link werkt: #aanvragen (met filters: #aanvragen?status=nieuw), #aanvragen/nieuw,
// #aanvraag/A-10012, #klanten, #klanten/<id>, #partners, #kortingscodes, #garantie, #account.
let aanv = { weergave: 'lijst' }, klantOpen = null;
const EIGEN_TABS = ['partners', 'kortingscodes', 'garantie', 'account', 'dynamisch'];
/** Leest het adres; true als het een scherm van hier is (dan staan tab en de keuze goed). */
function vanAdres() {
  let a = location.hash.slice(1), m;
  try { a = decodeURIComponent(a); } catch { return false; }
  if ((m = /^aanvraag\/([A-Za-z0-9-]{1,20})$/.exec(a))) { tab = 'aanvragen'; aanv = { weergave: 'detail', sleutel: m[1] }; return true; }
  if (a === 'aanvragen/nieuw') { tab = 'aanvragen'; aanv = { weergave: 'nieuw', voorinvullen: aanv.voorinvullen }; return true; }
  if (/^aanvragen(\?.*)?$/.test(a)) { tab = 'aanvragen'; aanv = { weergave: 'lijst' }; return true; }
  if ((m = /^klanten(?:\/(\d{1,9}))?$/.exec(a))) { tab = 'klanten'; klantOpen = m[1] ? Number(m[1]) : null; return true; }
  if (EIGEN_TABS.includes(a)) { tab = a; return true; }
  return false;
}
/** Zet het adres bij het scherm dat nu open is (zonder nieuwe stap in de geschiedenis); ruimt het op bij andere schermen. */
function zetAdres() {
  const van = location.hash;
  let doel = null;
  if (tab === 'aanvragen') doel = aanv.weergave === 'detail' ? `#aanvraag/${aanv.sleutel}` : aanv.weergave === 'nieuw' ? '#aanvragen/nieuw' : (van.startsWith('#aanvragen?') ? van : '#aanvragen');
  else if (tab === 'klanten') doel = klantOpen ? `#klanten/${klantOpen}` : '#klanten';
  else if (EIGEN_TABS.includes(tab)) doel = `#${tab}`;
  if (doel) { if (van !== doel) history.replaceState(null, '', doel); }
  else if (/^#(aanvraag\/|aanvragen|klanten|partners$|kortingscodes$|garantie$|account$|dynamisch$)/.test(van)) history.replaceState(null, '', location.pathname + location.search);
}
addEventListener('hashchange', () => { if ((ik || toonBezig) && vanAdres()) { melding = null; zetMenu(false); toon(); } });

function openAanvraag(sleutel) {
  const doel = `#aanvraag/${encodeURIComponent(String(sleutel))}`;
  if (location.hash === doel) { vanAdres(); toon(); } else location.hash = doel; // een nieuwe stap: de knop Terug van de browser gaat terug naar de lijst
}
function openKlant(id) {
  klantOpen = id ? Number(id) : null;
  const doel = klantOpen ? `#klanten/${klantOpen}` : '#klanten';
  if (location.hash === doel) { tab = 'klanten'; toon(); } else location.hash = doel;
}
function nieuweAanvraag(voorinvullen = null) {
  aanv = { weergave: 'nieuw', voorinvullen };
  if (location.hash === '#aanvragen/nieuw') { tab = 'aanvragen'; toon(); } else location.hash = '#aanvragen/nieuw';
}
/** Naar Nieuw binnen op Vandaag met deze aanvraag gekozen. Staat Nieuw binnen niet op de eigen aanvragen, dan de aanvraag zelf. */
async function naarNieuwBinnen(id) {
  try {
    const nb = await api('/beheer/nieuw');
    if (nb.bron !== 'eigen' || !(nb.tickets || []).some(t => String(t.id) === String(id))) return openAanvraag(id);
  } catch (e) { if (e.status === 401) return toonLogin(); return openAanvraag(id); }
  naToon = () => {
    const k = app.querySelector(`.nb-kaartje[data-id="${id}"]`);
    if (!k) return;
    if (k.getAttribute('aria-selected') !== 'true') k.click();
    app.querySelector('.nb')?.scrollIntoView({ block: 'start' });
    k.focus({ preventScroll: true });
  };
  tab = 'vandaag'; melding = null; toon();
}
/** Wat de modules van v2 meekrijgen. Zie het eindverslag van deel A voor de afspraak met deel B. */
function schermCtx(extra = {}) {
  return {
    api, h, ik, icoon,
    ververs: () => toon(),
    meld: (tekst, soort = 'goed') => toast(tekst, { soort: ['fout', 'let-op', 'goed'].includes(soort) ? soort : 'goed' }),
    openAanvraag, openKlant, nieuweAanvraag, naarNieuwBinnen,
    klantId: klantOpen,
    zetKlant: id => { klantOpen = id ? Number(id) : null; zetAdres(); },
    openWerkorder: id => details(id),
    naarPlanbord: d => { datum = d; tab = 'planning'; melding = null; toon(); },
    naarTab: (id, kiezer = null) => { if (!TABS.some(t => t[0] === id)) return; tab = id; melding = null; if (kiezer) naToon = () => app.querySelector(kiezer)?.scrollIntoView({ block: 'start' }); toon(); },
    uitgelogd: toonLogin,
    ...extra,
  };
}
async function aanvragenScherm() {
  const ctx = schermCtx();
  if (aanv.weergave === 'detail') return (await import('/beheer/aanvraag.js')).scherm({ ...ctx, aanvraagId: aanv.sleutel });
  if (aanv.weergave === 'nieuw') return (await import('/beheer/aanvraag-nieuw.js')).scherm({ ...ctx, voorinvullen: aanv.voorinvullen });
  return (await import('/beheer/aanvragen.js')).scherm(ctx);
}
/**
 * Een scherm van deel B (public/beheer/<naam>.js, export async function scherm(ctx) -> DOM-knopen). Bestaat het bestand
 * (nog) niet of laadt het niet, dan een nette melding: de rest van het kantoor werkt gewoon door.
 */
async function deelB(naam, { binnen = false } = {}) {
  const titel = { servicegebied: 'Servicegebied' }[naam] || TABS.find(t => t[0] === naam)?.[1] || naam;
  const nogNiet = () => [h('section', { class: 'kaart kant-aanbouw' }, binnen ? h('h2', {}, titel) : h('h1', {}, titel), h('p', { class: 'zacht' }, 'Dit onderdeel wordt nog gebouwd.'))];
  let mod;
  try { mod = await import(`/beheer/${naam}.js`); } catch (e) { console.warn(`Onderdeel ${naam} niet geladen:`, e.message); return nogNiet(); }
  if (typeof mod.scherm !== 'function') return nogNiet();
  const uit = await mod.scherm(schermCtx());
  return (Array.isArray(uit) ? uit : [uit]).filter(Boolean);
}

// ---- Planning (planbord) ----------------------------------------------------------------------
let dagData = null;
// Wat de planner op het planbord heeft gekozen; blijft staan als het scherm zichzelf ververst.
// klap: rit-id -> open of dicht, zoek en soort: filter van de wachtrij, tijdvak: laatst gekozen tijdvak bij "zet op rit",
// vast: de aangewezen stop (blijft opgelicht), zweef: de stop onder de muis, focusRit: alleen deze rit duidelijk op de kaart.
const bord = { klap: new Map(), zoek: '', soort: '', tijdvak: '', vast: null, zweef: null, focusRit: null };
// Elke rit heeft op het hele planbord één kleur (dezelfde reeks als op Vandaag): kaartlijn, spelden, dagverloop en de kop van de rit.
const merkKleur = () => getComputedStyle(document.documentElement).getPropertyValue('--merk').trim() || '#F18C25';
const ritKleur = ri => (ri % RITKLEUR.length ? RITKLEUR[ri % RITKLEUR.length] : merkKleur());
const kleurStijl = ri => (ri % RITKLEUR.length ? `--rit:${RITKLEUR[ri % RITKLEUR.length]};--op-rit:#fff` : '--rit:var(--merk);--op-rit:var(--op-merk)');
const ritNr = (ri, extra = '') => h('span', { class: `speld rk ${extra}`, 'aria-hidden': 'true' }, ri + 1);

async function planning() {
  const [d, stand, punten, monteurs] = await Promise.all([api(`/beheer/dag/${datum}`), api('/beheer/inrichting'), api('/beheer/aandacht'), api('/beheer/monteurs')]);
  dagData = d;
  bord.zweef = null;
  const alleStops = d.ritten.flatMap(r => r.stops);
  if (bord.vast != null && !alleStops.some(s => s.id === bord.vast)) bord.vast = null;
  if (bord.focusRit != null && !d.ritten.some(r => r.id === bord.focusRit)) bord.focusRit = null;
  const isOpen = r => bord.klap.get(r.id) ?? d.ritten.length <= 3; // bij veel ritten beginnen ze ingeklapt
  const bewerkbaar2 = d.ritten.filter(r => ['open', 'gesloten'].includes(r.status)).length > 1;
  const kop = h('div', { class: 'dagkop' },
    h('h1', { class: 'hoofd' }, dagNaam(datum)),
    h('button', { class: 'rond', 'aria-label': 'Vorige dag', title: 'Vorige dag', onclick: () => { datum = plusDag(datum, -1); toon(); } }, icoon('vorige')),
    h('button', { class: 'rond', 'aria-label': 'Volgende dag', title: 'Volgende dag', onclick: () => { datum = plusDag(datum, 1); toon(); } }, icoon('volgende')),
    h('input', { type: 'date', value: datum, 'aria-label': 'Datum', onchange: e => { if (e.target.value) { datum = e.target.value; toon(); } } }),
    datum !== vandaag() ? h('button', { onclick: () => { datum = vandaag(); toon(); } }, 'Vandaag') : null,
    h('span', { class: 'rek' }),
    bewerkbaar2 ? h('button', { title: 'Verdeelt alle werkorders van deze dag opnieuw over de monteurs en berekent de routes', onclick: () => doe(() => api(`/beheer/dag/${datum}/verdeel`, { method: 'POST' }), u => `Dag verdeeld met ${u.motor}: ${u.per_rit.join(' + ')} stops, ${u.verplaatst} naar een andere monteur gezet${u.gelijk ? '' : ' (gelijk verdelen kon niet door regio of vaardigheden)'}${u.nietToegewezen.length ? `, ${u.nietToegewezen.length} passen nergens` : ''}.`) }, 'Verdeel over monteurs') : null);
  const alle = d.ritten.flatMap(r => r.stops);
  const tegels = alle.length ? h('div', { class: 'tegels' },
    tegel('Stops', alle.length, `${d.ritten.filter(r => r.stops.length).length} ${d.ritten.filter(r => r.stops.length).length === 1 ? 'rit' : 'ritten'}`),
    tegel('Afgerond', alle.filter(s => s.status === 'afgerond').length, `${alle.filter(s => s.status === 'niet_gelukt').length} niet gelukt`),
    tegel('Nu bezig', alle.filter(s => ['onderweg', 'aangekomen'].includes(s.status)).length, 'onderweg of bij de klant'),
    tegel('Loopt uit', alle.filter(s => s.loopt_uit).length, 'later dan aan de klant gemeld', alle.some(s => s.loopt_uit)),
    tegel('Nog in te plannen', d.wachtrij.length, 'zonder dag')) : null;
  // Kaart links, de ritten rechts ernaast (op een smal scherm onder elkaar).
  const klapAlles = open => { d.ritten.forEach(r => bord.klap.set(r.id, open)); document.querySelectorAll('.ritkaart').forEach(el => zetKlap(el, open)); };
  const rechts = h('div', { class: 'planbord-ritten' }, d.ritten.length ? h('div', { class: 'rij tussen bord-hint' },
    h('p', { class: 'zacht klein' }, d.ritten.some(r => ['open', 'gesloten'].includes(r.status)) ? 'Sleep een regel om de volgorde te wijzigen of een werkorder naar een andere monteur te zetten. Wijs een stop aan om hem op de kaart en in het dagverloop te zien.' : 'Wijs een stop aan om hem op de kaart en in het dagverloop te zien.'),
    d.ritten.length > 1 ? h('div', { class: 'rij' }, h('button', { class: 'mini', onclick: () => klapAlles(false) }, 'Alles inklappen'), h('button', { class: 'mini', onclick: () => klapAlles(true) }, 'Alles uitklappen')) : null) : null);
  // Onder de kaart: per rit een knop in de kleur van de rit. Aantikken laat alleen die rit duidelijk zien op de kaart en in het dagverloop.
  const legenda = d.ritten.length ? h('div', { class: 'bord-legenda', role: 'group', 'aria-label': 'Ritten op de kaart' }, d.ritten.map((r, ri) => h('button', { class: 'ritchip', style: kleurStijl(ri), 'data-ritchip': r.id, 'aria-pressed': String(bord.focusRit === r.id), title: `Alleen de rit van ${r.monteur_naam} duidelijk tonen (nog een keer: alle ritten)`, onclick: () => { bord.focusRit = bord.focusRit === r.id ? null : r.id; toonFocus(); } }, ritNr(ri, 'mini'), r.monteur_naam, h('span', { class: 'zacht' }, `${r.stops.length}`, h('span', { class: 'alleen-lezer' }, ' stops'))))) : null;
  const delen = [kop, tegels, tijdlijn(d), h('div', { class: 'planbord' }, h('div', { class: 'planbord-kaart' }, kaartEl, legenda), rechts)];

  if (!d.ritten.length) rechts.append(h('div', { class: 'kaart zacht' }, 'Er staan op deze dag geen ritten open. Zet een rit open via het tabblad Ritten.'));
  d.ritten.forEach((r, ri) => {
    const bewerkbaar = ['open', 'gesloten'].includes(r.status);
    const zonderPlek = r.stops.filter(s => s.volgorde == null).length;
    const werk = r.stops.reduce((t, s) => t + s.duur_min, 0);
    const ids = r.stops.map(s => s.id);
    const schuif = (i, stap) => { const n = [...ids]; [n[i], n[i + stap]] = [n[i + stap], n[i]]; doe(() => api(`/beheer/ritten/${r.id}/volgorde`, { body: { ids: n } }).then(u => { if (!u.haalbaar) throw new Error('Volgorde opgeslagen, maar niet elk tijdvak of de eindtijd wordt gehaald.'); })); };
    const open = isOpen(r);
    const gepland = r.stops.filter(s => s.gepland_aankomst_min != null);
    const klap = h('button', { class: 'rond klap', 'data-fk': `klap-${r.id}`, 'aria-expanded': String(open), 'aria-controls': `rit-${r.id}`, 'aria-label': `Stops van ${r.monteur_naam} tonen of verbergen`, title: 'Stops tonen of verbergen', onclick: e => { const el = e.currentTarget.closest('.ritkaart'); const nu = el.classList.contains('dicht'); bord.klap.set(r.id, nu); zetKlap(el, nu); } }, icoon('omlaag'));
    rechts.append(h('section', { class: 'kaart ritkaart' + (open ? '' : ' dicht') + (bord.focusRit != null && bord.focusRit !== r.id ? ' gedimd' : ''), style: kleurStijl(ri), 'data-rit': r.id, 'aria-label': `Rit ${ri + 1}, ${r.monteur_naam}`, ...sleepDoel(r, bewerkbaar, null) },
      h('div', { class: 'rij tussen ritkop' },
        h('div', {}, h('h2', {}, ritNr(ri), r.monteur_naam, r.naam ? h('span', { class: 'zacht', style: 'font-weight:500' }, ` ${r.naam}`) : null), statusLabel(r.status), ' ',
          r.werk !== 'alles' ? h('span', { class: 'label' }, WERK[r.werk]) : null, ' ',
          r.dynamisch ? [dynLabel(r), ' '] : null,
          r.status === 'open' ? h('span', { class: 'label ' + (r.boekbaar ? 'goed' : '') }, r.boekbaar ? 'Kiesbaar voor klanten' : 'Gesloten voor klanten') : null,
          h('div', { class: 'zacht klein' }, `${r.regio_naam || 'Alle regio\'s'}${r.voertuig_naam ? `, ${r.voertuig_naam}` : ''}, ${r.start} tot ${r.eind}, ${r.stops.length} ${r.stops.length === 1 ? 'stop' : 'stops'}, ${werk} min werk`, r.pauze ? `, pauze ${r.pauze}` : r.pauze_min ? `, pauze ${r.pauze_min} min` : ', geen pauze', r.alleen_zakelijk ? ', alleen zakelijk' : '',
            r.dynamisch && r.reden ? h('span', { class: 'dyn-reden' }, `. Opengezet ${doorTekst(r.opengezet_door)}: ${r.reden.replace(/\.$/, '')}`) : null,
            gepland.length ? h('span', { class: 'rit-span' }, `. Eerste stop ${naarTijd(Math.min(...gepland.map(s => s.gepland_aankomst_min)))}, laatste klaar ${naarTijd(Math.max(...gepland.map(s => s.gepland_aankomst_min + s.duur_min)))}` + (zonderPlek ? `, ${zonderPlek} zonder plek` : '') + '.') : null)),
        h('div', { class: 'rij ritkop-knoppen' },
          ['open', 'gesloten', 'vastgezet'].includes(r.status) && datum >= vandaag() ? h('button', { title: 'Rit overdragen aan een collega, of de stops verdelen als de monteur uitvalt', onclick: () => andereMonteur(r, d, monteurs) }, 'Andere monteur') : null,
          bewerkbaar ? h('button', { disabled: !r.stops.length, onclick: () => doe(() => api(`/beheer/ritten/${r.id}/optimaliseer`, { method: 'POST' }), u => u.nietToegewezen.length ? `Route berekend, maar ${u.nietToegewezen.length} werkorder(s) passen niet binnen tijdvak of werktijd.` : `Route berekend met ${u.motor}: ${u.reis_min} min rijden, terug om ${naarTijd(u.terug_min)}.`) }, 'Optimaliseer') : null,
          bewerkbaar ? h('button', { class: 'primair', disabled: !r.stops.length || zonderPlek > 0, title: zonderPlek ? 'Optimaliseer eerst' : '', onclick: () => { if (confirm(`Rit vastzetten? ${r.stops.length} klanten krijgen hun tijdvak van een uur per e-mail.`)) doe(() => api(`/beheer/ritten/${r.id}/vastzetten`, { method: 'POST' }), u => (u.gemeld === u.stops ? 'Rit vastgezet; klanten zijn geïnformeerd.' : `Rit vastgezet. ${u.gemeld} van ${u.stops} klanten kregen een nieuw uur; de rest hield het uur dat al gemeld was.`)); } }, 'Zet vast') : null,
          r.status === 'vastgezet' ? h('button', { onclick: () => doe(() => api(`/beheer/ritten/${r.id}/heropen`, { method: 'POST' }), 'Rit heropend.') }, 'Heropen') : null,
          r.stops.some(s => s.volgorde != null) ? h('a', { class: 'knop', href: `/beheer/afdruk?datum=${d.datum}&rit=${r.id}`, target: '_blank', title: 'Routelijst om af te drukken of als pdf te bewaren' }, 'Afdrukken') : null,
          chatKnop(r, true), klap)),
      h('div', { class: 'ritinhoud', id: `rit-${r.id}` }, !r.stops.length ? h('p', { class: 'zacht' }, bewerkbaar ? 'Nog geen werkorders op deze rit. Sleep er een werkorder uit "Nog in te plannen" naartoe, of gebruik daar de knop van deze rit.' : 'Nog geen werkorders op deze rit.') : h('div', { class: 'tabel-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['#', 'Gepland', ['Klant ziet', h('div', { class: 'gekozen' }, 'Gekozen')], 'Klant', 'Adres', 'Klus', 'Status', ''].map(k => h('th', {}, k)))),
        h('tbody', {}, r.stops.map((s, i) => h('tr', { ...sleepRij(r, s, bewerkbaar), 'data-stop': s.id, onmouseenter: () => zweef(s.id), onmouseleave: () => zweef(null) },
          h('td', {}, s.volgorde != null ? h('button', { class: 'speld rk stopknop', 'data-pin': s.id, 'data-fk': `pin-${s.id}`, 'aria-pressed': String(bord.vast === s.id), 'aria-label': `Stop ${s.volgorde}, ${s.klant_naam}: aanwijzen op de kaart en in het dagverloop`, title: 'Aanwijzen op de kaart en in het dagverloop', onclick: () => pin(s.id) }, s.volgorde) : h('span', { class: 'label let-op' }, 'geen plek')),
          h('td', { 'data-kop': 'Gepland' }, r.pauze_start_min != null && s.gepland_aankomst_min > r.pauze_start_min && !(r.stops[i - 1]?.gepland_aankomst_min > r.pauze_start_min) ? h('div', { class: 'zacht klein' }, 'na pauze') : null, s.gepland, s.te_laat ? h('span', { class: 'label fout', style: 'margin-left:.3rem' }, 'te laat') : null, s.verwacht && s.verwacht !== s.gepland ? h('div', { class: 'zacht klein' }, `nu ${s.verwacht}`) : null),
          h('td', { class: 'vast', 'data-kop': 'Klant ziet' }, s.klant_venster, h('div', { class: 'zacht klein gekozen' }, s.tijdvak)),
          h('td', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); details(s.id); } }, s.klant_naam), s.spoed ? h('span', { class: 'label let-op', style: 'margin-left:.3rem' }, 'spoed') : null, h('div', { class: 'zacht klein' }, s.extern_ref), s.klant_opmerking ? h('div', { class: 'klein', style: 'max-width:16rem' }, `Klant: ${s.klant_opmerking}`) : null),
          h('td', {}, `${s.straat || ''} ${s.huisnummer || ''}`, h('div', { class: 'zacht klein' }, `${s.postcode || ''} ${s.plaats || ''}`)),
          h('td', {}, s.soort !== 'stop' ? h('span', { class: 'label ' + s.soort }, SOORT[s.soort]) : (s.werksoort || ''), h('div', { class: 'zacht klein' }, `${s.duur_min} min`)),
          h('td', {}, statusLabel(s.status), s.afmeld_reden ? h('div', { class: 'zacht klein' }, s.afmeld_reden) : null, s.monteur_notitie ? h('div', { class: 'zacht klein' }, `Notitie: ${s.monteur_notitie}`) : null, s.fotos ? h('button', { class: 'mini', style: 'margin-top:.3rem', onclick: () => toonFotos(s) }, `${s.fotos} ${s.fotos === 1 ? 'foto' : "foto's"}`) : null),
          h('td', { class: 'rit-acties', style: 'white-space:nowrap' },
            bewerkbaar && s.volgorde != null ? [h('button', { class: 'mini rond', 'data-fk': `op-${s.id}`, 'aria-label': `${s.klant_naam} eerder in de rit`, title: 'Eerder in de rit', disabled: i === 0, onclick: () => schuif(i, -1) }, icoon('omhoog')), ' ', h('button', { class: 'mini rond', 'data-fk': `neer-${s.id}`, 'aria-label': `${s.klant_naam} later in de rit`, title: 'Later in de rit', disabled: i === r.stops.length - 1 || r.stops[i + 1].volgorde == null, onclick: () => schuif(i, 1) }, icoon('omlaag')), ' '] : null,
            ['dag_gekozen', 'ingepland'].includes(s.status) && r.status !== 'onderweg' ? h('button', { class: 'mini gevaar rond', title: 'Van de rit halen', 'aria-label': `${s.klant_naam} van de rit halen`, onclick: () => { if (confirm(`${s.klant_naam} van deze rit halen?`)) doe(() => api(`/beheer/werkorders/${s.id}/loskoppelen`, { method: 'POST' })); } }, icoon('kruis')) : null)))))))));
  });

  const start = aanDeSlag(stand);
  if (start) delen.unshift(start);
  if (punten.length) delen.unshift(aandachtKaart(punten));
  // Wachtrij: werkorders die nog geen dag hebben. Zoeken en filteren verbergt regels ter plekke, zonder het scherm opnieuw op te bouwen.
  const vast = d.ritten.filter(r => ['vastgezet', 'onderweg'].includes(r.status));
  const ritOpties = d.ritten.map((r, ri) => ({ r, ri })).filter(x => ['open', 'gesloten'].includes(x.r.status));
  const klusVan = w => (w.soort !== 'stop' ? SOORT[w.soort] : (w.werksoort || 'Zonder werksoort'));
  const klussen = [...new Set(d.wachtrij.map(klusVan))].sort((a, b) => a.localeCompare(b, 'nl'));
  if (!klussen.includes(bord.soort)) bord.soort = '';
  if (!d.tijdvakken.some(t => t.code === bord.tijdvak)) bord.tijdvak = d.tijdvakken[0]?.code || '';
  const regels = [];
  const teller = h('span', { class: 'zacht klein', role: 'status' });
  const leeg = h('p', { class: 'zacht', hidden: true }, 'Geen werkorder die bij deze zoekopdracht past.');
  const filter = () => {
    const woorden = bord.zoek.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    for (const x of regels) { const past = (!bord.soort || x.klus === bord.soort) && woorden.every(wd => x.tekst.includes(wd)); x.tr.hidden = !past; if (past) n++; }
    teller.textContent = n === regels.length ? '' : `${n} van ${regels.length}`;
    leeg.hidden = n > 0 || !regels.length;
  };
  const zoek = h('input', { type: 'search', class: 'wacht-zoek', placeholder: 'Zoek op naam, referentie, adres of klus', 'aria-label': 'Zoeken in nog in te plannen', value: bord.zoek, oninput: e => { bord.zoek = e.target.value; filter(); } });
  const soortKeuze = klussen.length > 1 ? h('select', { 'aria-label': 'Soort klus', onchange: e => { bord.soort = e.target.value; filter(); } }, h('option', { value: '' }, 'Alle klussen'), klussen.map(k => h('option', { value: k, selected: k === bord.soort }, k))) : null;
  if (ritOpties.length) delen.push(h('div', { class: 'sleepbalk', 'aria-hidden': 'true' }, h('span', { class: 'sleepbalk-tekst' }, 'Laat los op een rit'),
    ritOpties.map(({ r, ri }) => h('div', { class: 'sleepvak', style: kleurStijl(ri), ...sleepDoel(r, true, null) }, ritNr(ri, 'mini'), r.monteur_naam))));
  delen.push(h('div', { class: 'kaart wachtrij' },
    h('div', { class: 'rij tussen wacht-kop' }, h('h2', {}, `Nog in te plannen (${d.wachtrij.length})`), d.wachtrij.length ? h('div', { class: 'rij' }, teller, soortKeuze, zoek) : null),
    d.wachtrij.length && ritOpties.length ? h('p', { class: 'zacht klein' }, 'Kies het tijdvak en klik op de rit waar de werkorder op moet, of sleep de regel naar een rit.') : null,
    !d.wachtrij.length ? h('p', { class: 'zacht' }, 'Geen openstaande werkorders.') : h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Klant', 'Adres', 'Klus', 'Status', 'Op deze dag zetten'].map(k => h('th', {}, k)))),
      h('tbody', {}, d.wachtrij.map(w => {
        const rit = ritOpties.length > 4 ? h('select', { 'aria-label': `Rit voor ${w.klant_naam}` }, ritOpties.map(({ r, ri }) => h('option', { value: r.id }, `${ri + 1}. ${r.monteur_naam}`))) : null;
        const tv = h('select', { 'aria-label': `Tijdvak voor ${w.klant_naam}`, onchange: e => { bord.tijdvak = e.target.value; } }, d.tijdvakken.map(t => h('option', { value: t.code, selected: t.code === bord.tijdvak }, t.label)));
        const zet = r => doe(() => api(`/beheer/werkorders/${w.id}/toewijzen`, { body: { rit_id: r.id, tijdvak: tv.value } }), `${w.klant_naam} staat op de rit van ${r.monteur_naam}. Optimaliseer de rit om de werkorder een plek te geven.`);
        const tr = h('tr', w.status === 'planbaar' && ritOpties.length ? sleepWacht(w, tv) : {},
          h('td', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); details(w.id); } }, w.klant_naam), h('div', { class: 'zacht klein' }, w.extern_ref)),
          h('td', {}, `${w.straat || ''} ${w.huisnummer || ''}`, h('div', { class: 'zacht klein' }, `${w.postcode || ''} ${w.plaats || ''}`)),
          h('td', {}, w.prioriteit > 0 ? h('span', { class: 'label let-op', style: 'margin-right:.3rem' }, 'voorrang') : null, w.soort !== 'stop' ? h('span', { class: 'label ' + w.soort }, SOORT[w.soort]) : (w.werksoort || ''), h('div', { class: 'zacht klein' }, `${w.duur_min} min`)),
          h('td', {}, statusLabel(w.status)),
          h('td', { class: 'wacht-acties' }, w.status === 'adres_onbekend' ? h('button', { class: 'mini', onclick: () => bewerk(w) }, 'Adres corrigeren') : !ritOpties.length && !vast.length ? h('span', { class: 'zacht klein' }, 'Geen rit op deze dag') : [
            ritOpties.length ? h('div', { class: 'rij' }, tv, rit ? [rit, h('button', { class: 'mini', onclick: () => zet(ritOpties.find(x => x.r.id === Number(rit.value)).r) }, 'Zet op rit')]
              : ritOpties.map(({ r, ri }) => h('button', { class: 'mini ritknop', style: kleurStijl(ri), title: `Op de rit van ${r.monteur_naam} zetten`, 'aria-label': `${w.klant_naam} op de rit van ${r.monteur_naam} zetten`, onclick: () => zet(r) }, ritNr(ri, 'mini'), r.monteur_naam))) : null,
            vast.length ? h('div', { class: 'rij', style: 'margin-top:.3rem' }, vast.map(r => h('button', { class: 'mini', title: 'Invoegen op de plek met de minste omweg; de klant krijgt direct een tijdvak', onclick: () => { if (confirm(`${w.klant_naam} met spoed invoegen op de rit van ${r.monteur_naam}? De rit staat al vast; latere klanten kunnen iets opschuiven.`)) doe(() => api(`/beheer/werkorders/${w.id}/invoegen`, { body: { rit_id: r.id } }), u => `Ingevoegd, verwacht rond ${u.gepland}. De klant heeft een bericht gekregen.`); } }, `Spoed bij ${r.monteur_naam}`))) : null]));
        regels.push({ tr, klus: klusVan(w), tekst: [w.klant_naam, w.extern_ref, w.straat, w.huisnummer, w.postcode, w.plaats, klusVan(w), w.omschrijving].filter(Boolean).join(' ').toLowerCase() });
        return tr;
      })))), leeg));
  filter();
  return delen;
}

// Een rit in- of uitklappen zonder het scherm opnieuw op te bouwen.
function zetKlap(el, open) { el.classList.toggle('dicht', !open); el.querySelector('.klap')?.setAttribute('aria-expanded', String(open)); }

// Aanwijzen: een stop licht tegelijk op in het dagverloop, in de rittabel en op de kaart. Met de muis erboven tijdelijk (zweef),
// na een klik blijft hij staan (vast) tot je nog een keer klikt.
let spelden = new Map(); // stop-id -> speld op de kaart
function zweef(id) { if (bord.zweef !== id) { bord.zweef = id; licht(); } }
function pin(id) {
  bord.vast = bord.vast === id ? null : id;
  licht();
  if (bord.vast == null) return;
  const rij = app.querySelector(`tr[data-stop="${id}"]`), ritEl = rij?.closest('.ritkaart');
  if (ritEl?.classList.contains('dicht')) { bord.klap.set(Number(ritEl.dataset.rit), true); zetKlap(ritEl, true); }
  rij?.scrollIntoView({ block: 'nearest' });
  const m = spelden.get(id);
  if (m && kaart && !kaart.getBounds().pad(-0.08).contains(m.getLatLng())) kaart.panTo(m.getLatLng());
}
function licht() {
  const id = bord.zweef ?? bord.vast;
  app.querySelectorAll('.uitgelicht').forEach(el => el.classList.remove('uitgelicht'));
  if (id != null) app.querySelectorAll(`[data-stop="${id}"]`).forEach(el => el.classList.add('uitgelicht'));
  app.querySelectorAll('[data-pin]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.pin) === bord.vast)));
  for (const [sid, m] of spelden) { m.getElement()?.firstElementChild?.classList.toggle('uitgelicht', sid === id); m.setZIndexOffset(sid === id ? 900 : 0); }
  // In het dagverloop: het tijdvak dat de klant koos als lichte band, het uur dat de klant ziet als donkerder band.
  app.querySelectorAll('.tl-venster, .tl-uur').forEach(el => { el.hidden = true; });
  const blok = id != null ? app.querySelector(`.tl-blok[data-stop="${id}"]`) : null;
  for (const [klasse, sleutel] of [['.tl-venster', 'venster'], ['.tl-uur', 'uur']]) {
    const band = blok?.parentElement.querySelector(klasse);
    if (band && blok.dataset[sleutel]) { band.style.cssText = blok.dataset[sleutel]; band.hidden = false; }
  }
  const info = app.querySelector('.tl-info');
  if (!info) return;
  const rit = id != null ? dagData?.ritten.find(r => r.stops.some(s => s.id === id)) : null, s = rit?.stops.find(x => x.id === id);
  info.classList.toggle('leeg', !s);
  info.replaceChildren(...(s ? [h('strong', {}, `${s.volgorde ?? '?'}. ${s.klant_naam}`), h('span', {}, `${rit.monteur_naam}, ${s.gepland || 'nog geen tijd'}, ${s.duur_min} min`),
    s.klant_venster ? h('span', { class: 'tl-vak uur' }, `Klant ziet ${s.klant_venster}`) : null, s.tijdvak ? h('span', { class: 'tl-vak' }, `Gekozen ${s.tijdvak}`) : null, statusLabel(s.status)].filter(Boolean)
    : ['Wijs een stop aan om het tijdvak van de klant te zien. Klik om hem vast te houden.']));
}
// Eén rit duidelijk, de rest gedempt: op de kaart en in het dagverloop.
function toonFocus() {
  app.querySelectorAll('[data-ritchip]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.ritchip) === bord.focusRit)));
  app.querySelectorAll('[data-rit]').forEach(el => el.classList.toggle('gedimd', bord.focusRit != null && Number(el.dataset.rit) !== bord.focusRit));
  tekenKaart();
  licht();
}

const tegel = (kop, waarde, sub, letOp = false) => h('div', { class: 'tegel' + (letOp ? ' let-op' : '') }, h('div', { class: 'zacht klein' }, kop), h('div', { class: 'groot-tijd' }, waarde), h('div', { class: 'zacht klein' }, sub || ''));

// Tijdlijn: per monteur de dag als balk, met elke stop als blok op zijn geplande tijd.
function tijdlijn(d) {
  const ritten = d.ritten.filter(r => r.stops.some(s => s.gepland_aankomst_min != null));
  if (!ritten.length) return null;
  const van = Math.floor(Math.min(...ritten.map(r => r.start_min)) / 60) * 60;
  const tot = Math.ceil(Math.max(...ritten.map(r => Math.max(r.eind_min, ...r.stops.map(s => (s.gepland_aankomst_min ?? 0) + s.duur_min)))) / 60) * 60;
  const pct = min => `${Math.max(0, Math.min(100, (min - van) / (tot - van) * 100))}%`;
  const uren = [];
  for (let u = van; u <= tot; u += 60) uren.push(u);
  const stapUren = uren.length > 9 ? 2 : 1;
  const nuMin = d.datum === vandaag() ? (() => { const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':'); return t[0] * 60 + Number(t[1]); })() : null;
  const klasse = s => (s.status === 'afgerond' ? 'klaar' : s.status === 'niet_gelukt' ? 'mislukt' : ['onderweg', 'aangekomen'].includes(s.status) ? 'bezig' : '') + (s.te_laat || s.loopt_uit ? ' laat' : '');
  const breed = (a, b) => `left:${pct(a)};width:calc(${pct(b)} - ${pct(a)})`;
  const nuZichtbaar = nuMin != null && nuMin >= van && nuMin <= tot;
  // Een stop is een knop: aanwijzen laat het tijdvak van de klant zien en licht dezelfde stop op in de tabel en op de kaart.
  const blok = s => {
    const start = s.eta_min ?? s.gepland_aankomst_min, uur = /(\d\d:\d\d) - (\d\d:\d\d)/.exec(s.klant_venster || '');
    return h('button', { class: `tl-blok ${klasse(s)}`, 'data-stop': s.id, 'data-pin': s.id, 'data-fk': `tl-${s.id}`, 'aria-pressed': String(bord.vast === s.id),
      'data-l': (start - van) / (tot - van) * 100, 'data-b': s.duur_min / (tot - van) * 100,
      'data-venster': s.venster_van != null && s.venster_tot != null ? breed(s.venster_van, s.venster_tot) : '', 'data-uur': uur ? breed(naarMin(uur[1]), naarMin(uur[2])) : '',
      'aria-label': `Stop ${s.volgorde}, ${s.klant_naam}, ${naarTijd(start)}, ${s.duur_min} minuten${s.klant_venster ? `, klant ziet ${s.klant_venster}` : ''}${s.tijdvak ? `, gekozen tijdvak ${s.tijdvak}` : ''}, ${statusTekst(s.status)}${s.te_laat || s.loopt_uit ? ', te laat' : ''}`,
      style: breed(start, start + s.duur_min), onclick: () => pin(s.id), onmouseenter: () => zweef(s.id), onmouseleave: () => zweef(null), onfocus: () => zweef(s.id), onblur: () => zweef(null) }, s.volgorde);
  };
  const stip = (klasse, tekst) => h('span', {}, h('i', { class: klasse }), tekst);
  return h('div', { class: 'kaart tijdlijn' }, h('h2', {}, 'Dagverloop'),
    h('div', { class: 'tl-schuif' }, h('div', { class: 'tl-rooster', style: `--uren:${(tot - van) / 60}` },
    h('div', { class: 'tl-as' }, h('span'), h('div', { class: 'tl-uren' }, uren.filter((u, i) => i % stapUren === 0 && !(nuZichtbaar && Math.abs(u - nuMin) < (tot - van) * 0.05)).map(u => h('span', { class: u === tot ? 'laatste' : '', style: `left:${pct(u)}` }, naarTijd(u))),
      nuZichtbaar ? h('span', { class: 'tl-nu-tijd', style: `left:${pct(nuMin)}` }, h('span', { class: 'alleen-lezer' }, 'Nu: '), naarTijd(nuMin)) : null)),
    ritten.map(r => { const ri = d.ritten.indexOf(r); return h('div', { class: 'tl-rij' + (bord.focusRit != null && bord.focusRit !== r.id ? ' gedimd' : ''), 'data-rit': r.id, style: kleurStijl(ri) }, h('div', { class: 'tl-naam', title: r.monteur_naam }, ritNr(ri, 'mini'), h('span', {}, r.monteur_naam)),
      h('div', { class: 'tl-baan', style: `--uur:${100 / ((tot - van) / 60)}%` },
        h('div', { class: 'tl-werktijd', title: `Werktijd ${r.start} tot ${r.eind}`, style: breed(r.start_min, r.eind_min) }),
        h('div', { class: 'tl-venster', hidden: true }), h('div', { class: 'tl-uur', hidden: true }),
        r.pauze_start_min != null && r.pauze_min ? h('div', { class: 'tl-blok pauze', title: `Pauze ${r.pauze}`, style: breed(r.pauze_start_min, r.pauze_start_min + r.pauze_min) }, h('span', {}, 'pauze')) : null,
        r.stops.filter(s => s.gepland_aankomst_min != null).map(blok),
        nuZichtbaar ? h('div', { class: 'tl-nu', style: `left:${pct(nuMin)}` }) : null)); }))),
    h('div', { class: 'tl-info leeg' }, 'Wijs een stop aan om het tijdvak van de klant te zien. Klik om hem vast te houden.'),
    h('div', { class: 'tl-legenda' }, stip('gepland', 'gepland'), stip('bezig', 'bezig'), stip('klaar', 'afgerond'), stip('mislukt', 'niet gelukt'), stip('laat', 'te laat'), stip('pauze', 'pauze'), stip('venster', 'tijdvak van de klant'), stip('uur', 'uur dat de klant ziet')));
}

// Blokken van korte klussen zouden over elkaar vallen (een blok is nooit smaller dan zijn nummer). Daarom krijgt een blok dat niet
// meer naast het vorige past een eigen rij eronder, hooguit drie; daarna worden de blokken smal en zonder nummer getekend.
let tlKijker = null;
function legTijdlijn() {
  tlKijker?.disconnect(); tlKijker = null;
  const el = app.querySelector('.tijdlijn');
  if (!el) return;
  const leg = () => {
    for (const baan of el.querySelectorAll('.tl-baan')) {
      const W = baan.clientWidth, blokken = [...baan.querySelectorAll('button.tl-blok')].sort((a, b) => a.dataset.l - b.dataset.l);
      if (!W || !blokken.length) continue;
      blokken.forEach(b => b.classList.remove('krap'));
      const min = parseFloat(getComputedStyle(blokken[0]).minWidth) || 20, einden = [];
      for (const b of blokken) {
        const x = b.dataset.l / 100 * W;
        let w = Math.max(b.dataset.b / 100 * W, min), rij = einden.findIndex(e => e + 3 <= x);
        if (rij < 0 && einden.length < 3) rij = einden.length;
        if (rij < 0) { rij = einden.indexOf(Math.min(...einden)); b.classList.add('krap'); w = Math.max(b.dataset.b / 100 * W, 8); }
        einden[rij] = Math.max(einden[rij] ?? 0, x + w);
        b.style.setProperty('--rij', rij);
      }
      baan.style.setProperty('--rijen', einden.length);
    }
  };
  leg();
  if (window.ResizeObserver) { tlKijker = new ResizeObserver(leg); tlKijker.observe(el); }
}

// Slepen: een regel op een andere regel laten vallen zet hem ervoor; op een rit-kaart laten vallen zet hem achteraan.
let sleep = null;
function sleepRij(r, s, bewerkbaar) {
  if (!bewerkbaar || s.status !== 'dag_gekozen') return {};
  return { draggable: 'true', class: 'sleepbaar', ...sleepDoel(r, bewerkbaar, s.id),
    ondragstart: e => { sleep = { id: s.id, rit: r.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(s.id)); sleepAan(); },
    ondragend: sleepUit };
}
// Een werkorder uit "Nog in te plannen" slepen: laten vallen op een rit (achteraan) of op een regel (ervoor) zet hem op die rit, met het tijdvak dat in de regel is gekozen.
function sleepWacht(w, tv) {
  return { draggable: 'true', class: 'sleepbaar',
    ondragstart: e => { sleep = { id: w.id, rit: null, naam: w.klant_naam, tijdvak: tv.value }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(w.id)); sleepAan(); },
    ondragend: sleepUit };
}
// Tijdens het slepen staat bovenaan een strook met de ritten van de dag, zodat je ook kunt loslaten op een rit die niet in beeld is.
// (Pas na het starten tonen: verandert de pagina tijdens dragstart, dan breekt de browser het slepen af.)
function sleepAan() { setTimeout(() => { if (sleep) document.body.classList.add('sleept'); }, 0); }
function sleepUit() { sleep = null; document.body.classList.remove('sleept'); document.querySelectorAll('.doel').forEach(el => el.classList.remove('doel')); }
function sleepDoel(r, bewerkbaar, voorId) {
  if (!bewerkbaar) return {};
  return {
    ondragover: e => { if (sleep && sleep.id !== voorId) { e.preventDefault(); e.stopPropagation(); document.querySelectorAll('.doel').forEach(el => el.classList.remove('doel')); e.currentTarget.classList.add('doel'); } },
    ondrop: e => { e.preventDefault(); e.stopPropagation(); laatVallen(r, voorId); } };
}
function laatVallen(r, voorId) {
  const bron = sleep;
  sleepUit();
  if (!bron || bron.id === voorId) return;
  const ids = r.stops.map(s => s.id).filter(id => id !== bron.id);
  ids.splice(voorId == null ? ids.length : ids.indexOf(voorId), 0, bron.id);
  doe(async () => {
    if (bron.rit == null) await api(`/beheer/werkorders/${bron.id}/toewijzen`, { body: { rit_id: r.id, tijdvak: bron.tijdvak } }); // uit de wachtrij
    else if (bron.rit !== r.id) {
      await api(`/beheer/werkorders/${bron.id}/verplaats`, { body: { rit_id: r.id } });
      await api(`/beheer/ritten/${bron.rit}/volgorde`, { body: { ids: [] } }); // tijden van de oude rit opnieuw doorrekenen
    }
    const u = await api(`/beheer/ritten/${r.id}/volgorde`, { body: { ids } });
    if (!u.haalbaar) throw new Error('Opgeslagen, maar niet elk tijdvak of de eindtijd wordt zo gehaald.');
  }, bron.rit == null ? `${bron.naam} staat op de rit van ${r.monteur_naam}.` : undefined);
}

// Foto's die de monteur bij een stop heeft gemaakt.
async function toonFotos(s) {
  const lijst = await api(`/beheer/werkorders/${s.id}/fotos`);
  const dlg = h('dialog', {}, h('h2', {}, `Foto's bij ${s.klant_naam}`),
    h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(14rem,1fr));gap:.6rem;margin-bottom:1rem' }, lijst.map(f => h('a', { href: `/api/beheer/fotos/${f.id}`, target: '_blank' }, h('img', { src: `/api/beheer/fotos/${f.id}`, alt: `Foto van ${new Date(f.aangemaakt_op).toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' })}`, style: 'width:100%;border-radius:8px;display:block' })))),
    h('button', { onclick: () => dlg.close() }, 'Sluiten'));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// Rit bewerken: regio, werktijden, pauze.
function bewerkRit(r, regios, voertuigen = []) {
  const opt = ritKeuzes(regios, voertuigen, r);
  const regio = h('select', {}, h('option', { value: '' }, "Alle regio's"), regios.map(g => h('option', { value: g.id, selected: g.id === r.regio_id }, g.naam)));
  const start = h('input', { type: 'time', value: naarTijd(r.start_min) }), eind = h('input', { type: 'time', value: naarTijd(r.eind_min) });
  const pauze = h('input', { type: 'number', min: 0, step: 5, value: r.pauze_min }), zakelijk = h('input', { type: 'checkbox', checked: r.alleen_zakelijk });
  const dlg = h('dialog', {}, h('h2', {}, `Rit ${dagNaam(r.datum)} - ${r.monteur_naam}`),
    h('div', { class: 'kolommen' }, veld('Regio', regio), veld('Vertrek depot', start), veld('Terug op depot', eind), veld('Pauze (min, 0 = geen)', pauze), ...opt.velden),
    opt.zones,
    h('div', { class: 'rij', style: 'margin:.25rem 0 .75rem' }, h('label', { class: 'vink' }, zakelijk, 'alleen zakelijke klanten')),
    r.stops ? h('p', { class: 'zacht klein' }, `Er staan ${r.stops} werkorders op deze rit. Een andere regio geldt alleen voor nieuwe boekingen; de tijden worden opnieuw doorgerekend.`) : null,
    h('div', { class: 'rij' },
      h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/ritten/${r.id}`, { method: 'PUT', body: { ...opt.waarde(), regio_id: regio.value || null, start_min: naarMin(start.value), eind_min: naarMin(eind.value), pauze_min: Number(pauze.value), alleen_zakelijk: zakelijk.checked } }), 'Rit opgeslagen.'); } }, 'Opslaan'),
      h('button', { onclick: () => dlg.close() }, 'Annuleren')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// Werkorder bewerken in een venster (adres corrigeren, duur of werksoort aanpassen).
async function bewerk(w) {
  const soorten = await api('/beheer/werksoorten');
  const f = { naam: h('input', { value: w.klant_naam || '' }), email: h('input', { type: 'email', value: w.email || '' }), telefoon: h('input', { value: w.telefoon || '' }),
    postcode: h('input', { value: w.postcode || '' }), huisnummer: h('input', { value: w.huisnummer || '' }), straat: h('input', { value: w.straat || '' }), plaats: h('input', { value: w.plaats || '' }),
    werksoort: h('select', {}, h('option', { value: '' }, 'Geen'), soorten.map(s => h('option', { value: s.code, selected: s.code === w.werksoort_code }, s.naam))),
    duur: h('input', { type: 'number', min: 5, value: w.duur_min }), omschrijving: h('input', { value: w.omschrijving || '' }),
    klanttype: h('select', {}, h('option', { value: 'particulier' }, 'Particulier'), h('option', { value: 'zakelijk', selected: w.klanttype === 'zakelijk' }, 'Zakelijk')),
    prioriteit: h('select', {}, [['gewoon', 'Gewoon', 0], ['hoog', 'Voorrang', 1], ['laag', 'Geen haast', -1]].map(([v, t, n]) => h('option', { value: v, selected: (w.prioriteit || 0) === n }, t))) };
  const dlg = h('dialog', {}, h('h2', {}, `Werkorder ${w.extern_ref} bewerken`),
    w.status === 'adres_onbekend' ? h('div', { class: 'melding let-op' }, 'Het adres is niet gevonden. Controleer postcode en huisnummer.') : null,
    h('div', { class: 'kolommen' }, veld('Naam', f.naam), veld('E-mail', f.email), veld('Telefoon', f.telefoon), veld('Postcode', f.postcode), veld('Huisnummer', f.huisnummer), veld('Straat', f.straat), veld('Plaats', f.plaats), veld('Werksoort', f.werksoort), veld('Duur (min)', f.duur), veld('Klanttype', f.klanttype), veld('Prioriteit', f.prioriteit), veld('Omschrijving', f.omschrijving)),
    h('div', { class: 'rij' },
      h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/werkorders/${w.id}`, { method: 'PUT', body: { klant: { naam: f.naam.value, email: f.email.value, telefoon: f.telefoon.value }, adres: { straat: f.straat.value, huisnummer: f.huisnummer.value, postcode: f.postcode.value, plaats: f.plaats.value }, prioriteit: f.prioriteit.value, werksoort: f.werksoort.value || undefined, duur_min: Number(f.duur.value), omschrijving: f.omschrijving.value, klanttype: f.klanttype.value, vaardigheden: f.werksoort.value ? undefined : w.vaardigheden } }), u => u.adres_gevonden ? 'Werkorder opgeslagen.' : 'Opgeslagen, maar het adres is nog steeds niet gevonden.'); } }, 'Opslaan'),
      h('button', { onclick: () => dlg.close() }, 'Annuleren')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

function tekenKaart() {
  if (!window.L || !dagData) return;
  const d = dagData;
  if (!kaart) { kaart = maakKaart(kaartEl, d.depot); laag = L.layerGroup().addTo(kaart); }
  kaart.invalidateSize();
  laag.clearLayers();
  const punten = [[d.depot.lat, d.depot.lon]];
  L.marker(punten[0], { icon: speld('D', 'depot'), title: d.depot.adres }).addTo(laag);
  spelden = new Map();
  d.ritten.forEach((r, ri) => {
    // Elke rit in zijn eigen kleur; is er één rit uitgekozen (de knoppen onder de kaart), dan zijn de andere gedempt.
    const lijn = [[d.depot.lat, d.depot.lon]], kleur = ritKleur(ri), dof = bord.focusRit != null && bord.focusRit !== r.id;
    for (const s of r.stops) {
      if (s.lat == null) continue;
      if (!dof) punten.push([s.lat, s.lon]);
      const m = L.marker([s.lat, s.lon], { icon: speld(s.volgorde ?? '?', 'rk'), title: `${s.volgorde ?? '?'}. ${s.klant_naam} - ${s.gepland || 'nog geen tijd'} (${r.monteur_naam})`, opacity: dof ? .3 : 1 }).addTo(laag);
      const el = m.getElement();
      if (el) { el.style.setProperty('--rit', kleur); el.style.setProperty('--op-rit', ri % RITKLEUR.length ? '#fff' : 'var(--op-merk)'); }
      m.on('mouseover', () => zweef(s.id)).on('mouseout', () => zweef(null)).on('click', () => pin(s.id));
      spelden.set(s.id, m);
      if (s.volgorde != null) lijn.push([s.lat, s.lon]);
    }
    if (lijn.length > 1) L.polyline([...lijn, lijn[0]], { color: kleur, weight: dof ? 3 : 4, opacity: dof ? .22 : .8, interactive: false }).addTo(laag);
    if (r.positie) L.marker([r.positie.lat, r.positie.lon], { icon: busSpeld(kleur), title: `${r.monteur_naam} (live)`, alt: `Bus van ${r.monteur_naam}`, zIndexOffset: 1000, opacity: dof ? .4 : 1 }).addTo(laag);
  });
  const sleutel = `${d.datum}|${punten.length}|${bord.focusRit}`;
  if (sleutel !== kaart._imjfSleutel) { kaart._imjfSleutel = sleutel; kaart.fitBounds(L.latLngBounds(punten).pad(0.15), { animate: false, maxZoom: 14 }); }
}

// ---- Ritten -----------------------------------------------------------------------------------
async function ritten() {
  const [lijst, monteurs, regios, inst, voertuigen] = await Promise.all([api('/beheer/ritten'), api('/beheer/monteurs'), api('/beheer/regios'), api('/beheer/instellingen'), api('/beheer/voertuigen')]);
  const opt = ritKeuzes(regios, voertuigen);
  const pauze = h('input', { type: 'number', min: 0, step: 5, value: inst.instellingen.pauze_min });
  const van = h('input', { type: 'date', value: plusDag(vandaag(), 1) }), tot = h('input', { type: 'date', value: plusDag(vandaag(), 14) });
  const monteur = h('select', {}, monteurs.filter(m => m.actief).map(m => h('option', { value: m.id }, m.naam)));
  const regio = h('select', {}, h('option', { value: '' }, "Alle regio's"), regios.map(r => h('option', { value: r.id }, r.naam)));
  const start = h('input', { type: 'time', value: '08:30' }), eind = h('input', { type: 'time', value: '18:30' });
  const zakelijk = h('input', { type: 'checkbox' }), feest = h('input', { type: 'checkbox', checked: true });
  const dagen = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map((n, i) => ({ nr: (i + 1) % 7, el: h('input', { type: 'checkbox', checked: i < 5 }), n }));
  const formulier = h('div', { class: 'kaart' }, h('h2', {}, 'Ritten openzetten'),
    !monteurs.length ? h('div', { class: 'melding let-op' }, 'Voeg eerst een monteur toe via het tabblad Monteurs.') : null,
    h('div', { class: 'kolommen' }, veld('Van', van), veld('Tot en met', tot), veld('Monteur', monteur), veld('Regio', regio), veld('Vertrek depot', start), veld('Terug op depot', eind), veld('Pauze (min, 0 = geen)', pauze), ...opt.velden),
    opt.zones,
    h('div', { class: 'rij', style: 'margin:.25rem 0 .75rem' }, dagen.map(d => h('label', { class: 'vink' }, d.el, d.n)), h('label', { class: 'vink', style: 'margin-left:1rem' }, zakelijk, 'alleen zakelijke klanten'), h('label', { class: 'vink', style: 'margin-left:1rem' }, feest, 'feestdagen overslaan')),
    h('button', { class: 'primair', disabled: !monteurs.length, onclick: () => doe(() => api('/beheer/ritten', { body: { ...opt.waarde(), van: van.value, tot: tot.value, monteur_id: Number(monteur.value), regio_id: regio.value || null, start_min: naarMin(start.value), eind_min: naarMin(eind.value), pauze_min: Number(pauze.value), alleen_zakelijk: zakelijk.checked, sla_feestdagen_over: feest.checked, weekdagen: dagen.filter(d => d.el.checked).map(d => d.nr) } }), u => `${u.gemaakt} ritten opengezet${u.overgeslagen ? `, ${u.overgeslagen} bestonden al` : ''}${u.feestdagen.length ? `. Overgeslagen: ${u.feestdagen.join(', ')}` : ''}.`) }, 'Openzetten'));
  const tabel = h('div', { class: 'kaart' }, h('h2', {}, 'Komende ritten'), !lijst.length ? h('p', { class: 'zacht' }, 'Nog geen ritten.') : h('div', { class: 'tabel-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Datum', 'Monteur', 'Regio', 'Tijd', 'Status', 'Stops', 'Werk', ''].map(k => h('th', {}, k)))),
    h('tbody', {}, lijst.map(r => h('tr', {},
      h('td', { class: 'vast' }, h('a', { href: '#', onclick: e => { e.preventDefault(); datum = r.datum; tab = 'planning'; toon(); } }, dagNaam(r.datum))),
      h('td', {}, r.monteur_naam, r.naam ? h('div', { class: 'zacht klein' }, r.naam) : null), h('td', {}, r.regio_naam || "Alle regio's", r.alleen_zakelijk ? ' (zakelijk)' : '', r.werk !== 'alles' ? h('div', { class: 'zacht klein' }, WERK[r.werk]) : null, ritDynamisch(r)),
      h('td', { class: 'vast' }, `${naarTijd(r.start_min)} - ${naarTijd(r.eind_min)}`),
      h('td', {}, statusLabel(r.status), r.status === 'open' && !r.boekbaar ? h('div', { class: 'zacht klein' }, 'sluitmoment voorbij') : null),
      h('td', {}, r.stops), h('td', { class: 'vast' }, `${r.werk_min} min`),
      h('td', { style: 'white-space:nowrap' },
        ['open', 'gesloten'].includes(r.status) ? [h('button', { class: 'mini', onclick: () => bewerkRit(r, regios, voertuigen) }, 'Bewerk'), ' '] : null,
        r.status === 'open' ? h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/ritten/${r.id}`, { method: 'PUT', body: { status: 'gesloten' } })) }, 'Sluit') : null,
        r.status === 'gesloten' ? h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/ritten/${r.id}`, { method: 'PUT', body: { status: 'open' } })) }, 'Open') : null, ' ',
        r.stops === 0 ? h('button', { class: 'mini gevaar', onclick: () => doe(() => api(`/beheer/ritten/${r.id}`, { method: 'DELETE' })) }, 'Verwijder') : null)))))));
  return [await weekOverzicht(), await vasteWeek(monteurs, regios, voertuigen), formulier, tabel, ...await stam('geblokkeerd')];
}

// ---- Werkorders -------------------------------------------------------------------------------
let zoekterm = '', statusFilter = '';
async function werkorders() {
  const [lijst, soorten] = await Promise.all([api(`/beheer/werkorders?zoek=${encodeURIComponent(zoekterm)}&status=${statusFilter}`), api('/beheer/werksoorten')]);
  const f = { naam: h('input'), email: h('input', { type: 'email' }), telefoon: h('input'), postcode: h('input', { placeholder: '1101 AM' }), huisnummer: h('input'), straat: h('input'), plaats: h('input'),
    werksoort: h('select', {}, soorten.map(s => h('option', { value: s.code }, `${s.naam} (${s.duur_min} min)`))), omschrijving: h('input'),
    klanttype: h('select', {}, h('option', { value: 'particulier' }, 'Particulier'), h('option', { value: 'zakelijk' }, 'Zakelijk')) };
  const nieuw = h('details', { class: 'kaart' }, h('summary', {}, h('strong', {}, 'Werkorder handmatig toevoegen')),
    h('p', { class: 'zacht klein', style: 'margin-top:.5rem' }, 'Normaal levert het portaal werkorders aan via de API. Gebruik dit voor testen of telefonische afspraken.'),
    h('div', { class: 'kolommen' }, veld('Naam', f.naam), veld('E-mail', f.email), veld('Telefoon', f.telefoon), veld('Postcode', f.postcode), veld('Huisnummer', f.huisnummer), veld('Straat', f.straat), veld('Plaats', f.plaats), veld('Werksoort', f.werksoort), veld('Klanttype', f.klanttype), veld('Omschrijving', f.omschrijving)),
    h('button', { class: 'primair', onclick: () => doe(() => api('/beheer/werkorders', { body: { klant: { naam: f.naam.value, email: f.email.value, telefoon: f.telefoon.value }, adres: { straat: f.straat.value, huisnummer: f.huisnummer.value, postcode: f.postcode.value, plaats: f.plaats.value }, werksoort: f.werksoort.value, omschrijving: f.omschrijving.value, klanttype: f.klanttype.value } }), w => w.lat == null ? 'Werkorder toegevoegd, maar het adres is niet gevonden.' : w.wachtlijst_sinds && !w.wachtlijst_gemeld_op ? 'Werkorder toegevoegd. Er rijdt nog geen rit in de buurt: de klant hoort van ons zodra er plek is.' : 'Werkorder toegevoegd; de klant heeft een planlink gekregen.') }, 'Toevoegen'));
  const zoek = h('input', { type: 'search', placeholder: 'Zoek op naam, referentie, postcode', value: zoekterm, onchange: e => { zoekterm = e.target.value; toon(); } });
  const tabel = h('div', { class: 'kaart' }, h('div', { class: 'rij tussen', style: 'margin-bottom:.5rem' }, h('h2', {}, 'Werkorders'), h('div', { class: 'rij' }, h('select', { 'aria-label': 'Status', onchange: e => { statusFilter = e.target.value; toon(); } }, [['', 'Alle statussen'], ['adres_onbekend', 'Adres niet gevonden'], ['planbaar', 'Nog in te plannen'], ['dag_gekozen', 'Dag gekozen'], ['ingepland', 'Ingepland'], ['afgerond', 'Afgerond'], ['niet_gelukt', 'Niet gelukt'], ['geannuleerd', 'Geannuleerd']].map(([v, t]) => h('option', { value: v, selected: v === statusFilter }, t))), zoek)), h('div', { class: 'tabel-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Referentie', 'Klant', 'Adres', 'Klus', 'Status', 'Afspraak', ''].map(k => h('th', {}, k)))),
    h('tbody', {}, lijst.map(w => h('tr', {},
      h('td', { class: 'vast' }, h('a', { href: '#', onclick: e => { e.preventDefault(); details(w.id); } }, w.extern_ref)), h('td', {}, w.klant_naam, h('div', { class: 'zacht klein' }, w.email || '')),
      h('td', { class: 'vast' }, `${w.straat || ''} ${w.huisnummer || ''}`, h('div', { class: 'zacht klein' }, `${w.postcode || ''} ${w.plaats || ''}`)),
      h('td', {}, w.werksoort || '', h('div', { class: 'zacht klein' }, `${w.duur_min} min`)),
      h('td', {}, statusLabel(w.status)),
      h('td', { class: 'vast' }, w.datum ? [h('a', { href: '#', onclick: e => { e.preventDefault(); datum = w.datum; tab = 'planning'; toon(); } }, dagNaam(w.datum)), h('div', { class: 'zacht klein' }, w.klant_venster || w.tijdvak)] : ''),
      h('td', { class: 'acties' }, ['adres_onbekend', 'planbaar', 'dag_gekozen'].includes(w.status) ? [h('button', { class: 'mini', onclick: () => bewerk(w) }, 'Bewerk'), ' '] : null, h('a', { class: 'knop mini', href: w.plan_url, target: '_blank' }, 'Planlink'), ' ', h('a', { class: 'knop mini', href: w.volg_url, target: '_blank' }, 'Volglink'), ' ',
        !['afgerond', 'geannuleerd', 'onderweg', 'aangekomen'].includes(w.status) ? h('button', { class: 'mini gevaar', onclick: () => { if (confirm(`Werkorder ${w.extern_ref} annuleren?`)) doe(() => api(`/beheer/werkorders/${w.id}/annuleren`, { method: 'POST' })); } }, 'Annuleer') : null)))))));
  return [nieuw, tabel];
}

// ---- Stamgegevens: regio's, monteurs, werksoorten ---------------------------------------------
const SOORT = { stop: 'Op locatie', ophalen: 'Ophalen', afleveren: 'Afleveren' };
// 0.22: een rit die de planner zelf opende (src/dynamisch.js) krijgt een label en zegt waarom.
// opengezet_door: 'claude', 'regels', of de naam van wie het voorstel goedkeurde.
const doorTekst = d => (d === 'claude' ? 'op voorstel van Claude' : d === 'regels' ? 'door de planner' : d ? `na goedkeuring door ${d}` : 'door de planner');
const dynLabel = r => h('span', { class: 'label dyn-label', title: `Opengezet ${doorTekst(r.opengezet_door)}${r.reden ? `: ${r.reden}` : ''}` }, 'dynamisch');
const ritDynamisch = r => (r.dynamisch ? h('div', { class: 'dyn-rit' }, dynLabel(r), h('span', { class: 'zacht klein' }, ` Opengezet ${doorTekst(r.opengezet_door)}${r.reden ? `: ${r.reden}` : '.'}`)) : null);
const WERK = { alles: 'Alle werk', stop: 'Op locatie (reparatie)', transport: 'Ophalen en afleveren' };
const WA_BERICHTEN = { planlink: 'Uitnodiging om te plannen', herinnering: 'Herinnering', bevestiging: 'Bevestiging van de dag', tijdvak: 'Tijdvak van een uur', gewijzigd: 'Nieuw tijdvak', onderweg: 'Monteur onderweg', vertraging: 'Vertraging', afgerond: 'Bedankt na afronden', afgezegd: 'Afspraak afgezegd', plek: 'Plek vrijgekomen (wachtlijst)' };
const STAM = {
  regios: { titel: "Regio's", uitleg: 'Een regio is een lijst viercijferige postcodes. Losse postcodes en reeksen mogen door elkaar: 1101-1109, 1011, 1012.', velden: [['naam', 'Naam'], ['postcodes', 'Postcodes', 'breed']] },
  monteurs: { titel: 'Monteurs', uitleg: 'De pincode gebruikt de monteur om in te loggen op de monteur-pagina. Vaardigheden zijn vrije woorden, gescheiden door komma\'s (bv. e-bike).', velden: [['naam', 'Naam'], ['pincode', 'Pincode'], ['vaardigheden', 'Vaardigheden', 'lijst'], ['actief', 'Actief', 'vink']] },
  werksoorten: { titel: 'Soorten werk', uitleg: 'De code stuurt het portaal mee bij een werkorder. Het soort bepaalt de teksten voor de klant en op welke ritten het werk past: "Op locatie" op reparatieritten, ophalen en afleveren op de ritten daarvoor. Met eigen boekregels krijgt een soort werk eigen tijdvakken en sluittijden.', velden: [['code', 'Code'], ['naam', 'Naam'], ['soort', 'Soort', SOORT], ['duur_min', 'Duur (min)', 'getal'], ['vaardigheden', 'Vereiste vaardigheden', 'lijst']],
    extra: rij => h('button', { class: 'mini', onclick: () => regelsVenster(rij) }, rij.regels ? 'Eigen boekregels' : 'Boekregels: standaard') },
  voertuigen: { titel: 'Voertuigen', uitleg: 'Kies bij een rit met welke bus er wordt gereden; het staat op het planbord.', velden: [['naam', 'Naam'], ['kenteken', 'Kenteken'], ['actief', 'Actief', 'vink']] },
  geblokkeerd: { titel: 'Geblokkeerde dagen', uitleg: 'Op deze dagen rijdt niemand: er worden geen ritten opengezet en klanten kunnen de dag niet kiezen. Bijvoorbeeld bedrijfsvakantie of de APK van de bussen.', velden: [['datum', 'Datum', 'datum'], ['omschrijving', 'Omschrijving', 'breed']] },
};
async function stam(naam) {
  const def = STAM[naam], rijen = await api(`/beheer/${naam}`);
  const invoer = (soort, waarde) => soort === 'vink' ? h('input', { type: 'checkbox', checked: waarde ?? true })
    : typeof soort === 'object' ? h('select', {}, Object.entries(soort).map(([k, v]) => h('option', { value: k, selected: k === waarde }, v)))
    : soort === 'datum' ? h('input', { type: 'date', value: waarde || '' })
    : h('input', { type: soort === 'getal' ? 'number' : 'text', value: soort === 'lijst' ? (waarde || []).join(', ') : waarde ?? '', style: soort === 'breed' ? 'min-width:22rem;width:100%' : 'width:100%' });
  const lees = els => Object.fromEntries(def.velden.map(([k, , soort], i) => [k, soort === 'vink' ? els[i].checked : soort === 'getal' ? Number(els[i].value) : els[i].value]));
  const regel = rij => {
    const els = def.velden.map(([k, kop, soort]) => { const el = invoer(soort, rij?.[k]); el.setAttribute('aria-label', rij ? `${kop} van ${rij[def.velden[0][0]] ?? 'deze regel'}` : `${kop} (nieuwe regel)`); return el; });
    return h('tr', {}, els.map(el => h('td', {}, el)), h('td', { style: 'white-space:nowrap' },
      rij ? [def.extra ? [def.extra(rij), ' '] : null, h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/${naam}/${rij.id}`, { method: 'PUT', body: lees(els) }), 'Opgeslagen.') }, 'Bewaar'), ' ', h('button', { class: 'mini gevaar', onclick: () => { if (confirm('Verwijderen?')) doe(() => api(`/beheer/${naam}/${rij.id}`, { method: 'DELETE' })); } }, 'Verwijder')]
        : h('button', { class: 'mini primair', onclick: () => doe(() => api(`/beheer/${naam}`, { body: lees(els) }), 'Toegevoegd.') }, 'Voeg toe')));
  };
  return [h('div', { class: 'kaart' }, h('h2', {}, def.titel), h('p', { class: 'zacht klein' }, def.uitleg), h('div', { class: 'tabel-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, def.velden.map(v => h('th', {}, v[1])), h('th', {}))), h('tbody', {}, rijen.map(regel), regel(null)))))];
}

// ---- Berichten --------------------------------------------------------------------------------
async function berichten() {
  const lijst = await api('/beheer/berichten');
  return [h('div', { class: 'kaart' }, h('h2', {}, 'Klantberichten'), h('p', { class: 'zacht klein' }, 'E-mails aan klanten en statusmeldingen aan het portaal. Zonder SMTP-instelling worden e-mails bewaard maar niet verstuurd. Berichten van en aan monteurs staan bij ', instNaar('gesprekken'), '.'),
    !lijst.length ? h('p', { class: 'zacht' }, 'Nog geen berichten.') : h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Wanneer', 'Klant', 'Onderwerp', 'Status'].map(k => h('th', {}, k)))),
      h('tbody', {}, lijst.map(b => h('tr', {},
        h('td', { style: 'white-space:nowrap' }, new Date(b.aangemaakt_op).toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' })),
        h('td', {}, b.klant_naam, h('div', { class: 'zacht klein', style: 'word-break:break-all' }, b.soort === 'webhook' ? `portaal: ${b.aan}` : b.aan || 'geen e-mail')),
        h('td', {}, h('details', {}, h('summary', {}, b.onderwerp), h('pre', { style: 'white-space:pre-wrap;font:inherit;margin:.5rem 0 0' }, b.tekst))),
        h('td', {}, h('span', { class: 'label ' + (b.status === 'verzonden' ? 'goed' : '') }, b.status))))))))];
}

// ---- Instellingen -----------------------------------------------------------------------------
// Zes tabbladen met elk één zin uitleg en kaarten per onderwerp. Het blijft één formulier: alle velden bestaan tegelijk,
// ook op de tabbladen die niet in beeld zijn, en Opslaan stuurt alles in één keer (PUT /api/beheer/instellingen).
// De bouwstenen (tabbladen, zoeken, de balk met Opslaan) staan onderaan dit bestand bij "Instellingen in tabbladen".
async function instellingen() {
  // Alleen een beheerder heeft dit tabblad; wie er via het adres (#instellingen) op uitkomt, gaat naar Vandaag.
  if (ik?.rol !== 'beheerder') { tab = 'vandaag'; history.replaceState(null, '', location.pathname + location.search); tekenBalk(); return vandaagScherm(); }
  const d = await api('/beheer/instellingen'), i = d.instellingen, motor = await api('/beheer/rekenmotor'), kop = await laadKoppelingen({ uitgelogd: toonLogin }), achter = await laadAchtergronden({ uitgelogd: toonLogin });
  const naam = h('input', { value: d.naam }), adres = h('input', { value: d.depot_adres });
  const kleur = h('input', { type: 'color', value: i.merkkleur }), logo = h('input', { type: 'url', placeholder: 'https://...', value: i.logo_url || '' });
  const getal = k => h('input', { type: 'number', step: 'any', min: 0, value: i[k] });
  const g = Object.fromEntries(['sluit_uur', 'min_dagen_vooruit', 'max_dagen_vooruit', 'venster_min', 'snelheid_kmh', 'omrijfactor', 'parkeer_min', 'standaard_duur_min', 'pauze_min', 'vertraging_min', 'bewaar_maanden', 'weken_vooruit', 'herinnering_dagen', 'laad_start_min', 'laad_eind_min'].map(k => [k, getal(k)]));
  const akkoord = h('input', { type: 'checkbox', checked: !!i.akkoord_verplicht }), dank = h('input', { type: 'checkbox', checked: !!i.bedankmail }), aanvraagMails = h('input', { type: 'checkbox', checked: !!Number(i.aanvraag_berichten ?? 1) }), soortVak = Object.fromEntries(['op_locatie', 'werkplaats', 'ophalen_brengen'].map(s => [s, h('input', { type: 'checkbox', checked: (Array.isArray(i.aanvraag_soorten) ? i.aanvraag_soorten : ['op_locatie', 'werkplaats']).includes(s) })])), wa = h('input', { value: i.whatsapp_nummer || '', placeholder: '06 12345678' });
  const sj = Object.fromEntries(Object.keys(WA_BERICHTEN).map(k => [k, h('input', { value: i.whatsapp_sjablonen?.[k] || '', placeholder: 'niet via WhatsApp' })]));
  const pUrl = h('input', { type: 'url', value: i.portaal_url || '', placeholder: 'https://portal.ikmaakjefiets.nl' }), pTicket = h('input', { type: 'url', value: i.portaal_ticket_url || '', placeholder: 'https://portal.ikmaakjefiets.nl/ticket/{referentie}' });
  const regelsEl = regelsEditor(i.regels, i, 'Per weekdag andere tijdvakken en sluittijden instellen');
  const kantoorMail = h('input', { type: 'email', value: i.kantoor_email || '', placeholder: 'planning@voorbeeld.nl' });
  const pauzeVan = h('input', { type: 'time', value: naarTijd(i.pauze_van) }), pauzeTot = h('input', { type: 'time', value: naarTijd(i.pauze_tot) });
  const autoOpt = h('input', { type: 'checkbox', checked: !!i.auto_optimaliseer }), autoVast = h('input', { type: 'checkbox', checked: !!i.auto_vastzetten });
  // Review op Google (0.15): het adres en vanaf hoeveel sterren de volgpagina erom vraagt. Een waarde buiten 3-5 die al is opgeslagen blijft kiesbaar.
  const reviewUrl = h('input', { type: 'url', inputmode: 'url', value: i.review_url || '', placeholder: 'https://g.page/r/.../review' });
  const reviewNu = Number(i.review_min_sterren) || 4;
  const reviewSterren = h('select', {}, [...new Set([3, 4, 5, reviewNu])].sort().map(n => h('option', { value: n, selected: n === reviewNu }, `${n} ${n === 1 ? 'ster' : 'sterren'}${n === 4 ? ' (standaard)' : n === 5 ? ' (alleen de hoogste score)' : ''}`)));
  const tvKop = ['Code', 'Tekst voor de klant', 'Van', 'Tot', 'Standaard'];
  const tvRij = t => ({ code: h('input', { value: t?.code || '', placeholder: 'bv. avond', disabled: !!t, 'aria-label': t ? `Code van tijdvak ${t.label}` : 'Code van het nieuwe tijdvak' }), label: h('input', { value: t?.label || '', placeholder: '18:00 - 21:00', 'aria-label': t ? `Tekst voor de klant bij ${t.code}` : 'Tekst voor de klant bij het nieuwe tijdvak' }), van: h('input', { type: 'time', value: t ? naarTijd(t.van) : '', 'aria-label': t ? `${t.code} begint om` : 'Het nieuwe tijdvak begint om' }), tot: h('input', { type: 'time', value: t ? naarTijd(t.tot) : '', 'aria-label': t ? `${t.code} eindigt om` : 'Het nieuwe tijdvak eindigt om' }), standaard: h('input', { type: 'checkbox', checked: t ? t.standaard !== false : true, 'aria-label': t ? `${t.code} is een standaardtijdvak` : 'Het nieuwe tijdvak is een standaardtijdvak' }) });
  const tv = [...i.tijdvakken.map(tvRij), tvRij(null)];
  const tvTabel = h('div', { class: 'tabel-wrap' }, h('table', { class: 'inst-tijdvakken' }, h('thead', {}, h('tr', {}, tvKop.map(k => h('th', {}, k)))),
    h('tbody', {}, tv.map((t, n) => h('tr', { class: n === tv.length - 1 ? 'nieuw' : '' }, [t.code, t.label, t.van, t.tot, t.standaard].map((el, k) => h('td', { 'data-kop': tvKop[k] }, el)))))));
  const motorGoed = motor.ingesteld && motor.bereikbaar;
  const motorTekst = !motor.ingesteld ? 'de ingebouwde rekenmotor (VROOM_URL is niet ingesteld).' : motor.bereikbaar ? `VROOM op ${motor.adres} is bereikbaar.` : `VROOM op ${motor.adres} reageert niet; de ingebouwde rekenmotor neemt het over tot hij terug is.`;

  // Precies dezelfde inhoud als altijd: de server en de tests kennen deze vorm.
  const inhoud = () => ({ naam: naam.value, depot_adres: adres.value, instellingen: { ...Object.fromEntries(Object.entries(g).map(([k, el]) => [k, Number(el.value)])), kantoor_email: kantoorMail.value, pauze_van: naarMin(pauzeVan.value), pauze_tot: naarMin(pauzeTot.value), auto_optimaliseer: autoOpt.checked ? 1 : 0, auto_vastzetten: autoVast.checked ? 1 : 0, merkkleur: kleur.value, logo_url: logo.value.trim(), tijdvakken: tv.filter(t => t.code.value.trim() && t.van.value && t.tot.value).map(t => ({ code: t.code.value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'), label: t.label.value || `${t.van.value} - ${t.tot.value}`, van: naarMin(t.van.value), tot: naarMin(t.tot.value), standaard: t.standaard.checked })), regels: regelsEl.waarde(), akkoord_verplicht: akkoord.checked ? 1 : 0, bedankmail: dank.checked ? 1 : 0, aanvraag_berichten: aanvraagMails.checked ? 1 : 0, aanvraag_soorten: Object.keys(soortVak).filter(s => soortVak[s].checked), review_url: reviewUrl.value.trim(), review_min_sterren: Number(reviewSterren.value), whatsapp_nummer: wa.value, portaal_url: pUrl.value, portaal_ticket_url: pTicket.value, whatsapp_sjablonen: Object.fromEntries(Object.entries(sj).map(([k, el]) => [k, el.value.trim()])) } });
  // Geeft een waarschuwing terug als er wel is opgeslagen maar iets niet lukte; gooit een fout als er niets is opgeslagen.
  const bewaar = async () => {
    const u = await api('/beheer/instellingen', { method: 'PUT', body: inhoud() });
    merk(); portaalUrl = undefined; // de knop naar het portaal in het menu volgt het nieuwe adres
    return u.adres_gevonden ? null : 'Het depotadres is niet gevonden; de oude plek op de kaart is behouden. De rest is opgeslagen.';
  };

  const V = instVeld, K = instKaart, velden = (...v) => h('div', { class: 'inst-velden' }, v);
  return [instScherm(inhoud, bewaar, [
    { id: 'bedrijf', naam: 'Bedrijf en huisstijl', icoon: 'bedrijf',
      intro: ['Wie jullie zijn en hoe de planner eruitziet voor klanten en monteurs: naam, depot, kleur, logo en de achtergronden achter het formulier en de inlogschermen. Wie mag inloggen regel je bij ', instNaar('gebruikers'), '.'],
      kaarten: [
        K('Bedrijf en depot', null, velden(
          V('Bedrijfsnaam', naam, 'Staat op de klantpagina\'s en in de berichten aan klanten.'),
          V('Adres van het depot', adres, `Start en einde van elke rit. Nu op de kaart: ${d.depot_lat?.toFixed(5)}, ${d.depot_lon?.toFixed(5)}. Na een wijziging zoekt de planner het nieuwe adres op.`))),
        K('Huisstijl', 'Geldt voor de klantpagina\'s, de monteur-pagina en de e-mails.', velden(
          V('Huiskleur', kleur, 'Tekst op de huiskleur wordt vanzelf zwart of wit, wat het best leesbaar is.'),
          V('Logo', logo, 'Het https-adres van een afbeelding. Leeg: het meegeleverde logo van IkMaakJeFiets.'))),
        ...achter.kaarten,
        K('Klantgegevens bewaren', null, velden(
          V('Klantgegevens wissen na (maanden)', g.bewaar_maanden, 'Naam, adres en contactgegevens van afgehandelde werkorders worden daarna gewist. 0 = nooit wissen.'))),
      ] },
    { id: 'boeken', naam: 'Tijdvakken en boekregels', icoon: 'boeken',
      intro: ['Wanneer een klant een afspraak kan kiezen: de tijdvakken, tot hoe laat en hoe ver vooruit. Eigen boekregels voor één soort werk stel je in bij ', instNaar('werksoorten'), '; op welke dagen er wordt gereden bij ', instNaar('ritten'), '.'],
      kaarten: [
        K('Tijdvakken voor de klant', 'De dagdelen waaruit de klant kiest. Vul de onderste, lege regel in om een tijdvak toe te voegen.', tvTabel,
          h('p', { class: 'inst-hulp' }, 'Een tijdvak zonder vinkje bij Standaard geldt alleen waar de boekregels het noemen, bijvoorbeeld een blok van 10:00 tot 18:00 voor ophalen en afleveren. De code is de vaste naam van het tijdvak en verandert daarna niet meer.')),
        K('Tot wanneer en hoe ver vooruit', 'Geldt voor elke dag van de week, tenzij je hieronder per weekdag iets anders instelt.', velden(
          V('Boeken sluit om (uur)', g.sluit_uur, 'Na dit uur is de eerstvolgende dag niet meer te boeken of te verzetten. Dit is ook het sluitmoment van de rit: 17 = 17:00 uur.'),
          V('Minimaal dagen vooruit', g.min_dagen_vooruit, '1 = op zijn vroegst morgen, als het sluitmoment nog niet voorbij is.'),
          V('Maximaal dagen vooruit', g.max_dagen_vooruit, 'Zo ver vooruit ziet de klant dagen om uit te kiezen.'))),
        K('Per weekdag anders', 'Alleen nodig als niet elke dag dezelfde tijdvakken en dezelfde sluittijd heeft. Zolang het vinkje uit staat, gelden de standaardtijdvakken en de sluittijd hierboven.', regelsEl.el,
          h('p', { class: 'inst-hulp' }, 'Een nieuw tijdvak staat pas in deze lijst nadat je het hebt opgeslagen.')),
      ] },
    { id: 'ritten', naam: 'Ritten en route', icoon: 'ritten',
      intro: ['Hoe de planner een rit opbouwt en uitrekent: het sluitmoment, laden, pauze en reistijd. Werktijden en vaardigheden per monteur staan bij ', instNaar('monteurs'), ', de werkgebieden bij ', instNaar('regios'), ' en de duur per soort klus bij ', instNaar('werksoorten'), '.'],
      kaarten: [
        K('Op het sluitmoment', ['Het sluitmoment is het uur dat je instelt bij ', instNaarDeel('boeken', 'Tijdvakken en boekregels'), '. Daarna kan de klant de dag niet meer kiezen of verzetten.'],
          V(null, autoOpt, null, 'Rit automatisch optimaliseren'),
          V(null, autoVast, 'Klanten krijgen dan direct hun tijdvak van een uur. Dit gebeurt alleen als elke werkorder in de route past; past er iets niet, dan blijft de rit open staan voor kantoor.', 'Daarna de rit automatisch vastzetten')),
        K('Ritten en klussen', null, velden(
          V('Vaste week openzetten (weken vooruit)', g.weken_vooruit, ['Zo ver vooruit maakt de planner ritten aan volgens de vaste week (zie ', instNaar('ritten'), '). 0 = niet automatisch.']),
          V('Standaardduur van een klus (minuten)', g.standaard_duur_min, 'Geldt voor een werkorder zonder eigen duur en zonder werksoort met een duur.'),
          V('Laden bij vertrek van het depot (minuten)', g.laad_start_min, 'De bus vertrekt zoveel minuten na de starttijd van de rit.'),
          V('Lossen bij terugkomst (minuten)', g.laad_eind_min, 'Deze tijd wordt aan het eind van de rit vrijgehouden.'))),
        K('Pauze van de monteur', 'De planner plant de pauze tussen deze twee tijden.', velden(
          V('Pauze in een nieuwe rit (minuten)', g.pauze_min, 'Per rit aan te passen bij het openzetten. 0 = geen pauze.'),
          V('Pauze begint op zijn vroegst', pauzeVan),
          V('Uiterlijk gepauzeerd voor', pauzeTot))),
        K('Reistijd schatten', 'Gebruikt zolang er geen echte rijtijden zijn, en als vangnet.',
          h('p', { class: 'inst-stand' + (motorGoed ? '' : ' let-op') }, h('strong', {}, 'Nu in gebruik: '), motorTekst, ' Reistijden: ', motor.osrm ? 'OSRM (echte rijtijden).' : 'schatting op afstand (OSRM_URL is niet ingesteld).', ' Dit staat vast op de server; de stand zie je ook bij ', instNaar('systeem'), '.'),
          velden(
            V('Gemiddelde snelheid (km/u)', g.snelheid_kmh, 'Gemiddeld over de hele rit in de stad, inclusief stoplichten.'),
            V('Omrijfactor', g.omrijfactor, 'Hoeveel langer de weg is dan hemelsbreed. 1,35 = 35% langer.'),
            V('Parkeren per stop (minuten)', g.parkeer_min, 'Komt bij elke rit van adres naar adres.'))),
      ] },
    { id: 'klant', naam: 'Klant en berichten', icoon: 'klant',
      intro: ['Wat de klant van jullie hoort en ziet, van uitnodiging tot bedankje. Welke berichten ook via WhatsApp gaan kies je op het tabblad ', instNaarDeel('whatsapp', 'WhatsApp'), '; wat er is verstuurd zie je bij ', instNaar('berichten'), '.'],
      kaarten: [
        K('Aanvraagformulier', 'Wat een klant op het formulier kan kiezen. Kantoor en partners kunnen altijd alle drie de soorten aanmaken.',
          V(null, soortVak.op_locatie, 'De monteur komt bij de klant langs.', 'Bij de klant op locatie'),
          V(null, soortVak.werkplaats, 'De klant brengt de fiets zelf; geen voorrijkosten.', 'In de werkplaats'),
          V(null, soortVak.ophalen_brengen, 'Wij halen de fiets op en brengen hem terug. Staat standaard uit. Minstens één soort moet aan staan.', 'Ophalen en terugbrengen')),
        K('Berichten bij een aanvraag', 'Portaal v2: de mails die een klant of partner krijgt over zijn aanvraag, vóórdat er een afspraak is.',
          V(null, aanvraagMails, 'Bevestiging van ontvangst, in afwachting, afgewezen, geannuleerd, "je kunt je fiets brengen" en "je fiets staat klaar". Uit = kantoor laat het zelf weten. Het adres en de openingstijden van de werkplaats stel je in bij Regio\'s, onder Servicegebied.', 'E-mails over aanvragen versturen')),
        K('Tijdvak en vertraging', null, velden(
          V('Tijdvak in track & trace (minuten)', g.venster_min, 'Zo breed is het tijdvak dat de klant krijgt zodra de rit is vastgezet. 60 = een uur.'),
          V('Vertragingsbericht vanaf (minuten later)', g.vertraging_min, 'De klant krijgt een bericht als de monteur zoveel later komt dan het gemelde tijdvak. 0 = nooit.'))),
        K('Herinnering', null, velden(
          V('Herinnering als de klant niet plant (na dagen)', g.herinnering_dagen, 'Wie nog geen dag heeft gekozen, krijgt na zoveel dagen een herinnering, hooguit twee keer. 0 = nooit.'))),
        K('Afronden bij de klant', null,
          V(null, akkoord, 'Bij een reparatie en bij afleveren vult de monteur samen met de klant de akkoordverklaring in voordat de klus klaar is.', 'Akkoordverklaring verplicht bij afronden'),
          V(null, dank, 'Met de vraag om een beoordeling. De uitkomsten staan bij Rapportage.', 'Bedankmail na afronden')),
        K('Review op Google', 'Na een goede beoordeling vraagt de volgpagina de klant om ook een review op Google te schrijven.', velden(
          V('Adres voor Google-reviews', reviewUrl, 'Het https-adres waar de klant een review schrijft: de link om reviews te vragen uit je Google-bedrijfsprofiel. Leeg = geen uitnodiging.'),
          V('Vanaf hoeveel sterren', reviewSterren, 'De uitnodiging verschijnt alleen bij dit aantal sterren of meer. Bij 1 of 2 sterren krijgt kantoor een melding om de klant te bellen.'))),
      ] },
    { id: 'whatsapp', naam: 'WhatsApp', icoon: 'whatsapp',
      intro: ['Het nummer waarop klanten jullie bereiken en welke berichten automatisch via WhatsApp (WATI) gaan. Of de koppeling werkt, test je bij ', instNaar('systeem'), '.'],
      kaarten: [
        K('Bereikbaar voor klanten', null, velden(
          V('WhatsApp-nummer voor klanten', wa, 'Met een nummer krijgen klanten op hun pagina een knop om jullie een bericht te sturen. Leeg = geen knop.'))),
        K('Automatische berichten via WATI', 'Vul per bericht de naam in van het sjabloon, precies zoals het in WATI heet. Een leeg veld betekent: dat bericht gaat alleen per e-mail. De teksten en variabelen voor de sjablonen staan in deploy/whatsapp-sjablonen.md.',
          velden(Object.entries(sj).map(([k, el]) => V(WA_BERICHTEN[k], el)))),
      ] },
    { id: 'portaal', naam: 'Portaal en kantoor', icoon: 'portaal',
      intro: ['De koppeling met het portaal waar werkbonnen binnenkomen, en waar de planner kantoor op de hoogte houdt. Wat het portaal en de monteurs melden zie je bij ', instNaar('meldingen'), '.'],
      kaarten: [
        K('Koppeling met het portaal', 'In het portaal komen werkbonnen binnen en worden ze beoordeeld; goedgekeurde bonnen komen vanzelf in de planner.', velden(
          V('Adres van het portaal', pUrl, 'Hiermee staat er in het menu een knop naar het portaal. Begint met https://.'),
          V('Adres van één ticket (optioneel)', pTicket, 'Hiermee opent "Open in portaal" bij een werkorder direct het juiste ticket. Zet {referentie} op de plek van het ticketnummer.'))),
        K('Meldingen aan kantoor', null, velden(
          V('E-mailadres van kantoor', kantoorMail, 'Hier komt een bericht bij een niet gelukt bezoek, bij een melding van een monteur en elke dag na het sluitmoment een overzicht voor morgen (alleen als er iets te doen is).'))),
      ] },
    // v3: de sleutels van de software waarmee de planner praat. Eigen knoppen per kaart (public/beheer/koppelingen.js), los van de balk Opslaan.
    { id: 'koppelingen', naam: 'Koppelingen', icoon: 'koppelingen',
      intro: ['De sleutels van de software waarmee de planner praat: WhatsApp (WATI), Moneybird, Aircall en Wilmar. Per dienst sla je op, test je de verbinding en kies je de stand. Een sleutel wordt versleuteld bewaard en is na het opslaan niet meer in te zien.'],
      kaarten: kop.kaarten },
  ])];
}

// ---- Rapportage --------------------------------------------------------------------------------
let rapVan = plusDag(vandaag(), -30), rapTot = vandaag();
async function rapport() {
  const d = await api(`/beheer/rapport?van=${rapVan}&tot=${rapTot}`), t = d.totaal;
  const pct = (a, b) => (b ? `${Math.round(a / b * 100)}%` : '-');
  const afw = m => (m == null ? '-' : m === 0 ? 'op schema' : `${Math.abs(m)} min ${m > 0 ? 'later' : 'eerder'}`);
  return [
    h('div', { class: 'kaart' }, h('div', { class: 'rij tussen' }, h('h2', {}, 'Rapportage'),
      h('div', { class: 'rij' }, h('input', { type: 'date', value: rapVan, onchange: e => { rapVan = e.target.value; toon(); } }), 'tot en met', h('input', { type: 'date', value: rapTot, onchange: e => { rapTot = e.target.value; toon(); } }),
        h('a', { class: 'knop', href: `/api/beheer/rapport.csv?van=${rapVan}&tot=${rapTot}` }, 'Download CSV'))),
      h('div', { class: 'tegels', style: 'margin-top:1rem' },
        tegel('Bezoeken', t.stops, `${d.ritten.length} ${d.ritten.length === 1 ? 'rit' : 'ritten'}`),
        tegel('Afgerond', t.afgerond, `${t.niet_gelukt} niet gelukt`),
        tegel('Binnen gemeld tijdvak', pct(t.op_tijd, t.bezocht), `${t.op_tijd} van ${t.bezocht} bezochte adressen`),
        tegel('Gemiddelde afwijking', t.gem_afwijking == null ? '-' : `${t.gem_afwijking > 0 ? '+' : ''}${t.gem_afwijking} min`, 'aankomst ten opzichte van planning'),
        tegel('Beoordeling', t.gem_beoordeling == null ? '-' : `${String(t.gem_beoordeling).replace('.', ',')} ★`, `${t.beoordelingen} ${t.beoordelingen === 1 ? 'beoordeling' : 'beoordelingen'} van klanten`),
        tegel('Werk gepland', `${Math.round(t.werk_min / 60)} uur`, 'som van de klusduur')),
      h('p', { class: 'zacht klein' }, '"Binnen gemeld tijdvak" telt een bezoek als de monteur aankwam binnen het uur dat bij het vastzetten aan de klant is gemeld.')),
    h('div', { class: 'kaart' }, h('h2', {}, 'Per rit'), !d.ritten.length ? h('p', { class: 'zacht' }, 'Geen ritten met werkorders in deze periode.') : h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Datum', 'Monteur', 'Status', 'Stops', 'Afgerond', 'Niet gelukt', 'Binnen tijdvak', 'Afwijking', 'Eerste aankomst', 'Laatste vertrek'].map(k => h('th', {}, k)))),
      h('tbody', {}, d.ritten.map(r => h('tr', {},
        h('td', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); datum = r.datum; tab = 'planning'; toon(); } }, dagNaam(r.datum))),
        h('td', {}, r.monteur_naam), h('td', {}, statusLabel(r.rit_status)), h('td', {}, r.stops), h('td', {}, r.afgerond), h('td', {}, r.niet_gelukt),
        h('td', {}, r.bezocht ? `${pct(r.op_tijd, r.bezocht)} (${r.op_tijd}/${r.bezocht})` : '-'), h('td', {}, afw(r.gem_afwijking)), h('td', {}, r.eerste_aankomst), h('td', {}, r.laatste_vertrek))))))),
    d.beoordelingen.length ? h('div', { class: 'kaart' }, h('h2', {}, 'Beoordelingen van klanten'), h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Datum', 'Klant', 'Monteur', 'Sterren', 'Opmerking'].map(k => h('th', {}, k)))),
      h('tbody', {}, d.beoordelingen.map(w => h('tr', {}, h('td', {}, dagNaam(w.datum)), h('td', {}, w.klant_naam, h('div', { class: 'zacht klein' }, w.extern_ref)), h('td', {}, w.monteur_naam), h('td', { style: 'white-space:nowrap;color:var(--merk);font-size:1.05rem', 'aria-label': `${w.score} van 5` }, '★'.repeat(w.score), h('span', { style: 'color:var(--lijn)' }, '★'.repeat(5 - w.score))), h('td', {}, w.tekst || ''))))))) : null,
    d.niet_gelukt.length ? h('div', { class: 'kaart' }, h('h2', {}, 'Niet gelukte bezoeken'), h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Datum', 'Referentie', 'Klant', 'Monteur', 'Reden'].map(k => h('th', {}, k)))),
      h('tbody', {}, d.niet_gelukt.map(w => h('tr', {}, h('td', {}, dagNaam(w.datum)), h('td', {}, w.extern_ref), h('td', {}, w.klant_naam), h('td', {}, w.monteur_naam), h('td', {}, w.reden))))))) : null,
  ];
}


// ---- Aan de slag: wat ontbreekt er nog voor de eerste planning? -------------------------------
function aanDeSlag(st) {
  const stappen = [[st.monteurs > 0, 'Voeg een monteur toe', 'monteurs'], [st.regios > 0, "Maak regio's aan (mag later)", 'regios'], [st.ritten > 0, 'Zet ritten open of vul het werkrooster', 'ritten'], [st.werkorders > 0, 'Voeg een werkorder toe of koppel het portaal', 'werkorders']];
  if (stappen.every(x => x[0]) || (st.monteurs && st.ritten && st.werkorders)) return null;
  return h('div', { class: 'kaart' }, h('h2', {}, 'Aan de slag'), h('ul', { class: 'afvink' }, stappen.map(([klaar, tekst, naar]) =>
    h('li', { class: klaar ? 'klaar' : '' }, klaar ? tekst : h('a', { href: '#', onclick: e => { e.preventDefault(); tab = naar; toon(); } }, tekst)))));
}

// ---- Werkorder: alles op één plek -------------------------------------------------------------
const moment = t => new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
async function details(id) {
  let w;
  try { w = await api(`/beheer/werkorders/${id}/details`); } catch (e) { zeg(e.message, 'fout'); return toon(); }
  const regel = (k, v) => (v ? h('div', {}, h('div', { class: 'zacht klein' }, k), h('div', {}, v)) : null);
  const dlg = h('dialog', {}, h('div', { class: 'rij tussen' }, h('h2', { style: 'margin:0' }, `${w.klant_naam || 'Klant'} (${w.extern_ref})`), statusLabel(w.status)),
    h('div', { class: 'kolommen', style: 'margin:1rem 0' },
      regel('Adres', `${w.straat || ''} ${w.huisnummer || ''}, ${w.postcode || ''} ${w.plaats || ''}`), regel('Contact', [w.email, w.telefoon].filter(Boolean).join(', ')),
      regel('Klus', `${w.werksoort || 'onbekend'}${w.soort !== 'stop' ? ` (${SOORT[w.soort].toLowerCase()})` : ''}, ${w.duur_min} min${w.prioriteit > 0 ? ', voorrang' : ''}`), regel('Afspraak', w.datum ? `${dagNaam(w.datum)}${w.tijdvak ? `, ${w.tijdvak}` : ''}${w.monteur_naam ? `, ${w.monteur_naam}` : ''}` : ''),
      regel('Omschrijving', w.omschrijving), regel('Taal van de klant', w.taal === 'en' ? 'Engels' : ''),
      regel('Opmerking van de klant', w.klant_opmerking), regel('Notitie van de monteur', w.monteur_notitie), regel('Reden niet gelukt', w.afmeld_reden),
      regel('Beoordeling', w.beoordeling ? `${'★'.repeat(w.beoordeling)} ${w.beoordeling_tekst || ''}` : '')),
    w.akkoord ? akkoordKaart(w.akkoord) : null,
    notitieBlok(w),
    h('h3', {}, 'Geschiedenis'),
    !w.geschiedenis.length ? h('p', { class: 'zacht' }, 'Nog niets vastgelegd.') : h('ol', { class: 'logboek' }, w.geschiedenis.map(g => h('li', {}, h('div', {}, g.tekst), h('div', { class: 'zacht klein' }, `${moment(g.op)}, ${g.door}`)))),
    w.berichten.length ? [h('h3', {}, 'Berichten aan de klant'), h('ul', { class: 'zacht', style: 'padding-left:1.1rem;margin-top:.3rem' }, w.berichten.map(b => h('li', {}, `${moment(b.aangemaakt_op)}: ${b.onderwerp}${b.status === 'verzonden' ? '' : ` (${b.status})`}`)))] : null,
    // Alleen als de werkorder op een rit staat is er een monteur om te schrijven; het bericht krijgt de werkorder mee.
    w.rit_id && w.monteur_naam ? h('div', { class: 'details-chat' }, h('button', { onclick: e => berichtOverWerkorder(w, dlg, e.currentTarget) }, icoon('gesprekken'), 'Bericht aan de monteur over deze werkorder'), h('span', { class: 'zacht klein' }, `Opent het gesprek met ${w.monteur_naam}.`)) : null,
    h('div', { class: 'rij', style: 'margin-top:1rem' },
      ['niet_gelukt', 'geannuleerd'].includes(w.status) && w.lat != null ? h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/werkorders/${w.id}/opnieuw`, { method: 'POST', body: {} }), 'Er staat een nieuwe poging klaar; de klant heeft een planlink gekregen.'); } }, 'Opnieuw plannen') : null,
      w.fotos.length ? h('button', { onclick: () => { dlg.close(); toonFotos(w); } }, `${w.fotos.length} ${w.fotos.length === 1 ? 'foto' : "foto's"}`) : null,
      w.email && ['planbaar', 'dag_gekozen', 'ingepland', 'onderweg'].includes(w.status) ? h('button', { title: 'Stuurt het bericht dat bij de huidige stand hoort nog een keer', onclick: () => { dlg.close(); doe(() => api(`/beheer/werkorders/${w.id}/stuur-opnieuw`, { method: 'POST', body: {} }), u => `Bericht opnieuw gestuurd: ${u.status}.`); } }, 'Stuur bericht opnieuw') : null,
      ticketUrl ? h('a', { class: 'knop', href: ticketUrl.replace('{referentie}', encodeURIComponent(String(w.extern_ref).split('~')[0])), target: '_blank', rel: 'noopener' }, 'Open in portaal') : null,
      w.whatsapp_url ? h('a', { class: 'knop wa', href: w.whatsapp_url, target: '_blank', rel: 'noopener', title: 'Opent WhatsApp met het bericht dat bij de huidige stand hoort; je verstuurt het zelf' }, 'WhatsApp de klant') : null,
      h('a', { class: 'knop', href: w.plan_url, target: '_blank' }, 'Planlink'), h('a', { class: 'knop', href: w.volg_url, target: '_blank' }, 'Volglink'),
      h('span', { style: 'flex:1' }), h('button', { onclick: () => dlg.close() }, 'Sluiten')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

/** De akkoordverklaring die de monteur bij afronden samen met de klant invult, met de handtekening als die er is (sinds 0.15). */
function akkoordKaart(a) {
  const feit = (ja, tekst) => h('li', { class: ja ? 'ja' : 'nee' }, icoon(ja ? 'vink' : 'kruis'), h('span', {}, `${tekst}: `, h('strong', {}, ja ? 'ja' : 'nee')));
  // Alleen een PNG als data-adres komt in beeld; in lijsten is handtekening alleen true (dan staat hier niets).
  const png = typeof a.handtekening === 'string' && a.handtekening.startsWith('data:image/png;base64,') ? a.handtekening : null;
  return h('section', { class: 'akkoord-kaart', 'aria-label': 'Akkoordverklaring van de klant' },
    h('div', { class: 'akkoord-feiten' }, h('h3', {}, 'Akkoordverklaring van de klant'),
      h('ul', {}, feit(a.uitgevoerd, 'Werk volledig uitgevoerd'), feit(a.werkt, 'Werkt naar behoren')),
      a.toelichting ? h('p', { class: 'akkoord-toelichting' }, h('span', { class: 'zacht klein' }, 'Toelichting'), a.toelichting) : null,
      h('p', { class: 'zacht klein akkoord-wie' }, `${a.naam ? `Verklaard door ${a.naam}` : 'Verklaard'}${a.op ? `, ${moment(a.op)}` : ''}`)),
    png ? h('figure', { class: 'handtekening' }, h('img', { src: png, alt: `Handtekening van ${a.naam || 'de klant'}` }), h('figcaption', {}, 'Handtekening')) : h('p', { class: 'zacht klein handtekening-geen' }, 'Zonder handtekening'));
}

/** Vanuit de werkorder een bericht aan de monteur: zoekt de rit erbij, sluit het venster en opent het gesprek in het paneel. */
async function berichtOverWerkorder(w, dlg, knop) {
  knop.disabled = true;
  try {
    const rit = (await api(`/beheer/dag/${w.datum}`)).ritten.find(r => r.id === w.rit_id);
    if (!rit) throw new Error('de rit van deze werkorder is niet gevonden');
    dlg.close();
    chat.openPaneel({ monteurId: rit.monteur_id, naam: rit.monteur_naam, over: { id: w.id, klant_naam: w.klant_naam, extern_ref: w.extern_ref } }); // de focus staat na het sluiten weer op de plek van voor het venster
  } catch (e) {
    if (e.status === 401) { dlg.close(); return toonLogin(); }
    knop.disabled = false;
    knop.parentElement.querySelector('span.zacht').textContent = `Het gesprek kon niet worden geopend: ${e.message}.`;
  }
}

// ---- Weekoverzicht en werkrooster (tot 0.21: vaste weekindeling) -------------------------------
let week = null;
const maandagVan = d => plusDag(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
async function weekOverzicht() {
  week ??= maandagVan(vandaag());
  const w = await api(`/beheer/week/${week}`);
  const kort = d => new Date(d + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  const cel = dag => {
    if (!dag.rit) return h('td', { class: dag.afwezig ? 'wk afwezig' : 'wk leeg' }, dag.afwezig || '');
    const r = dag.rit, deel = Math.min(100, Math.round(r.werk_min / r.ruimte_min * 100));
    return h('td', { class: 'wk' }, h('a', { href: '#', class: 'wk-rit', title: `${r.stops} stops, ${r.werk_min} min werk op ${r.ruimte_min} min werktijd (zonder reistijd)`, onclick: e => { e.preventDefault(); datum = dag.datum; tab = 'planning'; toon(); } },
      h('div', { class: 'rij tussen' }, h('strong', {}, `${r.stops} ${r.stops === 1 ? 'stop' : 'stops'}`), r.status === 'open' ? null : h('span', { class: 'zacht klein' }, statusTekst(r.status))),
      h('div', { class: 'vulling', role: 'img', 'aria-label': `${deel}% van de werktijd gevuld` }, h('span', { style: `width:${deel}%`, class: deel > 75 ? 'vol' : '' })),
      h('div', { class: 'zacht klein' }, r.regio_naam || "alle regio's"), dag.afwezig ? h('div', { class: 'label let-op' }, `afwezig: ${dag.afwezig}`) : null));
  };
  return h('div', { class: 'kaart' }, h('div', { class: 'rij tussen' }, h('h2', {}, `Week van ${dagNaam(week)}`), h('div', { class: 'rij' },
    h('button', { class: 'rond', 'aria-label': 'Vorige week', title: 'Vorige week', onclick: () => { week = plusDag(week, -7); toon(); } }, icoon('vorige')), h('button', { onclick: () => { week = maandagVan(vandaag()); toon(); } }, 'Deze week'), h('button', { class: 'rond', 'aria-label': 'Volgende week', title: 'Volgende week', onclick: () => { week = plusDag(week, 7); toon(); } }, icoon('volgende')))),
    !w.monteurs.length ? h('p', { class: 'zacht' }, 'Nog geen monteurs.') : h('div', { class: 'tabel-wrap' }, h('table', { class: 'weekrooster' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Monteur'), w.dagen.map(d => h('th', { class: d === vandaag() ? 'vandaag' : '' }, kort(d))))),
      h('tbody', {}, w.monteurs.map(m => h('tr', {}, h('th', { scope: 'row' }, m.naam), m.dagen.map(cel)))))),
    h('p', { class: 'zacht klein' }, 'De balk laat zien hoeveel van de werktijd al met klussen is gevuld, zonder reistijd. Vanaf driekwart kleurt hij donker.'));
}

async function vasteWeek(monteurs, regios, voertuigen = []) {
  const opt = ritKeuzes(regios, voertuigen), weken = h('select', {}, h('option', { value: 'alle' }, 'Elke week'), h('option', { value: 'even' }, 'Even weken'), h('option', { value: 'oneven' }, 'Oneven weken'));
  const [vast, weg] = await Promise.all([api('/beheer/weekindeling'), api('/beheer/afwezigheid')]);
  const actief = monteurs.filter(m => m.actief), DAG = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const kies = () => h('select', {}, actief.map(m => h('option', { value: m.id }, m.naam)));
  const m1 = kies(), regio = h('select', {}, h('option', { value: '' }, "Alle regio's"), regios.map(r => h('option', { value: r.id }, r.naam)));
  // 0.22: een nieuwe regel is standaard dynamisch (de planner kiest de regio's); met "Vaste regio's" verschijnen de regiovelden.
  const soortNaam = `rooster-soort-${Math.random().toString(36).slice(2, 8)}`;
  const vasteVelden = h('div', { class: 'rooster-vast', hidden: true });
  const soort = [['dynamisch', "De planner kiest de regio's", 'Er gaat alleen een rit open als er in een regio genoeg werkorders wachten (Dynamisch plannen).'],
    ['vast', "Vaste regio's", 'Elke week een rit in dezelfde regio, die vanzelf open gaat.']].map(([w, t, uitleg], i) =>
    h('label', { class: 'rooster-keuze' }, h('input', { type: 'radio', name: soortNaam, value: w, checked: i === 0, onchange: () => { vasteVelden.hidden = w !== 'vast'; } }),
      h('span', {}, h('strong', {}, t), h('span', { class: 'zacht klein' }, uitleg))));
  const isVast = () => soort[1].querySelector('input').checked;
  const start = h('input', { type: 'time', value: '08:30' }), eind = h('input', { type: 'time', value: '18:30' }), pauze = h('input', { type: 'number', min: 0, step: 5, value: 30 });
  const dagen = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map((n, i) => ({ nr: (i + 1) % 7, el: h('input', { type: 'checkbox' }), n }));
  const m2 = kies(), van = h('input', { type: 'date', value: plusDag(vandaag(), 1) }), tot = h('input', { type: 'date', value: plusDag(vandaag(), 1) }), reden = h('input', { placeholder: 'vakantie, ziek, cursus' });
  const perMonteur = Object.entries(Object.groupBy ? Object.groupBy(vast, v => v.monteur_naam) : vast.reduce((a, v) => ((a[v.monteur_naam] ??= []).push(v), a), {}));
  vasteVelden.append(h('div', { class: 'kolommen' }, veld('Regio', regio)), opt.zones || '');
  const regelTekst = v => `${DAG[v.weekdag]} ${naarTijd(v.start_min)}-${naarTijd(v.eind_min)}${v.naam ? `, ${v.naam}` : ''}${!v.dynamisch && v.regio_naam ? `, ${v.regio_naam}` : ''}${v.werk !== 'alles' ? `, ${WERK[v.werk].toLowerCase()}` : ''}${v.weken !== 'alle' ? `, ${v.weken}e weken` : ''}`;
  return h('div', { class: 'kaart rooster' }, h('h2', {}, 'Werkrooster'),
    h('p', { class: 'zacht klein' }, 'Leg vast welke monteur op welke weekdag werkt. Bij een dynamische dag kiest de planner zelf de regio\'s en zet hij pas een rit open als er genoeg werkorders wachten; een dag met vaste regio\'s gaat elk uur vanzelf open, zo ver vooruit als bij Instellingen staat. Feestdagen en afwezigheid worden overgeslagen.'),
    perMonteur.length ? h('div', { class: 'tabel-wrap' }, h('table', {}, h('tbody', {}, perMonteur.map(([naam, rijen]) => h('tr', {}, h('th', { scope: 'row' }, naam),
      h('td', {}, h('div', { class: 'rij' }, rijen.map(v => h('span', { class: 'label rooster-regel' + (v.dynamisch ? ' dyn' : '') }, regelTekst(v), ' ',
        h('span', { class: 'rooster-soort' }, v.dynamisch ? 'dynamisch' : 'vast'),
        h('button', { class: 'mini rond klein-kruis', 'aria-label': `${DAG[v.weekdag]} van ${naam} verwijderen`, onclick: () => doe(() => api(`/beheer/weekindeling/${v.id}`, { method: 'DELETE' }), 'Werkdag verwijderd. Ritten die al openstaan blijven staan.') }, icoon('kruis'))))))))))) : h('p', { class: 'zacht' }, 'Nog niemand in het rooster.'),
    h('h3', { style: 'margin-top:1rem' }, 'Werkdag toevoegen'),
    h('div', { class: 'rooster-keuzes', role: 'radiogroup', 'aria-label': 'Hoe kiest de planner de regio' }, soort),
    vasteVelden,
    h('div', { class: 'kolommen', style: 'margin-top:.5rem' }, veld('Monteur', m1), veld('Vertrek depot', start), veld('Terug op depot', eind), veld('Pauze (min)', pauze), ...opt.velden, veld('Herhaling', weken)),
    h('div', { class: 'rij', style: 'margin:.25rem 0 .75rem' }, dagen.map(d => h('label', { class: 'vink' }, d.el, d.n))),
    h('button', { class: 'primair', disabled: !actief.length, onclick: () => doe(() => api('/beheer/weekindeling', { body: { ...opt.waarde(), ...(isVast() ? {} : { extra_regio_ids: [] }), dynamisch: !isVast(), weken: weken.value, monteur_id: Number(m1.value), regio_id: isVast() ? regio.value || null : null, start_min: naarMin(start.value), eind_min: naarMin(eind.value), pauze_min: Number(pauze.value), weekdagen: dagen.filter(d => d.el.checked).map(d => d.nr) } }),
      u => (isVast() ? `Vastgelegd. ${u.ritten} ritten opengezet.` : `Vastgelegd. De planner zet op deze dagen een rit open zodra er genoeg werkorders wachten${u.opengezet ? `; er ${u.opengezet === 1 ? 'is er nu 1' : `zijn er nu ${u.opengezet}`} opengezet` : ''}.`)) }, 'Vastleggen'),
    h('h3', { style: 'margin-top:1.5rem' }, 'Afwezigheid'),
    weg.length ? h('ul', { style: 'padding-left:1.1rem' }, weg.map(a => h('li', {}, `${a.monteur_naam}: ${a.van === a.tot ? dagNaam(a.van) : `${dagNaam(a.van)} tot en met ${dagNaam(a.tot)}`}${a.reden ? ` (${a.reden})` : ''} `,
      h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/afwezigheid/${a.id}`, { method: 'DELETE' }), u => `Afwezigheid ingetrokken${u.ritten ? `, ${u.ritten} ritten weer opengezet` : ''}.`) }, 'Intrekken')))) : h('p', { class: 'zacht klein' }, 'Niemand afwezig gemeld.'),
    h('div', { class: 'kolommen' }, veld('Monteur', m2), veld('Van', van), veld('Tot en met', tot), veld('Reden', reden)),
    h('button', { disabled: !actief.length, onclick: () => doe(() => api('/beheer/afwezigheid', { body: { monteur_id: Number(m2.value), van: van.value, tot: tot.value, reden: reden.value } }),
      u => `Afwezigheid vastgelegd. ${u.ritten_vervallen} lege ritten vervallen.${u.ritten_met_werk.length ? ` Let op: op ${u.ritten_met_werk.map(r => `${dagNaam(r.datum)} (${r.stops})`).join(', ')} staan al klanten; verplaats die via het planbord.` : ''}`) }, 'Afwezig melden'));
}

// ---- Gebruikers (alleen beheerder) ------------------------------------------------------------
async function gebruikers() {
  const lijst = await api('/beheer/gebruikers');
  const regel = g => {
    // De kolomkop staat alleen boven de tabel; elk veld krijgt daarom een eigen omschrijving voor schermlezers.
    const van = g ? ` van ${g.naam}` : ' van de nieuwe gebruiker';
    const naam = h('input', { value: g?.naam || '', 'aria-label': `Naam${van}` }), email = h('input', { type: 'email', value: g?.email || '', 'aria-label': `E-mailadres${van}` }), ww = h('input', { type: 'password', autocomplete: 'new-password', placeholder: g ? 'ongewijzigd' : 'minstens 10 tekens', 'aria-label': `Nieuw wachtwoord${van}` });
    const rol = h('select', { 'aria-label': `Rol${van}` }, h('option', { value: 'planner' }, 'Planner'), h('option', { value: 'beheerder', selected: g?.rol === 'beheerder' }, 'Beheerder'), h('option', { value: 'werkplaats', selected: g?.rol === 'werkplaats' }, 'Werkplaats')), actief = h('input', { type: 'checkbox', checked: g?.actief ?? true, 'aria-label': `Actief${van}` });
    const body = () => ({ naam: naam.value, email: email.value, rol: rol.value, actief: actief.checked, wachtwoord: ww.value || undefined });
    return h('tr', {}, h('td', {}, naam), h('td', {}, email), h('td', {}, rol), h('td', {}, ww), h('td', {}, actief),
      // v2: de tweede stap. Zet een gebruiker hem zelf aan (Mijn account); een beheerder kan hem hier uitzetten als iemand zijn telefoon kwijt is.
      h('td', { class: 'klein' }, !g ? '' : g.tweede_stap ? [h('span', { class: 'label goed' }, 'Aan'), ' ', h('button', { class: 'mini', title: 'Zet de tweede stap uit, bijvoorbeeld als de telefoon kwijt is. De gebruiker logt daarna in met alleen het wachtwoord en kan hem opnieuw aanzetten.', onclick: () => { if (confirm(`De tweede stap van ${g.naam} uitzetten? Daarna is alleen het wachtwoord nodig, tot ${g.naam} hem opnieuw aanzet.`)) doe(() => api(`/beheer/gebruikers/${g.id}/tweestap-herstel`, { method: 'POST', body: {} }), `De tweede stap van ${g.naam} staat uit.`); } }, 'Uitzetten')] : h('span', { class: 'zacht' }, 'Uit')),
      h('td', { class: 'zacht klein' }, g?.laatst_ingelogd ? moment(g.laatst_ingelogd) : ''),
      h('td', { style: 'white-space:nowrap' }, g ? [h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/gebruikers/${g.id}`, { method: 'PUT', body: body() }), 'Opgeslagen.') }, 'Bewaar'), ' ', h('button', { class: 'mini gevaar', onclick: () => { if (confirm(`${g.naam} verwijderen?`)) doe(() => api(`/beheer/gebruikers/${g.id}`, { method: 'DELETE' })); } }, 'Verwijder')]
        : h('button', { class: 'mini primair', onclick: () => doe(() => api('/beheer/gebruikers', { body: body() }), 'Gebruiker toegevoegd.') }, 'Voeg toe')));
  };
  return [h('div', { class: 'kaart' }, h('h2', {}, 'Gebruikers'),
    h('p', { class: 'zacht klein' }, 'Geef iedereen op kantoor een eigen account; in de geschiedenis van een werkorder staat dan wie wat deed. Een planner kan alles behalve instellingen en gebruikers wijzigen; de rol werkplaats ziet alleen het werkplaatsbord. Het algemene wachtwoord van de server blijft werken als noodingang. De tweede stap bij het inloggen zet ieder zelf aan onder Mijn account.'),
    h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Naam', 'E-mail', 'Rol', 'Nieuw wachtwoord', 'Actief', 'Tweede stap', 'Laatst ingelogd', ''].map(k => h('th', {}, k)))), h('tbody', {}, lijst.map(regel), regel(null)))))];
}


// ---- Aandachtslijst: wat moet kantoor nu doen? ------------------------------------------------
function aandachtKaart(punten) {
  const ga = p => e => { e.preventDefault(); tab = p.naar.tab; if (p.naar.datum) datum = p.naar.datum; if (p.naar.status !== undefined) { statusFilter = p.naar.status; zoekterm = ''; } toon(); };
  const dringend = punten.filter(p => p.ernst === 'hoog').length;
  return h('div', { class: 'kaart aandacht' + (dringend ? ' dringend' : '') }, h('h2', {}, dringend ? `Vraagt nu aandacht (${dringend})` : 'Even naar kijken'),
    h('ul', {}, punten.map(p => h('li', { class: p.ernst }, h('a', { href: '#', onclick: ga(p) }, p.tekst)))));
}

// ---- Andere monteur: rit overdragen of monteur valt uit ---------------------------------------
function andereMonteur(r, d, monteurs) {
  const vrij = monteurs.filter(m => m.actief && !d.ritten.some(x => x.monteur_naam === m.naam));
  const anderen = d.ritten.filter(x => x.id !== r.id && ['open', 'gesloten', 'vastgezet'].includes(x.status));
  const kies = h('select', {}, vrij.map(m => h('option', { value: m.id }, m.naam))), reden = h('input', { placeholder: 'ziek, pech met de bus' });
  const dlg = h('dialog', {}, h('h2', {}, `Rit van ${r.monteur_naam} op ${dagNaam(r.datum)}`),
    h('h3', {}, 'Overdragen aan een collega'),
    vrij.length ? [h('p', { class: 'zacht klein' }, 'De rit blijft zoals hij is: zelfde volgorde, zelfde tijden. Klanten krijgen geen nieuw bericht; op hun volgpagina staat de nieuwe naam.'),
      h('div', { class: 'rij' }, kies, h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/ritten/${r.id}/overdragen`, { body: { monteur_id: Number(kies.value) } }), u => `Rit overgedragen aan ${u.monteur} (${u.stops} stops).`); } }, 'Draag over'))]
      : h('p', { class: 'zacht' }, 'Er is geen actieve monteur zonder rit op deze dag.'),
    h('h3', { style: 'margin-top:1.25rem' }, `${r.monteur_naam} valt uit`),
    !r.stops.length || anderen.length ? [h('p', { class: 'zacht klein' }, r.stops.length ? `De ${r.stops.length} stops worden verdeeld over ${anderen.map(x => x.monteur_naam).join(' en ')}. Ritten die al vaststonden worden opnieuw vastgezet; alleen klanten met een ander uur krijgen een e-mail. Wat niet meer past blijft zonder plek staan, met het telefoonnummer erbij.` : 'Er staan geen klanten op deze rit; hij vervalt.'),
      h('div', { class: 'rij' }, reden, h('button', { class: 'gevaar', onclick: () => { dlg.close(); doe(() => api(`/beheer/ritten/${r.id}/uitval`, { body: { reden: reden.value } }),
        u => `${u.verdeeld} stops verdeeld${u.over.length ? ` over ${u.over.join(' en ')}` : ''}. ${u.opnieuw_gemeld} klanten kregen een nieuw uur.${u.zonder_plek.length ? ` Past niet meer, graag bellen: ${u.zonder_plek.map(k => `${k.klant_naam} ${k.telefoon || '(geen nummer)'}`).join(', ')}.` : ''}${u.niet_vastgezet ? ' Zet de rit zelf vast zodra alles past.' : ''}`); } }, 'Verdeel de stops'))]
      : h('p', { class: 'zacht' }, 'Er rijdt die dag niemand anders. Draag de rit over, of haal de klanten van de rit zodat ze een nieuwe dag kunnen kiezen.'),
    h('div', { class: 'rij', style: 'margin-top:1.25rem' }, h('span', { style: 'flex:1' }), h('button', { onclick: () => dlg.close() }, 'Sluiten')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// Notitie van kantoor in het venster van de werkorder.
function notitieBlok(w) {
  const veldje = h('textarea', { rows: 2, placeholder: 'Alleen zichtbaar voor kantoor', 'aria-label': 'Notitie van kantoor' });
  veldje.value = w.kantoor_notitie || '';
  const knop = h('button', { class: 'mini', onclick: async () => { try { await api(`/beheer/werkorders/${w.id}/notitie`, { method: 'PUT', body: { tekst: veldje.value } }); knop.textContent = 'Opgeslagen'; } catch (e) { knop.textContent = e.message; } } }, 'Bewaar notitie');
  return h('div', {}, h('h3', {}, 'Notitie van kantoor'), veldje, h('div', { style: 'margin-top:.35rem' }, knop));
}

// ---- Meldingen uit het team -------------------------------------------------------------------
async function meldingen() {
  const lijst = await api('/beheer/meldingen');
  const nieuw = h('textarea', { rows: 2, placeholder: 'Wat klopt er niet, of wat mis je?' });
  const open = lijst.filter(m => !m.afgehandeld_op), klaar = lijst.filter(m => m.afgehandeld_op);
  const kaartje = m => {
    const antwoord = h('input', { placeholder: 'Wat is ermee gedaan? (mag leeg)' });
    return h('li', { class: 'kaart', style: 'margin:.6rem 0' }, h('div', { class: 'rij tussen' }, h('strong', {}, `${m.van} (${m.rol})`), h('span', { class: 'zacht klein' }, moment(m.aangemaakt_op))),
      h('p', { style: 'margin:.4rem 0;white-space:pre-wrap' }, m.tekst), m.klant_naam ? h('p', { class: 'zacht klein' }, `Bij ${m.klant_naam} (${m.extern_ref})`) : null,
      m.afgehandeld_op ? h('p', { class: 'zacht klein', style: 'margin:0' }, `Afgehandeld door ${m.afgehandeld_door}, ${moment(m.afgehandeld_op)}${m.antwoord ? `: ${m.antwoord}` : ''}`)
        : h('div', { class: 'rij' }, antwoord, h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/meldingen/${m.id}/afhandelen`, { body: { antwoord: antwoord.value } }), 'Melding afgehandeld.') }, 'Afgehandeld')));
  };
  return [h('div', { class: 'kaart' }, h('div', { class: 'rij tussen' }, h('h2', {}, 'Meldingen uit het team'), h('a', { class: 'knop', href: '/api/beheer/meldingen.csv' }, 'Download CSV')),
    h('p', { class: 'zacht klein' }, 'Tijdens de proef komt hier alles samen wat monteurs en kantoor tegenkomen. Monteurs melden via de knop onderaan hun pagina.'),
    h('label', {}, 'Zelf iets melden', nieuw), h('button', { class: 'primair', onclick: () => doe(() => api('/beheer/meldingen', { body: { tekst: nieuw.value } }), 'Melding vastgelegd.') }, 'Vastleggen')),
    h('h2', { style: 'margin-top:1rem' }, `Open (${open.length})`), open.length ? h('ul', { style: 'list-style:none;padding:0;margin:0' }, open.map(kaartje)) : h('p', { class: 'zacht' }, 'Geen openstaande meldingen.'),
    klaar.length ? [h('h2', { style: 'margin-top:1rem' }, 'Afgehandeld, laatste 30 dagen'), h('ul', { style: 'list-style:none;padding:0;margin:0' }, klaar.map(kaartje))] : null];
}

// ---- Systeem: draait alles? (alleen beheerder) ------------------------------------------------
async function systeem() {
  const s = await api('/beheer/systeem'), m = s.rekenmotor;
  return [h('div', { class: 'kaart' }, h('h2', {}, 'Systeem'),
    h('div', { class: 'tegels' },
      tegel('Versie', s.versie, `gestart ${moment(s.gestart)}`),
      tegel('Rekenmotor', m.motor === 'VROOM' ? 'VROOM' : 'Ingebouwd', !m.ingesteld ? 'VROOM_URL niet ingesteld' : m.bereikbaar ? 'bereikbaar' : 'VROOM reageert niet', m.ingesteld && !m.bereikbaar),
      tegel('E-mails verstuurd, 24 uur', s.database.mails_24u, `${s.database.mislukt_24u} mislukt`, s.database.mislukt_24u > 0),
      tegel('Database', s.database.grootte, `${s.database.werkorders} werkorders, ${s.database.fotos} foto's`)),
    h('h3', { style: 'margin-top:1rem' }, 'Klaar voor gebruik?'),
    h('ul', { class: 'afvink' }, s.inrichting.map(i => h('li', { class: i.ok ? 'klaar' : '' }, i.tekst, i.advies ? h('div', { class: 'klein', style: 'color:var(--inkt)' }, i.advies) : null))),
    h('button', { onclick: () => doe(() => api('/beheer/systeem/testmail', { method: 'POST', body: {} }), u => `Testbericht aan kantoor: ${u.status}.`) }, 'Stuur testbericht aan kantoor'),
    h('h3', { style: 'margin-top:1.25rem' }, 'WhatsApp via WATI testen'),
    h('p', { class: 'zacht klein' }, 'Stuurt het gekozen sjabloon met voorbeeldwaarden naar je eigen telefoon. Zo zie je of het adres, de sleutel en de sjabloonnaam kloppen.'),
    waTest()),
  h('div', { class: 'kaart' }, h('div', { class: 'rij tussen' }, h('h2', {}, `Fouten (${s.fouten.length})`), s.fouten.length ? h('button', { class: 'mini', onclick: () => doe(() => api('/beheer/systeem/fouten', { method: 'DELETE' }), 'Foutenlijst geleegd.') }, 'Leeg de lijst') : null),
    !s.fouten.length ? h('p', { class: 'zacht' }, 'Geen fouten vastgelegd.') : [h('p', { class: 'zacht klein' }, 'Dit zijn onverwachte fouten in de planner zelf. Stuur ze mee als je een probleem meldt.'),
      h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Wanneer', 'Waar', 'Wat'].map(k => h('th', {}, k)))), h('tbody', {}, s.fouten.map(f => h('tr', {}, h('td', { style: 'white-space:nowrap' }, moment(f.op)), h('td', {}, f.plek), h('td', {}, f.tekst))))))])];
}


// ---- Rit: soort werk, extra zones, voertuig en naam --------------------------------------------
function ritKeuzes(regios, voertuigen, r = {}) {
  const werk = h('select', {}, Object.entries(WERK).map(([k, v]) => h('option', { value: k, selected: k === (r.werk || 'alles') }, v)));
  const voertuig = h('select', {}, h('option', { value: '' }, 'Geen'), voertuigen.filter(v => v.actief).map(v => h('option', { value: v.id, selected: v.id === r.voertuig_id }, v.naam)));
  const naam = h('input', { value: r.naam || '', placeholder: 'bv. Route AMST', maxlength: 60 });
  const extra = regios.map(g => ({ id: g.id, el: h('input', { type: 'checkbox', checked: (r.extra_regio_ids || []).includes(g.id) }), naam: g.naam }));
  return {
    velden: [veld('Soort werk', werk), veld('Voertuig', voertuig), veld('Naam van de rit', naam)],
    zones: regios.length > 1 ? h('div', { class: 'rij', style: 'margin:.25rem 0' }, h('span', { class: 'zacht klein' }, 'Rijdt ook in:'), extra.map(x => h('label', { class: 'vink' }, x.el, x.naam))) : null,
    waarde: () => ({ werk: werk.value, voertuig_id: voertuig.value ? Number(voertuig.value) : null, naam: naam.value, extra_regio_ids: extra.filter(x => x.el.checked).map(x => x.id) }),
  };
}

// ---- Boekregels: tijdvakken per dag van de afspraak en sluittijd per dag waarop de klant boekt ----
const WEEK = [1, 2, 3, 4, 5, 6, 0], DAGNAAM = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
function regelsEditor(regels, inst, vinkTekst) {
  const r = regels || {}, eigen = h('input', { type: 'checkbox', checked: !!regels });
  const stdSluit = { min: inst.sluit_uur * 60, voor: inst.min_dagen_vooruit, na: inst.min_dagen_vooruit + 1 };
  const eersteDag = (d, n, wat) => h('select', { 'aria-label': `Op ${DAGNAAM[d]}, ${wat}` }, [...Array(8)].map((_, o) => h('option', { value: o, selected: o === n }, o === 0 ? 'dezelfde dag' : `${DAGNAAM[(d + o) % 7]}${o === 7 ? ' (week later)' : ''}`)));
  const rijen = WEEK.map(d => {
    const sl = r.sluiting?.[d] || stdSluit;
    return { d, vakken: inst.tijdvakken.map(t => ({ code: t.code, el: h('input', { type: 'checkbox', 'aria-label': `${DAGNAAM[d]} ${t.label}`, checked: r.per_dag ? (r.per_dag[d] || []).includes(t.code) : t.standaard !== false }) })),
      tijd: h('input', { type: 'time', value: naarTijd(Math.min(sl.min, 1439)), 'aria-label': `Sluittijd op ${DAGNAAM[d]}` }), voor: eersteDag(d, Math.min(sl.voor, 7), 'eerste dag voor de sluittijd'), na: eersteDag(d, Math.min(sl.na, 7), 'eerste dag na de sluittijd') };
  });
  const max = h('input', { type: 'number', min: 1, max: 120, value: r.max_dagen ?? inst.max_dagen_vooruit, style: 'width:6rem' });
  const blok = h('div', { style: regels ? '' : 'display:none' },
    h('p', { class: 'zacht klein', style: 'margin:.5rem 0 .2rem' }, 'Welke tijdvakken kan de klant kiezen, per dag van de afspraak? Geen vinkje op een dag betekent: die dag is niet te boeken.'),
    h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Afspraak op'), inst.tijdvakken.map(t => h('th', {}, t.label)))),
      h('tbody', {}, rijen.map(x => h('tr', {}, h('th', { scope: 'row' }, DAGNAAM[x.d]), x.vakken.map(v => h('td', {}, v.el))))))),
    h('p', { class: 'zacht klein', style: 'margin:.75rem 0 .2rem' }, 'Tot wanneer kan de klant boeken en verzetten? Per dag waarop hij dat doet: voor de sluittijd is de eerste dag nog te kiezen, daarna pas de tweede.'),
    h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Klant boekt op', 'Sluittijd', 'Daarvoor: eerste dag', 'Daarna: eerste dag'].map(k => h('th', {}, k)))),
      h('tbody', {}, rijen.map(x => h('tr', {}, h('th', { scope: 'row' }, DAGNAAM[x.d]), h('td', {}, x.tijd), h('td', {}, x.voor), h('td', {}, x.na)))))),
    h('label', { style: 'margin-top:.5rem;max-width:16rem' }, 'Maximaal dagen vooruit', max));
  eigen.addEventListener('change', () => { blok.style.display = eigen.checked ? '' : 'none'; });
  return {
    el: h('div', {}, h('label', { class: 'vink' }, eigen, vinkTekst), blok),
    waarde: () => (!eigen.checked ? null : {
      per_dag: Object.fromEntries(rijen.map(x => [x.d, x.vakken.filter(v => v.el.checked).map(v => v.code)])),
      sluiting: Object.fromEntries(rijen.map(x => [x.d, { min: naarMin(x.tijd.value || '17:00'), voor: Number(x.voor.value), na: Math.max(Number(x.voor.value), Number(x.na.value)) }])),
      max_dagen: Number(max.value) || inst.max_dagen_vooruit,
    }),
  };
}
async function regelsVenster(soort) {
  const { instellingen: inst } = await api('/beheer/instellingen');
  const ed = regelsEditor(soort.regels, inst, `Eigen boekregels voor ${soort.naam} (anders gelden de standaardregels uit Instellingen)`);
  const dlg = h('dialog', { class: 'breed' }, h('h2', {}, `Boekregels: ${soort.naam}`), ed.el,
    h('div', { class: 'rij', style: 'margin-top:1rem' },
      h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/werksoorten/${soort.id}/regels`, { method: 'PUT', body: { regels: ed.waarde() } }), 'Boekregels opgeslagen.'); } }, 'Opslaan'),
      h('button', { onclick: () => dlg.close() }, 'Annuleren')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}


function waTest() {
  const nummer = h('input', { type: 'tel', placeholder: '06 12345678', 'aria-label': 'Je eigen telefoonnummer' }), soort = h('select', { 'aria-label': 'Soort bericht' }, Object.entries(WA_BERICHTEN).map(([k, v]) => h('option', { value: k }, v)));
  return h('div', { class: 'rij' }, nummer, soort, h('button', { onclick: () => doe(() => api('/beheer/systeem/testwhatsapp', { body: { nummer: nummer.value, soort: soort.value } }), u => `WhatsApp-test: ${u.status}.`) }, 'Stuur test'));
}


// ================= Vandaag: het dashboard =======================================================
const RITKLEUR = ['#F18C25', '#2F6FDE', '#1E9E6A', '#B4479A', '#7A5AE0', '#0E9AA7'];
let dashKaart = null, dashLaag = null;
const dashKaartEl = h('div', { class: 'kaartvlak groot' });
async function vandaagScherm() {
  // Nieuw binnen (0.16, proef): de lijst komt mee met de rest; staat de bron uit, dan komt het blok niet in het scherm.
  const dag = vandaag(), [d, punten, w, bronNieuw] = await Promise.all([api(`/beheer/dag/${dag}`), api('/beheer/aandacht'), api(`/beheer/week/${maandagVan(dag)}`), nieuwBinnen.laad()]);
  const stops = d.ritten.flatMap(r => r.stops), klaar = stops.filter(s => s.status === 'afgerond').length, mislukt = stops.filter(s => s.status === 'niet_gelukt').length;
  const bezig = stops.filter(s => ['onderweg', 'aangekomen'].includes(s.status)).length, laat = stops.filter(s => s.loopt_uit || s.te_laat).length;
  const uur = new Date().getHours(), groet = uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond';
  const morgen = w.monteurs.reduce((n, m) => n + (m.dagen.find(x => x.datum === plusDag(dag, 1))?.rit?.stops || 0), 0);
  const kop = h('div', { class: 'held dash-held' }, h('div', {}, h('p', { class: 'oogje' }, dagNaam(dag)),
      h('h1', {}, `${groet}${ik?.naam && ik.naam !== 'Beheer' ? ` ${ik.naam.split(' ')[0]}` : ''}`, h('em', {}, stops.length ? `${stops.length} ${stops.length === 1 ? 'afspraak' : 'afspraken'} op ${d.ritten.length} ${d.ritten.length === 1 ? 'rit' : 'ritten'}` : 'Er rijdt vandaag niemand'))),
    h('div', { class: 'held-knoppen' }, h('button', { class: 'primair', onclick: () => { tab = 'planning'; datum = dag; toon(); } }, 'Naar het planbord'), h('button', { onclick: () => { tab = 'planning'; datum = plusDag(dag, 1); toon(); } }, 'Morgen plannen')));
  const tegels = h('div', { class: 'tegels' },
    tegel('Afgerond vandaag', `${klaar} van ${stops.length}`, mislukt ? `${mislukt} niet gelukt` : stops.length ? `${Math.round(klaar / stops.length * 100)}%` : 'geen stops', mislukt > 0),
    tegel('Nu bezig', bezig, bezig ? 'onderweg of bij de klant' : 'niemand onderweg'),
    tegel('Loopt uit', laat, laat ? 'klanten met vertraging' : 'alles op schema', laat > 0),
    tegel('Wacht op een dag', d.wachtrij.length, d.wachtrij.length ? 'goedgekeurd, klant moet nog kiezen' : 'niets in de wachtrij'),
    tegel('Morgen', morgen, morgen === 1 ? 'afspraak gepland' : 'afspraken gepland'));

  // Per rit: voortgang, volgende stop en verwachte tijd.
  const ritKaart = (r, ri) => {
    const gedaan = r.stops.filter(s => ['afgerond', 'niet_gelukt'].includes(s.status)).length, volgende = r.stops.find(s => !['afgerond', 'niet_gelukt', 'geannuleerd'].includes(s.status));
    // De regel zelf is een link naar het planbord; de knop eronder opent het gesprek met de monteur in het paneel rechts.
    return h('div', { class: 'ritblok' }, h('a', { href: '#', class: 'ritregel', onclick: e => { e.preventDefault(); tab = 'planning'; datum = dag; toon(); } },
      h('span', { class: 'stip', style: `background:${RITKLEUR[ri % RITKLEUR.length]}` }),
      h('div', { style: 'flex:1;min-width:0' }, h('div', { class: 'rij tussen' }, h('strong', {}, r.monteur_naam, r.naam ? h('span', { class: 'zacht', style: 'font-weight:500' }, ` ${r.naam}`) : null), statusLabel(r.status)),
        h('div', { class: 'vulling', role: 'img', 'aria-label': `${gedaan} van ${r.stops.length} stops gedaan` }, h('span', { style: `width:${r.stops.length ? gedaan / r.stops.length * 100 : 0}%;background:${RITKLEUR[ri % RITKLEUR.length]}` })),
        h('div', { class: 'zacht klein' }, `${gedaan} van ${r.stops.length} gedaan`, volgende ? `, volgende: ${volgende.klant_naam}${volgende.verwacht || volgende.gepland ? ` rond ${volgende.verwacht || volgende.gepland}` : ''}` : r.stops.length ? ', rit klaar' : ''))),
      chatKnop(r, false));
  };
  // De komende zeven dagen in een oogopslag.
  const dagen = w.dagen.map(x => ({ datum: x, stops: w.monteurs.reduce((n, m) => n + (m.dagen.find(y => y.datum === x)?.rit?.stops || 0), 0), ritten: w.monteurs.filter(m => m.dagen.find(y => y.datum === x)?.rit).length }));
  const top = Math.max(1, ...dagen.map(x => x.stops));
  const week = h('div', { class: 'kaart' }, h('h2', {}, 'Deze week'), h('div', { class: 'weekstrip' }, dagen.map(x => h('a', { href: '#', class: x.datum === dag ? 'nu' : '', title: `${x.stops} afspraken op ${x.ritten} ritten`, onclick: e => { e.preventDefault(); tab = 'planning'; datum = x.datum; toon(); } },
    h('div', { class: 'staaf' }, h('span', { style: `height:${Math.round(x.stops / top * 100)}%` })), h('strong', {}, x.stops), h('span', { class: 'zacht klein' }, new Date(x.datum + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }))))));

  const rechts = h('div', { class: 'kaart' }, h('h2', {}, 'Ritten van vandaag'), d.ritten.length ? d.ritten.map(ritKaart) : h('p', { class: 'zacht' }, 'Geen ritten vandaag. Zet ritten open onder Ritten, of leg een vaste week vast.'));
  const delen = [kop, bronNieuw !== 'uit' ? nieuwBinnen.el : null, punten.length ? aandachtKaart(punten) : null, tegels, h('div', { class: 'dash-raster' }, h('div', { class: 'kaart kaartkaart' }, dashKaartEl, h('div', { class: 'legenda' }, d.ritten.map((r, ri) => h('span', {}, h('span', { class: 'stip', style: `background:${RITKLEUR[ri % RITKLEUR.length]}` }), r.monteur_naam)))), h('div', {}, rechts, week))];
  requestAnimationFrame(() => {
    nieuwBinnen.naTonen(); // het blok staat nu (opnieuw) in het scherm: de lijst terug op zijn plek, de kleine kaart op maat
    if (!dashKaart) { dashKaart = maakKaart(dashKaartEl, d.depot, 11); dashLaag = L.layerGroup().addTo(dashKaart); }
    dashKaart.invalidateSize(); dashLaag.clearLayers();
    const alle = [[d.depot.lat, d.depot.lon]];
    L.marker(alle[0], { icon: speld('D', 'depot'), title: d.depot.adres }).addTo(dashLaag);
    d.ritten.forEach((r, ri) => {
      const kleur = RITKLEUR[ri % RITKLEUR.length], lijn = [alle[0]];
      for (const s of r.stops.filter(x => x.lat != null).sort((a, b) => (a.volgorde ?? 99) - (b.volgorde ?? 99))) {
        lijn.push([s.lat, s.lon]); alle.push([s.lat, s.lon]);
        const af = ['afgerond', 'niet_gelukt'].includes(s.status);
        L.marker([s.lat, s.lon], { icon: L.divIcon({ className: '', html: `<div class="punt ${af ? 'af' : ''} ${s.status}" style="--k:${kleur}">${s.volgorde ?? '?'}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }), title: `${s.klant_naam}, ${s.verwacht || s.gepland || 'nog geen tijd'} (${statusTekst(s.status)})` }).addTo(dashLaag);
      }
      if (lijn.length > 1) L.polyline([...lijn, lijn[0]], { color: kleur, weight: 4, opacity: .85, lineJoin: 'round' }).addTo(dashLaag);
      if (r.positie) L.marker([r.positie.lat, r.positie.lon], { icon: busSpeld(kleur), title: `${r.monteur_naam} (live)`, alt: `Bus van ${r.monteur_naam}`, zIndexOffset: 1000 }).addTo(dashLaag);
    });
    if (alle.length > 1) dashKaart.fitBounds(alle, { padding: [40, 40], maxZoom: 14 });
  });
  // Verversen stoort niet wie net iets invult of kiest (een open venster, een keuzelijst, een invoerveld).
  timer = setInterval(() => { if (tab === 'vandaag' && !document.querySelector('dialog[open], select:focus, input:focus, textarea:focus')) toon(); }, 60000);
  return delen;
}

// ================= Regio's: tekenen op de kaart ================================================
let regioKaart = null, regioLaag = null, teken = null; // teken = { id (null = nieuw), naam, punten: [[lat, lon]], kleur }
const regioKaartEl = h('div', { class: 'kaartvlak groot' });
async function regioScherm() {
  const [regios, stippen, o] = await Promise.all([api('/beheer/regios'), api('/beheer/kaartpunten'), api('/beheer/instellingen')]);
  const depot = { lat: o.depot_lat, lon: o.depot_lon };
  const lijst = h('div', {});
  const hulp = h('p', { class: 'zacht klein' });
  const teken_ = () => {
    if (!regioKaart) return;
    regioLaag.clearLayers();
    for (const p of stippen) L.circleMarker([p.lat, p.lon], { radius: 3, weight: 0, fillColor: '#1F1F1F', fillOpacity: .35, interactive: false }).addTo(regioLaag);
    L.marker([depot.lat, depot.lon], { icon: speld('D', 'depot'), interactive: false }).addTo(regioLaag);
    for (const r of regios) {
      if (!r.grens || teken?.id === r.id) continue;
      L.polygon(r.grens, { color: r.kleur || '#F18C25', weight: 2, fillOpacity: .14 }).addTo(regioLaag).bindTooltip(r.naam, { sticky: true }).on('click', () => { if (!teken) begin(r); });
    }
    if (teken) {
      if (teken.punten.length > 1) L.polygon(teken.punten, { color: teken.kleur, weight: 3, dashArray: '6 6', fillOpacity: .2, interactive: false }).addTo(regioLaag);
      teken.punten.forEach((p, i) => {
        const m = L.marker(p, { draggable: true, icon: L.divIcon({ className: '', html: `<div class="hoekpunt" style="--k:${teken.kleur}"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] }), title: 'Sleep om te verplaatsen, klik om te verwijderen' }).addTo(regioLaag);
        m.on('drag', e => { teken.punten[i] = [e.latlng.lat, e.latlng.lng]; });
        m.on('dragend', teken_);
        m.on('click', () => { teken.punten.splice(i, 1); teken_(); toonLijst(); });
      });
    }
  };
  const begin = r => { teken = { id: r?.id ?? null, naam: r?.naam || '', punten: r?.grens?.[0] ? r.grens[0].map(p => [...p]) : [], kleur: r?.kleur || RITKLEUR[regios.length % RITKLEUR.length] }; teken_(); toonLijst(); };
  const stop = () => { teken = null; teken_(); toonLijst(); };
  const toonLijst = () => {
    if (teken) {
      const naam = h('input', { value: teken.naam, placeholder: 'bv. Amsterdam Noord', 'aria-label': 'Naam van de regio' });
      naam.addEventListener('input', () => { teken.naam = naam.value; });
      hulp.textContent = 'Klik op de kaart om hoekpunten te zetten. Sleep een punt om het te verplaatsen, klik erop om het te verwijderen.';
      lijst.replaceChildren(h('h2', {}, teken.id ? 'Grens aanpassen' : 'Nieuwe regio'), veld('Naam', naam), h('p', { class: 'zacht klein' }, `${teken.punten.length} ${teken.punten.length === 1 ? 'punt' : 'punten'} gezet${teken.punten.length < 3 ? ', minstens drie nodig' : ''}.`),
        h('div', { class: 'rij' },
          h('button', { class: 'primair', disabled: teken.punten.length < 3, onclick: () => { const t = teken; teken = null; doe(() => (t.id ? api(`/beheer/regios/${t.id}/grens`, { method: 'PUT', body: { grens: [t.punten] } }).then(() => api(`/beheer/regios/${t.id}`, { method: 'PUT', body: { naam: t.naam || 'Regio' } })) : api('/beheer/regios/getekend', { body: { naam: t.naam, grens: [t.punten] } })), 'Regio opgeslagen.'); } }, 'Opslaan'),
          h('button', { disabled: !teken.punten.length, onclick: () => { teken.punten.pop(); teken_(); toonLijst(); } }, 'Laatste punt terug'),
          h('button', { onclick: stop }, 'Annuleren')));
      return;
    }
    hulp.textContent = 'De stippen zijn adressen van klanten uit het laatste halfjaar. Klik op een regio op de kaart om de grens aan te passen.';
    lijst.replaceChildren(h('div', { class: 'rij tussen' }, h('h2', {}, "Regio's"), h('button', { class: 'primair', onclick: () => begin(null) }, 'Regio tekenen')),
      !regios.length ? h('p', { class: 'zacht' }, "Nog geen regio's. Teken er een op de kaart, of voeg hieronder een lijst postcodes toe.") : h('ul', { class: 'regiolijst' }, regios.map(r => {
        const pc = h('input', { value: r.postcodes || '', placeholder: 'geen postcodes', 'aria-label': `Postcodes van ${r.naam}` }), naam = h('input', { value: r.naam, 'aria-label': 'Naam' });
        return h('li', {}, h('div', { class: 'rij' }, h('span', { class: 'stip', style: `background:${r.kleur || '#9aa0a6'}` }), naam, h('span', { class: 'label' }, r.grens ? 'grens op kaart' : 'alleen postcodes')),
          h('label', { class: 'klein zacht' }, 'Postcodes (los of als reeks, bv. 1011-1019, 1102)', pc),
          h('div', { class: 'rij' }, h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/regios/${r.id}`, { method: 'PUT', body: { naam: naam.value, postcodes: pc.value } }), 'Opgeslagen.') }, 'Bewaar'),
            h('button', { class: 'mini', onclick: () => begin(r) }, r.grens ? 'Grens aanpassen' : 'Grens tekenen'),
            r.grens ? h('button', { class: 'mini', onclick: () => { if (confirm(`De grens van ${r.naam} weghalen? De postcodes blijven staan.`)) doe(() => api(`/beheer/regios/${r.id}/grens`, { method: 'PUT', body: { grens: null } }), 'Grens weggehaald.'); } }, 'Grens weghalen') : null,
            h('button', { class: 'mini gevaar', onclick: () => { if (confirm(`${r.naam} verwijderen?`)) doe(() => api(`/beheer/regios/${r.id}`, { method: 'DELETE' })); } }, 'Verwijder')));
      })),
      (() => { const n = h('input', { placeholder: 'Naam' }), p = h('input', { placeholder: '1011-1019, 1102' }); return h('div', { style: 'margin-top:1rem' }, h('h3', {}, 'Regio op postcode toevoegen'), h('div', { class: 'rij' }, n, p, h('button', { onclick: () => doe(() => api('/beheer/regios', { body: { naam: n.value, postcodes: p.value } }), 'Regio toegevoegd.') }, 'Voeg toe'))); })());
  };
  toonLijst();
  requestAnimationFrame(() => {
    if (!regioKaart) {
      regioKaart = maakKaart(regioKaartEl, depot, 10); regioLaag = L.layerGroup().addTo(regioKaart);
      regioKaart.scrollWheelZoom.enable(); regioKaart.doubleClickZoom.disable();
      regioKaart.on('click', e => { if (!teken) return; teken.punten.push([e.latlng.lat, e.latlng.lng]); teken_(); toonLijst(); });
    }
    regioKaart.invalidateSize(); teken_();
  });
  return [h('div', { class: 'dash-raster regio' }, h('div', { class: 'kaart kaartkaart' }, regioKaartEl, hulp), h('div', { class: 'kaart' }, lijst)),
    h('p', { class: 'zacht klein' }, 'Een adres hoort bij een regio als de postcode in de lijst staat of als het binnen de getekende grens ligt. Een rit rijdt alleen naar adressen in zijn regio\'s.')];
}

// ================= 0.15: tellers in het menu, zoek overal, gesprekken met monteurs ==============
// De onderdelen zelf staan in public/beheer/zoek.js en public/beheer/gesprek.js; hier worden ze aan de rest van het scherm geknoopt.
let tellers = { meldingen: 0, berichten: 0 }, ongelezenPer = new Map(), naToon = null; // naToon: nog één keer uitvoeren zodra het volgende scherm er staat
const TITEL = { planning: 'Planbord' }; // de naam van het scherm in de titel van het browsertabblad, waar die afwijkt van het menu

/** Zet een teller achter een knop (of haalt hem weg) en het getal in het aria-label, voor wie de teller niet ziet. */
function zetTeller(knop, n, label) {
  let bol = knop.querySelector(':scope > .telbol');
  if (n && !bol) knop.append(bol = h('span', { class: 'telbol', 'aria-hidden': 'true' }));
  if (bol) { bol.hidden = !n; bol.textContent = n > 99 ? '99+' : String(n); }
  if (label) knop.setAttribute('aria-label', label); else knop.removeAttribute('aria-label');
}
/** Tekent de tellers uit wat er het laatst is opgehaald: in het menu, op de knoppen "Bericht aan ..." en in de titel van het tabblad. */
function toonTellers() {
  if (!ik) return;
  const m = tellers.meldingen || 0, b = tellers.berichten || 0, n = tellers.nieuw || 0;
  const knopM = balk.querySelector('[data-tab="meldingen"]'), knopG = balk.querySelector('[data-tab="gesprekken"]');
  // Nieuwe werkorders uit het portaal die op beoordeling wachten staan op Vandaag (0.16); 0 zolang dat onderdeel uit staat.
  // Vandaag staat er twee keer: in het menu en (op de telefoon) in de strook bovenaan.
  for (const knopV of balk.querySelectorAll('[data-tab="vandaag"], [data-snel="vandaag"]')) zetTeller(knopV, n, n ? `Vandaag, ${n} ${n === 1 ? 'nieuwe werkorder' : 'nieuwe werkorders'} te beoordelen` : null);
  if (knopM) zetTeller(knopM, m, m ? `Meldingen, ${m} niet afgehandeld` : null);
  if (knopG) zetTeller(knopG, b, b ? `Gesprekken, ${b} ${b === 1 ? 'ongelezen bericht' : 'ongelezen berichten'}` : null);
  for (const knop of app.querySelectorAll('[data-chat]')) { const n = ongelezenPer.get(Number(knop.dataset.chat)) || 0; zetTeller(knop, n, `Bericht aan ${knop.dataset.naam}${n ? `, ${n} ongelezen` : ''}`); }
  document.title = `${m + b + n ? `(${m + b + n}) ` : ''}${TITEL[tab] || TABS.find(t => t[0] === tab)?.[1] || 'Planbord'} - IMJF planner`;
}
// Ophalen: bij het laden, elke 30 seconden (niet als de pagina verborgen is) en direct na een handeling die het getal verandert.
// Een fout wordt stil genegeerd; de volgende ronde probeert het opnieuw.
let tellerBezig = false, tellerNogEens = false;
async function haalTellers() {
  if (!ik) return;
  if (tellerBezig) { tellerNogEens = true; return; }
  tellerBezig = true;
  try {
    const t = await api('/beheer/tellers');
    // Per monteur alleen als er iets ongelezen is of net was: daarmee krijgen de knoppen "Bericht aan ..." hun eigen teller.
    if (t.berichten || ongelezenPer.size) ongelezenPer = new Map((await api('/beheer/monteurberichten')).gesprekken.filter(g => g.ongelezen).map(g => [g.monteur_id, g.ongelezen]));
    tellers = t;
    toonTellers();
    // Is er iets bijgekomen of door een collega beoordeeld, dan loopt de lijst op Vandaag stil mee.
    if (tab === 'vandaag' && nieuwBinnen.el.isConnected && (t.nieuw || 0) !== nieuwBinnen.aantal() && !document.querySelector('dialog[open]')) nieuwBinnen.laad().catch(() => {});
  } catch { /* stil */ } finally {
    tellerBezig = false;
    if (tellerNogEens) { tellerNogEens = false; haalTellers(); }
  }
}
setInterval(() => { if (!document.hidden) haalTellers(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) haalTellers(); });

/** Naar een ander scherm via de knop in het menu: zo komt ook de vraag over niet-opgeslagen instellingen langs. */
function gaNaar(id) { balk.querySelector(`[data-tab="${id}"]`)?.click(); }
/** Laat even zien waar iets staat dat via "Zoek overal" is geopend. */
function wijsAan(el, focus) {
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  el.classList.add('aangewezen'); setTimeout(() => el.classList.remove('aangewezen'), 2600);
  focus?.focus({ preventScroll: true });
}

/** De knop die het gesprek met de monteur van een rit opent in het paneel rechts: op het planbord een rond icoon, op Vandaag met tekst. */
function chatKnop(r, alleenIcoon) {
  return h('button', { class: alleenIcoon ? 'rond chatknop' : 'mini chatknop', 'data-fk': `chat-${r.id}`, 'data-chat': r.monteur_id, 'data-naam': r.monteur_naam, 'aria-label': `Bericht aan ${r.monteur_naam}`, title: alleenIcoon ? `Bericht aan ${r.monteur_naam}` : null,
    onclick: e => chat.openPaneel({ monteurId: r.monteur_id, naam: r.monteur_naam, opener: e.currentTarget }) }, icoon('gesprekken'), alleenIcoon ? null : h('span', {}, `Bericht aan ${r.monteur_naam}`));
}
/** De live plek van een bus op de kaart: een ronde speld in de kleur van de rit met een busje erin, leesbaar op de lichte en de donkere kaart. */
const busSpeld = kleur => L.divIcon({ className: '', html: `<div class="busspeld" style="--k:${kleur}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICOON.ritten}</svg></div>`, iconSize: [36, 36], iconAnchor: [18, 18] });

const chat = maakChat({ icoon, details, vandaag, bijGewijzigd: haalTellers, uitgelogd: toonLogin });

// Nieuw binnen (0.16, proef): werkorders uit het portaal beoordelen en inplannen, bovenaan Vandaag. Zie public/beheer/nieuwbinnen.js.
const nieuwBinnen = maakNieuwBinnen({ icoon, details, ritKleur, uitgelogd: toonLogin,
  naarPlanbord: d => { datum = d; gaNaar('planning'); },
  bijGewijzigd: () => { haalTellers(); if (tab === 'vandaag') toon(); } });
// v2: in Nieuw binnen (bron eigen: het ticket is een aanvraag) een link naar de hele aanvraag, naast het nummer.
new MutationObserver(() => {
  const nr = nieuwBinnen.el.querySelector('.nb-ticket .nb-nummer');
  const m = nr && /Werkorder (A-\d+)/.exec(nr.textContent);
  if (!m || nr.querySelector('.kant-nb-link')?.dataset.nummer === m[1]) return;
  nr.querySelector('.kant-nb-link')?.remove();
  nr.append(h('a', { class: 'kant-nb-link', href: `#aanvraag/${m[1]}`, 'data-nummer': m[1], 'data-fk': 'nb-aanvraag' }, 'Hele aanvraag'));
}).observe(nieuwBinnen.el, { childList: true, subtree: true });

// Zoek overal. De namen van de tabbladen van Instellingen staan hier nog een keer (zie instellingen()); de woorden erachter helpen bij het vinden.
const VAAK = ['vandaag', 'aanvragen', 'planning', 'werkorders', 'gesprekken', 'meldingen', 'ritten'];
const TREFWOORD = { vandaag: 'dashboard overzicht start nieuw binnen beoordelen goedkeuren', planning: 'planbord dag kaart route', ritten: 'werkrooster rooster vaste week afwezigheid openzetten', dynamisch: 'dynamisch plannen claude voorstel buurt wachtenden regio minimum rit openzetten', regios: 'postcodes werkgebied servicegebied', monteurs: 'voertuigen bussen pincode', werksoorten: 'klussen duur boekregels',
  rapport: 'cijfers beoordelingen csv', gesprekken: 'chat berichten monteurs team', berichten: 'e-mail mail logboek portaal', meldingen: 'team feedback', gebruikers: 'accounts wachtwoord tweede stap', systeem: 'fouten versie rekenmotor testbericht',
  aanvragen: 'reparaties tickets overzicht nieuwe aanvraag telefoon aanmaken', klanten: 'klantenbestand fietsen', partners: 'fietsenzaken lease zakelijk', kortingscodes: 'korting actie code', garantie: 'garantieaanvragen klacht',
  account: 'mijn account tweede stap authenticator code herstelcodes wachtwoord' };
const INST_DELEN = [['bedrijf', 'Bedrijf en huisstijl', 'naam depot kleur logo achtergrond achtergronden foto video lus inlogscherm aanvraagformulier'], ['boeken', 'Tijdvakken en boekregels', 'sluittijd dagen vooruit'], ['ritten', 'Ritten en route', 'pauze reistijd laden optimaliseren vastzetten'],
  ['klant', 'Klant en berichten', 'aanvraagformulier soorten op locatie werkplaats ophalen brengen herinnering akkoord bedankmail review google sterren vertraging aanvraag bevestiging mails'], ['whatsapp', 'WhatsApp', 'wati sjablonen nummer'], ['portaal', 'Portaal en kantoor', 'koppeling ticket e-mailadres'],
  ['koppelingen', 'Koppelingen', 'api sleutel token wati whatsapp moneybird aircall wilmar boekhouding telefonie werkplaatssoftware']];
// v2: aanvragen in "Zoek overal". zoek.js vraagt de server alleen naar werkorders, ritten en monteurs; hier zoekt beheer.js
// zelf mee in de aanvragen (zelfde tekst, kort na de laatste toets) en geeft de treffers via schermen() door. Zijn ze binnen,
// dan laat een nieuw input-event het venster opnieuw tekenen.
const zoekAanv = { vraag: '', voor: '', lijst: [], timer: null };
document.addEventListener('input', e => {
  if (e.target?.id !== 'zoek-overal') return;
  const tekst = e.target.value.trim();
  if (tekst === zoekAanv.vraag) return;
  zoekAanv.vraag = tekst; clearTimeout(zoekAanv.timer);
  if (tekst.length < 2) { zoekAanv.lijst = []; zoekAanv.voor = ''; return; }
  zoekAanv.timer = setTimeout(async () => {
    try {
      const uit = await api(`/beheer/aanvragen?zoek=${encodeURIComponent(tekst)}&limiet=5&tellers=0`);
      if (zoekAanv.vraag !== tekst) return;
      zoekAanv.lijst = uit.aanvragen; zoekAanv.voor = tekst;
      const invoer = document.getElementById('zoek-overal');
      if (invoer && invoer.value.trim() === tekst) invoer.dispatchEvent(new Event('input'));
    } catch { /* stil: de rest van het zoeken werkt gewoon */ }
  }, 160);
});
const AANV_STATUS = { nieuw: 'Nieuw', afwachting: 'In afwachting', goedgekeurd: 'Goedgekeurd', afgewezen: 'Afgewezen', geannuleerd: 'Geannuleerd', afgerond: 'Afgerond' };
const zoek = maakZoek({ icoon, vandaag,
  schermen: () => [...(zoekAanv.voor ? zoekAanv.lijst.map(a => ({ id: 'aanvragen', deel: a.nummer, aanvraag: a, naam: `Aanvraag ${a.nummer}`, sub: `${a.naam || 'Zonder naam'} · ${AANV_STATUS[a.status] || a.status}`, icoon: 'aanvragen', extra: `${zoekAanv.voor} ${a.email || ''} ${a.postcode || ''}` })) : []),
    ...TABS.filter(([id]) => mag(id)).map(([id, naam]) => ({ id, naam, icoon: id, vaak: VAAK.includes(id), extra: TREFWOORD[id] })),
    ...(mag('instellingen') ? INST_DELEN.map(([deel, sub, extra]) => ({ id: 'instellingen', deel, naam: 'Instellingen', sub, extra, icoon: 'instellingen' })) : [])],
  open: {
    werkorder: w => details(w.id),
    // Een rit: het planbord van die dag, met de rit uitgeklapt en in beeld.
    rit: r => { datum = r.datum; bord.klap.set(r.id, true); naToon = () => { if (tab === 'planning') wijsAan(app.querySelector(`.ritkaart[data-rit="${r.id}"]`), app.querySelector(`[data-fk="klap-${r.id}"]`)); }; gaNaar('planning'); },
    dag: d => { datum = d; gaNaar('planning'); },
    monteur: m => { naToon = () => { const veld_ = tab === 'monteurs' ? [...app.querySelectorAll('input')].find(el => el.getAttribute('aria-label') === `Naam van ${m.naam}`) : null; wijsAan(veld_?.closest('tr'), veld_); }; gaNaar('monteurs'); },
    // Een tabblad van Instellingen gaat via het adres (#instellingen/<tabblad>); staat dat adres er al, dan is het tabblad alleen nog te kiezen.
    scherm: s => {
      if (s.aanvraag) return openAanvraag(s.aanvraag.nummer);
      if (s.id === 'account') { tab = 'account'; melding = null; return toon(); }
      if (!s.deel) return gaNaar(s.id);
      if (location.hash !== `#instellingen/${s.deel}`) location.hash = `#instellingen/${s.deel}`;
      else if (tab === 'instellingen') instKies?.(s.deel, true);
      else { instDeel = s.deel; gaNaar('instellingen'); }
    },
    uitgelogd: toonLogin,
  } });
// Ctrl+K of Cmd+K opent het zoekvenster overal; de toets / alleen als je niet in een invoerveld staat.
const inInvoer = el => !!el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
addEventListener('keydown', e => {
  if (!ik || e.defaultPrevented || e.isComposing) return;
  const sneltoets = e.key?.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
  const schuin = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !inInvoer(e.target);
  if (!sneltoets && !schuin) return;
  e.preventDefault();
  zoek.open();
});

// ================= Instellingen in tabbladen ====================================================
// Alles tot aan toon() onderaan hoort bij het scherm Instellingen: de bouwstenen voor velden en kaarten, de tabbladen
// (links een lijst, op een smal scherm pillen), het zoekveld, de balk met Opslaan en de vraag bij weggaan.
const INST_ICOON = {
  bedrijf: '<path d="M4 20V9.5L12 4l8 5.5V20M9.5 20v-6h5v6M2.5 20h19"/>',
  boeken: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M12 12.8v2.7l1.8 1.1"/>',
  ritten: ICOON.planning,
  klant: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M4.5 8l7.5 5.5L19.5 8"/>',
  whatsapp: ICOON.berichten + '<path d="M9.3 9.6c.2 2.6 2.2 4.6 4.9 4.9"/>',
  portaal: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  koppelingen: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16.5 6.5l2.5 2.5M14 9l2 2"/>',
  zoek: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  vink: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};
function instIcoon(naam) {
  const el = h('span', { class: 'icoon', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" focusable="false">${INST_ICOON[naam]}</svg>`; // vaste tekeningen uit de lijst hierboven
  return el;
}
// instDeel: het gekozen tabblad (ook in het adres: #instellingen/<tabblad>). instVuil: er is iets gewijzigd dat nog niet is opgeslagen.
// instNet: er is zojuist opgeslagen (de bevestiging komt na het opnieuw opbouwen). instKies en instBewaar horen bij het scherm dat nu open staat.
let instDeel = 'bedrijf', instVuil = false, instNet = null, instNr = 0, instKies = null, instBewaar = null;
const instBreed = matchMedia('(min-width: 1200px)');
const instUitAdres = () => { const m = /^#instellingen(?:\/([a-z]+))?$/.exec(location.hash); return m ? m[1] || instDeel : null; };

/** Eén veld: het label erboven, de uitleg eronder. Met vinkTekst is het een vinkje met de tekst ernaast. */
function instVeld(label, el, hulp, vinkTekst) {
  const id = el.id || (el.id = `inst-veld-${++instNr}`);
  if (hulp) el.setAttribute('aria-describedby', `${id}-hulp`);
  const uitleg = hulp ? h('p', { class: 'inst-hulp', id: `${id}-hulp` }, hulp) : null;
  return vinkTekst ? h('div', { class: 'inst-veld inst-vink' }, h('label', { class: 'vink' }, el, vinkTekst), uitleg) : h('div', { class: 'inst-veld' }, h('label', { for: id }, label), el, uitleg);
}
/** Een kaart met een kop, eventueel een zin uitleg, en daaronder de velden. */
function instKaart(kop, uitleg, ...inhoud) {
  return h('section', { class: 'kaart inst-kaart', tabindex: '-1' }, h('h3', {}, kop), uitleg ? h('p', { class: 'inst-uitleg' }, uitleg) : null, inhoud);
}
/** Een verwijzing naar een ander onderdeel van het menu (Monteurs, Werksoorten, ...). Loopt via de menuknop, dus ook langs de vraag bij weggaan. */
function instNaar(id) {
  const naam = TABS.find(t => t[0] === id)[1];
  return h('a', { href: '#', onclick: e => { e.preventDefault(); gaNaar(id); } }, naam);
}
/** Een verwijzing naar een ander tabblad binnen Instellingen. */
function instNaarDeel(id, tekst) {
  return h('a', { href: `#instellingen/${id}`, onclick: e => { e.preventDefault(); instKies?.(id, true); } }, tekst);
}

/** Bouwt het scherm: delen is de lijst tabbladen ({ id, naam, icoon, intro, kaarten }), inhoud() geeft wat er wordt opgeslagen, bewaar() slaat op. */
function instScherm(inhoud, bewaar, delen) {
  if (!delen.some(x => x.id === instDeel)) instDeel = delen[0].id;
  const begin = JSON.stringify(inhoud());
  instVuil = false;

  // Tabbladen: knoppen met role=tab; pijltjes, Home en End wisselen, alleen het gekozen tabblad zit in de tabvolgorde.
  const tabs = delen.map(x => h('button', { type: 'button', role: 'tab', id: `inst-tab-${x.id}`, 'aria-controls': `inst-paneel-${x.id}`, onclick: () => kies(x.id) }, instIcoon(x.icoon), h('span', {}, x.naam)));
  const panelen = delen.map(x => h('section', { class: 'inst-paneel', role: 'tabpanel', id: `inst-paneel-${x.id}`, 'aria-labelledby': `inst-tab-${x.id}` }, h('h2', {}, x.naam), h('p', { class: 'inst-intro' }, x.intro), x.kaarten));
  const lijst = h('div', { class: 'inst-tabs', role: 'tablist', 'aria-label': 'Onderdelen van de instellingen', 'aria-orientation': instBreed.matches ? 'vertical' : 'horizontal' }, tabs);
  instBreed.onchange = () => lijst.setAttribute('aria-orientation', instBreed.matches ? 'vertical' : 'horizontal');
  function kies(id, focus) {
    if (!delen.some(x => x.id === id)) return;
    instDeel = id;
    delen.forEach((x, n) => { const aan = x.id === id; tabs[n].setAttribute('aria-selected', String(aan)); tabs[n].tabIndex = aan ? 0 : -1; panelen[n].hidden = !aan; });
    const knop = tabs[delen.findIndex(x => x.id === id)];
    if (focus) knop.focus();
    // Op een smal scherm is de lijst een strook die opzij schuift: houd de gekozen pil in beeld.
    const a = knop.getBoundingClientRect(), b = lijst.getBoundingClientRect();
    if (lijst.scrollWidth > lijst.clientWidth && (a.left < b.left + 8 || a.right > b.right - 8)) lijst.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
    if (location.hash !== `#instellingen/${id}`) history.replaceState(null, '', `#instellingen/${id}`);
  }
  lijst.addEventListener('keydown', e => {
    const n = delen.findIndex(x => x.id === instDeel), stap = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const naar = stap ? (n + stap + delen.length) % delen.length : e.key === 'Home' ? 0 : e.key === 'End' ? delen.length - 1 : null;
    if (naar == null) return;
    e.preventDefault(); kies(delen[naar].id, true);
  });

  // De balk onderaan: verschijnt zodra er iets is gewijzigd, en kort na het opslaan als bevestiging.
  const stand = h('p', { class: 'inst-stand-kop', role: 'status' });
  const balkTekst = h('p', {});
  const terug = h('button', { type: 'button', onclick: () => { instVuil = false; toon(); } }, 'Ongedaan maken');
  const opslaan = h('button', { type: 'button', class: 'primair', onclick: async () => { const uit = await instBewaar(); if (!uit.fout) toon(); } }, 'Opslaan');
  const onder = h('div', { class: 'inst-balk', hidden: true }, balkTekst, h('div', { class: 'inst-balk-knoppen' }, terug, opslaan));
  let wegTimer = null;
  function toonStand(soort, tekst) {
    clearTimeout(wegTimer);
    onder.className = 'inst-balk' + (soort === 'vuil' ? '' : ` ${soort}`);
    onder.hidden = soort === 'schoon';
    onder.setAttribute('role', soort === 'fout' ? 'alert' : 'group');
    balkTekst.replaceChildren(...(soort === 'klaar' ? [instIcoon('vink')] : []), tekst || (soort === 'vuil' ? 'Je hebt wijzigingen die nog niet zijn opgeslagen.' : ''));
    terug.hidden = opslaan.hidden = soort === 'klaar';
    terug.disabled = opslaan.disabled = soort === 'bezig';
    stand.className = 'inst-stand-kop' + (instVuil ? ' vuil' : '');
    stand.textContent = soort === 'bezig' ? 'Bezig met opslaan...' : instVuil ? 'Wijzigingen nog niet opgeslagen' : 'Alles is opgeslagen';
  }
  const peil = () => { const vuil = JSON.stringify(inhoud()) !== begin; if (vuil !== instVuil) { instVuil = vuil; toonStand(vuil ? 'vuil' : 'schoon'); } };
  instBewaar = async () => {
    toonStand('bezig', 'Bezig met opslaan...');
    try {
      const waarschuwing = await bewaar();
      instVuil = false; instNet = { waarschuwing };
      return { waarschuwing };
    } catch (e) {
      if (e.status === 401) { toonLogin(); return { fout: e.message }; }
      toonStand('fout', `Opslaan is niet gelukt: ${e.message}. Er is niets gewijzigd; pas het aan en probeer het opnieuw.`);
      return { fout: e.message };
    }
  };

  // Zoeken: op het label en de uitleg van elk veld, op de kop van elke kaart en op de naam van elk tabblad.
  const index = delen.flatMap((x, n) => [{ deel: x, el: panelen[n], label: x.naam, tekst: `${x.naam} ${panelen[n].querySelector('.inst-intro').textContent}`, soort: 2 },
    ...[...panelen[n].querySelectorAll('.inst-veld, .inst-kaart')].map(el => {
      const kaart = el.classList.contains('inst-kaart');
      return { deel: x, el, soort: kaart ? 1 : 0, label: el.querySelector(kaart ? 'h3' : 'label').textContent, tekst: kaart ? [...el.querySelectorAll(':scope > h3, :scope > p, th')].map(k => k.textContent).join(' ') : el.textContent };
    })]).map(r => ({ ...r, tekst: r.tekst.toLowerCase() }));
  const zoek = h('input', { type: 'search', placeholder: 'Zoek een instelling', 'aria-label': 'Zoek een instelling', 'aria-controls': 'inst-zoeklijst', autocomplete: 'off' });
  const zoekLijst = h('ul', { class: 'inst-zoeklijst', id: 'inst-zoeklijst', hidden: true }), zoekStand = h('p', { class: 'alleen-lezer', role: 'status' });
  const sluitZoek = () => { zoek.value = ''; zoekLijst.hidden = true; zoekStand.textContent = ''; };
  const naar = r => {
    sluitZoek(); kies(r.deel.id);
    if (r.soort === 2) return tabs[delen.indexOf(r.deel)].focus();
    r.el.scrollIntoView({ block: 'center' });
    (r.el.querySelector('input:not(:disabled), select, textarea') || r.el).focus({ preventScroll: true });
    r.el.classList.add('inst-gevonden'); setTimeout(() => r.el.classList.remove('inst-gevonden'), 2600);
  };
  let gevonden = [];
  zoek.addEventListener('input', () => {
    const woorden = zoek.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (!woorden.length) return sluitZoek();
    const past = index.filter(r => woorden.every(w => r.tekst.includes(w)));
    // Eerst wat het woord in het label heeft, daarna velden voor kaarten voor tabbladen.
    const rang = r => (woorden.every(w => r.label.toLowerCase().includes(w)) ? 0 : 3) + r.soort;
    gevonden = past.sort((a, b) => rang(a) - rang(b)).slice(0, 8);
    zoekLijst.replaceChildren(...(gevonden.length ? gevonden.map(r => h('li', {}, h('button', { type: 'button', onclick: () => naar(r) }, h('strong', {}, r.label), h('span', {}, r.soort === 2 ? 'tabblad' : r.deel.naam)))) : [h('li', { class: 'leeg' }, 'Niets gevonden. Probeer een ander woord, bijvoorbeeld "pauze" of "logo".')]));
    zoekLijst.hidden = false;
    zoekStand.textContent = gevonden.length ? `${gevonden.length} gevonden${past.length > 8 ? ' (de eerste 8)' : ''}` : 'Niets gevonden';
  });
  const zoekVak = h('div', { class: 'inst-zoek' }, instIcoon('zoek'), zoek, zoekLijst, zoekStand);
  zoekVak.addEventListener('keydown', e => {
    const knoppen = [...zoekLijst.querySelectorAll('button')], n = knoppen.indexOf(document.activeElement);
    if (e.key === 'Escape') { sluitZoek(); zoek.focus(); }
    else if (e.key === 'Enter' && e.target === zoek && gevonden.length) { e.preventDefault(); naar(gevonden[0]); }
    else if (e.key === 'ArrowDown' && knoppen.length) { e.preventDefault(); knoppen[Math.min(n + 1, knoppen.length - 1)].focus(); }
    else if (e.key === 'ArrowUp' && knoppen.length) { e.preventDefault(); (n <= 0 ? zoek : knoppen[n - 1]).focus(); }
  });
  zoekVak.addEventListener('focusout', e => { if (!zoekVak.contains(e.relatedTarget)) zoekLijst.hidden = true; });
  zoek.addEventListener('focus', () => { if (zoek.value.trim()) zoekLijst.hidden = false; });

  const velden = h('div', { class: 'inst-inhoud' }, panelen, onder);
  velden.addEventListener('input', peil); velden.addEventListener('change', peil);
  instKies = kies; kies(instDeel);
  if (instNet) {
    toonStand('klaar', instNet.waarschuwing ? `Opgeslagen. Let op: ${instNet.waarschuwing}` : 'Opgeslagen. De nieuwe instellingen gelden vanaf nu.');
    if (instNet.waarschuwing) onder.classList.add('let-op'); else wegTimer = setTimeout(() => { if (!instVuil) toonStand('schoon'); }, 6000);
    stand.textContent = 'Zojuist opgeslagen';
    instNet = null;
    // De knop Opslaan is met het oude scherm verdwenen: zet de focus op het gekozen tabblad, zodat het toetsenbord zijn plek houdt.
    requestAnimationFrame(() => tabs[delen.findIndex(x => x.id === instDeel)].focus({ preventScroll: true }));
  } else toonStand('schoon');
  return h('div', { class: 'inst' }, h('div', { class: 'inst-kop' }, h('div', {}, h('h1', {}, 'Instellingen'), stand), zoekVak), h('div', { class: 'inst-raster' }, lijst, velden));
}

/** Weggaan met wijzigingen die nog niet zijn opgeslagen: eerst vragen wat ermee moet. knop is de menuknop waarop is geklikt. */
function instVraag(knop) {
  const fout = h('p', { class: 'melding fout', role: 'alert', hidden: true });
  const verder = () => { dlg.close(); instVuil = false; knop.click(); };
  const bewaarKnop = h('button', { type: 'button', class: 'primair', onclick: async () => {
    bewaarKnop.disabled = true;
    const uit = await instBewaar();
    if (uit.fout) { fout.textContent = `Opslaan is niet gelukt: ${uit.fout}`; fout.hidden = false; bewaarKnop.disabled = false; return; }
    instNet = null; verder();
    // De menuknop wist de melding en bouwt daarna het nieuwe scherm op; deze melding komt daar bovenaan te staan.
    if (uit.waarschuwing) zeg(`Instellingen opgeslagen. Let op: ${uit.waarschuwing}`, 'let-op'); else zeg('Instellingen opgeslagen.');
  } }, 'Opslaan en verder');
  const dlg = h('dialog', { class: 'inst-vraag', 'aria-labelledby': 'inst-vraag-kop' }, h('h2', { id: 'inst-vraag-kop' }, 'Nog niet opgeslagen'),
    h('p', {}, 'Je hebt in Instellingen iets gewijzigd dat nog niet is opgeslagen. Wat wil je daarmee doen?'), fout,
    h('div', { class: 'rij' }, bewaarKnop, h('button', { type: 'button', onclick: verder }, 'Niet opslaan'), h('button', { type: 'button', onclick: () => dlg.close() }, 'Terug naar Instellingen')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
// Een klik in het menu terwijl Instellingen open staat: bij niet-opgeslagen wijzigingen eerst vragen, anders het adres opruimen.
balk.addEventListener('click', e => {
  const knop = e.target.closest('button');
  if (!knop || knop.dataset.fk === 'zoek' || tab !== 'instellingen') return; // "Zoek overal" verlaat het scherm niet
  if (instVuil) { e.stopPropagation(); e.preventDefault(); return instVraag(knop); }
  setTimeout(() => { if (tab !== 'instellingen' && instUitAdres()) history.replaceState(null, '', location.pathname + location.search); });
}, true);
addEventListener('beforeunload', e => { if (instVuil && tab === 'instellingen') { e.preventDefault(); e.returnValue = ''; } });
// Een adres als /beheer#instellingen/whatsapp opent dat tabblad, ook als je al in de planner zit.
addEventListener('hashchange', () => {
  const deel = instUitAdres();
  if (!deel) return;
  if (tab === 'instellingen') return instKies?.(deel);
  instDeel = deel; tab = 'instellingen'; melding = null; toon();
});
if (instUitAdres()) { instDeel = instUitAdres(); tab = 'instellingen'; } else vanAdres();

toon();
