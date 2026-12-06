// v2: het werkplaatsbord (/werkplaats en alles eronder). Staat de hele dag open op een tablet aan de muur of op een pc:
// grote raakvlakken, weinig tekst. Inloggen gaat zoals bij kantoor (POST /api/beheer/login, met de tweede stap via
// /api/beheer/login/code); het bord en de acties staan onder /api/werkplaats (src/routes/werkplaats.js).
//
// Opbouw: inlogscherm | kop (zoeken, wie, uitloggen) + tellers + filters + strook "Vandaag" + kolommen per fase.
// Een kaart aantikken opent het detail (zijpaneel; op de telefoon het hele scherm). De knop onderaan een kaart zet hem
// één fase verder; op een groot scherm kan een kaart ook naar een andere kolom worden gesleept.
// Het bord ververst elke halve minuut, alleen als er iets veranderd is, en laat een open venster en de scrollstand staan.
import { api, h, merk, logoVan, icoon, leeg, toast as gedeeldeToast, bevestig, veld } from '/gedeeld.js';
import { streepjescodeSvg } from '/werkplaats/streepjescode.js';
import { zetAchtergrond, wisAchtergrond } from '/achtergrond.js';

const app = document.getElementById('app');

/** toast() uit gedeeld.js, maar zichtbaar boven een open venster: een modaal venster ligt in de bovenste laag, en een
 *  melding in <body> valt daar achter. De meldingenbak verhuist daarom mee naar het bovenste open venster. */
function toast(tekst, opties) {
  const el = gedeeldeToast(tekst, opties);
  const bak = document.getElementById('v2-meldingen');
  const open = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
  if (bak && bak.parentNode !== open) open.append(bak);
  return el;
}
const ELKE = 30_000;

// Hoe lang een fiets in een fase mag staan voor hij opvalt (minuten): [let op, te lang]. Fast Lane: de helft.
const TE_LANG = {
  verwacht: [2 * 1440, 5 * 1440], ingenomen: [4 * 60, 1440], diagnose: [1440, 2 * 1440], wacht_op_onderdelen: [3 * 1440, 7 * 1440],
  in_reparatie: [1440, 2 * 1440], klaar: [2 * 1440, 5 * 1440], opgehaald: [Infinity, Infinity],
};
const KNOP_NAAR = {
  ingenomen: 'Innemen', diagnose: 'Start diagnose', wacht_op_onderdelen: 'Wacht op onderdelen', in_reparatie: 'In reparatie',
  klaar: 'Klaar', opgehaald: 'Opgehaald',
};

let m = null, ik = null, bord = null, verschil = 0, filter = 'alles', zoekterm = '', terug = false, telefoonFase = null;
let timer = null, laatsteJson = '', paneel = null;
const fietsVan = id => bord?.fietsen.find(f => f.id === id);
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || f.type || 'Fiets';
const voornaamAchternaam = naam => String(naam || '').trim() || 'Onbekend';
const breed = () => matchMedia('(min-width: 700px)').matches;

// ---- Tijd ----------------------------------------------------------------------------------------------
const nuServer = () => Date.now() + verschil;
function duur(sinds) {
  if (!sinds) return { min: 0, tekst: '' };
  const min = Math.max(0, Math.round((nuServer() - new Date(sinds).getTime()) / 60000));
  const tekst = min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} u${min % 60 >= 30 && min < 600 ? ' 30' : ''}` : `${Math.floor(min / 1440)} d${Math.floor((min % 1440) / 60) >= 1 && min < 4 * 1440 ? ` ${Math.floor((min % 1440) / 60)} u` : ''}`;
  return { min, tekst };
}
function urgentie(f) {
  const [letOp, teLang] = TE_LANG[f.fase] || [Infinity, Infinity];
  const deel = f.fast_lane ? 0.5 : 1;
  const { min } = duur(f.fase_sinds);
  return min >= teLang * deel ? 'fout' : min >= letOp * deel ? 'let-op' : '';
}
const tijdstip = t => new Date(t).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// ---- Opstart en inloggen -------------------------------------------------------------------------------
async function start() {
  m = await merk();
  try {
    ik = await api('/werkplaats/ik');
  } catch (e) {
    if (e.status === 401 || e.status === 403) return inlogscherm(e.status === 403 ? 'Dit account heeft geen toegang tot de werkplaats.' : null);
    return foutScherm(e);
  }
  bordScherm();
}

function foutScherm(e) {
  wisAchtergrond();
  app.replaceChildren(h('section', { class: 'held' }, h('p', { class: 'oogje' }, 'Werkplaats'), h('h1', {}, 'Even geen verbinding')),
    leeg({ icoon: 'info', titel: 'Het bord kon niet laden', tekst: e?.message || 'Probeer het zo opnieuw.', knop: h('button', { type: 'button', class: 'primair', onclick: () => location.reload() }, 'Opnieuw') }));
}

function inlogscherm(melding = null) {
  stopVerversen();
  document.body.classList.remove('wp-bordmodus');
  zetAchtergrond('werkplaats', { inlog: true });   // de foto met de lus achter het inlogscherm
  const email = veld({ label: 'E-mailadres', naam: 'email', type: 'email', autocomplete: 'username', inputmode: 'email', verplicht: true });
  const ww = veld({ label: 'Wachtwoord', naam: 'wachtwoord', type: 'password', autocomplete: 'current-password', verplicht: true });
  const code = veld({ label: 'Code uit de app', naam: 'code', autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: 6, pattern: '[0-9]*', verplicht: true, hulp: 'De zes cijfers uit je authenticator-app.' });
  const herstel = veld({ label: 'Herstelcode', naam: 'herstelcode', autocomplete: 'off', verplicht: true, hulp: 'Een van de herstelcodes die je bij het instellen kreeg.' });
  const algemeen = h('p', { class: 'wp-inlog-fout', role: 'alert' }, melding || '');
  const knop = h('button', { type: 'submit', class: 'primair groot' }, 'Inloggen');
  let bewijs = null, metHerstel = false;
  const stap2 = h('div', { hidden: true }, code, herstel,
    h('button', { type: 'button', class: 'wp-link', onclick: () => { metHerstel = !metHerstel; toon2(); } }, 'Ik heb mijn telefoon niet bij me'));
  const toon2 = () => {
    code.hidden = metHerstel; herstel.hidden = !metHerstel;
    stap2.querySelector('.wp-link').textContent = metHerstel ? 'Toch de code uit de app gebruiken' : 'Ik heb mijn telefoon niet bij me';
    (metHerstel ? herstel : code).invoer.focus();
  };
  const stap1 = h('div', {}, email, ww);
  const form = h('form', { class: 'wp-inlog-form', novalidate: true, onsubmit: async e => {
    e.preventDefault();
    algemeen.textContent = ''; [email, ww, code, herstel].forEach(v => v.zetFout(null));
    if (!bewijs) {
      if (!email.invoer.value.trim()) return email.zetFout('Vul je e-mailadres in.'), email.invoer.focus();
      if (!ww.invoer.value) return ww.zetFout('Vul je wachtwoord in.'), ww.invoer.focus();
    } else {
      const v = metHerstel ? herstel : code;
      if (!v.invoer.value.trim()) return v.zetFout(metHerstel ? 'Vul een herstelcode in.' : 'Vul de code in.'), v.invoer.focus();
    }
    knop.disabled = true; knop.textContent = 'Bezig...';
    try {
      if (!bewijs) {
        const r = await api('/beheer/login', { body: { email: email.invoer.value.trim(), wachtwoord: ww.invoer.value } });
        if (r.tweede_stap) {
          bewijs = r.bewijs; stap1.hidden = true; stap2.hidden = false; toon2();
          knop.disabled = false; knop.textContent = 'Verder';
          return;
        }
      } else {
        await api('/beheer/login/code', { body: metHerstel ? { bewijs, herstelcode: herstel.invoer.value.trim() } : { bewijs, code: code.invoer.value.trim() } });
      }
      return start();
    } catch (err) {
      if (bewijs && /verlopen/i.test(err.message)) { bewijs = null; stap1.hidden = false; stap2.hidden = true; ww.invoer.value = ''; algemeen.textContent = err.message; }
      else if (bewijs) (metHerstel ? herstel : code).zetFout(err.message);
      else if (err.status === 401) ww.zetFout(err.message);
      else algemeen.textContent = err.message;
    }
    knop.disabled = false; knop.textContent = bewijs ? 'Verder' : 'Inloggen';
  } }, stap1, stap2, algemeen, knop);
  app.replaceChildren(
    h('div', { class: 'wp-inlog' },
      h('section', { class: 'held wp-inlog-held' },
        h('img', { class: 'wp-inlog-logo', src: logoVan(m, true), alt: m?.naam || 'IkMaakJeFiets' }),
        h('p', { class: 'oogje' }, 'Alleen voor medewerkers'),
        h('h1', {}, 'Werkplaats'),
        h('p', {}, 'Log in met je eigen account. Het bord blijft daarna een week ingelogd op dit apparaat.')),
      h('div', { class: 'wp-inlog-kaart' }, form)));
  email.invoer.focus();
}

async function uitloggen() {
  try { await api('/beheer/uitloggen', { body: {} }); } catch { /* toch naar het inlogscherm */ }
  ik = null; bord = null; laatsteJson = '';
  sluitPaneel(false);
  inlogscherm();
}

// ---- Het bord -------------------------------------------------------------------------------------------
const els = {};
function bordScherm() {
  wisAchtergrond();
  document.body.classList.add('wp-bordmodus');
  els.zoek = h('input', { type: 'search', class: 'wp-zoek', placeholder: 'Zoek op nummer, naam, merk of telefoon', 'aria-label': 'Zoek een fiets', autocomplete: 'off', enterkeyhint: 'search',
    oninput: () => { zoekterm = els.zoek.value; tekenBord(); },
    onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); zoekEnOpen(); } if (e.key === 'Escape') { els.zoek.value = ''; zoekterm = ''; tekenBord(); } } });
  els.tellers = h('div', { class: 'wp-tellers' });
  els.filters = h('div', { class: 'wp-filters', role: 'group', 'aria-label': 'Filter' });
  els.vandaag = h('section', { class: 'wp-vandaag', 'aria-label': 'Vandaag' });
  els.tabs = h('div', { class: 'wp-tabs', role: 'tablist', 'aria-label': 'Fases' });
  els.bord = h('div', { class: 'wp-bord', 'aria-live': 'off' });
  els.status = h('p', { class: 'wp-ververst', 'aria-live': 'polite' });
  app.replaceChildren(
    h('header', { class: 'wp-kop' },
      h('a', { class: 'wp-kop-logo', href: '/werkplaats', onclick: e => { e.preventDefault(); sluitPaneel(); } }, h('img', { src: logoVan(m, true), alt: m?.naam || 'IkMaakJeFiets' })),
      h('p', { class: 'wp-kop-titel' }, 'Werkplaats'),
      h('div', { class: 'wp-kop-zoek' }, icoon('info', { klasse: 'wp-zoek-icoon' }), els.zoek),
      h('div', { class: 'wp-kop-wie' },
        h('span', { class: 'wp-wie', title: ik.naam }, h('span', { class: 'wp-wie-letters', 'aria-hidden': 'true' }, letters(ik.naam)), h('span', { class: 'wp-wie-naam' }, ik.naam)),
        h('button', { type: 'button', class: 'wp-uit', onclick: uitloggen, 'aria-label': 'Uitloggen' }, icoon('uitloggen'), h('span', {}, 'Uitloggen')))),
    els.tellers, els.vandaag, els.filters, els.tabs, els.bord, els.status);
  // Het zoekicoon: een vergrootglas (staat niet in de gedeelde set).
  app.querySelector('.wp-zoek-icoon').innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>';
  laad({ eerste: true });
  startVerversen();
}
const letters = naam => String(naam || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

async function laad({ eerste = false, stil = false } = {}) {
  try {
    const nieuw = await api(`/werkplaats/bord${terug ? '?terug=1' : ''}`);
    verschil = new Date(nieuw.nu).getTime() - Date.now();
    const json = JSON.stringify({ ...nieuw, nu: null });
    els.status.textContent = `Bijgewerkt om ${new Date().toLocaleTimeString('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' })}`;
    els.status.classList.remove('fout');
    if (json === laatsteJson && !eerste) { tekenDuur(); return; }
    laatsteJson = json; bord = nieuw;
    tekenBord();
    if (eerste) openUitPad();
  } catch (e) {
    if (e.status === 401) return inlogscherm('Je bent uitgelogd. Log opnieuw in.');
    els.status.textContent = `Bijwerken lukte niet (${e.message}). We proberen het zo opnieuw.`;
    els.status.classList.add('fout');
    if (eerste && !stil) els.bord.replaceChildren(leeg({ icoon: 'info', titel: 'Het bord kon niet laden', tekst: e.message, knop: h('button', { type: 'button', class: 'primair', onclick: () => laad({ eerste: true }) }, 'Opnieuw') }));
  }
}
function startVerversen() {
  stopVerversen();
  timer = setInterval(() => { if (!document.hidden) laad({ stil: true }); }, ELKE);
}
function stopVerversen() { clearInterval(timer); timer = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && timer && bord) laad({ stil: true }); });

function zichtbaar(f) {
  if (filter === 'vandaag' && !bord.vandaag.binnen.some(v => v.id === f.id)) return false;
  if (filter === 'fast' && !f.fast_lane) return false;
  if (filter === 'partner' && !f.partner_naam) return false;
  const z = zoekterm.trim().toLowerCase();
  if (!z) return true;
  const cijfers = z.replace(/\D/g, '');
  const hooi = [f.nummer, f.nummer.replace(/^A-/, ''), f.naam, f.bedrijfsnaam, f.merk, f.model, f.type, f.partner_naam, f.qr_token].filter(Boolean).join(' ').toLowerCase();
  return z.split(/\s+/).every(w => hooi.includes(w)) || (cijfers.length >= 4 && String(f.telefoon || '').replace(/\D/g, '').includes(cijfers));
}

function tekenBord() {
  if (!bord) return;
  const fietsen = bord.fietsen.filter(zichtbaar);
  const perFase = Object.fromEntries(bord.fases.map(f => [f, fietsen.filter(x => x.fase === f)]));
  const alle = bord.fietsen;
  const open = alle.filter(f => !['opgehaald'].includes(f.fase));

  // Tellers bovenaan (over alles, niet over het filter).
  const teller = (ic, getal, tekst, soort = '') => h('div', { class: `wp-teller ${soort}` }, icoon(ic, { klasse: 'wp-teller-icoon' }), h('span', { class: 'wp-teller-getal' }, String(getal)), h('span', { class: 'wp-teller-tekst' }, tekst));
  els.tellers.replaceChildren(
    teller('fiets', open.filter(f => f.fase !== 'verwacht').length, 'In de werkplaats'),
    teller('werkplaats', open.filter(f => f.fase === 'in_reparatie').length, 'In reparatie'),
    teller('info', open.filter(f => f.fase === 'wacht_op_onderdelen').length, 'Wacht op onderdelen', open.some(f => f.fase === 'wacht_op_onderdelen') ? 'let-op' : ''),
    teller('vink', open.filter(f => f.fase === 'klaar').length, 'Klaar', 'goed'));

  // Filters.
  const knop = (code, tekst, aantal) => h('button', { type: 'button', class: 'wp-filter' + (filter === code ? ' aan' : ''), 'aria-pressed': String(filter === code),
    onclick: () => { filter = filter === code ? 'alles' : code; tekenBord(); } }, tekst, aantal != null ? h('span', { class: 'wp-filter-aantal' }, String(aantal)) : null);
  els.filters.replaceChildren(
    knop('alles', 'Alles'),
    knop('vandaag', 'Vandaag verwacht', bord.vandaag.binnen.length),
    knop('fast', 'Fast Lane', alle.filter(f => f.fast_lane && f.fase !== 'opgehaald').length),
    knop('partner', 'Partner', alle.filter(f => f.partner_naam && f.fase !== 'opgehaald').length),
    h('label', { class: 'wp-terug' }, h('input', { type: 'checkbox', checked: terug, onchange: e => { terug = e.target.checked; laatsteJson = ''; laad({ eerste: false }); } }), 'Opgehaald: laatste 7 dagen'));

  tekenVandaag();

  // Tabs (telefoon): één fase tegelijk.
  if (!telefoonFase) telefoonFase = bord.fases.find(f => f !== 'verwacht' && perFase[f].length) || 'ingenomen';
  els.tabs.replaceChildren(...bord.fases.map(f => h('button', { type: 'button', role: 'tab', class: 'wp-tab' + (f === telefoonFase ? ' aan' : ''), 'aria-selected': String(f === telefoonFase),
    onclick: () => { telefoonFase = f; tekenBord(); } }, bord.fase_tekst[f], h('span', { class: 'wp-tab-aantal' }, String(perFase[f].length)))));

  // Kolommen; de scrollstand en de focus blijven staan.
  const scroll = { x: els.bord.scrollLeft, kolommen: Object.fromEntries([...els.bord.querySelectorAll('.wp-kolom')].map(k => [k.dataset.fase, k.querySelector('.wp-kaarten')?.scrollTop || 0])) };
  const focus = document.activeElement?.closest?.('[data-wp-focus]')?.dataset.wpFocus;
  els.bord.replaceChildren(...bord.fases.map(fase => kolom(fase, perFase[fase])));
  els.bord.scrollLeft = scroll.x;
  els.bord.querySelectorAll('.wp-kolom').forEach(k => { const s = k.querySelector('.wp-kaarten'); if (s) s.scrollTop = scroll.kolommen[k.dataset.fase] || 0; });
  if (focus) els.bord.querySelector(`[data-wp-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

function tekenDuur() {
  els.bord?.querySelectorAll('[data-sinds]').forEach(el => {
    const f = fietsVan(Number(el.dataset.id));
    if (!f) return;
    el.textContent = duur(f.fase_sinds).tekst;
    el.className = `wp-duur ${urgentie(f)}`;
  });
}

function tekenVandaag() {
  const v = bord.vandaag;
  // Eén regel per aanvraag (twee fietsen van Nina zijn één keer "komt binnen"), met het aantal fietsen erbij.
  const perAanvraag = lijst => {
    const groepen = new Map();
    for (const item of lijst) {
      const f = fietsVan(item.id);
      if (!f) continue;
      const sleutel = `${f.nummer}|${item.reden}`;
      if (groepen.has(sleutel)) groepen.get(sleutel).aantal++;
      else groepen.set(sleutel, { f, reden: item.reden, aantal: 1 });
    }
    return [...groepen.values()];
  };
  const regel = ({ f, reden, aantal }, soort) => h('li', {}, h('button', { type: 'button', class: `wp-vandaag-item ${soort}`, onclick: () => openPaneel(f.id) },
    icoon(f.bus ? 'bus' : f.fast_lane ? 'bliksem' : 'fiets'),
    h('span', { class: 'wp-vandaag-tekst' }, h('strong', {}, f.nummer), ` ${voornaamAchternaam(f.naam)}`,
      h('span', { class: 'wp-vandaag-reden' }, aantal > 1 ? `${aantal} fietsen · ${reden.charAt(0).toLowerCase()}${reden.slice(1)}` : reden))));
  const blok = (titel, lijst, soort, legeTekst) => {
    const rijen = perAanvraag(lijst);
    return h('div', { class: 'wp-vandaag-blok' },
      h('h2', {}, titel, h('span', { class: 'wp-kolom-aantal', title: `${lijst.length} ${lijst.length === 1 ? 'fiets' : 'fietsen'}` }, String(lijst.length))),
      rijen.length ? h('ul', {}, rijen.map(r => regel(r, soort))) : h('p', { class: 'zacht wp-vandaag-leeg' }, legeTekst));
  };
  els.vandaag.replaceChildren(
    h('p', { class: 'wp-vandaag-datum' }, 'Vandaag', h('span', {}, bord.datum_tekst)),
    blok('Komt binnen', v.binnen, 'binnen', 'Er wordt niets meer verwacht.'),
    blok('Moet vandaag af', v.af, 'af', 'Niets met haast.'));
}

function kolom(fase, fietsen) {
  const kaarten = h('div', { class: 'wp-kaarten' });
  if (!fietsen.length) kaarten.append(h('p', { class: 'wp-kolom-leeg' }, zoekterm || filter !== 'alles' ? 'Niets gevonden' : fase === 'opgehaald' ? (terug ? 'Niets opgehaald deze week' : 'Nog niets opgehaald') : 'Leeg'));
  else kaarten.append(...fietsen.map(kaart));
  const el = h('section', { class: `wp-kolom wp-kolom-${fase}` + (fase === telefoonFase ? ' telefoon-aan' : ''), 'data-fase': fase, 'aria-label': bord.fase_tekst[fase] },
    h('h2', { class: 'wp-kolom-kop' }, bord.fase_tekst[fase], h('span', { class: 'wp-kolom-aantal' }, String(fietsen.length))),
    fase === 'opgehaald' && !terug ? h('p', { class: 'wp-kolom-uitleg' }, 'Verdwijnt na twee uur') : null,
    kaarten);
  // Slepen (muis op een groot scherm): neerzetten mag alleen waar de volgorde het toelaat.
  el.addEventListener('dragover', e => {
    const id = Number(e.dataTransfer.types.includes('text/wp-fiets') ? sleepId : 0);
    const f = fietsVan(id);
    if (f && magNaar(f, fase)) { e.preventDefault(); el.classList.add('wp-drop'); }
  });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('wp-drop'); });
  el.addEventListener('drop', e => {
    e.preventDefault(); el.classList.remove('wp-drop');
    const f = fietsVan(sleepId);
    if (f) naarFase(f, fase);
  });
  return el;
}
let sleepId = 0;
const magNaar = (f, fase) => f.fase !== fase && (bord.overgangen[f.fase] || []).includes(fase) && !(fase === 'opgehaald' && f.soort === 'ophalen_brengen');

function kaart(f) {
  const volgende = volgendeStap(f);
  const sinds = duur(f.fase_sinds);
  const klacht = String(f.klacht || '').split('\n')[0];
  const knop = volgende
    ? h('button', { type: 'button', class: 'wp-kaart-knop' + (volgende.primair ? ' primair' : ''), 'data-wp-focus': `k${f.id}`,
      onclick: e => { e.stopPropagation(); volgende.doe(); } }, volgende.tekst, volgende.pijl === false ? null : h('span', { 'aria-hidden': 'true' }, ' →'))
    : null;
  const el = h('article', { class: `wp-kaart ${urgentie(f)}` + (f.fast_lane ? ' fast' : ''), draggable: breed() && f.fase !== 'opgehaald' ? 'true' : null,
    ondragstart: e => { sleepId = f.id; e.dataTransfer.setData('text/wp-fiets', String(f.id)); e.dataTransfer.effectAllowed = 'move'; el.classList.add('sleept'); },
    ondragend: () => el.classList.remove('sleept') },
    h('button', { type: 'button', class: 'wp-kaart-open', 'data-wp-focus': `o${f.id}`, onclick: () => openPaneel(f.id), 'aria-label': `${f.nummer}, ${voornaamAchternaam(f.naam)}, ${fietsNaam(f)}: details` },
      h('span', { class: 'wp-kaart-boven' },
        h('span', { class: 'wp-kaart-nr' }, f.nummer, f.aantal > 1 ? h('span', { class: 'wp-kaart-van' }, ` ${f.volgnr}/${f.aantal}`) : null),
        h('span', { class: `wp-duur ${urgentie(f)}`, 'data-sinds': '', 'data-id': f.id, title: 'Zo lang staat hij in deze fase' }, sinds.tekst)),
      h('span', { class: 'wp-kaart-fiets' }, fietsNaam(f), f.type && (f.merk || f.model) ? h('span', { class: 'zacht' }, ` · ${f.type}`) : null),
      h('span', { class: 'wp-kaart-klant' }, voornaamAchternaam(f.naam)),
      klacht ? h('span', { class: 'wp-kaart-klacht' }, icoon('werkplaats'), h('span', {}, klacht)) : null,
      f.onderdelen && f.fase === 'wacht_op_onderdelen' ? h('span', { class: 'wp-kaart-onderdeel' }, f.onderdelen.replace(/^[^:]*: wacht op /, '')) : null,
      merken(f)),
    knop);
  return el;
}

function merken(f) {
  const lijst = [];
  if (f.fast_lane) lijst.push(h('span', { class: 'wp-merk fast' }, icoon('bliksem'), 'Fast Lane'));
  if (f.bus) {
    const t = f.bus.meegegeven ? 'In de bus' : f.bus.terug ? `Terug ${f.bus.terug.datum ? kortDatum(f.bus.terug.datum) : '(nog plannen)'}` : 'Ophalen en brengen';
    lijst.push(h('span', { class: 'wp-merk wp-bus' }, icoon('bus'), t));
  }
  if (f.partner_naam) lijst.push(h('span', { class: 'wp-merk partner' }, icoon('persoon'), f.partner_naam));
  if (f.garantie) lijst.push(h('span', { class: 'wp-merk garantie' }, icoon('schild'), 'Garantie'));
  return lijst.length ? h('span', { class: 'wp-merken' }, lijst) : null;
}
const kortDatum = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });

/** De ene knop onderaan een kaart: de gewone volgende stap. */
function volgendeStap(f) {
  switch (f.fase) {
    case 'verwacht': return { tekst: 'Innemen', primair: true, doe: () => openPaneel(f.id, { innemen: true }) };
    case 'ingenomen': return { tekst: 'Start diagnose', doe: () => naarFase(f, 'diagnose') };
    case 'diagnose': return { tekst: 'In reparatie', doe: () => naarFase(f, 'in_reparatie') };
    case 'wacht_op_onderdelen': return { tekst: 'Onderdeel binnen', doe: () => naarFase(f, 'in_reparatie') };
    case 'in_reparatie': return { tekst: 'Klaar', primair: true, doe: () => naarFase(f, 'klaar') };
    case 'klaar':
      if (f.soort !== 'ophalen_brengen') return { tekst: 'Opgehaald', doe: () => naarFase(f, 'opgehaald') };
      if (f.bus?.meegegeven) return null;
      if (f.bus?.terug && ['adres_onbekend', 'planbaar', 'dag_gekozen', 'ingepland', 'onderweg', 'aangekomen'].includes(f.bus.terug.status)) return { tekst: 'Mee met de bus', doe: () => busMee(f) };
      return null;
    default: return null;
  }
}

// ---- Acties ---------------------------------------------------------------------------------------------
let bezig = false;
async function naarFase(f, fase, { notitie = null, datum = null, gevraagd = false } = {}) {
  if (bezig) return;
  if (fase === 'ingenomen') return openPaneel(f.id, { innemen: true });
  if (!magNaar(f, fase)) {
    if (fase === 'opgehaald' && f.soort === 'ophalen_brengen') return toast('Deze fiets gaat terug met de bus; hij staat vanzelf op opgehaald als de monteur hem heeft afgeleverd.', { soort: 'let-op', ms: 6000 });
    return toast(`Van ${bord.fase_tekst[f.fase]} naar ${bord.fase_tekst[fase]} kan niet.`, { soort: 'fout' });
  }
  if (fase === 'wacht_op_onderdelen' && !gevraagd) return vraagOnderdelen(f);
  if (fase === 'klaar' && !gevraagd) {
    let tekst = '';
    try { tekst = (await api(`/werkplaats/fiets/${f.id}`)).bij_klaar?.tekst || ''; } catch { /* dan zonder uitleg */ }
    if (!(await bevestig({ titel: `${fietsNaam(f)} is klaar?`, tekst, ja: 'Ja, klaar', nee: 'Nog niet' }))) return;
  }
  if (fase === 'opgehaald' && !(await bevestig({ titel: 'Opgehaald door de klant?', tekst: `${f.nummer} · ${fietsNaam(f)} · ${voornaamAchternaam(f.naam)}. De fiets gaat van het bord.`, ja: 'Ja, opgehaald', nee: 'Terug' }))) return;
  const index = bord.fases.indexOf.bind(bord.fases);
  if (index(fase) < index(f.fase) && !gevraagd && !(await bevestig({ titel: `Terug naar ${bord.fase_tekst[fase]}?`, tekst: 'Alleen als er iets fout is gegaan. Het komt in het logboek.', ja: 'Terugzetten', nee: 'Annuleren', gevaarlijk: true }))) return;
  bezig = true;
  try {
    const r = await api(`/werkplaats/fiets/${f.id}/fase`, { body: { fase, notitie, datum } });
    if (r.bericht?.tekst) toast(`${f.nummer} is klaar. ${r.bericht.tekst}`, { soort: r.bericht.klant_bericht ? 'goed' : 'let-op', ms: 9000 });
    else toast(`${f.nummer}: ${r.fiets.fase_tekst}`);
    laatsteJson = '';
    await laad();
    if (paneel?.id === f.id) await vulPaneel();
  } catch (e) {
    if (e.status === 401) return inlogscherm('Je bent uitgelogd. Log opnieuw in.');
    toast(e.message, { soort: 'fout', ms: 6000 });
  } finally { bezig = false; }
}

function vraagOnderdelen(f) {
  const notitie = veld({ label: 'Welk onderdeel?', naam: 'onderdeel', type: 'textarea', rows: 3, maxlength: 250, verplicht: true, hulp: 'Bijvoorbeeld: achterderailleur Shimano Deore, besteld bij Juncker.' });
  const datum = veld({ label: 'Wanneer verwacht?', naam: 'datum', type: 'date', min: bord.datum });
  const opslaan = h('button', { type: 'submit', class: 'primair' }, 'Opslaan');
  const venster = h('dialog', { class: 'v2-venster wp-venster', 'aria-labelledby': 'wp-onderdeel-titel' },
    h('form', { method: 'dialog', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      const t = notitie.invoer.value.trim();
      if (t.length < 3) { notitie.zetFout('Schrijf op welk onderdeel er nodig is.'); return notitie.invoer.focus(); }
      opslaan.disabled = true;
      venster.close();
      await naarFase(f, 'wacht_op_onderdelen', { notitie: t, datum: datum.invoer.value || null, gevraagd: true });
    } },
    h('h2', { id: 'wp-onderdeel-titel' }, 'Wacht op onderdelen'),
    h('p', { class: 'zacht' }, `${f.nummer} · ${fietsNaam(f)}`),
    notitie, datum,
    h('div', { class: 'v2-venster-knoppen' }, h('button', { type: 'button', onclick: () => venster.close() }, 'Annuleren'), opslaan)));
  venster.addEventListener('close', () => venster.remove());
  document.body.append(venster);
  venster.showModal();
  notitie.invoer.focus();
}

async function busMee(f) {
  if (!(await bevestig({ titel: 'Meegegeven aan de bus?', tekst: `${f.nummer} · ${fietsNaam(f)}. De fiets staat vanzelf op opgehaald zodra de monteur hem bij de klant heeft afgeleverd.`, ja: 'Ja, in de bus', nee: 'Terug' }))) return;
  try {
    await api(`/werkplaats/fiets/${f.id}/bus`, { body: {} });
    toast(`${f.nummer}: in de bus`);
    laatsteJson = ''; await laad();
    if (paneel?.id === f.id) await vulPaneel();
  } catch (e) { toast(e.message, { soort: 'fout' }); }
}

async function zoekEnOpen() {
  const z = els.zoek.value.trim();
  if (!z) return;
  const treffers = bord.fietsen.filter(zichtbaar);
  if (treffers.length === 1) { openPaneel(treffers[0].id); return wisZoek(); }
  if (treffers.length > 1) return;
  try {
    const r = await api(`/werkplaats/zoek?q=${encodeURIComponent(z)}`);
    if (r.fietsen.length) { openPaneel(r.fietsen[0].id); wisZoek(); }
    else toast(`Niets gevonden voor "${z}"`, { soort: 'let-op' });
  } catch (e) { toast(e.message, { soort: 'fout' }); }
}
function wisZoek() { els.zoek.value = ''; zoekterm = ''; tekenBord(); }

// Een losse scanner typt als een toetsenbord: tekst die binnenkomt terwijl er niets anders focus heeft, gaat naar het zoekveld.
document.addEventListener('keydown', e => {
  if (!els.zoek || !document.body.classList.contains('wp-bordmodus')) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
  const a = document.activeElement;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
  if (document.querySelector('dialog[open]')) return;
  els.zoek.focus();
});

// ---- Detail (zijpaneel) ---------------------------------------------------------------------------------
function openUitPad() {
  const id = Number((location.pathname.match(/^\/werkplaats\/fiets\/(\d+)/) || [])[1]);
  if (id) openPaneel(id, { geschiedenis: false });
}
window.addEventListener('popstate', () => {
  const id = Number((location.pathname.match(/^\/werkplaats\/fiets\/(\d+)/) || [])[1]);
  if (id) openPaneel(id, { geschiedenis: false }); else sluitPaneel(false);
});

async function openPaneel(id, { innemen = false, geschiedenis = true } = {}) {
  if (!paneel) {
    const inhoud = h('div', { class: 'wp-paneel-inhoud' });
    const venster = h('dialog', { class: 'wp-paneel', 'aria-label': 'Fiets' }, inhoud);
    venster.addEventListener('cancel', e => { e.preventDefault(); sluitPaneel(); });
    venster.addEventListener('click', e => { if (e.target === venster) sluitPaneel(); });
    document.body.append(venster);
    paneel = { venster, inhoud };
    venster.showModal();
  }
  paneel.id = id; paneel.innemen = innemen;
  if (geschiedenis && location.pathname !== `/werkplaats/fiets/${id}`) history.pushState({}, '', `/werkplaats/fiets/${id}`);
  paneel.inhoud.replaceChildren(h('p', { class: 'wp-laden' }, 'Laden...'));
  await vulPaneel();
}

function sluitPaneel(geschiedenis = true) {
  if (!paneel) return;
  paneel.venster.close(); paneel.venster.remove(); paneel = null;
  if (geschiedenis && location.pathname !== '/werkplaats') history.pushState({}, '', '/werkplaats');
}

async function vulPaneel() {
  const id = paneel.id;
  let d;
  try { d = await api(`/werkplaats/fiets/${id}`); } catch (e) {
    if (e.status === 401) { sluitPaneel(false); return inlogscherm('Je bent uitgelogd. Log opnieuw in.'); }
    paneel.inhoud.replaceChildren(sluitKnop(), leeg({ icoon: 'info', titel: e.status === 404 ? 'Fiets niet gevonden' : 'Laden lukte niet', tekst: e.status === 404 ? 'Hij staat niet (meer) in de werkplaats.' : e.message }));
    return;
  }
  if (!paneel || paneel.id !== id) return;
  const f = { ...d.fiets, nummer: d.nummer, naam: d.klant.naam, soort: d.soort };
  const bordFiets = fietsVan(id) || { ...f, fase: d.fiets.fase, bus: null };
  const scroll = paneel.inhoud.scrollTop;
  paneel.inhoud.replaceChildren(
    h('header', { class: 'wp-p-kop' },
      h('div', {},
        h('p', { class: 'wp-p-nr' }, d.nummer, d.andere_fietsen.length ? h('span', { class: 'zacht' }, ` · fiets ${d.fiets.volgorde + 1} van ${d.andere_fietsen.length + 1}`) : null),
        h('h2', { class: 'wp-p-titel' }, fietsNaam(d.fiets), d.fiets.type && (d.fiets.merk || d.fiets.model) ? h('span', {}, ` · ${d.fiets.type}`) : null),
        h('div', { class: 'wp-p-merken' },
          h('span', { class: 'wp-fase-label' }, d.fiets.fase_tekst),
          d.fast_lane ? h('span', { class: 'wp-merk fast' }, icoon('bliksem'), 'Fast Lane') : null,
          d.soort === 'ophalen_brengen' ? h('span', { class: 'wp-merk wp-bus' }, icoon('bus'), 'Ophalen en brengen') : h('span', { class: 'wp-merk' }, icoon('werkplaats'), 'Werkplaats'),
          d.partner_naam ? h('span', { class: 'wp-merk partner' }, icoon('persoon'), d.partner_naam) : null,
          d.garantie ? h('span', { class: 'wp-merk garantie' }, icoon('schild'), 'Garantie') : null)),
      sluitKnop()),
    faseBalk(d),
    acties(d, bordFiets),
    blok('Wat moet er gebeuren', [
      h('p', { class: 'wp-p-klacht' }, d.fiets.klacht || 'Geen klacht opgegeven.'),
      d.onderdelen ? h('p', { class: 'wp-p-notitie let-op' }, icoon('info'), d.onderdelen) : null,
      d.klant_opmerking ? h('div', { class: 'wp-p-notitie' }, h('strong', {}, 'Opmerking van de klant'), h('p', {}, d.klant_opmerking)) : null,
      d.instructies ? h('div', { class: 'wp-p-notitie kantoor' }, h('strong', {}, 'Van kantoor'), h('p', {}, d.instructies)) : null]),
    fotoBlok(d),
    klantBlok(d),
    stickerBlok(d),
    d.andere_fietsen.length ? blok('Andere fietsen in deze aanvraag', h('ul', { class: 'wp-p-anderen' }, d.andere_fietsen.map(a =>
      h('li', {}, h('button', { type: 'button', class: 'wp-p-ander', onclick: () => openPaneel(a.id) }, h('span', {}, fietsNaam(a)), h('span', { class: 'wp-fase-label' }, a.fase_tekst)))))) : null,
    memoBlok(d),
    tijdlijnBlok(d));
  paneel.inhoud.scrollTop = scroll;
  // Innemen: het blok in beeld ónder de vaste kop (anders valt het vinkje "dit is de goede fiets" erachter), en de focus
  // op dat vinkje, zodat het ook met het toetsenbord meteen verder kan.
  if (paneel.innemen && d.fiets.fase === 'verwacht') {
    const blokEl = paneel.inhoud.querySelector('.wp-innemen');
    const kopH = paneel.inhoud.querySelector('.wp-p-kop')?.offsetHeight || 0;
    if (blokEl) { paneel.inhoud.scrollTop = Math.max(0, blokEl.offsetTop - kopH - 12); blokEl.querySelector('#wp-check')?.focus({ preventScroll: true }); }
  }
}

const sluitKnop = () => h('button', { type: 'button', class: 'wp-p-sluit', onclick: () => sluitPaneel(), 'aria-label': 'Sluiten' }, icoon('kruis'));
const blok = (titel, ...inhoud) => h('section', { class: 'wp-p-blok' }, h('h3', {}, titel), ...inhoud);

function faseBalk(d) {
  const huidig = FASE_VOLGORDE.indexOf(d.fiets.fase);
  return h('ol', { class: 'wp-p-fases', 'aria-label': 'Fases' }, FASE_VOLGORDE.map((f, i) =>
    h('li', { class: i < huidig ? 'klaar' : i === huidig ? 'huidig' : '', 'aria-current': i === huidig ? 'step' : null }, bord?.fase_tekst[f] || f)));
}
const FASE_VOLGORDE = ['verwacht', 'ingenomen', 'diagnose', 'wacht_op_onderdelen', 'in_reparatie', 'klaar', 'opgehaald'];

function acties(d, f) {
  const fase = d.fiets.fase;
  const doel = { ...f, fase, soort: d.soort, nummer: d.nummer, naam: d.klant.naam };
  if (fase === 'verwacht') return innemenBlok(d, doel);
  const vooruit = d.volgende.filter(x => FASE_VOLGORDE.indexOf(x) > FASE_VOLGORDE.indexOf(fase));
  const achteruit = d.volgende.filter(x => FASE_VOLGORDE.indexOf(x) < FASE_VOLGORDE.indexOf(fase));
  const knoppen = [];
  for (const x of vooruit) {
    if (x === 'opgehaald' && d.soort === 'ophalen_brengen') continue;
    knoppen.push(h('button', { type: 'button', class: 'wp-actie' + (['klaar', 'in_reparatie'].includes(x) && vooruit.length === 1 || x === 'klaar' ? ' primair' : ''), onclick: () => naarFase(doel, x) },
      x === 'in_reparatie' && fase === 'wacht_op_onderdelen' ? 'Onderdeel binnen: in reparatie' : KNOP_NAAR[x]));
  }
  if (fase === 'in_reparatie') knoppen.push(h('button', { type: 'button', class: 'wp-actie', onclick: () => naarFase(doel, 'wacht_op_onderdelen') }, 'Toch een onderdeel nodig'));
  const bus = d.soort === 'ophalen_brengen' && fase === 'klaar' ? busUitleg(d, doel) : null;
  const terugKnoppen = achteruit.filter(x => !(fase === 'in_reparatie' && x === 'wacht_op_onderdelen'))
    .map(x => h('button', { type: 'button', class: 'wp-terugzet', onclick: () => naarFase(doel, x) }, `Terugzetten naar ${bord?.fase_tekst[x] || x}`));
  return h('section', { class: 'wp-p-acties' },
    d.bij_klaar && vooruit.includes('klaar') ? h('p', { class: 'wp-p-uitleg' }, icoon('info'), h('span', {}, 'Bij klaar: ', d.bij_klaar.tekst)) : null,
    knoppen.length ? h('div', { class: 'wp-p-knoppen' }, knoppen) : null,
    bus,
    fase === 'opgehaald' ? h('p', { class: 'wp-p-uitleg goed' }, icoon('vink'), h('span', {}, 'Deze fiets is opgehaald.')) : null,
    terugKnoppen.length ? h('div', { class: 'wp-p-terug' }, terugKnoppen) : null);
}

function busUitleg(d, f) {
  const terug = d.werkorders.filter(w => w.soort === 'afleveren').at(-1);
  if (d.meegegeven) return h('p', { class: 'wp-p-uitleg goed' }, icoon('bus'), h('span', {}, `Meegegeven aan de bus (${tijdstip(d.meegegeven)}). Hij staat vanzelf op opgehaald als de monteur hem heeft afgeleverd.`));
  if (!terug) return h('p', { class: 'wp-p-uitleg let-op' }, icoon('info'), h('span', {}, d.andere_fietsen.some(a => !['klaar', 'opgehaald'].includes(a.fase)) ? 'De bus brengt terug als alle fietsen van deze aanvraag klaar zijn.' : 'Er staat nog geen afspraak om terug te brengen. Vraag kantoor ernaar.'));
  const wanneer = terug.datum_tekst ? `gepland op ${terug.datum_tekst}` : 'de klant kiest nog een moment';
  return h('div', {},
    h('p', { class: 'wp-p-uitleg' }, icoon('bus'), h('span', {}, `Terugbrengen (${terug.ref}): ${wanneer}.`)),
    h('div', { class: 'wp-p-knoppen' }, h('button', { type: 'button', class: 'wp-actie primair', onclick: () => busMee({ ...f, id: d.id }) }, icoon('bus'), 'Mee met de bus')));
}

function innemenBlok(d, f) {
  const fotos = [];
  const lijst = h('ul', { class: 'wp-fotos' });
  const notitie = veld({ label: 'Schade of bijzonderheden', naam: 'schade', type: 'textarea', rows: 3, maxlength: 1000, hulp: 'Wat er al aan de fiets zat: krassen, kapot spatbord, ontbrekende onderdelen.' });
  const check = h('input', { type: 'checkbox', id: 'wp-check' });
  const knop = h('button', { type: 'button', class: 'wp-actie primair groot', onclick: async () => {
    if (!check.checked) { toast('Vink eerst aan dat het de goede fiets is.', { soort: 'let-op' }); return check.focus(); }
    knop.disabled = true; knop.textContent = 'Bezig...';
    try {
      const r = await api(`/werkplaats/fiets/${d.id}/innemen`, { body: { notitie: notitie.invoer.value.trim() || null } });
      toast(`${d.nummer}: ingenomen${r.sticker ? `, sticker-code ${r.sticker}` : ''}`, { ms: 6000 });
      laatsteJson = ''; paneel.innemen = false;
      await laad(); await vulPaneel();
    } catch (e) {
      toast(e.message, { soort: 'fout', ms: 6000 });
      knop.disabled = false; knop.textContent = 'Fiets innemen';
    }
  } }, 'Fiets innemen');
  return h('section', { class: 'wp-p-acties wp-innemen' },
    h('h3', {}, 'Innemen'),
    h('label', { class: 'wp-check', for: 'wp-check' }, check,
      h('span', {}, 'Dit is de goede fiets: ', h('strong', {}, fietsNaam(d.fiets), d.fiets.type ? ` (${d.fiets.type})` : ''), ` van ${d.klant.naam}`)),
    fotoKnop(d, { tekst: "Foto's bij binnenkomst", na: b => { fotos.push(b); lijst.append(fotoTegel(b)); } }),
    lijst,
    notitie,
    knop);
}

function fotoKnop(d, { tekst = 'Foto maken', na = null } = {}) {
  const invoer = h('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, class: 'alleen-lezer', onchange: async () => {
    const bestanden = [...invoer.files]; invoer.value = '';
    for (const b of bestanden) {
      if (b.size > 15 * 1024 * 1024) { toast(`${b.name}: te groot (hooguit 15 MB)`, { soort: 'fout' }); continue; }
      label.classList.add('bezig'); status.textContent = 'Uploaden...';
      try {
        const res = await fetch(`/api/werkplaats/fiets/${d.id}/foto`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': b.type || 'application/octet-stream', 'X-Bestandsnaam': encodeURIComponent(b.name).slice(0, 200) }, body: b });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.fout || `Fout ${res.status}`);
        toast('Foto opgeslagen');
        na?.(data);
      } catch (e) { toast(e.message, { soort: 'fout', ms: 6000 }); }
      label.classList.remove('bezig'); status.textContent = '';
    }
    laatsteJson = '';
    if (!na) await vulPaneel();
  } });
  const status = h('span', { class: 'wp-foto-status', 'aria-live': 'polite' });
  const label = h('label', { class: 'wp-fotoknop' }, invoer, icoon('foto'), h('span', {}, tekst), status);
  return label;
}
const fotoTegel = b => h('li', {}, h('a', { href: b.url, target: '_blank', rel: 'noopener', class: 'wp-foto' },
  h('img', { src: b.url, alt: `Foto ${b.rol === 'werkplaats' ? 'van de werkplaats' : 'van de klant'}`, loading: 'lazy' }),
  h('span', { class: 'wp-foto-wie' }, b.rol === 'werkplaats' ? 'Werkplaats' : b.rol === 'partner' ? 'Partner' : b.rol === 'kantoor' ? 'Kantoor' : 'Klant')));

function fotoBlok(d) {
  return blok("Foto's",
    d.fotos.length ? h('ul', { class: 'wp-fotos' }, d.fotos.map(fotoTegel)) : h('p', { class: 'zacht' }, "Nog geen foto's."),
    d.fiets.fase !== 'verwacht' ? fotoKnop(d) : null);
}

function klantBlok(d) {
  const k = d.klant;
  return blok('Klant', h('dl', { class: 'wp-p-gegevens' },
    h('dt', {}, 'Naam'), h('dd', {}, k.naam, k.bedrijfsnaam ? h('span', { class: 'zacht' }, ` · ${k.bedrijfsnaam}`) : null),
    k.telefoon ? [h('dt', {}, 'Telefoon'), h('dd', {}, h('a', { href: `tel:${k.telefoon.replace(/[^\d+]/g, '')}`, class: 'wp-tel' }, k.telefoon))] : null,
    d.partner_naam ? [h('dt', {}, 'Partner'), h('dd', {}, d.partner_naam)] : null,
    d.adres ? [h('dt', {}, 'Adres'), h('dd', {}, [d.adres.straat, d.adres.huisnummer].filter(Boolean).join(' '), d.adres.postcode ? `, ${d.adres.postcode} ${d.adres.plaats || ''}` : '')] : null,
    k.taal === 'en' ? [h('dt', {}, 'Taal'), h('dd', {}, 'Engels')] : null,
    ...d.werkorders.map(w => [h('dt', {}, w.soort === 'ophalen' ? 'Ophalen' : w.soort === 'afleveren' ? 'Terugbrengen' : 'Werkorder'),
      h('dd', {}, `${w.ref} · ${w.datum_tekst || 'nog geen dag'} · ${STATUS_TEKST[w.status] || w.status}`)])));
}
const STATUS_TEKST = { adres_onbekend: 'adres niet gevonden', planbaar: 'nog in te plannen', dag_gekozen: 'dag gekozen', ingepland: 'ingepland', onderweg: 'onderweg', aangekomen: 'monteur is er', afgerond: 'afgerond', niet_gelukt: 'niet gelukt' };

function stickerBlok(d) {
  const code = d.fiets.qr_token;
  const maak = h('button', { type: 'button', class: 'wp-klein', onclick: async () => {
    maak.disabled = true;
    try { await api(`/werkplaats/fiets/${d.id}/sticker`, { body: {} }); laatsteJson = ''; await vulPaneel(); } catch (e) { toast(e.message, { soort: 'fout' }); maak.disabled = false; }
  } }, 'Sticker-code maken');
  return blok('Fietskaartje',
    code ? h('div', { class: 'wp-sticker' }, h('div', { class: 'wp-sticker-code' }, streepjescodeSvg(code)), h('p', { class: 'wp-sticker-tekst' }, code))
      : h('p', { class: 'zacht' }, d.fiets.fase === 'verwacht' ? 'De sticker-code komt bij het innemen.' : 'Nog geen sticker-code.'),
    h('div', { class: 'wp-p-knoppen' },
      !code && d.fiets.fase !== 'verwacht' ? maak : null,
      h('button', { type: 'button', class: 'wp-klein', onclick: () => drukAf(d) }, icoon('document'), 'Kaartje afdrukken')));
}

function drukAf(d) {
  document.getElementById('wp-afdruk')?.remove();
  const code = d.fiets.qr_token || d.nummer;
  const kaartje = h('div', { id: 'wp-afdruk', class: 'wp-afdruk' },
    h('p', { class: 'wp-afdruk-nr' }, d.nummer, d.andere_fietsen.length ? ` (${d.fiets.volgorde + 1}/${d.andere_fietsen.length + 1})` : ''),
    h('p', { class: 'wp-afdruk-fiets' }, fietsNaam(d.fiets), d.fiets.type ? ` · ${d.fiets.type}` : ''),
    h('p', { class: 'wp-afdruk-klant' }, d.klant.naam),
    d.fast_lane ? h('p', { class: 'wp-afdruk-fast' }, 'FAST LANE') : null,
    h('p', { class: 'wp-afdruk-klacht' }, String(d.fiets.klacht || '').slice(0, 160)),
    h('div', { class: 'wp-afdruk-code' }, streepjescodeSvg(code, { hoogte: 30 })),
    h('p', { class: 'wp-afdruk-token' }, code));
  document.body.append(kaartje);
  window.addEventListener('afterprint', () => kaartje.remove(), { once: true });
  window.print();
}

function memoBlok(d) {
  const invoer = veld({ label: 'Memo voor kantoor', naam: 'memo', type: 'textarea', rows: 2, maxlength: 2000, verplicht: true });
  const knop = h('button', { type: 'submit', class: 'wp-klein primair' }, 'Memo opslaan');
  const form = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault();
    const t = invoer.invoer.value.trim();
    if (!t) { invoer.zetFout('Schrijf eerst iets.'); return invoer.invoer.focus(); }
    invoer.zetFout(null); knop.disabled = true;
    try { await api(`/werkplaats/fiets/${d.id}/memo`, { body: { tekst: t } }); toast('Memo opgeslagen'); await vulPaneel(); }
    catch (err) { invoer.zetFout(err.message); knop.disabled = false; }
  } }, invoer, knop);
  return blok("Memo's (intern)",
    d.memos.length ? h('ul', { class: 'wp-memos' }, d.memos.map(mm => h('li', {}, h('p', {}, mm.tekst), h('p', { class: 'wp-memo-wie' }, `${mm.door} · ${tijdstip(mm.op)}`)))) : h('p', { class: 'zacht' }, "Nog geen memo's."),
    form);
}

function tijdlijnBlok(d) {
  const regels = [...d.tijdlijn].reverse();
  return blok('Tijdlijn', regels.length ? h('ol', { class: 'wp-tijdlijn' }, regels.map(l =>
    h('li', { class: `wp-tl-${l.soort}` }, h('span', { class: 'wp-tl-tijd' }, tijdstip(l.op)), h('span', { class: 'wp-tl-tekst' }, l.tekst), h('span', { class: 'wp-tl-wie' }, l.door)))) : h('p', { class: 'zacht' }, 'Nog niets.'));
}

start();
