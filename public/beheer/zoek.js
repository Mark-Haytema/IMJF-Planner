// Zoek overal (versie 0.15): één zoekvenster voor werkorders, ritten, monteurs en de schermen van de planner.
// Het opent met de knop in het menu, met Ctrl+K of Cmd+K en met "/" (zie beheer.js). Het venster is een <dialog>:
// de pagina eronder is gedimd en niet te bedienen, Escape sluit, en zolang het open staat ververst het planbord niet
// (dat kijkt naar dialog[open]). Voor het toetsenbord en schermlezers is het een combobox met een lijst eronder:
// de focus blijft in het zoekveld, de pijltjes verplaatsen de keuze (aria-activedescendant), Enter opent.
import { api, h, statusLabel } from '/gedeeld.js';

const WACHT_MS = 180; // zo lang wachten na de laatste toets voordat de server wordt gevraagd
const plusDag = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dagNaam = d => new Date(d + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const hoofdletter = t => t.charAt(0).toUpperCase() + t.slice(1);

/** 'vandaag', 'morgen', 'JJJJ-MM-DD', 'D-M' of 'D-M-JJJJ' als datum (zonder jaar: dit jaar), anders null. Zelfde regels als de server. */
function alsDatum(tekst, vandaag) {
  const t = tekst.trim().toLowerCase(), woord = { gisteren: -1, vandaag: 0, morgen: 1, overmorgen: 2 }[t];
  if (woord != null) return plusDag(vandaag, woord);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t), nl = /^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{4}))?$/.exec(t);
  if (!iso && !nl) return null;
  const [jaar, maand, dag] = iso ? [iso[1], iso[2], iso[3]] : [nl[3] || vandaag.slice(0, 4), nl[2], nl[1]];
  const datum = `${jaar}-${String(maand).padStart(2, '0')}-${String(dag).padStart(2, '0')}`, d = new Date(`${datum}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === datum ? datum : null;
}

/** De tekst met het gezochte stuk erin gemarkeerd, zodat je ziet waarom iets is gevonden. */
function markeer(tekst, zoek) {
  const t = String(tekst ?? ''), n = zoek ? t.toLowerCase().indexOf(zoek.toLowerCase()) : -1;
  return n < 0 ? [t] : [t.slice(0, n), h('mark', {}, t.slice(n, n + zoek.length)), t.slice(n + zoek.length)];
}

/**
 * Maakt het zoekvenster. De aanroeper (beheer.js) geeft mee:
 *   icoon(naam)  - een lijn-icoon uit het menu
 *   schermen()   - de schermen waar deze gebruiker bij mag: { id, naam, sub?, deel?, icoon, vaak?, extra? }
 *   vandaag()    - de datum van vandaag (JJJJ-MM-DD)
 *   open         - wat er gebeurt bij een keuze: { werkorder(w), rit(r), monteur(m), scherm(s), dag(datum) }
 */
export function maakZoek({ icoon, schermen, vandaag, open }) {
  let vorige = null, timer = null, vraagNr = 0, opties = [], actief = 0, bezig = false;
  let gevonden = { werkorders: [], ritten: [], monteurs: [] }, gevondenVoor = '', zelfGekozen = false; // zelfGekozen: de keuze is met de pijltjes of de muis verplaatst

  const invoer = h('input', { type: 'search', id: 'zoek-overal', role: 'combobox', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go',
    placeholder: 'Zoek een klant, adres, rit, monteur of scherm', 'aria-label': 'Zoek overal: klant, adres, referentie, telefoon, rit, monteur of scherm',
    'aria-expanded': 'true', 'aria-controls': 'zoek-lijst', 'aria-autocomplete': 'list', 'aria-haspopup': 'listbox' });
  const lijst = h('div', { class: 'zoek-lijst', id: 'zoek-lijst', role: 'listbox', 'aria-label': 'Treffers' });
  const stand = h('p', { class: 'alleen-lezer', role: 'status' });
  const toets = (teken, wat) => h('span', {}, h('kbd', {}, teken), wat);
  const dlg = h('dialog', { class: 'zoekvenster', 'aria-label': 'Zoek overal' },
    h('div', { class: 'zoek-invoer' }, icoon('zoek'), invoer),
    lijst, stand,
    h('div', { class: 'zoek-voet', 'aria-hidden': 'true' }, toets('↑↓', 'kiezen'), toets('↵', 'openen'), toets('esc', 'sluiten')));

  /** Bouwt de lijst op uit wat de server vond en uit de schermen die bij de zoektekst passen. */
  function teken() {
    const tekst = invoer.value.trim(), q = tekst.toLowerCase(), woorden = q.split(/\s+/).filter(Boolean);
    const vorigeSleutel = opties[actief]?.sleutel;
    const groepen = [];
    if (tekst.length >= 2) {
      // Tijdens het wachten op een nieuw antwoord blijven de vorige treffers staan; dat leest rustiger dan een lijst die knippert.
      const m = gevondenVoor ? tekst : '';
      groepen.push(['Werkorders', gevonden.werkorders.map(w => ({ sleutel: `w${w.id}`, doe: () => open.werkorder(w),
        inhoud: [h('span', { class: 'zoek-tekst' }, h('strong', {}, markeer(w.klant_naam || 'Klant', m)), h('span', { class: 'zacht' }, markeer(w.adres, m)), h('span', { class: 'zacht zoek-ref' }, markeer(w.extern_ref, m))), statusLabel(w.status)] }))]);
      groepen.push(['Ritten', gevonden.ritten.map(r => ({ sleutel: `r${r.id}`, doe: () => open.rit(r),
        inhoud: [icoon('planning'), h('span', { class: 'zoek-tekst' }, h('strong', {}, hoofdletter(r.datum_tekst)), h('span', { class: 'zacht' }, markeer(r.monteur, m))), statusLabel(r.status)] }))]);
      groepen.push(['Monteurs', gevonden.monteurs.map(x => ({ sleutel: `m${x.id}`, doe: () => open.monteur(x),
        inhoud: [icoon('monteurs'), h('span', { class: 'zoek-tekst' }, h('strong', {}, markeer(x.naam, m))), h('span', { class: 'zacht klein' }, 'Monteur')] }))]);
    }
    // Ga naar: zonder zoektekst de meest gebruikte schermen, anders alles wat bij de tekst past (ook een datum: het planbord van die dag).
    const alle = schermen(), past = s => woorden.every(w => `${s.naam} ${s.sub || ''} ${s.extra || ''}`.toLowerCase().includes(w));
    // Wat het woord in zijn naam heeft staat boven wat alleen op een trefwoord is gevonden.
    const opNaam = s => (woorden.every(w => `${s.naam} ${s.sub || ''}`.toLowerCase().includes(w)) ? 0 : 1);
    const ga = (woorden.length ? alle.filter(past).sort((a, b) => opNaam(a) - opNaam(b)) : alle.filter(s => s.vaak)).slice(0, 8).map(s => ({ sleutel: `s${s.id}/${s.deel || ''}`, doe: () => open.scherm(s),
      inhoud: [icoon(s.icoon), h('span', { class: 'zoek-tekst' }, h('strong', {}, s.naam), s.sub ? h('span', { class: 'zacht' }, s.sub) : null)] }));
    const datum = alsDatum(tekst, vandaag());
    if (datum) ga.unshift({ sleutel: `d${datum}`, doe: () => open.dag(datum),
      inhoud: [icoon('planning'), h('span', { class: 'zoek-tekst' }, h('strong', {}, 'Planbord'), h('span', { class: 'zacht' }, dagNaam(datum)))] });
    groepen.push(['Ga naar', ga]);

    opties = [];
    const delen = groepen.filter(([, rijen]) => rijen.length).map(([kop, rijen], g) => h('div', { class: 'zoek-groep', role: 'group', 'aria-labelledby': `zoek-kop-${g}` },
      h('div', { class: 'zoek-groep-kop', id: `zoek-kop-${g}`, role: 'presentation' }, kop),
      h('div', { class: 'zoek-rijen', role: 'presentation' }, rijen.map(o => {
        const n = opties.length;
        o.el = h('div', { class: 'zoek-optie', role: 'option', id: `zoek-optie-${n}`, 'aria-selected': 'false', onmousemove: () => { if (n !== actief) { zelfGekozen = true; kiesActief(n, false); } }, onclick: () => kies(o) }, o.inhoud);
        opties.push(o);
        return o.el;
      }))));
    const wacht = tekst.length >= 2 && (bezig || gevondenVoor !== tekst);
    const treffers = opties.length - ga.length;
    if (!opties.length) delen.push(h('p', { class: 'zoek-leeg' }, wacht ? 'Zoeken...' : [h('strong', {}, `Niets gevonden voor "${tekst}".`), ' Zoek op naam, adres, postcode, telefoonnummer of referentie. Een datum (bijvoorbeeld 1-12) geeft de ritten van die dag.']));
    else if (tekst.length >= 2 && !treffers && !wacht) delen.unshift(h('p', { class: 'zoek-leeg' }, `Geen werkorder, rit of monteur gevonden voor "${tekst}".`));
    lijst.replaceChildren(...delen);
    stand.textContent = wacht ? 'Zoeken...' : !opties.length ? 'Niets gevonden' : `${opties.length} ${opties.length === 1 ? 'keuze' : 'keuzes'}${tekst.length >= 2 ? `, waarvan ${treffers} ${treffers === 1 ? 'treffer' : 'treffers'}` : ''}`;
    // Wie zelf een regel heeft aangewezen houdt die als de treffers binnenkomen; anders is het steeds de bovenste.
    const zelfde = zelfGekozen ? opties.findIndex(o => o.sleutel === vorigeSleutel) : -1;
    kiesActief(Math.max(zelfde, 0), false);
  }

  function kiesActief(n, schuif = true) {
    if (!opties.length) { actief = 0; invoer.removeAttribute('aria-activedescendant'); return; }
    actief = (n + opties.length) % opties.length;
    opties.forEach((o, i) => o.el.setAttribute('aria-selected', String(i === actief)));
    invoer.setAttribute('aria-activedescendant', opties[actief].el.id);
    if (schuif) opties[actief].el.scrollIntoView({ block: 'nearest' });
  }

  function kies(o) {
    if (!o) return;
    dlg.close(); // de focus staat nu weer waar hij was; wat er wordt geopend neemt hem daarvandaan over
    o.doe();
  }

  /** Vraagt de server om treffers; een antwoord op een oudere vraag wordt weggegooid. */
  function zoekNu() {
    const tekst = invoer.value.trim(), nr = ++vraagNr;
    clearTimeout(timer); zelfGekozen = false;
    if (tekst.length < 2) { gevonden = { werkorders: [], ritten: [], monteurs: [] }; gevondenVoor = ''; bezig = false; return teken(); }
    teken(); // "Ga naar" volgt direct wat je typt
    timer = setTimeout(async () => {
      bezig = true;
      try {
        const uit = await api(`/beheer/zoek?q=${encodeURIComponent(tekst)}`);
        if (nr !== vraagNr) return;
        gevonden = uit; gevondenVoor = tekst;
      } catch (e) {
        if (nr !== vraagNr) return;
        gevonden = { werkorders: [], ritten: [], monteurs: [] }; gevondenVoor = tekst;
        if (e.status === 401) { dlg.close(); return open.uitgelogd?.(); }
      }
      bezig = false;
      if (dlg.open) teken();
    }, WACHT_MS);
  }

  invoer.addEventListener('input', zoekNu);
  invoer.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); zelfGekozen = true; kiesActief(actief + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); zelfGekozen = true; kiesActief(actief - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); kies(opties[actief]); }
    // Een zoekveld wist bij Escape eerst zijn eigen tekst; hier sluit Escape altijd meteen het venster.
    else if (e.key === 'Escape') { e.preventDefault(); dlg.close(); }
  });
  // Klikken naast het venster (op de gedimde pagina) sluit het.
  dlg.addEventListener('pointerdown', e => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    clearTimeout(timer); vraagNr++; bezig = false;
    dlg.remove();
    if (vorige?.isConnected) vorige.focus({ preventScroll: true });
    vorige = null;
  });

  return {
    /** Opent het venster (of zet de focus terug in het zoekveld als het al open staat). Niet als er al een ander venster open is. */
    open() {
      if (dlg.open) { invoer.focus(); invoer.select(); return; }
      if (document.querySelector('dialog[open]')) return;
      vorige = document.activeElement;
      invoer.value = ''; gevonden = { werkorders: [], ritten: [], monteurs: [] }; gevondenVoor = ''; opties = []; actief = 0; zelfGekozen = false;
      document.body.append(dlg);
      dlg.showModal();
      teken();
      invoer.focus();
    },
    dicht() { if (dlg.open) dlg.close(); },
  };
}
