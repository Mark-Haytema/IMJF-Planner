// Monteur-app (v0.15), het tabblad Berichten: een gesprek met kantoor. Bellen van links (kantoor) en rechts (ik),
// snelle antwoorden, en een invoerveld dat boven het toetsenbord en de tabbalk blijft staan.
// Zonder bereik gaat een bericht de wachtrij in (zie kern.js) en staat het als "Wacht op verbinding" in het gesprek.
import { h, api, staat, acties, icoon, alertje, topmelding, wachtrij, zetInWachtrij, wachtEven, BERICHT_PAD, lees, schrijf, wis, klokTekst } from './kern.js';

const SNEL = ['Ik loop uit', 'Klant niet thuis', 'Bel me even'];
const MAX = 2000;
let paneel = null, gesprekEl = null, veld = null, overEl = null, nieuwKnop = null, foutEl = null;
let berichten = null;       // null: nog niet geladen
let laadFout = '';          // waarom het gesprek niet geladen kon worden
let bewaardVan = '';        // zonder bereik: het tijdstip van het gesprek dat op het toestel is bewaard
let versturen = [];         // berichten die op dit moment naar de server gaan
let hoogsteKantoor = null;  // het laatste bericht van kantoor dat al in beeld of gemeld is
let overUit = null;         // de stop waarbij de monteur de verwijzing heeft weggehaald
let getekend = '', haalBezig = null, volgnr = 0, eersteKeerOpen = true;

// Tijden in de tijd van Nederland, ook als de telefoon anders staat ingesteld.
const AMS = 'Europe/Amsterdam';
const dagSleutel = t => new Intl.DateTimeFormat('en-CA', { timeZone: AMS }).format(new Date(t));
const tijdTekst = t => new Intl.DateTimeFormat('nl-NL', { timeZone: AMS, hour: '2-digit', minute: '2-digit' }).format(new Date(t));
function dagTekst(t) {
  const dag = dagSleutel(t);
  if (dag === dagSleutel(Date.now())) return 'Vandaag';
  if (dag === dagSleutel(Date.now() - 864e5)) return 'Gisteren';
  return new Intl.DateTimeFormat('nl-NL', { timeZone: AMS, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(t));
}
const kort = (tekst, n = 110) => (tekst.length > n ? `${tekst.slice(0, n - 1).trimEnd()}…` : tekst);

// De stop waar de monteur nu mee bezig is: daar hangt een nieuw bericht aan, tenzij hij de verwijzing weghaalt.
function bezigeStop() {
  const d = staat.vandaag;
  if (d?.rit?.status !== 'onderweg') return null;
  return d.stops.find(s => s.status === 'aangekomen') || d.stops.find(s => s.status === 'onderweg') || null;
}
const overStop = () => { const s = bezigeStop(); return s && s.id !== overUit ? s : null; };

// Het gesprek blijft aan het laatste bericht "plakken" zolang de monteur niet zelf omhoog heeft geschoven.
let plak = true;
const bijBodem = (speling = 60) => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - speling;
function naarBodem() {
  if (staat.tab !== 'berichten') return;
  plak = true;
  window.scrollTo(0, document.documentElement.scrollHeight);
  if (nieuwKnop) nieuwKnop.hidden = true;
}
function zetOngelezen(n) { staat.ongelezen = n; acties.zetTeller?.(n); }
function pasVeld() { veld.style.height = 'auto'; veld.style.height = `${Math.min(veld.scrollHeight + 2, 132)}px`; }
function zetFout(tekst) { foutEl.replaceChildren(tekst ? h('div', { class: 'melding fout' }, tekst) : ''); }

export function bouwBerichten(p) {
  paneel = p;
  gesprekEl = h('div', { class: 'm-gesprek', role: 'log', 'aria-label': 'Gesprek met kantoor', 'aria-live': 'polite' });
  veld = h('textarea', { rows: 1, placeholder: 'Typ een bericht', 'aria-label': 'Bericht aan kantoor', enterkeyhint: 'send', maxlength: MAX, autocomplete: 'off' });
  veld.value = lees('imjf-concept') || '';
  veld.addEventListener('input', () => { pasVeld(); zetFout(''); veld.value ? schrijf('imjf-concept', veld.value) : wis('imjf-concept'); });
  // Met een toetsenbord verstuurt Enter; Shift+Enter geeft een nieuwe regel.
  veld.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); verstuur(veld.value, true); } });
  overEl = h('div', { class: 'm-over', hidden: true });
  foutEl = h('div', { role: 'alert' });
  nieuwKnop = h('button', { type: 'button', class: 'm-nieuw', hidden: true, onclick: naarBodem }, 'Nieuw bericht', icoon('pijl'));
  const schrijfEl = h('div', { class: 'm-schrijf' },
    nieuwKnop, foutEl, overEl,
    h('div', { class: 'm-snel', role: 'group', 'aria-label': 'Snelle antwoorden' }, SNEL.map(t => h('button', { type: 'button', onclick: () => verstuur(t) }, t))),
    h('form', { class: 'm-invoer', onsubmit: e => { e.preventDefault(); verstuur(veld.value, true); veld.focus(); } },
      veld, h('button', { class: 'primair m-stuur', 'aria-label': 'Verstuur het bericht' }, icoon('stuur'))));
  paneel.replaceChildren(h('div', { class: 'm-tabkop m-gesprekkop' }, h('h1', {}, 'Berichten'), h('p', { class: 'zacht' }, 'Kantoor')), gesprekEl, schrijfEl);
  // De balk met het invoerveld staat vast onder in beeld; het gesprek houdt er precies zoveel ruimte voor vrij.
  if (window.ResizeObserver) new ResizeObserver(() => { if (!schrijfEl.offsetHeight) return; document.body.style.setProperty('--schrijf', `${schrijfEl.offsetHeight}px`); if (plak) naarBodem(); }).observe(schrijfEl);
  window.addEventListener('scroll', () => { if (staat.tab !== 'berichten') return; plak = bijBodem(); if (plak) nieuwKnop.hidden = true; }, { passive: true });
}

/** Alles vergeten (bij uitloggen), zodat een volgende monteur op dit toestel niets van de vorige ziet. */
export function wisBerichten() {
  berichten = null; laadFout = ''; bewaardVan = ''; versturen = []; hoogsteKantoor = null; overUit = null; getekend = ''; eersteKeerOpen = true;
  // Een concept blijft staan als alleen de login verliep; bij uitloggen is het op het toestel al gewist.
  if (veld) { veld.value = lees('imjf-concept') || ''; pasVeld(); }
  gesprekEl?.replaceChildren();
}

/** Het tabblad gaat open: het gesprek ophalen, onderaan beginnen en de berichten van kantoor als gelezen melden. */
export function openBerichten() {
  tekenOver();
  tekenBerichten();
  plak = true;
  requestAnimationFrame(() => { pasVeld(); naarBodem(); });
  haalBerichten();
}

function tekenOver() {
  if (!overEl) return;
  const s = overStop();
  overEl.hidden = !s;
  if (s) overEl.replaceChildren(h('span', {}, 'Over ', h('strong', {}, s.klant_naam)),
    h('button', { type: 'button', 'aria-label': `Niet over ${s.klant_naam}: de verwijzing weghalen`, onclick: () => { overUit = s.id; tekenOver(); } }, icoon('kruis')));
}

function bel(b) {
  const mij = b.van !== 'kantoor';
  const wie = mij ? null : (b.afzender && b.afzender !== 'Beheer' ? `${b.afzender} (kantoor)` : 'Kantoor');
  const onder = b.wacht || [wie, b.tijd ? tijdTekst(b.tijd) : null, b.gelezenTekst].filter(Boolean).join(' · ');
  const stop = b.werkorder?.klant_naam ? staat.vandaag?.stops.find(s => s.id === b.werkorder.id) : null;
  return h('div', { class: `m-bel ${mij ? 'van-mij' : 'van-kantoor'} ${b.wacht ? 'm-wacht' : ''}` },
    h('span', { class: 'alleen-lezer' }, mij ? 'Jij: ' : `${wie}: `),
    b.werkorder?.klant_naam
      ? (stop ? h('button', { type: 'button', class: 'm-belover', onclick: () => acties.naarStop(stop.id) }, 'Over ', h('strong', {}, b.werkorder.klant_naam))
        : h('span', { class: 'm-belover' }, 'Over ', h('strong', {}, b.werkorder.klant_naam)))
      : null,
    h('p', {}, b.tekst),
    h('span', { class: 'm-beltijd' }, onder));
}

/** Tekent het gesprek opnieuw als er iets veranderd is: een nieuw bericht, een gelezen bericht of de wachtrij. */
export function tekenBerichten() {
  if (!gesprekEl) return;
  tekenOver();
  const wacht = wachtrij().filter(w => w.pad === BERICHT_PAD);
  const sleutel = JSON.stringify([berichten?.map(b => [b.id, b.gelezen]), versturen.map(v => v.nr), wacht.map(w => w.body?.tekst), laadFout, bewaardVan, dagSleutel(Date.now())]);
  if (sleutel === getekend) return;
  getekend = sleutel;
  const rijen = [];
  if (berichten == null) rijen.push(h('p', { class: 'zacht m-gesprekleeg' }, laadFout || 'Het gesprek wordt geladen...'));
  else {
    let dag = null;
    // "Gelezen" staat alleen onder het laatste eigen bericht dat kantoor heeft gezien.
    const laatstGelezen = berichten.findLast?.(b => b.van !== 'kantoor' && b.gelezen)?.id;
    for (const b of berichten) {
      const s = dagSleutel(b.tijd);
      if (s !== dag) { dag = s; rijen.push(h('div', { class: 'm-dagkop' }, h('span', {}, dagTekst(b.tijd)))); }
      rijen.push(bel({ ...b, gelezenTekst: b.id === laatstGelezen ? 'gelezen' : null }));
    }
    if (!berichten.length && !wacht.length && !versturen.length) rijen.push(h('p', { class: 'zacht m-gesprekleeg' }, 'Nog geen berichten. Stel je vraag aan kantoor, of tik op een van de snelle antwoorden.'));
  }
  if (bewaardVan) rijen.push(h('p', { class: 'zacht klein m-gesprekoud' }, `Geen verbinding. Je ziet het gesprek van ${bewaardVan}.`));
  const naam = id => staat.vandaag?.stops.find(s => s.id === id)?.klant_naam;
  for (const v of versturen) rijen.push(bel({ van: 'monteur', tekst: v.tekst, werkorder: v.werkorder, wacht: 'Versturen...' }));
  for (const w of wacht) rijen.push(bel({ van: 'monteur', tekst: w.body?.tekst || '', werkorder: w.body?.werkorder_id ? { id: w.body.werkorder_id, klant_naam: naam(w.body.werkorder_id) } : null, wacht: 'Wacht op verbinding' }));
  gesprekEl.replaceChildren(...rijen);
  if (plak) naarBodem();
}

/** Haalt het gesprek op. Een nieuw bericht van kantoor geeft een melding bovenin als de monteur ergens anders kijkt. */
export function haalBerichten() {
  if (!staat.ingelogd) return Promise.resolve();
  haalBezig = haalBezig || (async () => {
    try {
      const r = await api('/monteur/berichten');
      if (!staat.ingelogd) return;
      berichten = r.berichten || []; laadFout = ''; bewaardVan = '';
      // Het gesprek blijft op het toestel staan, zodat het zonder bereik te lezen is.
      schrijf('imjf-gesprek', { tijd: Date.now(), berichten });
      const kantoor = berichten.filter(b => b.van === 'kantoor');
      const nieuw = hoogsteKantoor == null ? [] : kantoor.filter(b => b.id > hoogsteKantoor);
      hoogsteKantoor = Math.max(hoogsteKantoor ?? 0, kantoor.at(-1)?.id ?? 0);
      zetOngelezen(r.ongelezen || 0);
      const kijkt = staat.tab === 'berichten' && !document.hidden;
      tekenBerichten();
      if (kijkt) {
        if (eersteKeerOpen) { eersteKeerOpen = false; naarBodem(); }
        else if (nieuw.length && !plak) nieuwKnop.hidden = false;
        if (r.ongelezen) meldGelezen();
      } else if (nieuw.length) {
        topmelding({ kop: nieuw.length === 1 ? 'Bericht van kantoor' : `${nieuw.length} berichten van kantoor`, tekst: kort(nieuw.at(-1).tekst), beeld: 'praat', actie: () => acties.naarTab('berichten') });
      }
    } catch (e) {
      if (e.status === 401) return acties.toonLogin();
      if (berichten != null) return;
      const oud = lees('imjf-gesprek');
      if (Array.isArray(oud?.berichten) && (!e.status || e.status >= 500)) {
        berichten = oud.berichten; bewaardVan = klokTekst(oud.tijd);
        hoogsteKantoor = Math.max(hoogsteKantoor ?? 0, berichten.filter(b => b.van === 'kantoor').at(-1)?.id ?? 0);
      } else laadFout = e.status && e.status < 500 ? e.message : 'Geen verbinding. Het gesprek komt zodra je weer bereik hebt.';
      tekenBerichten();
    }
  })().finally(() => { haalBezig = null; });
  return haalBezig;
}

async function meldGelezen() {
  try { await api('/monteur/berichten/gelezen', { method: 'POST' }); zetOngelezen(0); } catch { /* de volgende keer opnieuw */ }
}

// De tekst van een bericht dat niet weg kon gaat terug in het invoerveld: er gaat niets verloren.
function terugInVeld(tekst) {
  veld.value = veld.value.trim() ? `${tekst}\n${veld.value}` : tekst;
  schrijf('imjf-concept', veld.value);
  pasVeld();
}

async function verstuur(ruw, vanVeld = false) {
  const tekst = String(ruw || '').trim();
  if (!tekst) return;
  if (tekst.length > MAX) return zetFout(`Je bericht is te lang: hooguit ${MAX} tekens.`);
  zetFout('');
  const stop = overStop();
  const body = { tekst, ...(stop ? { werkorder_id: stop.id } : {}) };
  if (vanVeld) { veld.value = ''; wis('imjf-concept'); pasVeld(); }
  // Staat er al iets te wachten op verbinding, dan sluit dit bericht achteraan; verversen probeert de wachtrij te legen.
  if (wachtrij().length) {
    if (zetInWachtrij({ pad: BERICHT_PAD, body })) { tekenBerichten(); naarBodem(); alertje('Bewaard op je telefoon. Je bericht wordt verstuurd zodra je bereik hebt.'); acties.laad(); }
    else { terugInVeld(tekst); alertje('Niet verstuurd: je bericht kon niet worden bewaard. Het staat nog in het invoerveld.', 'let-op'); }
    return;
  }
  const bezig = { nr: ++volgnr, tekst, werkorder: stop ? { id: stop.id, klant_naam: stop.klant_naam } : null };
  versturen.push(bezig); tekenBerichten(); naarBodem();
  let fout = null;
  try { await api(BERICHT_PAD, { body }); } catch (e) { fout = e; }
  versturen = versturen.filter(v => v !== bezig);
  if (!fout) { await haalBerichten(); tekenBerichten(); naarBodem(); return; }
  if (fout.status === 401) { terugInVeld(tekst); tekenBerichten(); return acties.toonLogin(); }
  if (wachtEven(fout) && zetInWachtrij({ pad: BERICHT_PAD, body })) {
    tekenBerichten(); naarBodem();
    alertje('Geen verbinding. Je bericht is bewaard en wordt verstuurd zodra je bereik hebt.');
    acties.tekenVandaag?.();
    return;
  }
  terugInVeld(tekst); tekenBerichten();
  alertje(fout.status && !wachtEven(fout) ? `Niet verstuurd: ${fout.message}` : 'Niet verstuurd: geen verbinding. Je bericht staat nog in het invoerveld.', 'let-op');
}
