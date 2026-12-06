// Nieuw binnen (versie 0.16, proef): werkorders uit het portaal die kantoor nog moet beoordelen, op het startscherm.
// Drie kolommen: links de lijst, in het midden het gekozen ticket, rechts inplannen (een kleine kaart met het adres en de
// ritten van de gekozen dag, en de eerste mogelijkheden). Op een smaller scherm staat de lijst als strook bovenaan en
// komen ticket en inplannen eronder.
// Het blok is één vast element dat beheer.js bij elke verversing van Vandaag opnieuw in het scherm zet: wat je hebt
// gekozen (ticket, soort klus, duur, moment) blijft daardoor staan. De lijst wordt bij elke verversing stil bijgewerkt;
// het ticket en de mogelijkheden alleen als je een ander ticket kiest, iets aanpast of een besluit neemt.
// Waar de tickets vandaan komen weet dit scherm niet: de server geeft `bron` mee (uit, nagebootst, portaal).
import { api, h, maakKaart, speld } from '/gedeeld.js';

const SOORT = { op_locatie: 'Op locatie', ophalen: 'Ophalen', afleveren: 'Afleveren', werkplaats: 'Werkplaats' };
const PAST_MIN = 15;              // tot zoveel extra rijtijd heet een moment op een rit met stops "past in de route"
const DETAIL_OUD_MS = 5 * 60000;  // zo oud mogen de getoonde mogelijkheden worden voordat ze stil worden ververst
const DAG_OUD_MS = 60000;         // zo lang worden de ritten van een dag voor de kleine kaart bewaard
// Eigen lijn-tekeningen op een raster van 24, voor wat het menu niet heeft.
const TEKENING = {
  huis: '<path d="M4.5 11.5L12 5l7.5 6.5M6.5 10v8.5h11V10M10 18.5v-5h4v5"/>',
  prijs: '<path d="M3.5 12.2V5.5a2 2 0 0 1 2-2h6.7l8.3 8.3a1.6 1.6 0 0 1 0 2.2l-6.5 6.5a1.6 1.6 0 0 1-2.2 0z"/><circle cx="8.2" cy="8.2" r="1.3"/>',
  hoorn: '<path d="M6.6 3.5h2.6l1.3 4-1.9 1.4a11 11 0 0 0 6.5 6.5l1.4-1.9 4 1.3v2.6a2 2 0 0 1-2.2 2A15.6 15.6 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/>',
  slot: '<rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
};
const eigen = naam => { const el = h('span', { class: 'icoon', 'aria-hidden': 'true' }); el.innerHTML = `<svg viewBox="0 0 24 24" focusable="false">${TEKENING[naam]}</svg>`; return el; }; // vaste tekeningen, geen invoer van buiten

const dagKort = d => new Date(d + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/\./g, '');
const vakTekst = label => String(label || '').replace(/\s*-\s*/, ' – ');
const euro = cent => `€ ${(cent / 100).toLocaleString('nl-NL', { minimumFractionDigits: cent % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const meervoud = (n, een, meer) => `${n} ${n === 1 ? een : meer}`;
const adresTekst = a => [[a.straat, a.huisnummer].filter(Boolean).join(' '), [a.postcode, a.plaats].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || 'Fiets';
/** Alleen adressen op de eigen site of met http(s): wat de bron als foto meegeeft komt van buiten. */
const veiligAdres = u => (/^(https?:\/\/|\/(?!\/))/i.test(String(u || '')) ? String(u) : null);

/** Zet de inhoud van een element: lijsten worden platgeslagen en wat leeg is (null, false) valt weg, net als bij h(). */
const vul = (el, ...kinderen) => el.replaceChildren(...kinderen.flat(Infinity).filter(k => k != null && k !== false));

function geleden(min) {
  if (min == null) return '';
  if (min < 1) return 'zojuist';
  if (min < 60) return `${min} min geleden`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} uur geleden`;
  const dagen = Math.floor(min / (24 * 60));
  return dagen === 1 ? 'gisteren' : `${dagen} dagen geleden`;
}

/**
 * Maakt het blok. De aanroeper (beheer.js) geeft mee:
 *   icoon(naam)       - een lijn-icoon uit het menu
 *   details(id)       - opent het venster met de details van een werkorder
 *   ritKleur(index)   - de kleur van een rit op het planbord (index in de ritten van die dag)
 *   naarPlanbord(d)   - opent het planbord van die dag
 *   bijGewijzigd()    - er is een besluit genomen: tellers en de rest van het startscherm kloppen niet meer
 *   uitgelogd()       - de sessie is verlopen
 */
export function maakNieuwBinnen({ icoon, details, ritKleur, naarPlanbord, bijGewijzigd, uitgelogd }) {
  let bron = 'uit', bronFout = null, tickets = [], redenen = [], werksoorten = null;
  // Bij de eigen aanvragen van Portaal v2 heet een ticket een aanvraag; uit het oude portaal komen werkorders.
  const ding = () => (bron === 'eigen' ? 'Aanvraag' : 'Werkorder');
  let gekozen = null;          // id van het gekozen ticket
  let detail = null;           // { id, data, opties, meerVanaf, op } zodra de server heeft geantwoord; null tijdens het laden
  let detailFout = null, vraagNr = 0, ladenVoor = null, wachtTimer = null, bezig = false, meerBezig = false;
  let melding = null;          // { soort: 'goed' | 'fout', tekst, werkorder?, datum? }: wat er het laatst is gebeurd
  const keuzes = new Map();    // ticket-id -> { werksoort?, duur_min?, optie? }: wat kantoor heeft aangepast of gekozen
  const dagen = new Map();     // datum -> { op, data }: de ritten van die dag, voor de kleine kaart
  let kaart = null, laag = null, kaartNr = 0;
  let schuif = null, toonGekozen = false; // waar de lijst stond voor een verversing, en of het gekozen kaartje daarna in beeld moet komen

  const telEl = h('p', { class: 'nb-tel' });
  // "Fiets ophalen (ophalen)" is dubbel: het soort werk tussen haakjes alleen als de naam het niet al zegt.
  const soortNaam = w => (w.soort && w.soort !== 'stop' && !w.naam.toLowerCase().includes(w.soort.slice(0, 5)) ? `${w.naam} (${w.soort})` : w.naam);
  const proefEl = h('span', { class: 'nb-proef', hidden: true }, 'Proef · nagebootst portaal');
  const statusEl = h('div', { class: 'nb-status', role: 'status', 'aria-live': 'polite' });
  const lijstEl = h('div', { class: 'nb-lijst', role: 'listbox', 'aria-label': 'Nieuwe werkorders', tabindex: '-1' });
  const ticketEl = h('section', { class: 'kaart nb-ticket', 'aria-label': 'Gekozen werkorder' });
  const planEl = h('section', { class: 'kaart nb-plan', 'aria-label': 'Inplannen' });
  const kaartEl = h('div', { class: 'kaartvlak nb-kaart' });
  const legendaEl = h('p', { class: 'nb-legenda' });
  const rasterEl = h('div', { class: 'nb-raster' }, lijstEl, ticketEl, planEl);
  const leegEl = h('p', { class: 'nb-leeg', hidden: true });
  const el = h('section', { class: 'nb', 'aria-labelledby': 'nb-kop' },
    h('div', { class: 'nb-kop' }, h('h2', { id: 'nb-kop' }, 'Nieuw binnen'), telEl, proefEl), statusEl, rasterEl, leegEl);

  // Op een smaller scherm is de lijst een strook die opzij schuift; hulpmiddelen horen dan dat hij liggend is.
  const strook = matchMedia('(max-width: 1249px)');
  const zetRichting = () => lijstEl.setAttribute('aria-orientation', strook.matches ? 'horizontal' : 'vertical');
  zetRichting(); strook.addEventListener('change', zetRichting);

  const huidig = () => tickets.find(t => t.id === gekozen) || null;
  const keuzeVan = id => { if (!keuzes.has(id)) keuzes.set(id, {}); return keuzes.get(id); };
  const optieSleutel = m => `${m.datum}|${m.tijdvak}`;
  /** Het moment dat nu is aangevinkt: wat kantoor koos, anders het eerste. */
  function gekozenOptie() {
    if (!detail?.opties.length) return null;
    const k = keuzes.get(detail.id)?.optie;
    return detail.opties.find(m => optieSleutel(m) === k) || detail.opties[0];
  }
  /** Tekent opnieuw zonder dat de focus verdwijnt: elementen met dezelfde sleutel (data-fk) krijgen hem terug. */
  function metFocus(fn) {
    const fk = el.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    fn();
    if (fk && document.activeElement?.dataset?.fk !== fk) el.querySelector(`[data-fk="${fk}"]:not(:disabled)`)?.focus({ preventScroll: true });
  }

  // ---- De lijst -----------------------------------------------------------------------------------
  function tekenLijst() {
    lijstEl.replaceChildren(...tickets.map(t => {
      const f = t.fietsen[0], regel = t.fietsen.length > 1 ? `${t.fietsen.length} fietsen · ${f.klacht || fietsNaam(f)}` : f ? [fietsNaam(f), f.klacht].filter(Boolean).join(' · ') : 'Geen fiets opgegeven';
      const actief = t.id === gekozen;
      return h('div', { class: 'nb-kaartje', role: 'option', id: `nb-t-${t.id}`, 'data-id': t.id, 'data-fk': `nb-t-${t.id}`, 'aria-selected': String(actief), tabindex: actief ? '0' : '-1',
        onclick: () => kies(t.id, { direct: true }) },
        h('strong', { class: 'nb-naam' }, t.klant.naam || 'Zonder naam'),
        h('span', { class: 'nb-regel' }, regel),
        h('span', { class: 'nb-pillen' }, h('span', { class: `nb-pil ${t.soort}` }, SOORT[t.soort] || t.soort),
          t.fast_lane ? h('span', { class: 'nb-pil snel' }, 'Fast Lane') : null,
          t.bron === 'partner' ? h('span', { class: 'nb-pil vlak' }, 'partner') : t.bron === 'kantoor' ? h('span', { class: 'nb-pil vlak' }, 'kantoor') : null,
          t.klant.zakelijk ? h('span', { class: 'nb-pil vlak' }, 'zakelijk') : null),
        h('span', { class: 'nb-tijd' }, geleden(t.wachtend_min)));
    }));
  }
  /** Schuift alleen de lijst zelf (niet de pagina) tot het gekozen kaartje in beeld staat: omlaag in de kolom, opzij in de strook. */
  function inBeeld() {
    const k = lijstEl.querySelector('[aria-selected="true"]');
    if (!k) return;
    const a = k.getBoundingClientRect(), b = lijstEl.getBoundingClientRect();
    if (a.left < b.left) lijstEl.scrollLeft -= b.left - a.left + 8; else if (a.right > b.right) lijstEl.scrollLeft += a.right - b.right + 8;
    if (a.top < b.top) lijstEl.scrollTop -= b.top - a.top + 8; else if (a.bottom > b.bottom) lijstEl.scrollTop += a.bottom - b.bottom + 8;
  }
  function markeerLijst() {
    for (const k of lijstEl.children) { const aan = String(k.dataset.id) === String(gekozen); k.setAttribute('aria-selected', String(aan)); k.tabIndex = aan ? 0 : -1; }
  }
  // Pijltjes lopen door de lijst (omhoog en omlaag; in de strook op een smal scherm ook links en rechts). Enter gaat naar de knoppen van het ticket.
  lijstEl.addEventListener('keydown', e => {
    const i = tickets.findIndex(t => t.id === gekozen);
    const naar = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tickets.length - 1 }[e.key];
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (ticketEl.querySelector('.nb-knoppen button:not(:disabled)') || ticketEl.querySelector('select, input'))?.focus(); return; }
    if (naar == null || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const t = tickets[Math.max(0, Math.min(tickets.length - 1, naar))];
    if (t && t.id !== gekozen) kies(t.id);
    lijstEl.querySelector('[aria-selected="true"]')?.focus();
  });

  /** Kiest een ticket. Met de pijltjes wacht het ophalen heel even, zodat doorlopen niet voor elk ticket de server vraagt. */
  function kies(id, { direct = false } = {}) {
    if (id === gekozen) return;
    gekozen = id; detail = null; detailFout = null;
    markeerLijst(); inBeeld();
    tekenTicket(); tekenPlan();
    clearTimeout(wachtTimer); wachtTimer = null;
    if (direct) laadDetail(); else wachtTimer = setTimeout(() => { wachtTimer = null; laadDetail(); }, 160);
  }

  // ---- Het ticket met zijn mogelijkheden ophalen ------------------------------------------------------
  async function laadDetail({ stil = false } = {}) {
    const t = huidig();
    if (!t) return;
    const nr = ++vraagNr, k = keuzes.get(t.id) || {};
    const vraag = new URLSearchParams();
    if (k.werksoort) vraag.set('werksoort', k.werksoort);
    if (k.duur_min) vraag.set('duur_min', k.duur_min);
    ladenVoor = t.id;
    try {
      const data = await api(`/beheer/nieuw/${encodeURIComponent(t.id)}${[...vraag].length ? `?${vraag}` : ''}`);
      if (nr !== vraagNr || gekozen !== t.id) return; // er is intussen iets anders gekozen
      ladenVoor = null;
      detail = { id: t.id, data, opties: data.mogelijkheden, meerVanaf: data.meer_vanaf, op: Date.now() };
      detailFout = null;
    } catch (e) {
      if (nr !== vraagNr || gekozen !== t.id) return;
      ladenVoor = null;
      if (e.status === 401) return uitgelogd();
      // Al beoordeeld door een collega, of weg: de lijst opnieuw halen laat zien wat er nog ligt.
      if (e.status === 409 || e.status === 404) { melding = { soort: 'fout', tekst: `${t.klant.naam || t.nummer}: ${e.message}` }; tekenStatus(); return laad(); }
      if (stil && detail) return;
      detail = null; detailFout = e.message;
    }
    metFocus(() => { tekenTicket(); tekenPlan(); });
  }

  // ---- Midden: het ticket ---------------------------------------------------------------------------
  function tekenTicket() {
    const t = huidig();
    if (!t) { ticketEl.replaceChildren(); return; }
    const d = detail?.data, werkplaats = t.soort === 'werkplaats', k = keuzeVan(t.id);
    ticketEl.setAttribute('aria-label', `${ding()} ${t.nummer}, ${t.klant.naam}`);
    const kenmerken = [t.fast_lane ? h('span', { class: 'nb-pil snel' }, 'Fast Lane') : null,
      t.bron === 'partner' ? h('span', { class: 'nb-pil vlak' }, `Via partner${t.partner ? ` ${t.partner}` : ''}`) : t.bron === 'kantoor' ? h('span', { class: 'nb-pil vlak' }, 'Aangemaakt door kantoor') : null,
      t.klant.zakelijk ? h('span', { class: 'nb-pil vlak' }, 'Zakelijk') : null, t.taal === 'en' ? h('span', { class: 'nb-pil vlak' }, 'Engelstalig') : null,
      t.abonnement ? h('span', { class: 'nb-pil vlak' }, `Abonnement: ${t.abonnement}`) : null,
      !t.whatsapp_toestemming ? h('span', { class: 'nb-pil vlak' }, 'Geen WhatsApp') : null].filter(Boolean);
    const fotos = t.fotos.map(veiligAdres).filter(Boolean);

    // Soort klus en duur: aan te passen voor het goedkeuren; de mogelijkheden worden er opnieuw mee berekend.
    let klus;
    if (werkplaats) klus = h('div', { class: 'nb-feit' }, icoon('werksoorten'), h('span', {}, 'Werkplaats'));
    else {
      const code = k.werksoort || d?.werksoort || '', duur = k.duur_min || d?.duur_min || t.duur_min || '';
      const soortEl = h('select', { 'data-fk': 'nb-soort', 'aria-label': 'Soort klus', disabled: !werksoorten || bezig,
        onchange: e => { const ws = werksoorten.find(w => w.code === e.target.value); k.werksoort = ws?.code; k.duur_min = ws?.duur_min; herbereken(); } },
        !code ? h('option', { value: '' }, 'Geen werksoort') : null,
        (werksoorten || (code ? [{ code, naam: code }] : [])).map(w => h('option', { value: w.code, selected: w.code === code }, soortNaam(w))));
      const duurEl = h('input', { type: 'number', min: 5, max: 600, step: 5, value: duur, 'data-fk': 'nb-duur', 'aria-label': 'Duur in minuten', inputmode: 'numeric', disabled: bezig,
        onchange: e => { const n = Math.round(Number(e.target.value)); if (!(n >= 5 && n <= 600)) { e.target.value = duur; return; } k.duur_min = n; if (!k.werksoort && d?.werksoort) k.werksoort = d.werksoort; herbereken(); } });
      klus = h('div', { class: 'nb-feit nb-klus' }, icoon('werksoorten'), h('span', { class: 'alleen-lezer' }, 'Soort klus en duur'), soortEl, h('span', { class: 'nb-duur' }, duurEl, 'min'));
    }

    const moment = gekozenOptie(), kanPlannen = !!moment, laden = !detail && !detailFout;
    // Onder de knoppen staat wat "Goedkeuren en inplannen" gaat doen, of waarom het niet kan (op een telefoon staan de mogelijkheden pas verderop).
    const uitleg = werkplaats ? null : laden ? 'De mogelijkheden worden opgehaald…'
      : kanPlannen ? `Inplannen gebeurt op ${dagKort(moment.datum)}, ${vakTekst(moment.tijdvak_label)}${moment.monteur ? ` bij ${moment.monteur}` : ''}. Een ander moment kies je bij Inplannen.`
      : 'Direct inplannen kan niet: er is geen moment om te kiezen. Laat de klant kiezen of zet het ticket in afwachting.';
    const nietTePlannen = !werkplaats && !!d && !d.punt; // zonder gevonden adres kan er ook geen uitnodiging uit
    const knoppen = h('div', { class: 'nb-knoppen' },
      werkplaats ? h('button', { class: 'primair', 'data-fk': 'nb-goed', disabled: bezig, onclick: () => beslis('goedkeuren', { wijze: 'zonder_planning' }, () => ({ tekst: 'Goedgekeurd zonder planning (werkplaats). De planner plant hier niets voor.' })) }, 'Goedkeuren')
        : [h('button', { class: 'primair', 'data-fk': 'nb-goed', disabled: bezig || !kanPlannen, 'aria-describedby': uitleg ? 'nb-uitleg' : null, onclick: planIn }, 'Goedkeuren en inplannen'),
          h('button', { 'data-fk': 'nb-kiest', disabled: bezig || laden || nietTePlannen || !!detailFout, onclick: laatKiezen }, 'Klant laten kiezen')],
      h('button', { 'data-fk': 'nb-wacht', disabled: bezig, onclick: e => vraagReden('afwachting', e.currentTarget) }, 'In afwachting'),
      h('button', { class: 'nb-afwijzen', 'data-fk': 'nb-af', disabled: bezig, onclick: e => vraagReden('afwijzen', e.currentTarget) }, 'Afwijzen'));

    vul(ticketEl,
      h('div', { class: 'nb-nummer' }, h('span', {}, `${ding()} ${t.nummer}`), h('span', { class: 'nb-binnen' }, geleden(t.wachtend_min))),
      h('h3', { class: 'nb-klant kopletter' }, t.klant.naam || 'Zonder naam'),
      kenmerken.length ? h('div', { class: 'nb-pillen' }, kenmerken) : null,
      h('div', { class: 'nb-contact' },
        h('div', { class: 'nb-feit' }, icoon('regios'), h('span', {}, adresTekst(t.adres) || 'Geen adres opgegeven', d?.regio ? h('span', { class: 'nb-regio' }, `Regio ${d.regio}`) : null)),
        t.klant.telefoon ? h('div', { class: 'nb-feit' }, eigen('hoorn'), h('a', { href: `tel:${t.klant.telefoon.replace(/[^\d+]/g, '')}` }, t.klant.telefoon)) : null,
        t.klant.email ? h('div', { class: 'nb-feit' }, icoon('berichten'), h('a', { href: `mailto:${t.klant.email}` }, t.klant.email)) : null),
      h('p', { class: 'oogje' }, 'Fiets en klacht'),
      t.fietsen.length ? t.fietsen.map(f => h('div', { class: 'nb-fiets' }, h('strong', {}, [fietsNaam(f), f.type].filter(Boolean).join(' · ')), f.klacht ? h('p', {}, f.klacht) : null)) : h('p', { class: 'zacht' }, 'Geen fiets opgegeven.'),
      fotos.length ? h('div', { class: 'nb-fotos' }, fotos.map((src, i) => h('button', { class: 'nb-foto', 'data-fk': `nb-foto-${i}`, 'aria-label': `Foto ${i + 1} van ${fotos.length} groot bekijken`, onclick: e => toonFoto(fotos, i, t, e.currentTarget) }, h('img', { src, alt: '', loading: 'lazy' })))) : null,
      t.instructies ? h('div', { class: 'nb-intern' }, eigen('slot'), h('span', {}, h('strong', {}, 'Intern, voor de monteur: '), t.instructies)) : null,
      h('div', { class: 'nb-feiten' }, klus, t.prijsindicatie_cent != null ? h('div', { class: 'nb-feit' }, eigen('prijs'), h('span', {}, `Indicatie ${euro(t.prijsindicatie_cent)}`)) : null),
      d?.waarschuwingen.length ? h('ul', { class: 'nb-let-op' }, d.waarschuwingen.map(w => h('li', {}, w))) : null,
      detailFout ? h('div', { class: 'melding fout', role: 'alert' }, `De mogelijkheden konden niet worden opgehaald: ${detailFout} `, h('button', { class: 'mini', 'data-fk': 'nb-opnieuw', onclick: () => { detailFout = null; tekenTicket(); tekenPlan(); laadDetail(); } }, 'Opnieuw proberen')) : null,
      knoppen,
      uitleg ? h('p', { class: 'nb-uitleg', id: 'nb-uitleg' }, uitleg) : null);
  }
  /** Soort klus of duur is aangepast: de mogelijkheden opnieuw ophalen. Het gekozen moment vervalt. */
  function herbereken() {
    const k = keuzeVan(gekozen);
    delete k.optie;
    detail = null; detailFout = null;
    metFocus(() => { tekenTicket(); tekenPlan(); });
    laadDetail();
  }

  // ---- Rechts: inplannen ----------------------------------------------------------------------------
  function optieRegel(m) {
    const extra = m.extra_min;
    return m.stops > 0 ? (extra == null ? meervoud(m.stops, 'stop', 'stops') + ' op de rit' : extra <= PAST_MIN ? `past in de route · +${extra} min` : `omweg · +${extra} min rijden`)
      : extra == null ? 'nog lege rit' : `nog lege rit · ${extra} min rijden`;
  }
  function tekenPlan() {
    const t = huidig();
    if (!t) { planEl.replaceChildren(); return; }
    const d = detail?.data, kop = h('p', { class: 'oogje' }, 'Inplannen');
    if (!detail) {
      vul(planEl, kop, detailFout ? h('p', { class: 'zacht' }, 'Geen mogelijkheden om te tonen.') : h('div', { class: 'nb-laden', 'aria-busy': 'true' }, h('span', { class: 'nb-draai', 'aria-hidden': 'true' }), 'Mogelijkheden zoeken…'));
      return;
    }
    const nu = gekozenOptie();
    const lijst = detail.opties.length ? h('div', { class: 'nb-opties', role: 'radiogroup', 'aria-labelledby': 'nb-opties-kop' }, detail.opties.map(m => {
      const sleutel = optieSleutel(m), aan = m === nu;
      return h('label', { class: 'nb-optie' + (aan ? ' aan' : '') },
        h('input', { type: 'radio', name: 'nb-optie', value: sleutel, checked: aan, 'data-fk': `nb-o-${sleutel}`, disabled: bezig, onchange: () => { keuzeVan(detail.id).optie = sleutel; metFocus(() => { tekenTicket(); tekenPlan(); }); } }),
        h('span', { class: 'nb-optie-tekst' }, h('strong', {}, `${dagKort(m.datum)} · ${vakTekst(m.tijdvak_label)}`), h('span', {}, [m.monteur, optieRegel(m)].filter(Boolean).join(' · '))));
    })) : null;
    vul(planEl, kop,
      d.punt ? kaartEl : h('p', { class: 'nb-geen-kaart zacht' }, 'Geen kaart: het adres is niet gevonden.'),
      d.punt ? legendaEl : null,
      h('p', { class: 'oogje', id: 'nb-opties-kop' }, t.soort === 'werkplaats' ? 'Geen planning' : 'Eerste mogelijkheden'),
      lijst || h('p', { class: 'nb-geen zacht' }, t.soort === 'werkplaats' ? 'Werkplaatsafspraken plant de planner niet. Je kunt dit ticket wel goedkeuren of afwijzen.' : 'Er is geen moment om direct in te plannen. Zie de melding bij het ticket.'),
      detail.meerVanaf ? h('button', { class: 'nb-meer', 'data-fk': 'nb-meer', disabled: meerBezig || bezig, onclick: meerDagen }, meerBezig ? 'Meer dagen zoeken…' : 'Meer dagen') : null);
    if (d.punt) requestAnimationFrame(tekenKaart);
  }
  async function meerDagen() {
    const mijn = detail, t = huidig(), k = keuzes.get(t.id) || {};
    if (!mijn?.meerVanaf || meerBezig) return;
    meerBezig = true; metFocus(tekenPlan);
    try {
      const vraag = new URLSearchParams({ vanaf: mijn.meerVanaf });
      if (k.werksoort) vraag.set('werksoort', k.werksoort);
      if (k.duur_min) vraag.set('duur_min', k.duur_min);
      const data = await api(`/beheer/nieuw/${encodeURIComponent(t.id)}?${vraag}`);
      if (detail === mijn) {
        const eerste = data.mogelijkheden[0];
        mijn.opties = [...mijn.opties, ...data.mogelijkheden.filter(m => !mijn.opties.some(x => optieSleutel(x) === optieSleutel(m)))];
        mijn.meerVanaf = data.meer_vanaf;
        meerBezig = false; tekenPlan();
        if (eerste) el.querySelector(`[data-fk="nb-o-${optieSleutel(eerste)}"]`)?.focus();
        return;
      }
    } catch (e) {
      if (e.status === 401) return uitgelogd();
      melding = { soort: 'fout', tekst: `Meer dagen ophalen lukte niet: ${e.message}` }; tekenStatus();
    }
    meerBezig = false; metFocus(tekenPlan);
  }

  // De kleine kaart: het adres van het ticket en de ritten van de dag van het gekozen moment, in de kleuren van het planbord.
  // De rit waarop het moment valt is duidelijk, de andere ritten van die dag zijn gedempt.
  async function tekenKaart() {
    const d = detail?.data, punt = d?.punt, optie = gekozenOptie();
    if (!punt || !window.L || !kaartEl.isConnected) return;
    const nr = ++kaartNr;
    if (!kaart) {
      kaart = maakKaart(kaartEl, punt, 13); laag = window.L.layerGroup().addTo(kaart);
      // De kaart is hier een plaatje bij de keuze: zelf geen tussenstop voor de Tab-toets (de knoppen om in te zoomen wel).
      kaart.keyboard.disable(); kaartEl.removeAttribute('tabindex');
      kaartEl.setAttribute('role', 'group'); kaartEl.setAttribute('aria-label', 'Kaart: het adres van de werkorder en de ritten van de gekozen dag');
    }
    let dag = null;
    if (optie) {
      const bewaard = dagen.get(optie.datum);
      if (bewaard && Date.now() - bewaard.op < DAG_OUD_MS) dag = bewaard.data;
      else { try { dag = await api(`/beheer/dag/${optie.datum}`); dagen.set(optie.datum, { op: Date.now(), data: dag }); } catch (e) { if (e.status === 401) return uitgelogd(); } }
      if (nr !== kaartNr) return; // er is intussen een ander moment of ticket gekozen
    }
    const L = window.L;
    kaart.invalidateSize();
    laag.clearLayers();
    const inBeeld = [[punt.lat, punt.lon]], chips = [];
    if (dag) {
      L.marker([dag.depot.lat, dag.depot.lon], { icon: speld('D', 'depot'), title: `Depot: ${dag.depot.adres}`, keyboard: false }).addTo(laag);
      dag.ritten.forEach((r, ri) => {
        const kleur = ritKleur(ri), deze = r.id === optie.rit_id, lijn = [[dag.depot.lat, dag.depot.lon]];
        const stops = r.stops.filter(s => s.lat != null);
        for (const s of stops) {
          if (s.volgorde != null) lijn.push([s.lat, s.lon]);
          if (deze) inBeeld.push([s.lat, s.lon]);
          L.marker([s.lat, s.lon], { icon: L.divIcon({ className: '', html: `<div class="punt" style="--k:${kleur}">${s.volgorde ?? '?'}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }), title: `${s.klant_naam} (${r.monteur_naam})`, opacity: deze ? 1 : .4, keyboard: false }).addTo(laag);
        }
        if (lijn.length > 1) L.polyline([...lijn, lijn[0]], { color: kleur, weight: deze ? 4 : 3, opacity: deze ? .85 : .3, lineJoin: 'round', interactive: false }).addTo(laag);
        if (deze && !stops.length) inBeeld.push([dag.depot.lat, dag.depot.lon]);
        chips.push(h('span', { class: 'nb-rit' + (deze ? ' deze' : '') }, h('span', { class: 'stip', style: `background:${kleur}` }), `${r.monteur_naam} (${r.stops.length})`));
      });
    }
    L.marker([punt.lat, punt.lon], { icon: L.divIcon({ className: '', html: `<div class="nb-speld"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${TEKENING.huis}</svg></div>`, iconSize: [36, 46], iconAnchor: [18, 44] }), title: adresTekst(d.ticket.adres), alt: 'Adres van deze werkorder', zIndexOffset: 1000, keyboard: false }).addTo(laag);
    if (inBeeld.length > 1) kaart.fitBounds(L.latLngBounds(inBeeld).pad(0.22), { animate: false, maxZoom: 14 });
    else kaart.setView(inBeeld[0], 13, { animate: false });
    vul(legendaEl, dag ? [h('strong', {}, `${dagKort(optie.datum)}: `), chips.length ? chips : 'geen ritten'] : 'Alleen het adres: er is geen moment gekozen.');
  }

  // ---- Wat er het laatst is gebeurd -----------------------------------------------------------------
  function tekenStatus() {
    if (!melding) { statusEl.replaceChildren(); return; }
    const m = melding;
    statusEl.replaceChildren(h('div', { class: `melding nb-melding ${m.soort === 'fout' ? 'fout' : ''}` },
      h('span', { class: 'nb-melding-tekst' }, m.tekst),
      m.werkorder ? h('button', { class: 'mini', 'data-fk': 'nb-open-wo', onclick: () => details(m.werkorder.id) }, `Open werkorder ${m.werkorder.extern_ref}`) : null,
      m.werkorder && m.datum ? h('button', { class: 'mini', 'data-fk': 'nb-open-bord', onclick: () => naarPlanbord(m.datum) }, `Planbord van ${dagKort(m.datum)}`) : null,
      h('button', { class: 'rond mini nb-sluit', 'data-fk': 'nb-melding-weg', 'aria-label': 'Melding sluiten', title: 'Melding sluiten', onclick: () => { melding = null; tekenStatus(); } }, icoon('kruis'))));
  }

  // ---- Beslissen ------------------------------------------------------------------------------------
  /** Voert een besluit uit. Lukt het, dan schuift het volgende ticket naar voren en staat erboven wat er is gebeurd. */
  async function beslis(pad, body, klaar) {
    const t = huidig();
    if (!t || bezig) return false;
    // De knop waarop is gedrukt gaat even uit en verliest daarmee de focus; na een fout komt die er weer op terug.
    const fk = el.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    const terug = () => (fk && el.querySelector(`[data-fk="${fk}"]:not(:disabled)`) || lijstEl.querySelector('[aria-selected="true"]'))?.focus({ preventScroll: true });
    bezig = true; metFocus(() => { tekenTicket(); tekenPlan(); });
    try {
      const uit = await api(`/beheer/nieuw/${encodeURIComponent(t.id)}/${pad}`, { body });
      melding = { soort: 'goed', ...klaar(uit, t) };
      const i = tickets.findIndex(x => x.id === t.id);
      tickets = tickets.filter(x => x.id !== t.id);
      keuzes.delete(t.id); dagen.clear();
      gekozen = (tickets[i] || tickets[i - 1])?.id ?? null;
      detail = null; detailFout = null; bezig = false; toonGekozen = true;
      teken();
      if (gekozen != null) { laadDetail(); lijstEl.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true }); }
      bijGewijzigd();
      return true;
    } catch (e) {
      bezig = false;
      if (e.status === 401) { uitgelogd(); return false; }
      melding = { soort: 'fout', tekst: e.message }; tekenStatus();
      // Het moment is intussen vol, of een collega heeft dit ticket al beoordeeld: laten zien hoe het er nu voor staat.
      if (e.status === 409 || e.status === 404) { dagen.clear(); detail = null; await laad(); if (huidig()) await laadDetail(); }
      tekenTicket(); tekenPlan(); terug();
      return false;
    }
  }
  const zonderMail = t => (t.klant.email ? '' : ' Let op: er is geen e-mailadres, dus de klant krijgt geen e-mail.');
  function planIn() {
    const m = gekozenOptie(), d = detail?.data;
    if (!m || !d) return;
    beslis('goedkeuren', { wijze: 'inplannen', datum: m.datum, tijdvak: m.tijdvak, werksoort: d.werksoort || undefined, duur_min: d.duur_min },
      (uit, t) => ({ tekst: `${t.klant.naam}: goedgekeurd en ingepland op ${dagKort(m.datum)}, ${vakTekst(m.tijdvak_label)}${m.monteur ? ` (${m.monteur})` : ''}. De klant krijgt een bevestiging.${zonderMail(t)}`, werkorder: uit.werkorder, datum: m.datum }));
  }
  function laatKiezen() {
    const d = detail?.data;
    if (!d) return;
    beslis('goedkeuren', { wijze: 'klant_kiest', werksoort: d.werksoort || undefined, duur_min: d.duur_min },
      (uit, t) => ({ tekst: `${t.klant.naam}: goedgekeurd. De klant krijgt een uitnodiging om zelf een moment te kiezen.${zonderMail(t)}`, werkorder: uit.werkorder }));
  }

  /** Het kleine venster dat om de reden vraagt: bij "In afwachting" een keuze uit de vaste lijst met toelichting, bij "Afwijzen" vrije tekst. */
  function vraagReden(soort, opener) {
    const t = huidig();
    if (!t) return;
    const wacht = soort === 'afwachting';
    const fout = h('p', { class: 'nb-veldfout', role: 'alert' });
    const tekst = h('textarea', { rows: 3, maxlength: 1000, id: 'nb-reden-tekst', placeholder: wacht ? 'Bijvoorbeeld: remschijf besteld, komt donderdag binnen' : 'Bijvoorbeeld: buiten ons werkgebied, of een dubbele aanvraag' });
    const keuze = wacht ? h('fieldset', { class: 'nb-redenen' }, h('legend', {}, 'Waar wacht het op?'),
      redenen.map(r => h('label', { class: 'vink' }, h('input', { type: 'radio', name: 'nb-reden', value: r.code }), r.tekst))) : null;
    const knop = h('button', { class: wacht ? 'primair' : 'primair nb-rood', type: 'submit' }, wacht ? 'In afwachting zetten' : `${ding()} afwijzen`);
    const dlg = h('dialog', { class: 'nb-venster', 'aria-labelledby': 'nb-venster-kop' },
      h('form', { method: 'dialog', novalidate: true, onsubmit: async e => {
        e.preventDefault();
        const toelichting = tekst.value.trim(), code = wacht ? dlg.querySelector('input[name="nb-reden"]:checked')?.value : null;
        if (wacht && !code) { fout.textContent = 'Kies waar het op wacht.'; dlg.querySelector('input[name="nb-reden"]')?.focus(); return; }
        if (wacht ? code === 'anders' && !toelichting : !toelichting) { fout.textContent = wacht ? 'Geef bij "Anders" een toelichting.' : 'Geef een reden voor het afwijzen.'; tekst.focus(); return; }
        knop.disabled = true;
        const naam = redenen.find(r => r.code === code)?.tekst;
        dlg.close();
        if (wacht) await beslis('goedkeuren', { wijze: 'afwachting', reden: code, toelichting: toelichting || undefined }, (_u, tk) => ({ tekst: `${tk.klant.naam}: in afwachting gezet (${naam.toLowerCase()}${toelichting ? `: ${toelichting}` : ''}). Er is niets ingepland.` }));
        else await beslis('afwijzen', { reden: toelichting }, (_u, tk) => ({ tekst: `${tk.klant.naam}: afgewezen (${toelichting}).` }));
      } },
      h('h2', { id: 'nb-venster-kop' }, wacht ? 'In afwachting zetten' : `${ding()} afwijzen`),
      h('p', { class: 'zacht' }, `${ding()} ${t.nummer} van ${t.klant.naam}: `, wacht ? 'het ticket gaat uit deze lijst en er wordt niets ingepland.' : 'het ticket gaat uit deze lijst en komt niet in de planning.', bron === 'nagebootst' ? ' Proef: er gaat geen bericht naar de klant.' : bron === 'portaal' ? ' Het portaal voert het besluit uit.' : ''),
      keuze,
      h('label', { for: 'nb-reden-tekst' }, wacht ? 'Toelichting (verplicht bij "Anders")' : 'Reden van afwijzen'), tekst,
      bron === 'eigen' ? h('p', { class: 'zacht klein' }, wacht ? 'De klant krijgt de reden en deze toelichting in de e-mail.' : 'De klant krijgt deze reden in de e-mail en ziet hem op de statuspagina.') : null, fout,
      h('div', { class: 'rij nb-venster-knoppen' }, knop, h('button', { type: 'button', onclick: () => dlg.close() }, 'Annuleren'))));
    // Zodra er iets wordt gekozen of getypt verdwijnt de foutmelding van de vorige poging.
    dlg.addEventListener('input', () => { fout.textContent = ''; });
    dlg.addEventListener('close', () => { dlg.remove(); if (opener?.isConnected) opener.focus(); else el.querySelector('[data-fk="nb-wacht"]')?.focus(); });
    document.body.append(dlg);
    dlg.showModal();
    (keuze ? keuze.querySelector('input') : tekst).focus();
  }

  /** Een foto groot, met vorige en volgende (ook met de pijltjes). In de stijl van het bestaande fotovenster. */
  function toonFoto(fotos, start, t, opener) {
    let i = start;
    const beeld = h('img', { class: 'nb-grootbeeld', alt: '' }), teller = h('span', { class: 'zacht', role: 'status' });
    const zet = n => { i = (n + fotos.length) % fotos.length; beeld.src = fotos[i]; beeld.alt = `Foto ${i + 1} van ${fotos.length} bij werkorder ${t.nummer}`; teller.textContent = `${i + 1} van ${fotos.length}`; };
    const dlg = h('dialog', { class: 'nb-fotovenster', 'aria-label': `Foto's bij ${t.klant.naam}` },
      h('h2', {}, `Foto's bij ${t.klant.naam}`), beeld,
      h('div', { class: 'rij tussen' },
        fotos.length > 1 ? h('div', { class: 'rij' }, h('button', { class: 'rond', 'aria-label': 'Vorige foto', title: 'Vorige foto', onclick: () => zet(i - 1) }, icoon('vorige')), teller, h('button', { class: 'rond', 'aria-label': 'Volgende foto', title: 'Volgende foto', onclick: () => zet(i + 1) }, icoon('volgende'))) : h('span', {}),
        h('button', { autofocus: true, onclick: () => dlg.close() }, 'Sluiten')));
    dlg.addEventListener('keydown', e => { if (fotos.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); zet(i + (e.key === 'ArrowLeft' ? -1 : 1)); } });
    dlg.addEventListener('close', () => { dlg.remove(); if (opener?.isConnected) opener.focus(); });
    zet(start);
    document.body.append(dlg);
    dlg.showModal();
  }

  // ---- Alles tekenen, en de lijst ophalen -------------------------------------------------------------
  /** De kop, de lijst en wat er het laatst is gebeurd; het ticket en de mogelijkheden blijven staan zoals ze zijn. */
  function tekenRand() {
    proefEl.hidden = bron !== 'nagebootst';
    const n = tickets.length;
    telEl.textContent = bronFout ? '' : n ? `${bron === 'eigen' ? meervoud(n, 'aanvraag wacht', 'aanvragen wachten') : meervoud(n, 'werkorder wacht', 'werkorders wachten')} op beoordeling` : '';
    leegEl.hidden = n > 0;
    leegEl.className = 'nb-leeg' + (bronFout ? ' fout' : '');
    leegEl.textContent = bronFout ? `De nieuwe werkorders konden niet worden opgehaald: ${bronFout}` : 'Niets nieuws: alle werkorders zijn beoordeeld';
    rasterEl.hidden = n === 0;
    el.classList.toggle('leeg', n === 0);
    tekenStatus();
    tekenLijst(); inBeeld();
  }
  function teken() { tekenRand(); tekenTicket(); tekenPlan(); }

  /**
   * Haalt de lijst op (bij het openen van Vandaag en bij elke verversing). Wat gekozen is blijft gekozen; valt het gekozen
   * ticket weg, dan schuift het volgende naar voren. Geeft de bron terug: bij 'uit' zet beheer.js het blok niet in het scherm.
   */
  async function laad() {
    schuif = { links: lijstEl.scrollLeft, boven: lijstEl.scrollTop };
    let d;
    try { d = await api('/beheer/nieuw'); }
    catch (e) { if (e.status === 401) throw e; d = { bron, tickets, afwachting_redenen: redenen, fout: e.message }; }
    bron = d.bron; bronFout = d.fout || null; redenen = d.afwachting_redenen || [];
    if (bron === 'uit') { tickets = []; gekozen = null; detail = null; return bron; }
    if (!werksoorten) api('/beheer/werksoorten').then(w => { werksoorten = w; if (huidig()) metFocus(tekenTicket); }).catch(() => {});
    const oudeIndex = tickets.findIndex(t => t.id === gekozen), vorige = gekozen;
    tickets = d.tickets;
    if (!tickets.some(t => t.id === gekozen)) gekozen = (tickets[Math.max(0, oudeIndex)] || tickets.at(-1))?.id ?? null;
    for (const id of keuzes.keys()) if (!tickets.some(t => t.id === id)) keuzes.delete(id);
    const ander = gekozen !== vorige;
    if (ander) { detail = null; detailFout = null; toonGekozen = true; }
    // Alleen de lijst wordt bijgewerkt; het ticket en de mogelijkheden worden met rust gelaten zolang hetzelfde ticket gekozen is.
    metFocus(ander || !ticketEl.firstChild ? teken : tekenRand);
    if (gekozen != null && !detail && !detailFout && ladenVoor !== gekozen && !wachtTimer) laadDetail();
    // Staat het ticket er al een tijd, dan worden de mogelijkheden stil ververst, behalve als iemand er net in bezig is.
    else if (detail && Date.now() - detail.op > DETAIL_OUD_MS && !bezig && !planEl.contains(document.activeElement)) laadDetail({ stil: true });
    requestAnimationFrame(naTonen);
    return bron;
  }
  /**
   * Het blok staat (opnieuw) in het scherm. Een element dat opnieuw wordt neergezet vergeet hoe ver het was geschoven:
   * de lijst gaat terug naar waar hij stond, en na een besluit of een nieuwe keuze komt het gekozen kaartje in beeld.
   */
  function naTonen() {
    if (!el.isConnected) return;
    if (schuif) { lijstEl.scrollLeft = schuif.links; lijstEl.scrollTop = schuif.boven; }
    if (toonGekozen) { toonGekozen = false; inBeeld(); }
    schuif = { links: lijstEl.scrollLeft, boven: lijstEl.scrollTop };
    if (kaart && kaartEl.isConnected) kaart.invalidateSize();
  }

  return { el, laad, naTonen, aantal: () => tickets.length };
}
