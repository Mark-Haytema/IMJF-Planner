// Monteur-app (v0.15): de route van vandaag, afmelden en locatie delen, met een tabbalk onderaan
// (Vandaag, Kaart, Berichten, Meer). Dit bestand is het begin: het bouwt de schil, laadt de route en tekent Vandaag.
// De andere onderdelen staan in kaart.js, berichten.js, meer.js en vensters.js; gedeelde bouwstenen in kern.js.
import { merk, merkKop, statusLabel } from '/gedeeld.js';
import { zetAchtergrond, wisAchtergrond } from '/achtergrond.js';
import { h, api, staat, acties, icoon, aantalStops, klokTekst, rustig, OPEN, adresVan, nuMin, lees, schrijf, wis, cap, inApp,
  wachtrij, bewaarWachtrij, isAfmelding, wachtEven, zetInWachtrij, alertje, topmelding, sluitTopmelding, navAdres, BERICHT_PAD, isAf, aanDeBeurt } from './kern.js';
import { akkoordVenster, vraag, kiesFoto } from './vensters.js';
import { bouwKaart, toonKaart, laadLeaflet, maakStrook, pasStrook, zetPlek } from './kaart.js';
import { bouwBerichten, openBerichten, haalBerichten, tekenBerichten, wisBerichten } from './berichten.js';
import { bouwMeer, openMeer, dagoverzicht, wisMeer } from './meer.js';

const app = document.getElementById('app');
// Buiten in de zon telt contrast: op de merkkleur staat hier de tekstkleur die het best leest. Op het oranje van de
// huisstijl is dat bijna zwart (ruim 8 op 1; wit haalt 2,4 op 1). Dit geldt alleen voor de monteur-pagina (body.monteur).
const helderheid = kleur => { const [r, g, b] = [1, 3, 5].map(i => parseInt(kleur.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const huisstijl = merk().then(m => {
  if (/^#[0-9a-f]{6}$/i.test(m?.kleur || '')) { const l = helderheid(m.kleur); document.body.style.setProperty('--op-merk', (l + 0.05) / (helderheid('#141414') + 0.05) >= 1.05 / (l + 0.05) ? '#141414' : '#FFFFFF'); }
  return m;
});

// Het inlogscherm is schermvullend zwart en heeft geen tabbalk; de app staat op de lichte achtergrond.
// De kleur van de statusbalk van de telefoon loopt mee.
const balkKleur = document.querySelector('meta[name=theme-color]');
function zetScherm(login) {
  document.body.classList.toggle('m-login', login);
  if (login) zetAchtergrond('standaard', { inlog: true }); else wisAchtergrond();   // de foto met de lus achter het inlogscherm
  balk.hidden = login;
  if (login) balkKleur.content = '#141414'; else balkKleur.content = getComputedStyle(document.documentElement).getPropertyValue('--merk').trim() || '#F18C25';
}

// ---- De schil: vier tabbladen en de tabbalk onderaan --------------------------------------------------
// Het gekozen tabblad staat in het adres (#kaart, #berichten, #meer, #meer/dag), zodat terug, vooruit en herladen werken.
const TABS = [['vandaag', 'Vandaag', 'agenda'], ['kaart', 'Kaart', 'pin'], ['berichten', 'Berichten', 'praat'], ['meer', 'Meer', 'puntjes']];
const teller = h('span', { class: 'm-teller', hidden: true });
const knoppen = {}, panelen = {};
function pijlen(e) {
  const stap = { ArrowRight: 1, ArrowLeft: -1, Home: 'begin', End: 'eind' }[e.key];
  if (!stap) return;
  e.preventDefault();
  const namen = TABS.map(t => t[0]), nu = namen.indexOf(e.currentTarget.dataset.tab);
  knoppen[namen[stap === 'begin' ? 0 : stap === 'eind' ? namen.length - 1 : (nu + stap + namen.length) % namen.length]].focus();
}
for (const [naam, tekst, beeld] of TABS) {
  knoppen[naam] = h('button', { type: 'button', role: 'tab', id: `tab-${naam}`, 'data-tab': naam, 'aria-controls': `paneel-${naam}`, 'aria-selected': 'false', tabindex: '-1', onclick: () => naarTab(naam), onkeydown: pijlen },
    h('span', { class: 'm-tabbeeld' }, icoon(beeld), naam === 'berichten' ? teller : null), h('span', { class: 'm-tabnaam' }, tekst), h('i', { class: 'm-tabstip', 'aria-hidden': 'true' }));
  panelen[naam] = h('section', { class: `m-paneel m-paneel-${naam}`, id: `paneel-${naam}`, role: 'tabpanel', 'aria-labelledby': `tab-${naam}`, hidden: true });
}
const balk = h('nav', { class: 'm-tabs', 'aria-label': 'Onderdelen van de app', hidden: true }, h('div', { role: 'tablist', 'aria-label': 'Onderdelen van de app' }, Object.values(knoppen)));
app.before(balk);
bouwKaart(panelen.kaart);
bouwBerichten(panelen.berichten);
bouwMeer(panelen.meer);

function zetTeller(n) {
  staat.ongelezen = n;
  teller.hidden = !n;
  teller.replaceChildren(n > 9 ? '9+' : String(n), h('span', { class: 'alleen-lezer' }, n === 1 ? ' ongelezen bericht' : ' ongelezen berichten'));
}

// De schuifpositie per tabblad: onthouden bij het wisselen, terugzetten bij het terugkomen (ook na herladen).
let schuif = {};
try { schuif = JSON.parse(sessionStorage.getItem('imjf-schuif')) || {}; } catch { /* geen opslag: dan begint elk tabblad bovenaan */ }
try { history.scrollRestoration = 'manual'; } catch { /* niet ondersteund */ }
const tabSleutel = () => staat.tab + (staat.sub ? `/${staat.sub}` : '');
function bewaarSchuif() {
  if (!staat.ingelogd) return;
  schuif[tabSleutel()] = Math.round(window.scrollY);
  try { sessionStorage.setItem('imjf-schuif', JSON.stringify(schuif)); } catch { /* opslag niet beschikbaar */ }
}
// Na het vullen van een tabblad dat zijn inhoud ophaalt (Vandaag, Meer): de bewaarde positie één keer terugzetten.
// Lukt dat niet meteen (de inhoud is nog niet lang genoeg), dan nog eens zodra de inhoud er is, hooguit een paar tellen lang.
let terugTeZetten = null, terugTot = 0;
function zetSchuifTerug() {
  if (terugTeZetten !== tabSleutel() || Date.now() > terugTot) { terugTeZetten = null; return; }
  const y = schuif[terugTeZetten] || 0;
  window.scrollTo(0, y);
  if (Math.abs(window.scrollY - y) < 4) terugTeZetten = null;
}

function leesAdres() {
  const [naam, sub = ''] = location.hash.slice(1).split('/');
  return TABS.some(t => t[0] === naam) ? { naam, sub: naam === 'meer' && sub === 'dag' ? sub : '' } : { naam: 'vandaag', sub: '' };
}
function naarTab(naam, sub = '') {
  const doel = `#${naam}${sub ? `/${sub}` : ''}`, nu = leesAdres();
  if (nu.naam === naam && nu.sub === sub) {
    // Nog eens tikken op het tabblad waar je al bent brengt je naar boven (bij Berichten naar het laatste bericht).
    if (naam === 'berichten') openBerichten(); else window.scrollTo({ top: 0, behavior: rustig() ? 'auto' : 'smooth' });
    return;
  }
  location.hash = doel;
}
let naWissel = null;
function toonTab() {
  const { naam, sub } = leesAdres();
  staat.tab = naam; staat.sub = sub;
  document.body.dataset.tab = naam;
  for (const [t] of TABS) {
    panelen[t].hidden = t !== naam;
    knoppen[t].setAttribute('aria-selected', String(t === naam));
    knoppen[t].tabIndex = t === naam ? 0 : -1;
  }
  if (!staat.ingelogd) return;
  terugTeZetten = tabSleutel(); terugTot = Date.now() + 4000;
  if (naam === 'kaart') toonKaart();
  if (naam === 'berichten') openBerichten();
  if (naam === 'meer') openMeer(sub);
  if (naam === 'vandaag') requestAnimationFrame(pasStrook);
  if (naam !== 'berichten') zetSchuifTerug();
  const daarna = naWissel; naWissel = null;
  daarna?.();
}
window.addEventListener('hashchange', () => { bewaarSchuif(); toonTab(); });
window.addEventListener('pagehide', bewaarSchuif);

function toonSchil() {
  zetScherm(false);
  if (panelen.vandaag.parentNode !== app) app.replaceChildren(...Object.values(panelen));
}

// ---- Wachtrij voor afmeldingen zonder bereik ---------------------------------------------------------
let bezigMetLeeg = false;
/** Verstuurt wat op het toestel staat te wachten, in volgorde. Geeft terug of er een bericht aan kantoor bij zat. */
async function leegWachtrij() {
  if (bezigMetLeeg) return false;
  bezigMetLeeg = true;
  let bericht = false;
  try {
    let lijst = wachtrij();
    while (lijst.length) {
      try { await api(lijst[0].pad, { body: lijst[0].body }); if (lijst[0].pad === BERICHT_PAD) bericht = true; }
      catch (e) { if (wachtEven(e)) break; /* geen bereik of de planner ligt er even uit: later opnieuw */ }
      // Verstuurd, of door de server afgewezen (bv. al afgemeld): in beide gevallen uit de wachtrij.
      lijst = wachtrij().slice(1);
      bewaarWachtrij(lijst);
    }
  } finally { bezigMetLeeg = false; }
  return bericht;
}

// ---- De route laden ----------------------------------------------------------------------------------
let laadNr = 0, eersteBeeld = true;
async function laad() {
  const nr = ++laadNr;
  const berichtVerstuurd = wachtrij().length ? await leegWachtrij() : false;
  let d, offline = null;
  staat.verbonden = false;
  try {
    d = await api('/monteur/vandaag');
    // Bewaar de route op het toestel, zodat hij zonder bereik zichtbaar blijft.
    schrijf('imjf-vandaag', { d, tijd: Date.now() });
  } catch (e) {
    if (e.status === 401) return toonLogin();
    const bewaard = lees('imjf-vandaag');
    const zelfdeDag = bewaard && new Date(bewaard.tijd).toDateString() === new Date().toDateString();
    // Bij een storing van de planner (5xx) werkt de monteur door op de bewaarde route, net als zonder bereik.
    if (!wachtEven(e) || !zelfdeDag) {
      if (nr !== laadNr) return;
      staat.ingelogd = true;
      toonSchil();
      panelen.vandaag.replaceChildren(h('div', { class: 'melding fout' }, e.status && e.status < 500 ? e.message : 'Geen verbinding met de planner. Probeer het zo opnieuw.'), h('button', { class: 'groot', onclick: () => laad() }, 'Opnieuw proberen'));
      if (eersteBeeld) { eersteBeeld = false; toonTab(); }
      return;
    }
    d = bewaard.d;
    offline = klokTekst(bewaard.tijd);
  }
  if (nr !== laadNr) return;
  staat.ingelogd = true; staat.vandaag = d; staat.offline = offline; staat.verbonden = !offline;
  // Wat nog in de wachtrij staat is op het scherm al verwerkt.
  for (const w of wachtrij()) {
    const m = (w.pad || '').match(/\/stop\/(\d+)\/(\w+)$/);
    const s = m && d.stops.find(x => x.id === Number(m[1]));
    if (s) { s.status = NA_ACTIE[m[2]] || s.status; if (m[2] === 'niet_gelukt') s.afmeld_reden = w.body.reden; if (w.body.notitie) s.monteur_notitie = w.body.notitie; }
  }
  if (!offline) vergelijkRoute(d);
  d.rit?.status === 'onderweg' ? startLocatie() : stopLocatie();
  toonSchil();
  tekenVandaag();
  if (!offline && Number.isInteger(d.ongelezen_berichten) && d.ongelezen_berichten !== staat.ongelezen) {
    // De teller loopt mee met het verversen; het gesprek zelf (en de melding bovenin) haalt berichten.js op.
    const meer = d.ongelezen_berichten > staat.ongelezen;
    zetTeller(d.ongelezen_berichten);
    if (meer) haalBerichten();
  }
  if (berichtVerstuurd) haalBerichten();
  tekenBerichten();
  if (staat.tab === 'kaart') toonKaart();
  if (eersteBeeld) {
    eersteBeeld = false;
    toonTab();
    // Het gesprek met kantoor alvast ophalen (en op het toestel bewaren), ook als er niets ongelezen is.
    haalBerichten();
    // De kaart alvast op de achtergrond laden; komt hij binnen, dan krijgt de stop die aan de beurt is zijn strook kaart.
    if (navigator.onLine !== false) setTimeout(() => laadLeaflet().then(vulStrook).catch(() => {}), 600);
  }
}
const NA_ACTIE = { onderweg: 'onderweg', aangekomen: 'aangekomen', klaar: 'afgerond', niet_gelukt: 'niet_gelukt' };

// ---- De route is aangepast ---------------------------------------------------------------------------
// Bij elke keer verversen worden de stops (welke, en in welke volgorde) vergeleken met de laatste vastgezette stand.
// Wat kantoor veranderde blijft als melding boven aan Vandaag staan tot de monteur hem wegtikt. De eigen afmeldingen
// veranderen de lijst niet en tellen dus niet mee.
function vergelijkRoute(d) {
  const vast = ['vastgezet', 'onderweg'].includes(d.rit?.status);
  // Zolang kantoor de rit open heeft staan (heropend om te schuiven) blijft de laatste vaste stand de maat.
  if (!vast) return;
  const nu = { dag: d.datum_tekst, stops: d.stops.map(s => ({ id: s.id, naam: s.klant_naam, open: !isAf(s) })) };
  const oud = lees('imjf-route');
  schrijf('imjf-route', nu);
  if (!oud?.stops || oud.dag !== nu.dag) return;
  const oudIds = oud.stops.map(s => s.id), nuIds = nu.stops.map(s => s.id);
  const regels = [];
  for (const s of d.stops) if (!oudIds.includes(s.id)) regels.push(`Nieuw: ${s.klant_naam} als stop ${s.volgorde ?? nuIds.indexOf(s.id) + 1}`);
  // Een stop die al was afgemeld en daarna van de rit verdwijnt (bv. opnieuw ingepland na "niet gelukt") is geen nieuws.
  for (const s of oud.stops) if (!nuIds.includes(s.id) && s.open) regels.push(`Vervallen: ${s.naam}`);
  if (oudIds.filter(id => nuIds.includes(id)).join() !== nuIds.filter(id => oudIds.includes(id)).join()) regels.push('Volgorde gewijzigd');
  if (!regels.length) return;
  const eerder = lees('imjf-routewijziging');
  const alle = [...(eerder?.dag === nu.dag ? eerder.regels || [] : []).filter(r => !regels.includes(r)), ...regels].slice(-8);
  schrijf('imjf-routewijziging', { dag: nu.dag, regels: alle });
  // Wie niet boven aan Vandaag staat krijgt ook een melding bovenin; tikken brengt je naar de uitleg op Vandaag.
  if (staat.tab !== 'vandaag' || window.scrollY > 160) topmelding({ kop: 'Kantoor heeft je route aangepast', tekst: regels.join(' · '), beeld: 'route', actie: () => { if (staat.tab !== 'vandaag') naWissel = () => window.scrollTo(0, 0); naarTab('vandaag'); } });
}
function routeMelding(d) {
  const w = lees('imjf-routewijziging');
  if (!w?.regels?.length || w.dag !== d.datum_tekst) return null;
  return h('section', { class: 'm-gewijzigd', 'aria-labelledby': 'kop-gewijzigd' }, icoon('route'),
    h('div', {}, h('strong', { id: 'kop-gewijzigd' }, 'Kantoor heeft je route aangepast'), h('ul', {}, w.regels.map(r => h('li', {}, r)))),
    h('button', { type: 'button', onclick: () => { wis('imjf-routewijziging'); tekenVandaag(); } }, 'Gezien'));
}

// ---- Eerder bij deze klant ---------------------------------------------------------------------------
// Pas ophalen als een stop open gaat; het antwoord wordt per stop onthouden (ook op het toestel, voor zonder bereik).
// Zonder bereik en zonder bewaard antwoord blijft het blok gewoon weg.
const historie = new Map(), historieLaadt = new Map();
{ const bewaard = lees('imjf-historie'); if (bewaard?.dag === new Date().toDateString()) for (const [id, eerder] of bewaard.stops || []) historie.set(id, eerder); }
function tekenHistorie(vak, eerder) {
  if (!eerder?.length) return vak.replaceChildren();
  vak.replaceChildren(h('div', { class: 'm-eerder' }, h('h3', {}, 'Eerder bij deze klant'),
    h('ol', {}, eerder.map(e => h('li', { class: e.status === 'niet_gelukt' ? 'mislukt' : '' },
      h('span', { class: 'm-eerderstip', 'aria-hidden': 'true' }, icoon(e.status === 'niet_gelukt' ? 'kruis' : 'vink')),
      h('div', {},
        h('p', { class: 'm-eerderkop' }, h('strong', { class: 'hoofd' }, e.datum_tekst), ` · ${e.werksoort || e.omschrijving || 'Bezoek'}`),
        e.status === 'niet_gelukt' ? h('p', { class: 'm-eerderreden' }, `Niet gelukt${e.reden ? `: ${e.reden}` : ''}`) : null,
        e.notitie ? h('p', { class: 'zacht' }, e.monteur ? `${e.monteur.split(' ')[0]}: ` : null, e.notitie) : null))))));
}
function historieVak(s, nu) {
  const vak = h('div', { class: 'm-eerdervak' });
  const vul = () => {
    if (historie.has(s.id)) return tekenHistorie(vak, historie.get(s.id));
    if (!staat.verbonden) return;
    if (!historieLaadt.has(s.id)) historieLaadt.set(s.id, api(`/monteur/stop/${s.id}/historie`).then(r => {
      historie.set(s.id, r.eerder || []);
      schrijf('imjf-historie', { dag: new Date().toDateString(), stops: [...historie] });
    }).catch(() => { /* zonder bereik: stil weglaten, een volgende keer opnieuw */ }).finally(() => historieLaadt.delete(s.id)));
    historieLaadt.get(s.id).then(() => { if (historie.has(s.id)) tekenHistorie(vak, historie.get(s.id)); });
  };
  if (nu) vul();
  return { vak, vul };
}

// ---- Vandaag tekenen ---------------------------------------------------------------------------------
// Welke compacte stops de monteur heeft opengeklapt; dat blijft zo als de lijst ververst.
const openStops = new Set();

function ring(gedaan, totaal) {
  const r = 42, omtrek = 2 * Math.PI * r, deel = totaal ? Math.min(1, gedaan / totaal) : 0;
  const el = h('div', { class: 'm-ring', role: 'img', 'aria-label': `${gedaan} van ${aantalStops(totaal)} gedaan` });
  el.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle class="m-ringbaan" cx="50" cy="50" r="${r}"/>${deel ? `<circle class="m-ringboog" cx="50" cy="50" r="${r}" stroke-dasharray="${(omtrek * deel).toFixed(1)} ${omtrek.toFixed(1)}" transform="rotate(-90 50 50)"/>` : ''}</svg>`;
  el.append(h('span', { class: 'm-ringtekst', 'aria-hidden': 'true' }, h('b', {}, `${gedaan}/${totaal}`), h('small', {}, totaal === 1 ? 'stop' : 'stops')));
  return el;
}
const feit = (beeld, tekst) => h('span', {}, icoon(beeld), tekst);
const etiketten = s => [
  s.soort && s.soort !== 'stop' ? h('span', { class: `label ${s.soort}` }, s.soort === 'ophalen' ? 'Ophalen' : 'Afleveren') : null,
  s.prioriteit > 0 ? h('span', { class: 'label let-op' }, 'voorrang') : null,
  s.spoed ? h('span', { class: 'label let-op' }, 'spoed') : null].filter(Boolean);
// De klus in één regel: de werksoort, of een korte omschrijving als er geen werksoort is.
function klus(s) {
  const kortOm = !s.werksoort && s.omschrijving && s.omschrijving.length <= 32;
  return { naam: s.werksoort || (kortOm ? s.omschrijving : 'Klus'), uitleg: s.omschrijving && !kortOm ? s.omschrijving : null };
}
const opmerking = s => s.klant_opmerking ? h('div', { class: 'm-opmerking' }, icoon('ballon'), h('div', {}, h('strong', {}, 'Opmerking van de klant'), h('p', {}, s.klant_opmerking))) : null;
const pillen = s => h('div', { class: 'm-pillen' },
  h('a', { class: 'knop pil', href: navAdres(s), target: '_blank', rel: 'noopener' }, icoon('navigeer'), 'Navigeer'),
  s.telefoon ? h('a', { class: 'knop pil', href: `tel:${s.telefoon}` }, icoon('bel'), 'Bel klant') : null,
  s.whatsapp_url ? h('a', { class: 'knop pil wa', href: s.whatsapp_url, target: '_blank', rel: 'noopener' }, icoon('whatsapp'), 'WhatsApp') : null);
const NIET_GELUKT = ['Klant niet aanwezig', 'Door vertraging niet meer uitvoerbaar', 'Onderdelen niet voorradig', 'Vervolgafspraak nodig', 'Fiets niet aanwezig', 'Adres niet bereikbaar'];
const knopKlaar = (s, d) => h('button', { type: 'button', class: 'primair', onclick: () => (s.soort === 'ophalen' ? vraag({ titel: `Opgehaald bij ${s.klant_naam}`, hulp: 'Notitie voor kantoor (mag leeg blijven)', knop: 'Afronden', klaar: notitie => doe(`/monteur/stop/${s.id}/klaar`, { notitie }) }) : akkoordVenster(s, d.akkoord_verplicht)) }, 'Klaar');
const knopNietGelukt = s => h('button', { type: 'button', class: 'gevaar', onclick: () => vraag({ titel: `Niet gelukt bij ${s.klant_naam}`, hulp: 'Wat was de reden?', verplicht: true, knop: 'Melden', keuzes: NIET_GELUKT, klaar: reden => doe(`/monteur/stop/${s.id}/niet_gelukt`, { reden }) }) }, 'Niet gelukt');
const knopFoto = s => h('button', { type: 'button', onclick: () => kiesFoto(s.id) }, icoon('foto'), s.fotos ? `Foto erbij (${s.fotos})` : 'Foto maken');
const knopAangekomen = (s, hoofd) => h('button', { type: 'button', class: hoofd ? 'primair' : '', onclick: () => doe(`/monteur/stop/${s.id}/aangekomen`) }, 'Aangekomen');
const knopErheen = (s, hoofd) => h('button', { type: 'button', class: hoofd ? 'primair' : 'm-breed', onclick: () => doe(`/monteur/stop/${s.id}/onderweg`) }, 'Ik ga erheen');

/** De stop die aan de beurt is (of waar de monteur mee bezig is): de grote kaart bovenaan. */
function grootKaart(s, d, bezig) {
  const gestart = ['onderweg', 'aangekomen'].includes(s.status);
  const k = klus(s), kop = gestart ? 'Nu bezig' : 'Volgende stop';
  const labels = etiketten(s);
  const strookvak = h('div', { class: 'm-strookvak' }, maakStrook(s));
  const knoppenEl = h('div', { class: 'm-knoppen' });
  if (bezig) {
    // De hoofdknop is de volgende stap; daaronder wat er verder kan.
    if (s.status === 'ingepland') knoppenEl.append(knopErheen(s, true), knopAangekomen(s, false));
    else if (s.status === 'onderweg') knoppenEl.append(knopAangekomen(s, true), knopFoto(s));
    else knoppenEl.append(knopKlaar(s, d), knopFoto(s));
    knoppenEl.append(knopNietGelukt(s));
  }
  return h('section', { class: `kaart m-groot ${gestart ? 'm-bezig' : ''}`, id: `stop-${s.id}`, tabindex: '-1', 'aria-labelledby': `naam-${s.id}` },
    h('div', { class: 'm-grootkop' }, h('p', { class: 'm-oog' }, `${kop} · ${s.volgorde ?? '-'} van ${d.stops.length}`), s.status !== 'ingepland' ? statusLabel(s.status) : null),
    h('h2', { class: 'm-klant', id: `naam-${s.id}` }, s.klant_naam),
    h('p', { class: 'm-adres' }, adresVan(s)),
    labels.length ? h('div', { class: 'm-etiketten' }, labels) : null,
    h('div', { class: 'm-feiten' }, feit('klok', `Verwacht ${s.verwacht || '-'}`), feit('fiets', `${k.naam} · ${s.duur_min} min`)),
    s.tijdvak ? h('p', { class: 'zacht m-koos' }, `Klant koos ${s.tijdvak}`) : null,
    k.uitleg ? h('p', { class: 'm-klusuitleg' }, k.uitleg) : null,
    opmerking(s),
    s.monteur_notitie ? h('p', { class: 'zacht klein' }, `Notitie: ${s.monteur_notitie}`) : null,
    strookvak,
    pillen(s),
    bezig ? knoppenEl : null,
    historieVak(s, true).vak);
}

/** Een stop in de lijst: één regel die je open tikt; daar staan dezelfde gegevens en knoppen als voorheen. */
function rijKaart(s, d, bezig) {
  const klaar = isAf(s), mislukt = s.status === 'niet_gelukt', k = klus(s);
  const open = openStops.has(s.id);
  const eerder = historieVak(s, open);
  const meer = h('div', { class: 'm-meer', id: `meer-${s.id}`, hidden: !open },
    h('div', { class: 'm-feiten' }, feit('klok', `Verwacht ${s.verwacht || '-'}`), feit('fiets', `${k.naam} · ${s.duur_min} min`)),
    s.tijdvak ? h('p', { class: 'zacht m-koos' }, `Klant koos ${s.tijdvak}`) : null,
    k.uitleg ? h('p', { class: 'm-klusuitleg' }, k.uitleg) : null,
    s.afmeld_reden ? h('p', { class: 'm-reden' }, `Reden: ${s.afmeld_reden}`) : null,
    opmerking(s),
    s.monteur_notitie ? h('p', { class: 'zacht klein' }, `Notitie: ${s.monteur_notitie}`) : null,
    klaar && s.fotos ? h('p', { class: 'zacht klein' }, `${s.fotos} ${s.fotos === 1 ? 'foto' : "foto's"}`) : null);
  if (!klaar) {
    meer.append(pillen(s));
    if (bezig) {
      const knoppenEl = h('div', { class: 'm-knoppen' });
      // Een stop die al gestart is (maar niet de grote kaart heeft) houdt alle knoppen; bij de rest volstaat "Ik ga erheen".
      if (s.status === 'ingepland') knoppenEl.append(knopErheen(s, false));
      else if (s.status === 'onderweg') knoppenEl.append(knopAangekomen(s, true), knopFoto(s), knopNietGelukt(s));
      else knoppenEl.append(knopKlaar(s, d), knopFoto(s), knopNietGelukt(s));
      meer.append(knoppenEl);
    }
  }
  meer.append(eerder.vak);
  const rij = h('button', { type: 'button', class: 'm-rij', 'aria-expanded': String(open), 'aria-controls': meer.id, onclick: () => {
    const nuOpen = meer.hidden;
    meer.hidden = !nuOpen; rij.setAttribute('aria-expanded', String(nuOpen));
    if (nuOpen) { openStops.add(s.id); eerder.vul(); } else openStops.delete(s.id);
  } },
    klaar ? h('span', { class: 'm-nr', 'aria-hidden': 'true' }, icoon(mislukt ? 'kruis' : 'vink')) : h('span', { class: 'm-nr', 'aria-hidden': 'true' }, s.volgorde ?? '-'),
    h('span', { class: 'm-rijtekst' },
      h('span', { class: 'alleen-lezer' }, `Stop ${s.volgorde ?? ''}: `),
      h('strong', { class: 'm-naam' }, s.klant_naam),
      h('span', { class: 'm-adres' }, adresVan(s)),
      h('span', { class: 'm-staat' }, s.status !== 'ingepland' && s.status !== 'afgerond' ? statusLabel(s.status) : null, etiketten(s), s.klant_opmerking ? h('span', { class: 'label' }, 'opmerking klant') : null)),
    h('span', { class: 'm-tijd' }, s.verwacht || '', icoon('pijl')));
  return h('li', { id: `stop-${s.id}`, tabindex: '-1', class: `kaart m-stop ${klaar ? 'klaar' : ''} ${mislukt ? 'mislukt' : ''}` }, rij, meer);
}

function tekenVandaag() {
  const d = staat.vandaag;
  if (!d) return;
  const offline = staat.offline, wacht = wachtrij();
  const wachtAf = wacht.filter(isAfmelding).length, wachtBer = wacht.length - wachtAf;
  const bezig = d.rit?.status === 'onderweg';
  const open = d.stops.filter(s => OPEN.includes(s.status));
  const teDoen = d.stops.filter(s => !isAf(s)), gedaan = d.stops.length - teDoen.length;
  const geladen = offline || klokTekst();
  const meldingen = [
    offline ? h('div', { class: 'melding let-op' }, `Geen verbinding. Je ziet de route van ${offline}. Afmelden kan gewoon; het wordt verstuurd zodra je bereik hebt.`) : null,
    wacht.length ? h('div', { class: 'melding let-op' }, [
      wachtAf ? `${wachtAf} ${wachtAf === 1 ? 'afmelding wacht' : 'afmeldingen wachten'} op verbinding.` : null,
      wachtBer ? `${wachtBer} ${wachtBer === 1 ? 'bericht aan kantoor wacht' : 'berichten aan kantoor wachten'} op verbinding.` : null].filter(Boolean).join(' ')) : null,
  ];
  const ververs = h('button', { type: 'button', class: 'm-ververs', 'aria-label': `Vernieuwen, laatst geladen om ${geladen}`, onclick: async e => {
    const knop = e.currentTarget; knop.disabled = true; knop.classList.add('m-draait');
    await laad();
    if (staat.verbonden) alertje('De route is bijgewerkt.');
  } }, icoon('ververs'), h('span', {}, geladen));
  // De lijst met stops: wat nog komt staat in rijvolgorde, wat gedaan is staat eronder.
  const lijsten = (stops, kop) => {
    if (!stops.length) return [];
    const lijst = h('ol', { class: 'm-lijst' });
    for (const s of stops) {
      if (pauzeVoor === s) lijst.append(h('li', { class: 'm-pauze' }, icoon('klok'), `Pauze ${d.rit.pauze.tekst}`));
      lijst.append(rijKaart(s, d, bezig));
    }
    return [kop ? h('h2', { class: 'm-kopje' }, kop) : null, lijst];
  };
  // De pauze staat voor de eerste stop die erna gepland is.
  const pauzeVoor = d.rit?.pauze ? d.stops.find(s => s.gepland_aankomst_min > d.rit.pauze.na_min) : null;

  // Na het beëindigen van de dienst: het dagoverzicht, met de stops van vandaag eronder om na te kijken.
  if (d.rit?.status === 'klaar') {
    panelen.vandaag.replaceChildren(...[
      ...meldingen, dagoverzicht(true),
      h('details', { class: 'm-nakijken' }, h('summary', {}, `De ${aantalStops(d.stops.length)} van vandaag`, icoon('pijl')), ...lijsten(d.stops)),
      d.depot?.adres ? h('p', { class: 'zacht klein m-depot' }, `Start en einde: ${d.depot.adres}`) : null,
    ].filter(Boolean));
    return;
  }

  // Het zwarte blok bovenaan: datum, begroeting, de voortgang als ring en de knop om de dienst te starten.
  const groet = `Hoi ${d.naam.split(' ')[0]}`;
  const held = h('section', { class: 'held m-held' },
    h('div', { class: 'm-heldkop' },
      // De kop schaalt mee met de lengte van de voornaam (--tekens), zodat een lange naam niet afbreekt.
      h('div', {}, h('p', { class: 'oogje' }, d.datum_tekst), h('h1', { style: `--tekens:${groet.length}` }, groet)),
      d.rit && d.stops.length ? ring(gedaan, d.stops.length) : null));
  const eersteTijd = teDoen[0]?.verwacht;
  let regel = 'Geen rit vandaag';
  if (d.rit) regel = bezig ? `Locatie delen: ${staat.gpsTekst || 'bezig met starten...'}` : `${aantalStops(d.stops.length)}${eersteTijd ? ` · eerste om ${eersteTijd}` : ''}`;
  held.append(h('div', { class: 'm-heldvoet' }, h('p', { class: bezig ? 'm-gps' : 'm-regel' }, regel), ververs));
  if (!d.rit) held.append(h('p', { class: 'm-uitleg' }, 'Zodra kantoor een rit voor je vastzet, staat hij hier.'));
  else if (d.rit.status === 'vastgezet') held.append(h('button', { type: 'button', class: 'primair groot', onclick: () => doe('/monteur/rit/start') }, 'Start dienst'), h('p', { class: 'm-uitleg' }, inApp ? 'Vanaf nu wordt je locatie gedeeld, tot je de dienst beëindigt. Dat gaat door als je telefoon op slot gaat.' : 'Vanaf nu wordt je locatie gedeeld, tot je de dienst beëindigt. Houd deze pagina open.'));
  else if (['open', 'gesloten'].includes(d.rit.status)) held.append(h('p', { class: 'm-uitleg m-let-op' }, 'Kantoor heeft de rit nog niet vastgezet. De volgorde kan nog wijzigen.'));

  const delen = [held, routeMelding(d), ...meldingen];
  if (d.rit) {
    // Aan de beurt: waar de monteur is of naartoe rijdt, anders de eerste stop die nog open staat.
    const nu = aanDeBeurt(d.stops);
    if (nu) {
      if (pauzeVoor === nu) delen.push(h('div', { class: 'm-pauze' }, icoon('klok'), `Pauze ${d.rit.pauze.tekst}`));
      delen.push(grootKaart(nu, d, bezig));
    }
    delen.push(...lijsten(teDoen.filter(s => s !== nu)));
    if (bezig && !open.length) delen.push(h('button', { type: 'button', class: 'primair groot m-einde', disabled: wachtAf > 0, onclick: () => doe('/monteur/rit/einde') }, 'Dienst beëindigen'));
    delen.push(...lijsten(d.stops.filter(isAf), `Gedaan · ${gedaan}`));
    if (d.depot?.adres) delen.push(h('p', { class: 'zacht klein m-depot' }, `Start en einde: ${d.depot.adres}`));
  }
  panelen.vandaag.replaceChildren(...delen.filter(Boolean));
  if (staat.tab === 'vandaag') requestAnimationFrame(pasStrook);
}
// Komt de kaart pas binnen nadat Vandaag getekend is, dan krijgt de grote kaart alsnog zijn strook.
function vulStrook() {
  const vak = panelen.vandaag.querySelector('.m-strookvak:empty'), d = staat.vandaag;
  const s = vak && d?.stops.find(x => `stop-${x.id}` === vak.closest('.m-groot')?.id);
  const el = s && maakStrook(s);
  if (el) { vak.append(el); requestAnimationFrame(pasStrook); }
}

/** Van de kaart of uit een bericht naar een stop op Vandaag: openklappen, in beeld brengen en even laten oplichten. */
function naarStop(id) {
  if (staat.tab !== 'vandaag') { naWissel = () => naarStop(id); return naarTab('vandaag'); }
  const el = document.getElementById(`stop-${id}`);
  if (!el) return;
  el.closest('details')?.setAttribute('open', '');
  const rij = el.querySelector('.m-rij');
  if (rij?.getAttribute('aria-expanded') === 'false') rij.click();
  el.scrollIntoView({ block: 'center', behavior: rustig() ? 'auto' : 'smooth' });
  (rij || el).focus({ preventScroll: true });
  el.classList.add('m-flits');
  setTimeout(() => el.classList.remove('m-flits'), 1800);
}

// ---- Afmelden ----------------------------------------------------------------------------------------
// Na elke afmelding een korte bevestiging onder in beeld, die vanzelf verdwijnt.
const GEMELD = { onderweg: 'Onderweg gemeld.', aangekomen: 'Aankomst gemeld.', klaar: 'Stop afgerond.', niet_gelukt: 'Niet gelukt gemeld aan kantoor.', start: 'Dienst gestart. Je locatie wordt gedeeld.', einde: 'Dienst beëindigd.' };
const BEWAARD = 'Bewaard op je telefoon. Het wordt verstuurd zodra je bereik hebt.';
const ZONDER_HANDTEKENING = 'Bewaard op je telefoon, maar zonder de handtekening: daar was geen ruimte meer voor. Het wordt verstuurd zodra je bereik hebt.';
const NIET_BEWAARD = 'De afmelding kon niet op je telefoon worden bewaard. Probeer het opnieuw zodra je bereik hebt.';
async function doe(pad, body = {}) {
  const isStop = pad.includes('/stop/');
  let gemeld = GEMELD[pad.split('/').pop()];
  if (isStop) body = { ...body, min: nuMin() };
  const bewaar = () => { const uitkomst = zetInWachtrij({ pad, body }); if (!uitkomst) alert(NIET_BEWAARD); return uitkomst === 'bewaard' ? BEWAARD : uitkomst ? ZONDER_HANDTEKENING : null; };
  // Staat er al iets in de wachtrij, dan sluit een nieuwe afmelding achteraan, zodat de volgorde klopt.
  if (isStop && wachtrij().length) { gemeld = bewaar(); await laad(); if (gemeld) alertje(gemeld); return; }
  try { await api(pad, { body }); }
  catch (e) {
    if (isStop && wachtEven(e) && e.status !== 401) gemeld = bewaar();
    else if (e.status === 401) return toonLogin();
    else { gemeld = null; alert(e.status ? e.message : 'Geen verbinding. Probeer het opnieuw zodra je bereik hebt.'); }
  }
  // Na het beëindigen van de dienst hoort het dagoverzicht vers te zijn.
  if (pad.endsWith('/rit/einde')) dagoverzicht(true, true);
  await laad();
  if (gemeld) alertje(gemeld);
  // De stop die nu aan de beurt is (of het dagoverzicht) hoort in beeld te staan.
  if (staat.tab !== 'vandaag') return;
  if (pad.endsWith('/rit/einde')) window.scrollTo(0, 0);
  else if (isStop) panelen.vandaag.querySelector('.m-groot, .m-einde')?.scrollIntoView({ block: 'nearest', behavior: rustig() ? 'auto' : 'smooth' });
}

// ---- Inloggen en uitloggen ----------------------------------------------------------------------------
async function toonLogin() {
  staat.ingelogd = false; eersteBeeld = true;
  sluitTopmelding();
  zetTeller(0); wisBerichten(); wisMeer(); historie.clear();
  let monteurs = [];
  try { monteurs = await api('/monteur/lijst'); } catch { /* zonder bereik is inloggen niet mogelijk */ }
  const kies = h('select', {}, monteurs.map(m => h('option', { value: m.id }, m.naam)));
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password' });
  const fout = h('div', {});
  zetScherm(true);
  app.replaceChildren(merkKop(await huisstijl, true), h('h1', {}, 'Monteur ', h('em', {}, 'inloggen')), h('form', { class: 'kaart', onsubmit: async e => {
    e.preventDefault();
    try { await api('/monteur/login', { body: { monteur_id: Number(kies.value), pincode: pin.value } }); laad(); }
    catch (err) { fout.replaceChildren(h('div', { class: 'melding fout' }, err.status ? err.message : 'Geen verbinding.')); }
  } }, fout, h('label', {}, 'Wie ben je?', kies), h('label', {}, 'Pincode', pin), h('button', { class: 'primair groot' }, 'Inloggen')));
  window.scrollTo(0, 0);
}
async function uitloggen() {
  try { await api('/monteur/uitloggen', { method: 'POST' }); } catch { /* ook zonder bereik uitloggen */ }
  for (const sleutel of ['imjf-vandaag', 'imjf-route', 'imjf-routewijziging', 'imjf-historie', 'imjf-vooruit', 'imjf-concept', 'imjf-gesprek']) wis(sleutel);
  schuif = {};
  try { sessionStorage.removeItem('imjf-schuif'); } catch { /* opslag niet beschikbaar */ }
  staat.vandaag = null;
  stopLocatie();
  toonLogin();
}

// ---- Locatie delen ------------------------------------------------------------------------------------
// Alleen tijdens de dienst, hooguit eens per 20 seconden.
// Let op: in een gewone browser stopt dit zodra het scherm uit gaat of de pagina naar de achtergrond gaat.
let volgId = null, laatstVerstuurd = 0, schermslot = null;
async function verstuurPositie(lat, lon, nauwkeurigheid) {
  if (Date.now() - laatstVerstuurd < 20000) return;
  laatstVerstuurd = Date.now();
  try {
    await api('/monteur/positie', { body: { lat, lon, nauwkeurigheid } });
    staat.gpsTekst = `aan${inApp ? ', ook met het scherm uit' : ''} (laatst ${klokTekst()})`;
  } catch { staat.gpsTekst = 'geen verbinding'; }
  // De regel in het zwarte blok loopt meteen mee, zonder op de volgende keer verversen te wachten.
  panelen.vandaag.querySelector('.m-gps')?.replaceChildren(`Locatie delen: ${staat.gpsTekst}`);
}
// In de iPhone-app (zie de map app/) loopt locatie delen via de app zelf en gaat het door met het scherm uit.
let appLocatie = null, appVolgId = null, appStart = null;
function startAppLocatie() {
  if (appVolgId != null) return Promise.resolve(true);
  appStart = appStart || startAppLocatieEcht().finally(() => { appStart = null; });
  return appStart;
}
async function startAppLocatieEcht() {
  try {
    if (!window.capacitorExports) await new Promise((ok, fout) => { const s = document.createElement('script'); s.src = '/vendor/capacitor.js'; s.onload = ok; s.onerror = fout; document.head.append(s); });
    appLocatie = appLocatie || window.capacitorExports.registerPlugin('BackgroundGeolocation');
    appVolgId = await appLocatie.addWatcher(
      { backgroundTitle: 'Route actief', backgroundMessage: 'Je locatie wordt gedeeld tot je de dienst beëindigt.', requestPermissions: true, stale: false, distanceFilter: 30 },
      (plek, fout) => {
        if (fout) { staat.gpsTekst = fout.code === 'NOT_AUTHORIZED' ? 'geen toestemming, zet locatie op "Altijd" in de instellingen' : 'geen gps-signaal'; return; }
        if (plek) { zetPlek(plek.latitude, plek.longitude); verstuurPositie(plek.latitude, plek.longitude, plek.accuracy); }
      });
    return true;
  } catch (e) { console.warn('Locatie via de app lukt niet, de browser neemt het over:', e); appVolgId = null; return false; }
}
async function startLocatie() {
  if (inApp && await startAppLocatie()) return;
  if (volgId != null || !navigator.geolocation) { if (!navigator.geolocation) staat.gpsTekst = 'niet beschikbaar op dit toestel'; return; }
  volgId = navigator.geolocation.watchPosition(pos => { zetPlek(pos.coords.latitude, pos.coords.longitude); verstuurPositie(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy); }, err => { staat.gpsTekst = err.code === 1 ? 'geen toestemming, sta locatie toe in de instellingen' : 'geen gps-signaal'; }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  houdSchermAan();
}
function stopLocatie() {
  if (appVolgId != null) { appLocatie?.removeWatcher({ id: appVolgId }).catch(() => {}); appVolgId = null; }
  if (volgId != null) { navigator.geolocation.clearWatch(volgId); volgId = null; }
  schermslot?.release?.(); schermslot = null;
  staat.eigenPlek = null;
}
async function houdSchermAan() {
  try { schermslot = await navigator.wakeLock?.request('screen'); } catch { /* niet ondersteund of geweigerd */ }
}

// ---- Starten en verversen ------------------------------------------------------------------------------
Object.assign(acties, { laad, doe, naarTab, naarStop, toonLogin, uitloggen, tekenVandaag, zetTeller, naInhoud: zetSchuifTerug });
// Elke minuut de route opnieuw laden (niet met een open venster, niet op de achtergrond, niet op het inlogscherm).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return bewaarSchuif();
  if (!staat.ingelogd) return;
  if (volgId != null) houdSchermAan();
  laad(); haalBerichten();
});
window.addEventListener('online', () => { if (staat.ingelogd) laad(); });
setInterval(() => { if (staat.ingelogd && !document.hidden && !document.querySelector('dialog[open]')) laad(); }, 60000);
// Het gesprek met kantoor ververst vaker: elke 10 seconden zolang Berichten open staat, anders elke halve minuut.
let tik = 0;
setInterval(() => {
  if (!staat.ingelogd || document.hidden || navigator.onLine === false) return;
  tik += 1;
  if (staat.tab === 'berichten' || tik % 3 === 0) haalBerichten();
}, 10000);
toonTab();
laad();
