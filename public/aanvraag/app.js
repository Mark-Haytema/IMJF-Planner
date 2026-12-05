// v2: het aanvraagformulier (/), de voordeur van IkMaakJeFiets. Altijd donker, zonder foto's. Bovenaan de bovenbalk,
// de voortgang (een fietsje over vier haltes) en de titel van de stap; daaronder de vragen: service, fiets, gegevens,
// controleren. Op een breed scherm loopt rechts de werkbon mee (/aanvraag/werkbon.js) die zich vult met wat je kiest;
// in stap 4 ís de werkbon het overzicht, na het versturen krijgt hij het aanvraagnummer en de stempel "Ontvangen".
// - Het openbare formulier biedt alleen de soorten uit de instelling `aanvraag_soorten` (standaard: op locatie en
//   werkplaats; de server geeft ze in /api/aanvraag/formulier en dwingt ze af bij indienen).
// - Het merk is verplicht, met "Ander merk" (vrij veld) en "Weet ik niet" als uitweg; bij een eigen fiets uit het
//   account telt het merk van die fiets.
// - De tussenstand staat in sessionStorage (geen bestanden; wel de concept-id waaronder de bestanden al op de server
//   staan), zodat verversen niets kost. Na het indienen blijft alleen de bevestiging staan.
// - Een ingelogde klant (cookie `klant`) krijgt zijn gegevens en fietsen voorgesteld; /?fiets=<id> kiest die fiets vooraf.
//   Wie de klant is bepaalt de server uit de sessie, nooit uit dit formulier.
// - Server: src/routes/aanvraag.js. Teksten: /aanvraag/teksten.js. Opmaak: "== v2 aanvraag ==" in stijl.css.
import { api, h, merk, toast, bevestig, icoon, euro } from '/gedeeld.js';
import { teksten, beginTaal, bewaarTaal, regelTekst } from '/aanvraag/teksten.js';
import { bovenbalk, taalVeld, vinkvak, uploadKnop } from '/aanvraag/delen.js';
import { fietsTekening, rijdendFietsje } from '/aanvraag/tekeningen.js';
import { maakWerkbon } from '/aanvraag/werkbon.js';

const OPSLAG = 'imjf-aanvraag-v1';
const MAX_FIETSEN = 10, MAX_BESTANDEN = 12;
const TYPES = ['stadsfiets', 'e-bike', 'bakfiets', 'racefiets', 'mountainbike', 'kinderfiets', 'vouwfiets', 'speed pedelec', 'anders'];
/** De merken als knopjes, per soort fiets de bekendste eerst. "Ander merk" geeft een vrij veld met de hele lijst. */
const MERK_KNOPPEN = {
  standaard: ['Gazelle', 'Batavus', 'Cortina', 'Sparta', 'VanMoof', 'Giant'],
  'e-bike': ['Gazelle', 'Sparta', 'VanMoof', 'Stromer', 'Batavus', 'QWIC'],
  bakfiets: ['Babboe', 'Urban Arrow', 'Bakfiets.nl', 'Riese & Müller', 'Workcycles', 'Gazelle'],
  racefiets: ['Trek', 'Specialized', 'Giant', 'Canyon', 'Cannondale', 'Koga'],
  mountainbike: ['Trek', 'Specialized', 'Giant', 'Cube', 'Canyon', 'Scott'],
  kinderfiets: ['Batavus', 'Gazelle', 'Alpina', 'Cortina', 'Popal', 'Volare'],
  vouwfiets: ['Brompton', 'Dahon', 'Tern', 'Gazelle', 'Vouwfiets.nl', 'Bike Friday'],
  'speed pedelec': ['Stromer', 'Riese & Müller', 'Sparta', 'QWIC', 'Klever', 'Gazelle'],
};
const MERKEN = [...new Set([...Object.values(MERK_KNOPPEN).flat(), 'Union', 'Pointer', 'Cowboy', 'Amslod', 'Ampler', 'Koga', 'Cube', 'Cannondale', 'Raleigh', 'Puch', 'Fietsfabriek'])].sort((a, b) => a.localeCompare(b));
const KLACHTEN = ['band', 'remmen', 'versnelling', 'ketting', 'licht', 'geluid', 'accu', 'beurt'];
const MET_ACCU = ['e-bike', 'speed pedelec', 'bakfiets', ''];
const app = document.getElementById('app');

const willekeurig = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''));
const nieuweFiets = () => ({ sleutel: willekeurig().slice(0, 10), fiets_id: null, merk: '', merk_keuze: '', model: '', type: '', klachten: [], klacht: '', bijlagen: [] });
const nieuweStand = () => ({
  versie: 1, stap: 0, concept: willekeurig(), taal: beginTaal(), soort: null, postcode: '', huisnummer: '', straat: '', plaats: '', fast_lane: false,
  fietsen: [nieuweFiets()], naam: '', email: '', telefoon: '', zakelijk: false, bedrijfsnaam: '', opmerking: '', code_invoer: '', kortingscode: '', code_open: false,
  whatsapp: false, akkoord: false, klaar: null,
});
function laadStand() {
  try {
    const x = JSON.parse(sessionStorage.getItem(OPSLAG) || 'null');
    if (x?.versie !== 1 || !/^[A-Za-z0-9_-]{16,64}$/.test(x.concept || '')) return null;
    if (x.klaar) return /^[a-f0-9]{32}$/.test(x.klaar.token || '') ? x : null; // alleen de bevestiging
    if (!Array.isArray(x.fietsen) || !x.fietsen.length) return null;
    x.stap = Math.max(0, Math.min(3, Number(x.stap) || 0));
    // Een tussenstand van vóór deze versie: wat ontbreekt aanvullen.
    for (const f of x.fietsen) {
      f.klachten = Array.isArray(f.klachten) ? f.klachten.filter(k => KLACHTEN.includes(k)) : [];
      if (!f.merk_keuze) f.merk_keuze = f.merk ? 'ander' : '';
    }
    return x;
  } catch { return null; }
}
/** Bewaart de tussenstand; de werkbon loopt meteen mee. */
const bewaar = () => { try { sessionStorage.setItem(OPSLAG, JSON.stringify(s)); } catch { /* privémodus: dan maar zonder */ } werkBonBij(); };

let s = laadStand() || nieuweStand();
const vraagTaal = new URLSearchParams(location.search).get('taal');
if (vraagTaal === 'en' || vraagTaal === 'nl') s.taal = vraagTaal;
let T = teksten(s.taal);
let huisstijl = null, ik = null, instelling = { soorten: ['op_locatie', 'werkplaats'], vanaf: null, werkplaats: { adres: null, open: null } };
let gebied = null;          // laatste uitkomst van /adres of /prijs voor de keuze in stap 1: { sleutel, gevonden, straat, plaats, indicatie }
let gebiedBezig = null;     // de lopende controle (Promise)
let gebiedFout = null;
let bezig = false;          // indienen loopt
let indienFout = null;
let kopVak = null, bon = null, bonVak = null, blad = null;
let prijsUit = null;         // laatste antwoord van /prijs: { sleutel, p } (voor de werkbon in stap 3 en 4)
let prijsFout = null;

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
const eigenFiets = f => (f.fiets_id ? ik?.fietsen?.find(x => x.id === f.fiets_id) || null : null);
const merkVan = f => (f.merk_keuze === 'onbekend' ? '' : f.merk.trim() || eigenFiets(f)?.merk || '');
const fietsNaam = f => [merkVan(f), f.model].filter(Boolean).join(' ') || (f.type ? T('types')[f.type] || f.type : '');
const gebiedSleutel = () => `${s.soort}|${schoonPc(s.postcode)}|${String(s.huisnummer).trim().toUpperCase()}`;
const stil = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const merkKnoppen = f => MERK_KNOPPEN[f.type] || MERK_KNOPPEN.standaard;
const soortIcoon = soort => (soort === 'werkplaats' ? 'werkplaats' : soort === 'ophalen_brengen' ? 'bus' : 'locatie');
const kort = (t, n = 110) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
/** De fiets zoals hij op de werkbon staat: "E-bike · Gazelle Orange C7". */
const bonFietsNaam = f => [f.type ? T('types')[f.type] || f.type : '', [merkVan(f), String(f.model || '').trim()].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
  || (f.merk_keuze === 'onbekend' ? T('geen_merk') : '');
/** De klacht zoals kantoor hem leest: de aangetikte onderwerpen, en daarachter de eigen woorden. */
const klachtTekst = f => {
  const keuzes = f.klachten.map(k => T('klachten')[k]).filter(Boolean).join(', ');
  const eigen = f.klacht.trim();
  return keuzes && eigen ? `${keuzes}: ${eigen}` : keuzes || eigen;
};

/** Een veld dat zijn waarde meteen in de stand zet. */
function invoerVeld(sleutel, opties) {
  const v = taalVeld(T, { naam: sleutel, waarde: s[sleutel] ?? '', ...opties });
  v.invoer.addEventListener('input', () => { s[sleutel] = v.invoer.value; v.zetFout(null); bewaar(); });
  return v;
}

// ---- Laden -------------------------------------------------------------------------------------------------------
async function start() {
  const [m, wie, inst] = await Promise.all([merk(), api('/aanvraag/ik').catch(() => null), api('/aanvraag/formulier').catch(() => null)]);
  huisstijl = m; ik = wie;
  if (inst?.soorten?.length) instelling = inst;
  if (s.soort && !instelling.soorten.includes(s.soort)) s.soort = null;   // bv. een oude tussenstand met ophalen en brengen
  if (ik?.klant) stelKlantVoor();
  history.replaceState({ stap: s.stap }, '');
  teken();
  performance.mark?.('aanv-bruikbaar');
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
    const leeg = s.fietsen.find(f => !f.fiets_id && !f.merk && !f.model && !f.klacht && !f.klachten.length && !f.bijlagen.length);
    const doel = leeg || (s.fietsen.length < MAX_FIETSEN ? (s.fietsen.push(nieuweFiets()), s.fietsen.at(-1)) : null);
    if (doel) kiesEigenFiets(doel, eigen);
  }
  bewaar();
}
function kiesEigenFiets(f, eigen) {
  f.fiets_id = eigen ? eigen.id : null;
  f.merk = eigen?.merk || ''; f.model = eigen?.model || '';
  f.merk_keuze = f.merk ? (merkKnoppen(f).includes(f.merk) ? 'knop' : 'ander') : '';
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
  werkBonBij();
}
function gebiedInhoud() {
  if (!metAdres()) return [];
  if (gebiedBezig) return [h('p', { class: 'aanv-gebied bezig' }, h('span', { class: 'aanv-draai', 'aria-hidden': 'true' }), T('adres_zoeken'))];
  if (gebiedFout) return [h('p', { class: 'aanv-gebied fout' }, icoon('info'), gebiedFout)];
  if (!gebied) return [];
  const i = gebied.indicatie;
  if (!i.in_gebied) {
    const kanWerkplaats = instelling.soorten.includes('werkplaats');
    return [h('div', { class: 'aanv-gebied buiten' },
      h('p', { class: 'aanv-gebied-kop' }, icoon('info'), T('buiten_kop')),
      kanWerkplaats ? h('p', {}, T('buiten_tekst')) : null,
      kanWerkplaats ? h('button', { type: 'button', class: 'primair', onclick: () => kiesSoort('werkplaats', true) }, icoon('werkplaats'), T('buiten_knop')) : null)];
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
  if (opnieuw) { teken(); blad.querySelector('.aanv-soort input:checked')?.focus(); }
  else { blad.querySelector('.aanv-soort-fout')?.replaceChildren(); werkStap1Bij(); }
  controleerGebied();
}

// ---- De kop (bovenbalk, voortgang, titel) en de werkbon: die blijven staan, alleen het blad eronder wisselt -----------
function taalKnop() {
  return h('button', { type: 'button', class: 'mini aanv-taal', lang: T('taal_wissel_lang'), onclick: () => {
    s.taal = s.taal === 'en' ? 'nl' : 'en'; T = teksten(s.taal); bewaarTaal(s.taal); bewaar(); teken();
  } }, T('taal_wissel'));
}
let balkVak = null, reis = null, reisFiets = null, reisLijst = null, kopTekst = null;
function maakKop() {
  balkVak = h('div', { class: 'aanv-top-vak' });
  kopTekst = h('div', { class: 'aanv-kop-tekst' });
  reisLijst = h('ol', { class: 'aanv-reis-lijn' });
  reisFiets = h('span', { class: 'aanv-reis-fiets', 'aria-hidden': 'true' });
  reisFiets.innerHTML = rijdendFietsje;              // vaste tekening uit tekeningen.js
  reisFiets.addEventListener('transitionend', () => reisFiets.classList.remove('rijdt'));
  reis = h('nav', { class: 'aanv-reis' }, reisLijst, reisFiets);
  kopVak = h('section', { class: 'aanv-kop', 'aria-labelledby': 'aanv-titel' }, reis, kopTekst);
  bon = maakWerkbon();
  bonVak = h('aside', { class: 'aanv-bon-vak' }, bon.el);
}
function werkKopBij() {
  const klaar = !!s.klaar;
  const [oogje, kop, nadruk, intro] = klaar
    ? [T('klaar_oog', s.klaar.nummer), T('klaar_kop'), T('klaar_nadruk'), T('klaar_knipoog')]
    : [[T('stap_van', 1, 4), T('s1_kop'), T('s1_nadruk'), T('s1_intro')], [T('stap_van', 2, 4), T('s2_kop'), T('s2_nadruk'), T('s2_intro')],
      [T('stap_van', 3, 4), T('s3_kop'), T('s3_nadruk'), T('s3_intro')], [T('stap_van', 4, 4), T('s4_kop'), T('s4_nadruk'), T('s4_intro')]][s.stap];
  app.dataset.stap = klaar ? 'klaar' : String(s.stap);
  balkVak.replaceChildren(bovenbalk({ huisstijl, rechts: [ik?.klant ? h('span', { class: 'aanv-wie' }, icoon('persoon'), h('span', {}, ik.klant.naam)) : null, taalKnop()] }));
  kopTekst.replaceChildren(h('p', { class: 'aanv-stap' }, oogje), h('h1', { id: 'aanv-titel', class: 'aanv-h1', tabindex: '-1' }, kop, ' ', h('em', {}, nadruk)),
    h('p', { class: 'aanv-intro' }, intro));
  reis.setAttribute('aria-label', klaar ? T('stappen').join(', ') : T('stap_van', s.stap + 1, 4));
  reisLijst.replaceChildren(...T('stappen').map((naam, i) => h('li', { class: klaar || i < s.stap ? 'gedaan' : i === s.stap ? 'nu' : '', 'aria-current': !klaar && i === s.stap ? 'step' : null },
    h('span', { class: 'aanv-halte', 'aria-hidden': 'true' }, klaar || i < s.stap ? icoon('vink') : null), h('span', { class: 'aanv-halte-naam' }, naam))));
  const plek = klaar ? 100 : (s.stap / 3) * 100;
  if (reis.style.getPropertyValue('--plek') !== `${plek}%`) {
    if (reis.style.getPropertyValue('--plek') && !stil()) reisFiets.classList.add('rijdt');
    reis.style.setProperty('--plek', `${plek}%`);
  }
}

// ---- De werkbon ---------------------------------------------------------------------------------------------------
/** Het adres zoals het op de werkbon staat (zolang het nog niet is gevonden: postcode en huisnummer). */
function bonAdres(volledig) {
  const nr = String(s.huisnummer || '').trim();
  if (!pcGeldig(s.postcode) || !nr) return '';
  const gevonden = gebied?.sleutel === gebiedSleutel() && gebied.gevonden;
  if ((gevonden || s.stap >= 2) && s.straat.trim() && s.plaats.trim()) return volledig ? `${s.straat.trim()} ${nr}, ${pcNetjes(s.postcode)} ${s.plaats.trim()}` : `${s.straat.trim()} ${nr}, ${s.plaats.trim()}`;
  return `${pcNetjes(s.postcode)}, ${nr}`;
}
const prijsSleutel = () => JSON.stringify(prijsVraag());
/** De vaste kosten op de werkbon: het antwoord van /prijs als dat bij de stand van nu hoort, anders de indicatie van het adres. */
function bonPrijs() {
  if (!s.soort) return null;
  const controle = s.stap === 3;
  const uitleg = controle ? T('prijs_uitleg') : T('bon_prijs_kort');
  const maak = (regels, totaal) => {
    if (!regels.length) return { regels: [], totaal: { tekst: T('prijs_geen'), bedrag: euro(0) }, uitleg };
    const lijst = regels.map(r => ({ tekst: regelTekst(r, s.taal), bedrag: r.bedrag_cent < 0 ? `− ${euro(-r.bedrag_cent)}` : euro(r.bedrag_cent), korting: r.bedrag_cent < 0 }));
    return regels.length === 1 ? { regels: [], totaal: lijst[0], uitleg } : { regels: lijst, totaal: { tekst: T('prijs_totaal'), bedrag: euro(totaal) }, uitleg };
  };
  if (prijsUit?.sleutel === prijsSleutel() && prijsUit.p.in_gebied !== false) return maak(prijsUit.p.regels, prijsUit.p.totaal_cent ?? 0);
  if (controle) return { regels: [], totaal: null, uitleg: prijsFout || T('laden') };
  const i = gebied?.sleutel === gebiedSleutel() ? gebied.indicatie : null;
  if (!i || !i.in_gebied) return metAdres() ? { regels: [], totaal: null, uitleg: T('bon_prijs_na_adres') } : null;
  // De indicatie van het adres is altijd mét Fast Lane gevraagd (om de prijs te kunnen tonen): hier alleen wat gekozen is.
  const regels = i.regels.filter(r => r.code !== 'korting' && (r.code !== 'fast_lane' || s.fast_lane));
  return maak(regels, regels.reduce((n, r) => n + r.bedrag_cent, 0));
}
let stempelSlaat = false;
function werkBonBij() {
  if (!bon) return;
  const w = instelling.werkplaats || {};
  if (s.klaar) {
    const k = s.klaar;
    bon.zet({ titel: T('bon_titel'), nummer: k.nummer, stempel: { tekst: T('bon_ontvangen'), soort: 'echt', slaan: stempelSlaat },
      rijen: [{ sleutel: 'service', icoon: soortIcoon(k.soort), label: T('bon_service'), waarde: T(`soort_${k.soort}`) },
        k.soort === 'werkplaats' && w.adres ? { sleutel: 'adres', icoon: 'huis', label: T('bon_werkplaats'), waarde: w.adres, sub: w.open ? T('werkplaats_open', w.open) : null } : null,
        ...(k.fietsen || []).map((naam, i, alle) => ({ sleutel: `fiets-${i}`, icoon: 'fiets', label: alle.length > 1 ? T('fiets_n', i + 1) : T('bon_fiets'), waarde: naam })),
        k.email ? { sleutel: 'mail', icoon: 'mail', label: T('bon_bevestiging'), waarde: k.email } : null] });
    stempelSlaat = false;
    return;
  }
  const controle = s.stap === 3, meer = s.fietsen.length > 1;
  const rijen = [{ sleutel: 'service', icoon: s.soort ? soortIcoon(s.soort) : 'locatie', label: T('bon_service'), waarde: s.soort ? T(`soort_${s.soort}`) : '', sub: s.fast_lane ? T('fast_lane') : null, leeg: T('bon_kiezen'), stap: 0 }];
  if (s.soort === 'werkplaats') { if (w.adres) rijen.push({ sleutel: 'adres', icoon: 'huis', label: T('bon_werkplaats'), waarde: w.adres, sub: w.open ? T('werkplaats_open', w.open) : null, stap: 0 }); }
  else rijen.push({ sleutel: 'adres', icoon: 'huis', label: T('adres'), waarde: bonAdres(controle), leeg: T('bon_invullen'), stap: 0 });
  s.fietsen.forEach((f, i) => {
    const klacht = klachtTekst(f);
    rijen.push({ sleutel: `fiets-${f.sleutel}`, icoon: 'fiets', label: meer ? T('fiets_n', i + 1) : T('bon_fiets'), waarde: bonFietsNaam(f), sub: f.bijlagen.length ? T('bestanden_n', f.bijlagen.length) : null, leeg: T('bon_invullen'), stap: 1 },
      { sleutel: `klacht-${f.sleutel}`, icoon: 'bericht', label: T('bon_klacht'), waarde: controle ? klacht : kort(klacht), leeg: T('bon_invullen'), stap: 1 });
  });
  if (s.stap >= 2 || s.naam.trim()) {
    rijen.push({ sleutel: 'contact', icoon: 'persoon', label: T('bon_contact'), waarde: s.naam.trim(), leeg: T('bon_invullen'), stap: 2,
      sub: [ingelogd() ? ik.klant.email : s.email.trim(), s.telefoon.trim(), s.zakelijk ? s.bedrijfsnaam.trim() : ''].filter(Boolean).join(' · ') || null });
  }
  if (s.opmerking.trim()) rijen.push({ sleutel: 'opmerking', icoon: 'document', label: T('opmerking'), waarde: controle ? s.opmerking.trim() : kort(s.opmerking.trim()), stap: 2 });
  if (controle && s.whatsapp) rijen.push({ sleutel: 'whatsapp', icoon: 'vink', label: T('bon_updates'), waarde: T('bon_whatsapp'), stap: 2 });
  bon.zet({ titel: T('bon_titel'), nummer: null, nummerLeeg: T('bon_nr_volgt'), rijen, prijs: bonPrijs(),
    stempel: { tekst: T('bon_concept'), soort: 'concept' }, wijzig: controle ? { tekst: T('wijzig'), namen: T('stappen'), op: naarStap } : null });
}

// ---- Tekenen -----------------------------------------------------------------------------------------------------
function teken() {
  document.documentElement.lang = s.taal;
  document.title = s.taal === 'en' ? 'Request a repair · IkMaakJeFiets' : 'Reparatie aanvragen · IkMaakJeFiets';
  gebiedVak = fastLaneVak = null;
  if (!kopVak) maakKop();
  werkKopBij();
  const oud = blad;
  if (s.klaar) blad = h('div', { class: 'aanv-blad' }, bevestiging());
  else {
    const stappen = [stap1, stap2, stap3, stap4];
    blad = h('div', { class: 'aanv-blad' }, h('form', { class: 'aanv-form', novalidate: true, 'aria-labelledby': 'aanv-titel', onsubmit: e => { e.preventDefault(); verder(); } },
      ...stappen[s.stap](), h('p', { class: 'alleen-lezer', id: 'aanv-meld', 'aria-live': 'polite' }), voet()));
  }
  // De kop en de werkbon blijven staan (het fietsje rijdt door); alleen het blad wordt vervangen.
  if (kopVak.parentElement === app && oud?.parentElement === app) oud.replaceWith(blad);
  else app.replaceChildren(balkVak, kopVak, bonVak, blad);
  werkBonBij();
}

function voet() {
  const laatste = s.stap === 3;
  return h('div', { class: 'aanv-voet' },
    s.stap > 0 ? h('button', { type: 'button', class: 'aanv-terug', onclick: () => naarStap(s.stap - 1) }, h('span', { 'aria-hidden': 'true' }, '←'), h('span', { class: 'aanv-terug-tekst' }, T('terug'))) : null,
    h('button', { type: 'submit', class: 'primair aanv-verder', disabled: bezig, 'aria-busy': bezig ? 'true' : null },
      bezig ? T('bezig') : laatste ? T('versturen') : T('volgende'), bezig ? null : h('span', { class: 'aanv-pijl', 'aria-hidden': 'true' }, '→')));
}

function naarStap(n, { geschiedenis = true } = {}) {
  s.stap = n; bewaar();
  if (geschiedenis) history.pushState({ stap: n }, '');
  teken();
  blad.classList.add('wissel');
  scrollTo({ top: 0, behavior: stil() ? 'auto' : 'smooth' });
  document.getElementById('aanv-titel')?.focus({ preventScroll: true });
}
addEventListener('popstate', e => {
  const n = Number(e.state?.stap);
  if (s.klaar || !Number.isInteger(n)) return;
  if (n <= s.stap) naarStap(n, { geschiedenis: false });
  else history.replaceState({ stap: s.stap }, '');
});

/** Meldt (voorgelezen) hoeveel er nog mist en springt naar het eerste veld met een fout. */
function meldFouten(lijst) {
  const fouten = lijst.filter(Boolean);
  const meld = document.getElementById('aanv-meld');
  if (meld) meld.textContent = fouten.length > 1 ? T('nog_dingen', fouten.length) : fouten.length ? T('nog_iets') : '';
  return fouten[0] || null;
}

// ---- Stap 1: service ---------------------------------------------------------------------------------------------
let stap1Onder = null;
function soortKaart(soort) {
  const vanaf = instelling.vanaf?.[soort];
  const chip = soort === 'werkplaats' || vanaf === 0 ? T('chip_geen') : vanaf == null ? null : T(soort === 'op_locatie' ? 'chip_vanaf' : 'chip_vanaf_los', euro(vanaf));
  return h('label', { class: 'aanv-soort' },
    h('input', { type: 'radio', name: 'soort', value: soort, checked: s.soort === soort, 'aria-describedby': 'aanv-soort-fout', onchange: () => kiesSoort(soort) }),
    h('span', { class: 'aanv-soort-icoon' }, icoon(soortIcoon(soort))), h('span', { class: 'aanv-soort-vink', 'aria-hidden': 'true' }, icoon('vink')),
    h('strong', {}, T(`soort_${soort}`)), h('span', { class: 'aanv-soort-tekst' }, T(`soort_${soort}_tekst`)),
    chip ? h('span', { class: 'aanv-chip' }, chip) : null);
}
function stap1() {
  stap1Onder = h('div', { class: 'aanv-stap1-onder' });
  const fout = h('p', { class: 'v2-veld-fout aanv-soort-fout', role: 'alert', id: 'aanv-soort-fout' });
  const el = [h('fieldset', { class: 'aanv-soorten-vak' }, h('legend', { class: 'alleen-lezer' }, T('kies_kop')),
    h('div', { class: `aanv-soorten aantal-${instelling.soorten.length}` }, instelling.soorten.map(soortKaart)), fout), stap1Onder];
  werkStap1Bij();
  return el;
}
function werkStap1Bij() {
  if (!stap1Onder) return;
  const delen = [];
  if (metAdres()) {
    const pc = taalVeld(T, { label: T('postcode'), naam: 'postcode', waarde: s.postcode, verplicht: true, autocomplete: 'postal-code', inputmode: 'text', maxlength: 7, autocapitalize: 'characters', spellcheck: 'false', placeholder: '1094 HH' });
    const nr = taalVeld(T, { label: T('huisnummer'), naam: 'huisnummer', waarde: s.huisnummer, verplicht: true, autocomplete: 'off', inputmode: 'text', maxlength: 12, placeholder: '20' });
    pc.invoer.addEventListener('input', () => { s.postcode = pc.invoer.value; pc.zetFout(null); bewaar(); controleerGebied({ meteen: false }); });
    pc.invoer.addEventListener('blur', () => { if (pcGeldig(s.postcode)) { s.postcode = pcNetjes(s.postcode); pc.invoer.value = s.postcode; bewaar(); } });
    nr.invoer.addEventListener('input', () => { s.huisnummer = nr.invoer.value; nr.zetFout(null); bewaar(); controleerGebied({ meteen: false }); });
    gebiedVak = h('div', { class: 'aanv-gebied-vak', 'aria-live': 'polite' });
    delen.push(h('div', { class: 'kaart aanv-adreskaart' }, h('h2', { class: 'aanv-kaart-kop' }, icoon('huis'), T('adres_vraag')),
      h('div', { class: 'aanv-rij aanv-rij-pc' }, pc, nr), gebiedVak));
  } else if (s.soort === 'werkplaats') {
    gebiedVak = null;
    const w = instelling.werkplaats || {};
    delen.push(h('div', { class: 'kaart aanv-adreskaart aanv-werkplaats-uitleg' }, icoon('werkplaats'),
      h('div', {}, w.adres ? h('p', { class: 'aanv-werkplaats-adres' }, h('span', { class: 'zacht' }, T('werkplaats_waar')), h('strong', {}, w.adres)) : null,
        w.open ? h('p', { class: 'zacht' }, T('werkplaats_open', w.open)) : null, h('p', {}, T('werkplaats_uitleg')))));
  }
  fastLaneVak = h('div', { class: 'aanv-fl-vak', 'aria-live': 'polite' });
  delen.push(fastLaneVak);
  stap1Onder.replaceChildren(...delen);
  toonGebied();
}

async function controleerStap1() {
  if (!s.soort) {
    const f = blad.querySelector('.aanv-soort-fout'); if (f) f.textContent = T('fout_soort');
    return meldFouten([blad.querySelector('.aanv-soort input')]);
  }
  if (!metAdres()) { await controleerGebied(); return null; }
  const fouten = [];
  const [pc, nr] = ['postcode', 'huisnummer'].map(n => blad.querySelector(`[name=${n}]`)?.closest('.v2-veld'));
  if (!pcGeldig(s.postcode)) { pc?.zetFout(T('fout_postcode')); fouten.push(pc?.invoer); }
  if (!nrGeldig(s.huisnummer)) { nr?.zetFout(T('fout_huisnummer')); fouten.push(nr?.invoer); }
  if (fouten.length) return meldFouten(fouten);
  const g = await controleerGebied();
  if (!g) return pc?.invoer;
  if (!g.indicatie.in_gebied) { toast(T('fout_buiten'), { soort: 'fout' }); return blad.querySelector('.aanv-gebied.buiten button') || pc?.invoer; }
  return null;
}

// ---- Stap 2: fietsen ---------------------------------------------------------------------------------------------
function stap2() {
  const lijst = h('div', { class: 'aanv-fietsen' }, s.fietsen.map((f, i) => fietsKaart(f, i)));
  const erbij = h('button', { type: 'button', class: 'aanv-fiets-erbij', disabled: s.fietsen.length >= MAX_FIETSEN, onclick: () => {
    s.fietsen.push(nieuweFiets()); bewaar(); teken();
    const kaarten = blad.querySelectorAll('.aanv-fiets');
    const laatste = kaarten[kaarten.length - 1];
    laatste?.scrollIntoView({ block: 'start', behavior: stil() ? 'auto' : 'smooth' });
    laatste?.querySelector('h2')?.focus({ preventScroll: true });
  } }, h('span', { class: 'aanv-plus', 'aria-hidden': 'true' }, '+'), T('fiets_erbij'));
  return [lijst, erbij, s.fietsen.length >= MAX_FIETSEN ? h('p', { class: 'zacht klein' }, T('fiets_max', MAX_FIETSEN)) : null,
    h('datalist', { id: 'aanv-merken' }, MERKEN.map(m => h('option', { value: m })))];
}

/** Een keuzerondje als tegel of knopje (radio of vinkje), met een vinkje dat erin springt. */
function keuze({ naam, waarde, aan, inhoud, klasse, type = 'radio', opKeuze, beschrijving = null }) {
  return h('label', { class: klasse },
    h('input', { type, name: naam, value: waarde, checked: aan, 'aria-describedby': beschrijving, onchange: e => opKeuze(waarde, e.target.checked) }),
    h('span', { class: 'aanv-keuze-vlak' }, inhoud, h('span', { class: 'aanv-keuze-vink', 'aria-hidden': 'true' }, icoon('vink'))));
}

function fietsKaart(f, i) {
  const meer = s.fietsen.length > 1;
  const kaart = h('section', { class: 'kaart aanv-fiets', 'data-sleutel': f.sleutel, 'aria-labelledby': `aanv-fiets-${f.sleutel}` });
  const opnieuw = focusNaam => {
    const nieuw = fietsKaart(f, i);
    kaart.replaceWith(nieuw);
    if (focusNaam) nieuw.querySelector(focusNaam)?.focus();
  };
  kaart.append(h('div', { class: 'aanv-fiets-kop' },
    h('h2', { id: `aanv-fiets-${f.sleutel}`, tabindex: '-1', class: meer ? '' : 'alleen-lezer' }, T('fiets_n', i + 1)),
    meer ? h('button', { type: 'button', class: 'mini gevaar', onclick: () => haalFietsWeg(f, i) }, icoon('kruis'), h('span', { class: 'alleen-lezer' }, T('fiets_weg', i + 1)), h('span', { 'aria-hidden': 'true' }, T('fiets_weg_ja'))) : null));

  // Een ingelogde klant kiest uit zijn eigen fietsen (of een andere).
  const eigen = ik?.fietsen || [];
  if (eigen.length) {
    const kies = w => { kiesEigenFiets(f, w === 'anders' ? null : eigen.find(x => String(x.id) === w)); bewaar(); opnieuw(`input[name="eigen-${f.sleutel}"][value="${w}"]`); };
    kaart.append(h('fieldset', { class: 'aanv-vraag aanv-eigen' }, h('legend', {}, T('jouw_fietsen')),
      h('div', { class: 'aanv-knopjes' },
        eigen.map(e => keuze({ naam: `eigen-${f.sleutel}`, waarde: String(e.id), aan: f.fiets_id === e.id, klasse: 'aanv-knopje', opKeuze: kies,
          inhoud: [icoon('fiets'), h('span', {}, [e.merk, e.model].filter(Boolean).join(' ') || (e.type ? T('types')[e.type] || e.type : T('fiets_n', '')))] })),
        keuze({ naam: `eigen-${f.sleutel}`, waarde: 'anders', aan: !f.fiets_id, klasse: 'aanv-knopje', opKeuze: kies, inhoud: [h('span', {}, T('andere_fiets'))] }))));
  }

  if (!f.fiets_id) {
    const tegels = TYPES.map(t => {
      const plaatje = h('span', { class: 'aanv-tegel-beeld' });
      plaatje.innerHTML = fietsTekening(t);          // vaste tekening uit tekeningen.js
      return keuze({ naam: `type-${f.sleutel}`, waarde: t, aan: f.type === t, klasse: 'aanv-tegel', inhoud: [plaatje, h('span', { class: 'aanv-tegel-naam' }, T('types')[t])],
        opKeuze: w => {
          f.type = w;
          // Een merk-knopje dat bij deze soort niet bestaat, blijft gewoon gekozen (als "Ander merk" met de naam erin).
          if (f.merk_keuze === 'knop' && !merkKnoppen(f).includes(f.merk)) f.merk_keuze = 'ander';
          bewaar(); opnieuw(`input[name="type-${f.sleutel}"][value="${w}"]`);
        } });
    });
    kaart.append(h('fieldset', { class: 'aanv-vraag aanv-types' }, h('legend', {}, T('type_vraag'), h('span', { class: 'v2-optioneel' }, ` ${T('optioneel')}`)), h('div', { class: 'aanv-tegels' }, tegels)));
  }
  if (!f.fiets_id || !eigenFiets(f)?.merk) kaart.append(merkVraag(f, i, opnieuw));
  if (!f.fiets_id) {
    const model = taalVeld(T, { label: T('model'), naam: `model-${i}`, waarde: f.model, verplicht: false, autocomplete: 'off', maxlength: 80, hulp: T('model_hulp') });
    model.invoer.addEventListener('input', () => { f.model = model.invoer.value; bewaar(); });
    kaart.append(model);
  }
  kaart.append(klachtVraag(f, i), fotoVak(f));
  return kaart;
}

function merkVraag(f, i, opnieuw) {
  const foutId = `aanv-merk-${f.sleutel}-fout`;
  const fout = h('p', { class: 'v2-veld-fout aanv-merk-fout', role: 'alert', id: foutId });
  const knoppen = merkKnoppen(f);
  const kies = w => {
    f.merk_keuze = w === '__ander' ? 'ander' : w === '__weet_niet' ? 'onbekend' : 'knop';
    if (f.merk_keuze === 'knop') f.merk = w;
    else if (f.merk_keuze === 'onbekend') f.merk = '';
    else if (knoppen.includes(f.merk)) f.merk = '';
    bewaar();
    opnieuw(f.merk_keuze === 'ander' ? `[name="merk-${i}"]` : `input[name="merkkeuze-${f.sleutel}"][value="${w}"]`);
  };
  const vak = h('fieldset', { class: 'aanv-vraag aanv-merken' }, h('legend', {}, T('merk_vraag')),
    h('div', { class: 'aanv-knopjes' },
      knoppen.map(m => keuze({ naam: `merkkeuze-${f.sleutel}`, waarde: m, aan: f.merk_keuze === 'knop' && f.merk === m, klasse: 'aanv-knopje', beschrijving: foutId, opKeuze: kies, inhoud: [h('span', {}, m)] })),
      keuze({ naam: `merkkeuze-${f.sleutel}`, waarde: '__ander', aan: f.merk_keuze === 'ander', klasse: 'aanv-knopje', beschrijving: foutId, opKeuze: kies, inhoud: [h('span', {}, `${T('merk_ander')}…`)] }),
      keuze({ naam: `merkkeuze-${f.sleutel}`, waarde: '__weet_niet', aan: f.merk_keuze === 'onbekend', klasse: 'aanv-knopje zacht-knopje', beschrijving: foutId, opKeuze: kies, inhoud: [h('span', {}, T('merk_weet_niet'))] })),
    fout);
  vak.zetFout = t => { fout.textContent = t || ''; vak.classList.toggle('met-fout', !!t); };
  if (f.merk_keuze === 'ander') {
    const ander = taalVeld(T, { label: T('merk_ander_label'), naam: `merk-${i}`, waarde: f.merk, verplicht: true, list: 'aanv-merken', autocomplete: 'off', maxlength: 80, hulp: T('merk_ander_hulp'), autocapitalize: 'words' });
    ander.classList.add('aanv-merk-ander');
    ander.invoer.addEventListener('input', () => { f.merk = ander.invoer.value; ander.zetFout(null); vak.zetFout(null); bewaar(); });
    vak.append(ander);
  }
  if (f.merk_keuze === 'onbekend') vak.append(h('p', { class: 'zacht klein aanv-merk-uitleg' }, T('merk_weet_niet_uitleg')));
  return vak;
}

function klachtVraag(f, i) {
  const foutId = `aanv-klacht-${f.sleutel}-fout`;
  const fout = h('p', { class: 'v2-veld-fout', role: 'alert', id: foutId });
  const lijst = KLACHTEN.filter(k => k !== 'accu' || MET_ACCU.includes(f.type) || f.klachten.includes('accu'));
  const toelichting = taalVeld(T, { label: T('klacht_toelichting'), naam: `klacht-${i}`, type: 'textarea', waarde: f.klacht, verplicht: !f.klachten.length,
    hulp: T('klacht_toelichting_hulp'), maxlength: 1800, rows: 3 });
  toelichting.classList.add('aanv-klacht');
  const zetVerplicht = () => {
    const optie = toelichting.querySelector('.v2-optioneel');
    if (f.klachten.length && !optie) toelichting.querySelector('label').append(h('span', { class: 'v2-optioneel' }, ` ${T('optioneel')}`));
    if (!f.klachten.length && optie) optie.remove();
  };
  toelichting.invoer.addEventListener('input', () => { f.klacht = toelichting.invoer.value; vak.zetFout(null); bewaar(); });
  const vak = h('fieldset', { class: 'aanv-vraag aanv-klachten' }, h('legend', {}, T('klacht_vraag')), h('p', { class: 'v2-veld-hulp' }, T('klacht_snel')),
    h('div', { class: 'aanv-knopjes' }, lijst.map(k => keuze({ naam: `klachtkeuze-${f.sleutel}`, waarde: k, aan: f.klachten.includes(k), type: 'checkbox', klasse: 'aanv-knopje', beschrijving: foutId,
      inhoud: [h('span', {}, T('klachten')[k])],
      opKeuze: (w, aan) => { f.klachten = aan ? [...new Set([...f.klachten, w])] : f.klachten.filter(x => x !== w); vak.zetFout(null); zetVerplicht(); bewaar(); } }))),
    toelichting, fout);
  vak.zetFout = t => { fout.textContent = t || ''; vak.classList.toggle('met-fout', !!t); toelichting.invoer.setAttribute('aria-invalid', t ? 'true' : 'false'); };
  return vak;
}

const totaalBestanden = () => s.fietsen.reduce((n, f) => n + f.bijlagen.length, 0);
function fotoVak(f) {
  const lijst = h('ul', { class: 'v2-bestanden aanv-bijlagen' });
  const vul = () => lijst.replaceChildren(...f.bijlagen.map(b => bijlageRij(f, b, vul)));
  vul();
  const kiezer = uploadKnop({
    T, uploadUrl: `/api/aanvraag/upload?concept=${encodeURIComponent(s.concept)}`, max: Math.max(0, MAX_BESTANDEN - totaalBestanden()), tekst: T('fotos_knop'),
    opGeupload: b => { f.bijlagen.push({ id: b.id, soort: b.soort, mime: b.mime, naam: b.naam, grootte: b.grootte }); bewaar(); vul(); },
  });
  return h('div', { class: 'aanv-vraag aanv-fotos' }, h('p', { class: 'aanv-label' }, T('fotos'), h('span', { class: 'v2-optioneel' }, ` ${T('optioneel')}`)),
    h('p', { class: 'v2-veld-hulp' }, T('fotos_hulp')), lijst, kiezer);
}
function bijlageRij(f, b, vul) {
  const beeldje = b.soort === 'foto' && b.mime !== 'image/heic'
    ? h('img', { src: `/api/aanvraag/upload/${b.id}?concept=${encodeURIComponent(s.concept)}`, alt: '', loading: 'lazy' })
    : icoon(b.soort === 'video' ? 'video' : b.soort === 'foto' ? 'foto' : 'document');
  return h('li', { class: 'v2-bestand' }, h('span', { class: 'v2-bestand-beeld' }, beeldje),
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
  const heeftIets = f.merk || f.model || f.klacht || f.klachten.length || f.bijlagen.length || f.fiets_id || f.type;
  if (heeftIets && !(await bevestig({ titel: T('fiets_weg_vraag', i + 1), tekst: T('fiets_weg_tekst'), ja: T('fiets_weg_ja'), nee: T('fiets_weg_nee'), gevaarlijk: true }))) return;
  await Promise.all(f.bijlagen.map(verwijderBestand));
  s.fietsen = s.fietsen.filter(x => x !== f);
  bewaar(); teken();
  toast(T('fiets_weg_klaar'));
  const kaarten = blad.querySelectorAll('.aanv-fiets h2');
  kaarten[Math.min(i, kaarten.length - 1)]?.focus();
}

/** Stap 2 nalopen; zet de meldingen bij de velden. merkFout: een melding van de server voor één fiets. */
function controleerStap2({ merkFout = null } = {}) {
  if (blad.querySelector('.aanv-upload .v2-bestand.bezig')) { toast(T('upload_bezig'), { soort: 'let-op' }); return blad.querySelector('.aanv-upload .v2-bestand.bezig'); }
  const fouten = [];
  s.fietsen.forEach((f, i) => {
    const kaart = blad.querySelector(`.aanv-fiets[data-sleutel="${f.sleutel}"]`);
    const merkVak = kaart?.querySelector('.aanv-merken');
    if (merkFout && merkFout.fiets === i) { merkVak?.zetFout(merkFout.tekst); fouten.push(merkVak?.querySelector('input')); }
    else if (!merkVan(f) && f.merk_keuze !== 'onbekend') {
      if (f.merk_keuze === 'ander') { const v = kaart?.querySelector('.aanv-merk-ander'); v?.zetFout(T('fout_merk_ander')); fouten.push(v?.invoer); }
      else { merkVak?.zetFout(T('fout_merk')); fouten.push(merkVak?.querySelector('input')); }
    }
    if (!klachtTekst(f)) { const k = kaart?.querySelector('.aanv-klachten'); k?.zetFout(T('fout_klacht')); fouten.push(k?.querySelector('input')); }
  });
  return meldFouten(fouten);
}

// ---- Stap 3: gegevens ------------------------------------------------------------------------------------------------
let kortingVak = null;
function stap3() {
  const velden = [h('h2', { class: 'aanv-kaart-kop' }, icoon('persoon'), T('s3_gegevens'))];
  if (ingelogd()) velden.push(h('p', { class: 'aanv-ingelogd' }, icoon('persoon'), T('ingelogd_als', ik.klant.email)));
  velden.push(invoerVeld('naam', { label: T('naam'), verplicht: true, autocomplete: 'name', maxlength: 200, autocapitalize: 'words' }));
  if (ingelogd()) velden.push(taalVeld(T, { label: T('email'), naam: 'email', type: 'email', waarde: ik.klant.email, readonly: true, hulp: T('email_vast'), verplicht: true }));
  else velden.push(invoerVeld('email', { label: T('email'), type: 'email', verplicht: true, autocomplete: 'email', inputmode: 'email', maxlength: 200, hulp: T('email_hulp'), spellcheck: 'false', autocapitalize: 'off' }));
  velden.push(invoerVeld('telefoon', { label: T('telefoon'), type: 'tel', verplicht: true, autocomplete: 'tel', inputmode: 'tel', maxlength: 40, hulp: T('telefoon_hulp') }));
  const bedrijf = invoerVeld('bedrijfsnaam', { label: T('bedrijfsnaam'), verplicht: true, autocomplete: 'organization', maxlength: 200 });
  bedrijf.classList.add('aanv-bedrijf');
  bedrijf.hidden = !s.zakelijk;
  velden.push(vinkvak({ naam: 'zakelijk', aan: s.zakelijk, tekst: T('zakelijk'), opWissel: aan => { s.zakelijk = aan; bedrijf.hidden = !aan; bewaar(); if (aan) bedrijf.invoer.focus(); } }), bedrijf);

  const adres = [];
  if (metAdres()) {
    const gevonden = gebied?.gevonden && s.straat && s.plaats;
    adres.push(h('h2', { class: 'aanv-kaart-kop' }, icoon('locatie'), T('adres')));
    if (gevonden) {
      adres.push(h('div', { class: 'aanv-adresregel' }, h('span', {}, `${s.straat} ${s.huisnummer.trim()}`, h('br'), `${pcNetjes(s.postcode)} ${s.plaats}`),
        h('button', { type: 'button', class: 'mini', 'aria-label': `${T('wijzig')}: ${T('adres')}`, onclick: () => naarStap(0) }, T('wijzig'))));
    } else {
      adres.push(h('div', { class: 'aanv-adresregel' }, h('span', {}, `${pcNetjes(s.postcode)}, ${s.huisnummer}`), h('button', { type: 'button', class: 'mini', 'aria-label': `${T('wijzig')}: ${T('adres')}`, onclick: () => naarStap(0) }, T('wijzig'))),
        invoerVeld('straat', { label: T('straat'), verplicht: true, autocomplete: 'address-line1', maxlength: 200 }),
        invoerVeld('plaats', { label: T('plaats'), verplicht: true, autocomplete: 'address-level2', maxlength: 120 }));
    }
  }

  // Kortingscode: achter een knopje (de meeste mensen hebben er geen), meteen controleren, met het effect erbij.
  kortingVak = h('div', { class: 'aanv-korting-uitkomst', 'aria-live': 'polite' });
  const codeDeel = h('div', { class: 'aanv-code-deel' });
  const toonCode = () => {
    if (!s.code_open && !s.kortingscode) {
      codeDeel.replaceChildren(h('button', { type: 'button', class: 'aanv-link-knop', 'aria-expanded': 'false', onclick: () => { s.code_open = true; bewaar(); toonCode(); codeDeel.querySelector('input')?.focus(); } }, T('code_heb_je')));
      return;
    }
    const code = taalVeld(T, { label: T('kortingscode'), naam: 'kortingscode', waarde: s.code_invoer || s.kortingscode, verplicht: false, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 40 });
    code.invoer.addEventListener('input', () => { s.code_invoer = code.invoer.value; code.zetFout(null); bewaar(); });
    code.invoer.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); pasCodeToe(code); } });
    codeDeel.replaceChildren(h('div', { class: 'aanv-code' }, code, h('button', { type: 'button', class: 'aanv-code-knop', onclick: () => pasCodeToe(code) }, T('toepassen'))), kortingVak);
  };
  toonCode();
  toonKorting();

  const whatsapp = vinkvak({ naam: 'whatsapp', aan: s.whatsapp, tekst: T('whatsapp'), opWissel: aan => { s.whatsapp = aan; bewaar(); } });
  const akkoord = vinkvak({ naam: 'akkoord', aan: s.akkoord, tekst: T('akkoord'), klasse: 'aanv-akkoord', opWissel: aan => { s.akkoord = aan; akkoord.zetFout(null); bewaar(); } });
  // Het lokveld: mensen zien het niet en vullen het niet in; bots wel.
  const lok = h('div', { class: 'aanv-lok', 'aria-hidden': 'true' }, h('label', {}, 'Website', h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' })));

  return [h('section', { class: 'kaart aanv-gegevens' }, velden),
    adres.length ? h('section', { class: 'kaart aanv-adres' }, adres) : null,
    h('section', { class: 'kaart' }, invoerVeld('opmerking', { label: T('opmerking'), type: 'textarea', verplicht: false, hulp: T('opmerking_hulp'), maxlength: 2000, rows: 3 }), codeDeel),
    h('section', { class: 'kaart aanv-toestemming' }, whatsapp, akkoord), lok];
}

async function pasCodeToe(codeVeld) {
  const code = String(codeVeld.invoer.value || '').trim().toUpperCase().replace(/\s/g, '');
  if (!code) { s.kortingscode = ''; bewaar(); toonKorting(); return; }
  codeVeld.zetFout(null);
  try {
    const p = await api('/aanvraag/prijs', { body: prijsVraag(code) });
    if (p.kortingscode?.geldig) {
      s.kortingscode = code; s.code_invoer = code; codeVeld.invoer.value = code;
      prijsUit = { sleutel: prijsSleutel(), p }; bewaar();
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
    h('button', { type: 'button', class: 'mini', onclick: () => { s.kortingscode = ''; s.code_invoer = ''; bewaar(); const i = blad.querySelector('[name=kortingscode]'); if (i) { i.value = ''; i.focus(); } toonKorting(); } }, T('code_weg'))));
  if (!p) { const sleutel = prijsSleutel(); api('/aanvraag/prijs', { body: prijsVraag() }).then(x => { if (x.kortingscode?.geldig && sleutel === prijsSleutel()) { prijsUit = { sleutel, p: x }; toonKorting(x); werkBonBij(); } }).catch(() => {}); }
}

function controleerStap3() {
  const fouten = [];
  const zet = (naam, fout) => { const v = blad.querySelector(`[name=${naam}]`)?.closest('.v2-veld, .aanv-vink'); v?.zetFout(fout); fouten.push(v?.invoer); };
  if (!s.naam.trim()) zet('naam', T('fout_naam'));
  if (!ingelogd() && !mailGeldig(s.email)) zet('email', T('fout_email'));
  if (!telGeldig(s.telefoon)) zet('telefoon', T('fout_telefoon'));
  if (s.zakelijk && !s.bedrijfsnaam.trim()) zet('bedrijfsnaam', T('fout_bedrijf'));
  if (metAdres() && !(gebied?.gevonden && s.straat && s.plaats)) {
    if (!s.straat.trim()) zet('straat', T('fout_straat'));
    if (!s.plaats.trim()) zet('plaats', T('fout_plaats'));
  }
  if (!s.akkoord) zet('akkoord', T('fout_akkoord'));
  return meldFouten(fouten);
}

// ---- Stap 4: controleren en indienen (het overzicht en de prijs staan op de werkbon) ------------------------------------
function stap4() {
  laadPrijs();
  return [indienFout ? h('div', { class: 'melding fout', role: 'alert', id: 'aanv-indienfout' }, indienFout) : null];
}
async function laadPrijs() {
  prijsFout = null;
  try {
    const p = await api('/aanvraag/prijs', { body: prijsVraag() });
    if (s.kortingscode && !p.kortingscode?.geldig) {
      s.kortingscode = ''; bewaar();
      toast(s.taal === 'en' ? T('code_ongeldig') : p.kortingscode?.reden || T('code_ongeldig'), { soort: 'fout' });
    }
    prijsUit = { sleutel: prijsSleutel(), p };
  } catch (e) { prijsFout = foutTekst(e); }
  werkBonBij();
}

/** Indienen: met fetch zelf, zodat een fout bij een veld (veld, fiets) uit het antwoord bij dat veld komt. */
async function stuurAanvraag(body) {
  let res;
  try { res = await fetch('/api/aanvraag/indienen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }); }
  catch { const e = new Error(T('fout_verbinding')); throw e; }
  let data = null;
  try { data = await res.json(); } catch { /* geen inhoud */ }
  if (!res.ok) { const e = new Error(data?.fout || T('fout_algemeen')); e.status = res.status; e.veld = data?.veld; e.fiets = data?.fiets; throw e; }
  return data;
}

async function dienIn() {
  if (bezig) return;
  bezig = true; indienFout = null; teken();
  try {
    const uit = await stuurAanvraag({
      soort: s.soort, taal: s.taal, concept: s.concept, website: blad.querySelector('[name=website]')?.value || '',
      klant: { naam: s.naam, email: ingelogd() ? undefined : s.email, telefoon: s.telefoon, zakelijk: s.zakelijk, bedrijfsnaam: s.zakelijk ? s.bedrijfsnaam : undefined },
      adres: metAdres() ? { postcode: s.postcode, huisnummer: s.huisnummer, straat: s.straat, plaats: s.plaats } : undefined,
      fietsen: s.fietsen.map(f => ({ fiets_id: f.fiets_id || undefined, merk: f.merk_keuze === 'onbekend' ? undefined : f.merk.trim() || undefined, merk_onbekend: f.merk_keuze === 'onbekend' || undefined,
        model: f.model, type: f.type || undefined, klacht: klachtTekst(f), bijlagen: f.bijlagen.map(b => b.id) })),
      opmerking: s.opmerking, fast_lane: s.fast_lane, kortingscode: s.kortingscode || undefined, whatsapp_toestemming: s.whatsapp, akkoord: s.akkoord,
    });
    const email = ingelogd() ? ik.klant.email : s.email.trim();
    const fietsen = s.fietsen.map(bonFietsNaam).filter(Boolean).slice(0, MAX_FIETSEN);   // alleen voor de werkbon op het bedankscherm
    s = { versie: 1, stap: 0, concept: willekeurig(), taal: s.taal, klaar: { nummer: uit.nummer, token: uit.token, soort: uit.soort, ingelogd: uit.ingelogd, email, fietsen } };
    bezig = false;
    bewaar();
    stempelSlaat = true;     // de stempel slaat één keer (de opmaak laat dat weg bij beperkte beweging)
    teken();
    scrollTo({ top: 0 });
    document.getElementById('aanv-titel')?.focus({ preventScroll: true });
  } catch (e) {
    bezig = false;
    // Een fout bij een veld: terug naar de stap van dat veld, met de melding erbij.
    if (e.veld === 'merk' && Number.isInteger(e.fiets)) {
      naarStap(1);
      const tekst = s.taal === 'en' ? T('fout_merk') : e.message;
      controleerStap2({ merkFout: { fiets: e.fiets, tekst } })?.focus();
      return;
    }
    if (e.veld === 'soort') {
      s.soort = null; bewaar(); naarStap(0);
      const f = blad.querySelector('.aanv-soort-fout'); if (f) f.textContent = s.taal === 'en' ? T('fout_soort_aanbod') : e.message;
      blad.querySelector('.aanv-soort input')?.focus();
      return;
    }
    indienFout = foutTekst(e);
    teken();
    blad.querySelector('#aanv-indienfout')?.scrollIntoView({ block: 'center' });
    toast(indienFout, { soort: 'fout' });
  }
}

/** Volgende: de stap controleren; bij een fout naar het eerste veld met een fout. Op de laatste stap: indienen. */
async function verder() {
  if (bezig) return;
  const controle = [controleerStap1, controleerStap2, controleerStap3, null][s.stap];
  if (controle) {
    const fout = await controle();
    if (fout) { fout.focus?.(); fout.scrollIntoView?.({ block: 'center', behavior: stil() ? 'auto' : 'smooth' }); return; }
    naarStap(s.stap + 1);
  } else dienIn();
}

// ---- Bevestiging -------------------------------------------------------------------------------------------------
function bevestiging() {
  const k = s.klaar;
  const stap = (nr, titel, tekst) => h('li', {}, h('span', { class: 'aanv-nu-nr', 'aria-hidden': 'true' }, String(nr)), h('div', {}, h('strong', {}, titel), h('p', { class: 'zacht' }, tekst)));
  const werkplaats = k.soort === 'werkplaats';
  const w = instelling.werkplaats || {};
  return h('div', { class: 'aanv-klaar' },
    h('section', { class: 'kaart aanv-klaar-kaart' },
      h('p', {}, T('klaar_tekst', k.nummer)),
      werkplaats && w.adres ? h('p', { class: 'aanv-klaar-mail' }, icoon('werkplaats'), h('span', {}, T('klaar_werkplaats', w.adres))) : null),
    h('section', { class: 'kaart aanv-nu' }, h('h2', {}, T('nu_kop')), h('ol', { class: 'aanv-nu-lijst' },
      stap(1, T('nu_1'), T('nu_1_tekst')),
      stap(2, werkplaats ? T('nu_2_werkplaats') : T('nu_2'), werkplaats ? T('nu_2_werkplaats_tekst') : T('nu_2_tekst')),
      stap(3, T('nu_3'), T('nu_3_tekst')))),
    h('div', { class: 'aanv-klaar-knoppen' },
      h('a', { class: 'knop primair groot', href: `/status/${k.token}${s.taal === 'en' ? '?taal=en' : ''}` }, T('status_knop'), h('span', { 'aria-hidden': 'true' }, '→')),
      k.ingelogd ? h('a', { class: 'knop groot', href: '/account' }, T('naar_account')) : null,
      h('button', { type: 'button', class: 'groot', onclick: () => {
        const taal = s.taal; s = nieuweStand(); s.taal = taal; if (ik?.klant) stelKlantVoor(); bewaar(); history.replaceState({ stap: 0 }, ''); teken();
        document.getElementById('aanv-titel')?.focus();
      } }, T('nog_een'))));
}

start();
