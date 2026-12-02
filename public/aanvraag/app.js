// v2: het aanvraagformulier (/), de voordeur van IkMaakJeFiets. Een formulier in vier stappen (service, fiets, gegevens,
// controleren) en daarna een bevestiging met het aanvraagnummer en de link naar de statuspagina.
// - De tussenstand staat in sessionStorage (geen bestanden; wel de concept-id waaronder de bestanden al op de server staan),
//   zodat verversen niets kost. Na het indienen blijft alleen de bevestiging staan.
// - Een ingelogde klant (cookie `klant`) krijgt zijn gegevens en fietsen voorgesteld; /?fiets=<id> kiest die fiets vooraf.
//   Wie de klant is bepaalt de server uit de sessie, nooit uit dit formulier.
// - Server: src/routes/aanvraag.js. Teksten (Nederlands en Engels): /aanvraag/teksten.js. Opmaak: "== v2 aanvraag ==" in stijl.css.
import { api, h, merk, paginaKop, stappenbalk, veld, keuzekaarten, toast, bevestig, bestandskiezer, icoon, euro } from '/gedeeld.js';
import { teksten, beginTaal, bewaarTaal, regelTekst } from '/aanvraag/teksten.js';

const OPSLAG = 'imjf-aanvraag-v1';
const MAX_FIETSEN = 10, MAX_BESTANDEN = 12;
const TYPES = ['stadsfiets', 'e-bike', 'bakfiets', 'racefiets', 'mountainbike', 'kinderfiets', 'vouwfiets', 'speed pedelec', 'anders'];
const MERKEN = ['Gazelle', 'Batavus', 'Sparta', 'Cortina', 'VanMoof', 'Veloretti', 'Babboe', 'Urban Arrow', 'Bakfiets.nl', 'Riese & Müller', 'Stromer',
  'QWIC', 'Cube', 'Giant', 'Trek', 'Specialized', 'Cannondale', 'Koga', 'Union', 'Pointer', 'Popal', 'Brompton', 'Cowboy', 'Amslod', 'Ampler'];
const app = document.getElementById('app');

const willekeurig = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''));
const nieuweFiets = () => ({ sleutel: willekeurig().slice(0, 10), fiets_id: null, merk: '', model: '', type: '', klacht: '', bijlagen: [] });
const nieuweStand = () => ({
  versie: 1, stap: 0, concept: willekeurig(), taal: beginTaal(), soort: null, postcode: '', huisnummer: '', straat: '', plaats: '', fast_lane: false,
  fietsen: [nieuweFiets()], naam: '', email: '', telefoon: '', zakelijk: false, bedrijfsnaam: '', opmerking: '', code_invoer: '', kortingscode: '',
  whatsapp: false, akkoord: false, klaar: null,
});
function laadStand() {
  try {
    const x = JSON.parse(sessionStorage.getItem(OPSLAG) || 'null');
    if (x?.versie !== 1 || !/^[A-Za-z0-9_-]{16,64}$/.test(x.concept || '')) return null;
    if (x.klaar) return /^[a-f0-9]{32}$/.test(x.klaar.token || '') ? x : null; // alleen de bevestiging
    if (!Array.isArray(x.fietsen) || !x.fietsen.length) return null;
    x.stap = Math.max(0, Math.min(3, Number(x.stap) || 0));
    return x;
  } catch { return null; }
}
const bewaar = () => { try { sessionStorage.setItem(OPSLAG, JSON.stringify(s)); } catch { /* privémodus: dan maar zonder */ } };

let s = laadStand() || nieuweStand();
const vraagTaal = new URLSearchParams(location.search).get('taal');
if (vraagTaal === 'en' || vraagTaal === 'nl') s.taal = vraagTaal;
let T = teksten(s.taal);
let huisstijl = null, ik = null;
let gebied = null;          // laatste uitkomst van /adres of /prijs voor de keuze in stap 1: { sleutel, gevonden, straat, plaats, indicatie }
let gebiedBezig = null;     // de lopende controle (Promise)
let gebiedFout = null;
let bezig = false;          // indienen loopt
let indienFout = null;

// ---- Hulpjes -----------------------------------------------------------------------------------------------------
const schoonPc = pc => String(pc || '').replace(/\s/g, '').toUpperCase();
const pcGeldig = pc => /^\d{4}[A-Z]{2}$/.test(schoonPc(pc));
const pcNetjes = pc => { const p = schoonPc(pc); return /^\d{4}[A-Z]{2}$/.test(p) ? `${p.slice(0, 4)} ${p.slice(4)}` : String(pc || ''); };
const nrGeldig = nr => /^\d{1,5}(\s?[-/]?\s?[A-Za-z0-9]{1,6})?$/.test(String(nr || '').trim());
const telGeldig = t => /^\+?\d{8,15}$/.test(String(t || '').replace(/[\s().-]/g, ''));
const mailGeldig = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim());
const metAdres = () => s.soort && s.soort !== 'werkplaats';
const ingelogd = () => !!ik?.klant;
const foutTekst = e => (e?.status === 429 ? T('te_veel') : e?.status ? e.message : T('fout_verbinding'));
const grootte = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} kB`);
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || (f.type ? T('types')[f.type] || f.type : '');
const kop = (begin, nadruk, oogje = null) => [oogje ? h('p', { class: 'oogje' }, oogje) : null,
  h('h1', { tabindex: '-1', class: 'aanv-h1' }, begin, ' ', h('em', {}, nadruk))];
const gebiedSleutel = () => `${s.soort}|${schoonPc(s.postcode)}|${String(s.huisnummer).trim().toUpperCase()}`;

/** Een vinkvak met label (voor zakelijk, Fast Lane, toestemmingen). */
function vinkvak({ tekst, aan, opWissel, naam, extra = null, klasse = '' }) {
  const invoer = h('input', { type: 'checkbox', name: naam, checked: aan, onchange: e => opWissel(e.target.checked) });
  const fout = h('p', { class: 'v2-veld-fout', role: 'alert' });
  const el = h('div', { class: `aanv-vink ${klasse}`.trim() }, h('label', {}, invoer, h('span', { class: 'aanv-vink-tekst' }, tekst), extra), fout);
  el.invoer = invoer;
  el.zetFout = t => { fout.textContent = t || ''; el.classList.toggle('met-fout', !!t); invoer.setAttribute('aria-invalid', t ? 'true' : 'false'); };
  return el;
}
/** Een veld dat zijn waarde meteen in de stand zet. */
function invoerVeld(sleutel, opties) {
  const v = veld({ naam: sleutel, waarde: s[sleutel] ?? '', ...opties });
  v.invoer.addEventListener('input', () => { s[sleutel] = v.invoer.value; v.zetFout(null); bewaar(); });
  return v;
}

// ---- Laden -------------------------------------------------------------------------------------------------------
async function start() {
  huisstijl = await merk();
  try { ik = await api('/aanvraag/ik'); } catch { ik = null; }
  if (ik?.klant) stelKlantVoor();
  history.replaceState({ stap: s.stap }, '');
  teken();
  if (!s.klaar && s.soort) controleerGebied();
}

/** Een ingelogde klant: lege velden aanvullen uit het account; ?fiets=<id> kiest die fiets vooraf (alleen een eigen fiets). */
function stelKlantVoor() {
  const k = ik.klant;
  for (const [veldNaam, waarde] of [['naam', k.naam], ['email', k.email], ['telefoon', k.telefoon], ['bedrijfsnaam', k.bedrijfsnaam]]) if (!s[veldNaam] && waarde) s[veldNaam] = waarde;
  if (k.zakelijk) s.zakelijk = true;
  if (!s.postcode && k.postcode) { s.postcode = pcNetjes(k.postcode); s.huisnummer = k.huisnummer || ''; s.straat = k.straat || ''; s.plaats = k.plaats || ''; }
  if (k.whatsapp_toestemming) s.whatsapp = true;
  if (!new URLSearchParams(location.search).get('taal') && (k.taal === 'en' || k.taal === 'nl') && !sessionStorage.getItem(OPSLAG)) { s.taal = k.taal; T = teksten(s.taal); }
  const gevraagd = Number(new URLSearchParams(location.search).get('fiets'));
  const eigen = ik.fietsen.find(f => f.id === gevraagd);
  if (eigen && !s.fietsen.some(f => f.fiets_id === eigen.id)) {
    const leeg = s.fietsen.find(f => !f.fiets_id && !f.merk && !f.model && !f.klacht && !f.bijlagen.length);
    const doel = leeg || (s.fietsen.length < MAX_FIETSEN ? (s.fietsen.push(nieuweFiets()), s.fietsen.at(-1)) : null);
    if (doel) kiesEigenFiets(doel, eigen);
  }
  bewaar();
}
function kiesEigenFiets(f, eigen) {
  f.fiets_id = eigen ? eigen.id : null;
  f.merk = eigen?.merk || ''; f.model = eigen?.model || '';
  f.type = eigen && TYPES.includes(String(eigen.type || '').toLowerCase()) ? String(eigen.type).toLowerCase() : '';
}

// ---- Het servicegebied en de prijs --------------------------------------------------------------------------------
let gebiedTimer = null;
/** Controleert postcode en huisnummer (of, bij de werkplaats, alleen de prijzen). Werkt de uitkomst op het scherm bij. */
function controleerGebied({ meteen = true } = {}) {
  clearTimeout(gebiedTimer);
  gebiedFout = null;
  if (!s.soort) return null;
  if (metAdres() && (!pcGeldig(s.postcode) || !nrGeldig(s.huisnummer))) { gebied = null; toonGebied(); return null; }
  const sleutel = gebiedSleutel();
  if (gebied?.sleutel === sleutel) { toonGebied(); return Promise.resolve(gebied); }
  const doe = async () => {
    const vraag = metAdres()
      ? api('/aanvraag/adres', { body: { soort: s.soort, postcode: s.postcode, huisnummer: s.huisnummer, fast_lane: true } })
      : api('/aanvraag/prijs', { body: { soort: s.soort, fast_lane: true } }).then(indicatie => ({ gevonden: false, indicatie }));
    gebiedBezig = vraag;
    toonGebied();
    try {
      const uit = await vraag;
      if (sleutel !== gebiedSleutel()) return gebied; // intussen iets anders ingetikt
      gebied = { sleutel, ...uit };
      if (uit.gevonden) { s.straat = uit.straat; s.plaats = uit.plaats; }
      if (!uit.indicatie.fast_lane_mogelijk) s.fast_lane = false;
      bewaar();
    } catch (e) {
      if (sleutel === gebiedSleutel()) { gebied = null; gebiedFout = foutTekst(e); }
    } finally {
      if (gebiedBezig === vraag) gebiedBezig = null;
      toonGebied();
    }
    return gebied;
  };
  if (meteen) return doe();
  return new Promise(klaar => { gebiedTimer = setTimeout(() => klaar(doe()), 450); });
}
const regelBedrag = (indicatie, code) => indicatie?.regels.find(r => r.code === code)?.bedrag_cent ?? null;

// Het vak onder de postcode (en de Fast Lane-keuze) wordt los bijgewerkt, zodat de cursor in het veld blijft staan.
let gebiedVak = null, fastLaneVak = null;
function toonGebied() {
  if (gebiedVak) gebiedVak.replaceChildren(...gebiedInhoud());
  if (fastLaneVak) fastLaneVak.replaceChildren(...fastLaneInhoud());
}
function gebiedInhoud() {
  if (!metAdres()) return [];
  if (gebiedBezig) return [h('p', { class: 'aanv-gebied bezig' }, h('span', { class: 'aanv-draai', 'aria-hidden': 'true' }), T('adres_zoeken'))];
  if (gebiedFout) return [h('p', { class: 'aanv-gebied fout' }, icoon('info'), gebiedFout)];
  if (!gebied) return [];
  const i = gebied.indicatie;
  if (!i.in_gebied) {
    return [h('div', { class: 'aanv-gebied buiten' },
      h('p', { class: 'aanv-gebied-kop' }, icoon('info'), T('buiten_kop')),
      h('p', {}, T('buiten_tekst')),
      h('button', { type: 'button', class: 'primair', onclick: () => kiesSoort('werkplaats', true) }, icoon('werkplaats'), T('buiten_knop')))];
  }
  const regels = i.regels.filter(r => r.code !== 'fast_lane' && r.code !== 'korting');
  return [h('div', { class: 'aanv-gebied goed' },
    h('p', { class: 'aanv-gebied-kop' }, icoon('vink'), T('adres_in_gebied')),
    gebied.gevonden ? h('p', { class: 'aanv-gebied-adres' }, `${gebied.straat} ${s.huisnummer.trim()}, ${gebied.plaats}`) : h('p', { class: 'aanv-gebied-adres let-op' }, T('adres_niet_gevonden')),
    h('dl', { class: 'aanv-gebied-prijs' }, regels.map(r => [h('dt', {}, regelTekst(r, s.taal)), h('dd', {}, euro(r.bedrag_cent))])))];
}
function fastLaneInhoud() {
  if (!s.soort) return [];
  const i = gebied?.sleutel === gebiedSleutel() ? gebied.indicatie : null;
  if (!i || !i.in_gebied) return [];
  if (!i.fast_lane_mogelijk) return [h('p', { class: 'zacht klein aanv-fl-niet' }, T('fast_lane_niet'))];
  const prijs = regelBedrag(i, 'fast_lane');
  return [vinkvak({ naam: 'fast_lane', aan: s.fast_lane, klasse: 'aanv-fastlane', opWissel: aan => { s.fast_lane = aan; bewaar(); },
    tekst: [h('strong', {}, icoon('bliksem'), T('fast_lane')), h('span', { class: 'zacht' }, T('fast_lane_tekst'))],
    extra: prijs != null ? h('span', { class: 'aanv-vink-prijs' }, `+ ${euro(prijs)}`) : null })];
}

function kiesSoort(soort, opnieuw = false) {
  s.soort = soort;
  bewaar();
  if (opnieuw) { teken(); app.querySelector('.v2-keuze input:checked')?.focus(); }
  else { werkStap1Bij(); }
  controleerGebied();
}

// ---- Tekenen -----------------------------------------------------------------------------------------------------
function taalKnop() {
  return h('button', { type: 'button', class: 'mini aanv-taal', lang: T('taal_wissel_lang'), onclick: () => {
    s.taal = s.taal === 'en' ? 'nl' : 'en'; T = teksten(s.taal); bewaarTaal(s.taal); bewaar(); teken();
  } }, icoon('info', { klasse: 'aanv-wereld' }), T('taal_wissel'));
}

function teken() {
  document.documentElement.lang = s.taal;
  document.title = s.taal === 'en' ? 'Request a repair · IkMaakJeFiets' : 'Reparatie aanvragen · IkMaakJeFiets';
  gebiedVak = fastLaneVak = null;
  const kopEl = paginaKop({ merk: huisstijl, wie: ik?.klant?.naam || null, extra: taalKnop() });
  if (s.klaar) { app.replaceChildren(kopEl, bevestiging()); return; }
  const stappen = [stap1, stap2, stap3, stap4];
  app.replaceChildren(kopEl, stappenbalk(T('stappen'), s.stap), h('form', { class: 'aanv-form', novalidate: true, onsubmit: e => { e.preventDefault(); verder(); } },
    ...stappen[s.stap](), voet()));
}

function voet() {
  const laatste = s.stap === 3;
  return h('div', { class: 'aanv-voet' },
    s.stap > 0 ? h('button', { type: 'button', class: 'aanv-terug', onclick: () => naarStap(s.stap - 1) }, h('span', { 'aria-hidden': 'true' }, '←'), T('terug')) : null,
    h('button', { type: 'submit', class: 'primair aanv-verder', disabled: bezig, 'aria-busy': bezig ? 'true' : null },
      bezig ? T('bezig') : laatste ? T('versturen') : T('volgende'), bezig ? null : h('span', { 'aria-hidden': 'true' }, '→')));
}

function naarStap(n, { geschiedenis = true } = {}) {
  s.stap = n; bewaar();
  if (geschiedenis) history.pushState({ stap: n }, '');
  teken();
  scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  app.querySelector('h1')?.focus({ preventScroll: true });
}
addEventListener('popstate', e => {
  const n = Number(e.state?.stap);
  if (s.klaar || !Number.isInteger(n)) return;
  if (n <= s.stap) naarStap(n, { geschiedenis: false });
  else history.replaceState({ stap: s.stap }, '');
});

// ---- Stap 1: service ---------------------------------------------------------------------------------------------
let stap1Onder = null;
function stap1() {
  const kaarten = keuzekaarten({ naam: 'soort', waarde: s.soort, label: T('stappen')[0], opKeuze: w => kiesSoort(w), opties: [
    { waarde: 'op_locatie', titel: T('soort_op_locatie'), tekst: T('soort_op_locatie_tekst'), icoon: 'locatie' },
    { waarde: 'ophalen_brengen', titel: T('soort_ophalen_brengen'), tekst: T('soort_ophalen_brengen_tekst'), icoon: 'bus' },
    { waarde: 'werkplaats', titel: T('soort_werkplaats'), tekst: T('soort_werkplaats_tekst'), icoon: 'werkplaats' },
  ] });
  stap1Onder = h('div', { class: 'aanv-stap1-onder' });
  const fout = h('p', { class: 'v2-veld-fout aanv-soort-fout', role: 'alert', id: 'aanv-soort-fout' });
  const el = [h('section', { class: 'held aanv-held' }, ...kop(T('s1_kop'), T('s1_nadruk'), T('stap_van', 1, 4)), h('p', { class: 'aanv-intro' }, T('s1_intro')), kaarten, fout, stap1Onder)];
  werkStap1Bij();
  return el;
}
function werkStap1Bij() {
  if (!stap1Onder) return;
  app.querySelector('.aanv-soort-fout')?.replaceChildren();
  const delen = [];
  if (metAdres()) {
    const pc = veld({ label: T('postcode'), naam: 'postcode', waarde: s.postcode, verplicht: true, autocomplete: 'postal-code', inputmode: 'text', maxlength: 7, autocapitalize: 'characters', spellcheck: 'false', placeholder: '1094 HH' });
    const nr = veld({ label: T('huisnummer'), naam: 'huisnummer', waarde: s.huisnummer, verplicht: true, autocomplete: 'off', inputmode: 'text', maxlength: 12, placeholder: '20' });
    pc.invoer.addEventListener('input', () => { s.postcode = pc.invoer.value; pc.zetFout(null); bewaar(); controleerGebied({ meteen: false }); });
    pc.invoer.addEventListener('blur', () => { if (pcGeldig(s.postcode)) { s.postcode = pcNetjes(s.postcode); pc.invoer.value = s.postcode; bewaar(); } });
    nr.invoer.addEventListener('input', () => { s.huisnummer = nr.invoer.value; nr.zetFout(null); bewaar(); controleerGebied({ meteen: false }); });
    gebiedVak = h('div', { class: 'aanv-gebied-vak', 'aria-live': 'polite' });
    delen.push(h('div', { class: 'aanv-adreskaart' }, h('div', { class: 'aanv-rij aanv-rij-pc' }, pc, nr), gebiedVak));
  } else if (s.soort === 'werkplaats') {
    gebiedVak = null;
    delen.push(h('div', { class: 'aanv-adreskaart aanv-werkplaats-uitleg' }, icoon('werkplaats'), h('p', {}, T('werkplaats_uitleg'))));
  }
  fastLaneVak = h('div', { class: 'aanv-fl-vak', 'aria-live': 'polite' });
  delen.push(fastLaneVak);
  stap1Onder.replaceChildren(...delen);
  toonGebied();
}

async function controleerStap1() {
  const fouten = [];
  if (!s.soort) {
    const f = app.querySelector('.aanv-soort-fout'); if (f) f.textContent = T('fout_soort');
    return app.querySelector('.v2-keuze input');
  }
  if (!metAdres()) { await controleerGebied(); return null; }
  const [pc, nr] = ['postcode', 'huisnummer'].map(n => app.querySelector(`[name=${n}]`)?.closest('.v2-veld'));
  if (!pcGeldig(s.postcode)) { pc?.zetFout(T('fout_postcode')); fouten.push(pc?.invoer); }
  if (!nrGeldig(s.huisnummer)) { nr?.zetFout(T('fout_huisnummer')); fouten.push(nr?.invoer); }
  if (fouten.length) return fouten[0];
  const g = await controleerGebied();
  if (!g) return pc?.invoer;
  if (!g.indicatie.in_gebied) { toast(T('fout_buiten'), { soort: 'fout' }); return app.querySelector('.aanv-gebied.buiten button'); }
  return null;
}

// ---- Stap 2: fietsen ---------------------------------------------------------------------------------------------
function stap2() {
  const lijst = h('div', { class: 'aanv-fietsen' }, s.fietsen.map((f, i) => fietsKaart(f, i)));
  const erbij = h('button', { type: 'button', class: 'aanv-fiets-erbij', disabled: s.fietsen.length >= MAX_FIETSEN, onclick: () => {
    s.fietsen.push(nieuweFiets()); bewaar(); teken();
    const kaarten = app.querySelectorAll('.aanv-fiets');
    const laatste = kaarten[kaarten.length - 1];
    laatste?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    laatste?.querySelector('h2')?.focus({ preventScroll: true });
  } }, h('span', { class: 'aanv-plus', 'aria-hidden': 'true' }, '+'), T('fiets_erbij'));
  return [h('div', { class: 'aanv-kop' }, ...kop(T('s2_kop'), T('s2_nadruk')), h('p', { class: 'zacht' }, T('s2_intro'))), lijst,
    erbij, s.fietsen.length >= MAX_FIETSEN ? h('p', { class: 'zacht klein' }, T('fiets_max', MAX_FIETSEN)) : null,
    h('datalist', { id: 'aanv-merken' }, MERKEN.map(m => h('option', { value: m })))];
}

function fietsKaart(f, i) {
  const meer = s.fietsen.length > 1;
  const kaart = h('section', { class: 'kaart aanv-fiets', 'data-sleutel': f.sleutel, 'aria-labelledby': `aanv-fiets-${f.sleutel}` });
  const kopRij = h('div', { class: 'aanv-fiets-kop' },
    h('h2', { id: `aanv-fiets-${f.sleutel}`, tabindex: '-1' }, T('fiets_n', i + 1)),
    meer ? h('button', { type: 'button', class: 'mini gevaar', onclick: () => haalFietsWeg(f, i) }, icoon('kruis'), h('span', { class: 'alleen-lezer' }, T('fiets_weg', i + 1)), h('span', { 'aria-hidden': 'true' }, T('fiets_weg_ja'))) : null);
  kaart.append(kopRij);

  // Een ingelogde klant kiest uit zijn eigen fietsen (of een andere).
  const eigen = ik?.fietsen || [];
  if (eigen.length) {
    const kies = w => { kiesEigenFiets(f, w === 'anders' ? null : eigen.find(x => String(x.id) === w)); bewaar(); kaart.replaceWith(fietsKaart(f, i)); };
    kaart.append(h('fieldset', { class: 'aanv-eigen' }, h('legend', {}, T('jouw_fietsen')),
      h('div', { class: 'aanv-pillen' },
        eigen.map(e => pil(`eigen-${f.sleutel}`, String(e.id), fietsNaam(e) || T('fiets_n', ''), f.fiets_id === e.id, kies)),
        pil(`eigen-${f.sleutel}`, 'anders', T('andere_fiets'), !f.fiets_id, kies))));
  }
  if (!f.fiets_id) {
    const merk = veld({ label: T('merk'), naam: `merk-${i}`, waarde: f.merk, verplicht: false, list: 'aanv-merken', autocomplete: 'off', maxlength: 80, hulp: T('merk_hulp') });
    const model = veld({ label: T('model'), naam: `model-${i}`, waarde: f.model, verplicht: false, autocomplete: 'off', maxlength: 80 });
    merk.invoer.addEventListener('input', () => { f.merk = merk.invoer.value; merk.zetFout(null); bewaar(); });
    model.invoer.addEventListener('input', () => { f.model = model.invoer.value; bewaar(); });
    const typeFout = h('p', { class: 'v2-veld-fout', role: 'alert' });
    const types = h('fieldset', { class: 'aanv-types' }, h('legend', {}, T('type')),
      h('div', { class: 'aanv-pillen' }, TYPES.map(t => pil(`type-${f.sleutel}`, t, T('types')[t], f.type === t, w => { f.type = w; typeFout.textContent = ''; bewaar(); }))), typeFout);
    merk.classList.add('aanv-merk');
    kaart.append(h('div', { class: 'aanv-rij' }, merk, model), types);
  }
  const klacht = veld({ label: T('klacht'), naam: `klacht-${i}`, type: 'textarea', waarde: f.klacht, verplicht: true, hulp: T('klacht_hulp'), maxlength: 2000, rows: 4 });
  klacht.invoer.addEventListener('input', () => { f.klacht = klacht.invoer.value; klacht.zetFout(null); bewaar(); });
  klacht.classList.add('aanv-klacht');
  kaart.append(klacht, fotoVak(f));
  return kaart;
}
function pil(naam, waarde, tekst, aan, opKeuze) {
  return h('label', { class: 'aanv-pil' }, h('input', { type: 'radio', name: naam, value: waarde, checked: aan, onchange: () => opKeuze(waarde) }), h('span', {}, tekst));
}

const totaalBestanden = () => s.fietsen.reduce((n, f) => n + f.bijlagen.length, 0);
function fotoVak(f) {
  const lijst = h('ul', { class: 'v2-bestanden aanv-bijlagen' });
  const vul = () => lijst.replaceChildren(...f.bijlagen.map(b => bijlageRij(f, b, vul)));
  vul();
  const kiezer = bestandskiezer({
    uploadUrl: `/api/aanvraag/upload?concept=${encodeURIComponent(s.concept)}`, max: Math.max(0, MAX_BESTANDEN - totaalBestanden()), tekst: T('fotos_knop'),
    opGeupload: b => { f.bijlagen.push({ id: b.id, soort: b.soort, mime: b.mime, naam: b.naam, grootte: b.grootte }); bewaar(); vul(); },
  });
  return h('div', { class: 'aanv-fotos' }, h('p', { class: 'aanv-label' }, T('fotos')), h('p', { class: 'v2-veld-hulp' }, T('fotos_hulp')), lijst, kiezer);
}
function bijlageRij(f, b, vul) {
  const beeld = b.soort === 'foto' && b.mime !== 'image/heic'
    ? h('img', { src: `/api/aanvraag/upload/${b.id}?concept=${encodeURIComponent(s.concept)}`, alt: '', loading: 'lazy' })
    : icoon(b.soort === 'video' ? 'video' : b.soort === 'foto' ? 'foto' : 'document');
  return h('li', { class: 'v2-bestand' }, h('span', { class: 'v2-bestand-beeld' }, beeld),
    h('span', { class: 'v2-bestand-naam' }, b.naam || T('fotos'), h('span', { class: 'v2-bestand-status' }, `${T('foto_bewaard')} · ${grootte(b.grootte || 0)}`)),
    h('button', { type: 'button', class: 'mini v2-bestand-weg', 'aria-label': T('foto_weg', b.naam || ''), onclick: async e => {
      e.currentTarget.disabled = true;
      await verwijderBestand(b);
      f.bijlagen = f.bijlagen.filter(x => x.id !== b.id); bewaar(); vul();
    } }, icoon('kruis')));
}
async function verwijderBestand(b) {
  try { await api(`/aanvraag/upload/${b.id}?concept=${encodeURIComponent(s.concept)}`, { method: 'DELETE' }); }
  catch (e) { if (e.status !== 404) toast(foutTekst(e), { soort: 'fout' }); }
}

async function haalFietsWeg(f, i) {
  const heeftIets = f.merk || f.model || f.klacht || f.bijlagen.length || f.fiets_id;
  if (heeftIets && !(await bevestig({ titel: T('fiets_weg_vraag', i + 1), tekst: T('fiets_weg_tekst'), ja: T('fiets_weg_ja'), nee: T('fiets_weg_nee'), gevaarlijk: true }))) return;
  await Promise.all(f.bijlagen.map(verwijderBestand));
  s.fietsen = s.fietsen.filter(x => x !== f);
  bewaar(); teken();
  toast(T('fiets_weg_klaar'));
  const kaarten = app.querySelectorAll('.aanv-fiets h2');
  kaarten[Math.min(i, kaarten.length - 1)]?.focus();
}

function controleerStap2() {
  let eerste = null;
  if (app.querySelector('.aanv-fiets .v2-bestand.bezig')) { toast(T('bezig'), { soort: 'let-op' }); return app.querySelector('.aanv-fiets .v2-bestand.bezig'); }
  s.fietsen.forEach((f, i) => {
    const kaart = app.querySelector(`.aanv-fiets[data-sleutel="${f.sleutel}"]`);
    if (!f.fiets_id && !f.merk.trim() && !f.type) {
      const m = kaart?.querySelector('.aanv-merk'); m?.zetFout(T('fout_fiets')); eerste ||= m?.invoer;
    }
    if (!f.klacht.trim()) { const k = kaart?.querySelector('.aanv-klacht'); k?.zetFout(T('fout_klacht')); eerste ||= k?.invoer; }
    void i;
  });
  return eerste;
}

// ---- Stap 3: gegevens --------------------------------------------------------------------------------------------
let kortingVak = null;
function stap3() {
  const velden = [];
  if (ingelogd()) velden.push(h('p', { class: 'aanv-ingelogd' }, icoon('persoon'), T('ingelogd_als', ik.klant.email)));
  velden.push(invoerVeld('naam', { label: T('naam'), verplicht: true, autocomplete: 'name', maxlength: 200, autocapitalize: 'words' }));
  if (ingelogd()) velden.push(veld({ label: T('email'), naam: 'email', type: 'email', waarde: ik.klant.email, readonly: true, hulp: T('email_vast'), verplicht: true }));
  else velden.push(invoerVeld('email', { label: T('email'), type: 'email', verplicht: true, autocomplete: 'email', inputmode: 'email', maxlength: 200, hulp: T('email_hulp'), spellcheck: 'false', autocapitalize: 'off' }));
  velden.push(invoerVeld('telefoon', { label: T('telefoon'), type: 'tel', verplicht: true, autocomplete: 'tel', inputmode: 'tel', maxlength: 40, hulp: T('telefoon_hulp') }));
  const bedrijf = invoerVeld('bedrijfsnaam', { label: T('bedrijfsnaam'), verplicht: true, autocomplete: 'organization', maxlength: 200 });
  bedrijf.classList.add('aanv-bedrijf');
  bedrijf.hidden = !s.zakelijk;
  velden.push(vinkvak({ naam: 'zakelijk', aan: s.zakelijk, tekst: T('zakelijk'), opWissel: aan => { s.zakelijk = aan; bedrijf.hidden = !aan; bewaar(); if (aan) bedrijf.invoer.focus(); } }), bedrijf);

  const adres = [];
  if (metAdres()) {
    const gevonden = gebied?.gevonden && s.straat && s.plaats;
    adres.push(h('h2', {}, T('adres')));
    if (gevonden) {
      adres.push(h('div', { class: 'aanv-adresregel' }, icoon('locatie'), h('span', {}, `${s.straat} ${s.huisnummer.trim()}`, h('br'), `${pcNetjes(s.postcode)} ${s.plaats}`),
        h('button', { type: 'button', class: 'mini', onclick: () => naarStap(0) }, T('wijzig'))));
    } else {
      adres.push(h('div', { class: 'aanv-adresregel' }, icoon('locatie'), h('span', {}, `${pcNetjes(s.postcode)}, ${s.huisnummer}`), h('button', { type: 'button', class: 'mini', onclick: () => naarStap(0) }, T('wijzig'))),
        invoerVeld('straat', { label: T('straat'), verplicht: true, autocomplete: 'address-line1', maxlength: 200 }),
        invoerVeld('plaats', { label: T('plaats'), verplicht: true, autocomplete: 'address-level2', maxlength: 120 }));
    }
  }

  // Kortingscode: meteen controleren, met het effect erbij.
  const code = veld({ label: T('kortingscode'), naam: 'kortingscode', waarde: s.code_invoer || s.kortingscode, verplicht: false, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 40 });
  code.invoer.addEventListener('input', () => { s.code_invoer = code.invoer.value; code.zetFout(null); bewaar(); });
  code.invoer.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); pasCodeToe(code); } });
  const knop = h('button', { type: 'button', class: 'aanv-code-knop', onclick: () => pasCodeToe(code) }, T('toepassen'));
  kortingVak = h('div', { class: 'aanv-korting-uitkomst', 'aria-live': 'polite' });
  toonKorting();

  const whatsapp = vinkvak({ naam: 'whatsapp', aan: s.whatsapp, tekst: T('whatsapp'), opWissel: aan => { s.whatsapp = aan; bewaar(); } });
  const akkoord = vinkvak({ naam: 'akkoord', aan: s.akkoord, tekst: T('akkoord'), klasse: 'aanv-akkoord', opWissel: aan => { s.akkoord = aan; akkoord.zetFout(null); bewaar(); } });
  // Het lokveld: mensen zien het niet en vullen het niet in; bots wel.
  const lok = h('div', { class: 'aanv-lok', 'aria-hidden': 'true' }, h('label', {}, 'Website', h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' })));

  return [h('div', { class: 'aanv-kop' }, ...kop(T('s3_kop'), T('s3_nadruk')), h('p', { class: 'zacht' }, T('s3_intro'))),
    h('section', { class: 'kaart aanv-gegevens' }, velden),
    adres.length ? h('section', { class: 'kaart aanv-adres' }, adres) : null,
    h('section', { class: 'kaart' }, invoerVeld('opmerking', { label: T('opmerking'), type: 'textarea', verplicht: false, hulp: T('opmerking_hulp'), maxlength: 2000, rows: 3 }),
      h('div', { class: 'aanv-code' }, code, knop), kortingVak),
    h('section', { class: 'kaart aanv-toestemming' }, whatsapp, akkoord), lok];
}

async function pasCodeToe(codeVeld) {
  const code = String(codeVeld.invoer.value || '').trim().toUpperCase().replace(/\s/g, '');
  if (!code) { s.kortingscode = ''; bewaar(); toonKorting(); return; }
  codeVeld.zetFout(null);
  try {
    const p = await api('/aanvraag/prijs', { body: prijsVraag(code) });
    if (p.kortingscode?.geldig) {
      s.kortingscode = code; s.code_invoer = code; codeVeld.invoer.value = code; bewaar();
      toonKorting(p);
    } else {
      s.kortingscode = ''; bewaar(); toonKorting();
      codeVeld.zetFout(s.taal === 'en' ? T('code_ongeldig') : p.kortingscode?.reden || T('code_ongeldig'));
      codeVeld.invoer.focus();
    }
  } catch (e) { codeVeld.zetFout(foutTekst(e)); }
}
const prijsVraag = (code = s.kortingscode) => ({ soort: s.soort, postcode: s.postcode, huisnummer: s.huisnummer, fast_lane: s.fast_lane, kortingscode: code || undefined });
function toonKorting(p = null) {
  if (!kortingVak) return;
  if (!s.kortingscode) return kortingVak.replaceChildren();
  const korting = p ? p.korting_cent : null;
  kortingVak.replaceChildren(h('p', { class: 'aanv-korting goed' }, icoon('vink'),
    h('span', {}, korting != null ? T('code_geldig', s.kortingscode, euro(korting)) : s.kortingscode),
    h('button', { type: 'button', class: 'mini', onclick: () => { s.kortingscode = ''; s.code_invoer = ''; bewaar(); const i = app.querySelector('[name=kortingscode]'); if (i) i.value = ''; toonKorting(); } }, T('code_weg'))));
  if (!p) api('/aanvraag/prijs', { body: prijsVraag() }).then(x => { if (x.kortingscode?.geldig) toonKorting(x); }).catch(() => {});
}

function controleerStap3() {
  const fouten = [];
  const zet = (naam, fout) => { const v = app.querySelector(`[name=${naam}]`)?.closest('.v2-veld, .aanv-vink'); v?.zetFout(fout); fouten.push(v?.invoer); };
  if (!s.naam.trim()) zet('naam', T('fout_naam'));
  if (!ingelogd() && !mailGeldig(s.email)) zet('email', T('fout_email'));
  if (!telGeldig(s.telefoon)) zet('telefoon', T('fout_telefoon'));
  if (s.zakelijk && !s.bedrijfsnaam.trim()) zet('bedrijfsnaam', T('fout_bedrijf'));
  if (metAdres() && !(gebied?.gevonden && s.straat && s.plaats)) {
    if (!s.straat.trim()) zet('straat', T('fout_straat'));
    if (!s.plaats.trim()) zet('plaats', T('fout_plaats'));
  }
  if (!s.akkoord) zet('akkoord', T('fout_akkoord'));
  return fouten.find(Boolean) || null;
}

// ---- Stap 4: controleren en indienen -------------------------------------------------------------------------------
let prijsVak = null;
function stap4() {
  const soortTekst = T(`soort_${s.soort}`);
  const blok = (titel, stap, ...inhoud) => h('section', { class: 'aanv-overzicht-blok' },
    h('div', { class: 'aanv-overzicht-kop' }, h('h2', {}, titel), h('button', { type: 'button', class: 'mini', 'aria-label': `${T('wijzig')}: ${titel}`, onclick: () => naarStap(stap) }, T('wijzig'))), ...inhoud);
  const regel = (ic, ...tekst) => h('p', { class: 'aanv-regel' }, icoon(ic), h('span', {}, ...tekst));
  prijsVak = h('div', { class: 'aanv-prijs', 'aria-live': 'polite' }, h('p', { class: 'zacht' }, T('laden')));
  laadPrijs();
  const fout = indienFout ? h('div', { class: 'melding fout', role: 'alert', id: 'aanv-indienfout' }, indienFout) : null;
  return [h('div', { class: 'aanv-kop' }, ...kop(T('s4_kop'), T('s4_nadruk')), h('p', { class: 'zacht' }, T('s4_intro'))),
    h('div', { class: 'kaart aanv-overzicht' },
      blok(T('overzicht_service'), 0,
        regel(s.soort === 'werkplaats' ? 'werkplaats' : s.soort === 'ophalen_brengen' ? 'bus' : 'locatie', h('strong', {}, soortTekst)),
        metAdres() ? regel('locatie', `${s.straat} ${s.huisnummer.trim()}, ${pcNetjes(s.postcode)} ${s.plaats}`) : null,
        s.fast_lane ? regel('bliksem', T('fast_lane')) : null),
      blok(T('overzicht_fietsen'), 1, s.fietsen.map((f, i) => h('div', { class: 'aanv-overzicht-fiets' },
        regel('fiets', h('strong', {}, fietsNaam(f) || T('fiets_n', i + 1)), f.type && f.merk ? ` (${T('types')[f.type] || f.type})` : ''),
        h('p', { class: 'aanv-klacht-kort' }, f.klacht),
        h('p', { class: 'zacht klein' }, f.bijlagen.length ? T('bestanden_n', f.bijlagen.length) : T('geen_bestanden'))))),
      blok(T('overzicht_gegevens'), 2,
        regel('persoon', h('strong', {}, s.naam), h('br'), ingelogd() ? ik.klant.email : s.email, h('br'), s.telefoon),
        s.zakelijk ? regel('info', T('zakelijk_kort', s.bedrijfsnaam)) : null,
        s.opmerking.trim() ? regel('document', s.opmerking) : null,
        s.whatsapp ? regel('vink', T('whatsapp_ja')) : null)),
    h('section', { class: 'kaart aanv-prijskaart' }, h('h2', {}, T('prijs_kop')), prijsVak, h('p', { class: 'zacht klein aanv-prijs-uitleg' }, T('prijs_uitleg'))),
    fout];
}
async function laadPrijs() {
  const vak = prijsVak;
  try {
    const p = await api('/aanvraag/prijs', { body: prijsVraag() });
    if (s.kortingscode && !p.kortingscode?.geldig) {
      s.kortingscode = ''; bewaar();
      toast(s.taal === 'en' ? T('code_ongeldig') : p.kortingscode?.reden || T('code_ongeldig'), { soort: 'fout' });
    }
    if (vak !== prijsVak) return;
    const regels = p.regels.length ? p.regels : [{ code: 'geen', omschrijving: T('prijs_werkplaats'), bedrag_cent: 0 }];
    vak.replaceChildren(h('dl', { class: 'aanv-prijsregels' },
      regels.map(r => [h('dt', {}, regels.length === 1 && r.code === 'geen' ? T('prijs_werkplaats') : regelTekst(r, s.taal)), h('dd', { class: r.bedrag_cent < 0 ? 'korting' : '' }, r.bedrag_cent < 0 ? `− ${euro(-r.bedrag_cent)}` : euro(r.bedrag_cent))]),
      h('dt', { class: 'totaal' }, T('prijs_totaal')), h('dd', { class: 'totaal' }, euro(p.totaal_cent ?? 0))));
  } catch (e) { if (vak === prijsVak) vak.replaceChildren(h('p', { class: 'v2-veld-fout' }, foutTekst(e))); }
}

async function dienIn() {
  if (bezig) return;
  bezig = true; indienFout = null; teken();
  const lok = '';
  try {
    const uit = await api('/aanvraag/indienen', { body: {
      soort: s.soort, taal: s.taal, concept: s.concept, website: lok,
      klant: { naam: s.naam, email: ingelogd() ? undefined : s.email, telefoon: s.telefoon, zakelijk: s.zakelijk, bedrijfsnaam: s.zakelijk ? s.bedrijfsnaam : undefined },
      adres: metAdres() ? { postcode: s.postcode, huisnummer: s.huisnummer, straat: s.straat, plaats: s.plaats } : undefined,
      fietsen: s.fietsen.map(f => ({ fiets_id: f.fiets_id || undefined, merk: f.merk, model: f.model, type: f.type || undefined, klacht: f.klacht, bijlagen: f.bijlagen.map(b => b.id) })),
      opmerking: s.opmerking, fast_lane: s.fast_lane, kortingscode: s.kortingscode || undefined, whatsapp_toestemming: s.whatsapp, akkoord: s.akkoord,
    } });
    s = { versie: 1, stap: 0, concept: willekeurig(), taal: s.taal, klaar: { nummer: uit.nummer, token: uit.token, soort: uit.soort, ingelogd: uit.ingelogd } };
    bewaar();
    bezig = false;
    teken();
    scrollTo({ top: 0 });
    app.querySelector('h1')?.focus({ preventScroll: true });
  } catch (e) {
    bezig = false;
    indienFout = foutTekst(e);
    teken();
    app.querySelector('#aanv-indienfout')?.scrollIntoView({ block: 'center' });
    toast(indienFout, { soort: 'fout' });
  }
}

/** Volgende: de stap controleren; bij een fout naar het eerste veld met een fout. Op de laatste stap: indienen. */
async function verder() {
  if (bezig) return;
  const controle = [controleerStap1, controleerStap2, controleerStap3, null][s.stap];
  if (controle) {
    const fout = await controle();
    if (fout) { fout.focus?.(); fout.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); return; }
    naarStap(s.stap + 1);
  } else dienIn();
}

// ---- Bevestiging -------------------------------------------------------------------------------------------------
function bevestiging() {
  const k = s.klaar;
  const stap = (nr, titel, tekst) => h('li', {}, h('span', { class: 'aanv-nu-nr', 'aria-hidden': 'true' }, String(nr)), h('div', {}, h('strong', {}, titel), h('p', { class: 'zacht' }, tekst)));
  const werkplaats = k.soort === 'werkplaats';
  return h('div', { class: 'aanv-klaar' },
    h('section', { class: 'held aanv-held' }, ...kop(T('klaar_kop'), T('klaar_nadruk'), T('klaar_oog', k.nummer)),
      h('p', {}, T('klaar_tekst', k.nummer)),
      h('p', { class: 'aanv-nummer' }, h('span', { class: 'zacht' }, '#'), k.nummer)),
    h('section', { class: 'kaart aanv-nu' }, h('h2', {}, T('nu_kop')), h('ol', { class: 'aanv-nu-lijst' },
      stap(1, T('nu_1'), T('nu_1_tekst')),
      stap(2, werkplaats ? T('nu_2_werkplaats') : T('nu_2'), werkplaats ? T('nu_2_werkplaats_tekst') : T('nu_2_tekst')),
      stap(3, T('nu_3'), T('nu_3_tekst')))),
    h('div', { class: 'aanv-klaar-knoppen' },
      h('a', { class: 'knop primair groot', href: `/status/${k.token}${s.taal === 'en' ? '?taal=en' : ''}` }, T('status_knop'), h('span', { 'aria-hidden': 'true' }, '→')),
      k.ingelogd ? h('a', { class: 'knop groot', href: '/account' }, T('naar_account')) : null,
      h('button', { type: 'button', class: 'groot', onclick: () => { const taal = s.taal; s = nieuweStand(); s.taal = taal; if (ik?.klant) stelKlantVoor(); bewaar(); history.replaceState({ stap: 0 }, ''); teken(); app.querySelector('h1')?.focus(); } }, T('nog_een'))));
}

start();
