// v2: Aanvragen, het overzicht van alles (kantoor). Nieuw binnen (op Vandaag) blijft de plek voor wat net binnen is; hier
// zoek en filter je in alle aanvragen, ook duizenden: de server filtert en bladert (GET /api/beheer/aanvragen, zie
// src/routes/kantoor-aanvragen.js), dit scherm vraagt telkens één bladzijde op.
// De filters staan ook in het adres (#aanvragen?status=nieuw&zoek=...), zodat een link of de knop Terug ze bewaart.
// Alleen de resultaten worden opnieuw getekend als je typt of filtert: de focus blijft in het zoekveld.
import { h, leeg } from '/gedeeld.js';

export const STATUS = {
  nieuw: ['Nieuw', 'live'], afwachting: ['In afwachting', 'let-op'], goedgekeurd: ['Goedgekeurd', 'goed'],
  afgerond: ['Afgerond', ''], afgewezen: ['Afgewezen', 'fout'], geannuleerd: ['Geannuleerd', ''],
};
export const SOORT = { op_locatie: 'Op locatie', ophalen_brengen: 'Ophalen en brengen', werkplaats: 'Werkplaats' };
export const BRON = { klant: 'Klant', partner: 'Partner', kantoor: 'Kantoor' };
const VOLGORDE = ['nieuw', 'afwachting', 'goedgekeurd', 'afgerond', 'afgewezen', 'geannuleerd'];
const PERIODE = { '': 'Altijd', vandaag: 'Vandaag', '7': 'Laatste 7 dagen', '30': 'Laatste 30 dagen', '90': 'Laatste 90 dagen', eigen: 'Kies data' };
const SORTEER = { nieuwste: 'Nieuwste eerst', oudste: 'Oudste eerst', wachtend: 'Wacht het langst (Fast Lane eerst)' };
const PER = [25, 50, 100, 200];

export const statusLabel = s => h('span', { class: `label ${STATUS[s]?.[1] || ''}` }, STATUS[s]?.[0] || s);
const dag = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(d);
const plusDag = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const datumKort = t => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });
const getal = n => Number(n).toLocaleString('nl-NL');

/** Hoe lang iets al wacht, kort: "12 min", "3 uur", "2 dagen". */
export function duur(vanaf, nu = Date.now()) {
  const min = Math.max(0, Math.round((new Date(nu) - new Date(vanaf)) / 60000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} uur`;
  return `${Math.floor(min / 1440)} dagen`;
}

// Wat er gekozen is blijft staan zolang de pagina open is (ook als je een aanvraag opent en terugkomt).
const staat = { status: '', soort: '', bron: '', partner_id: '', fast_lane: false, periode: '', van: '', tot: '', zoek: '', sorteer: 'nieuwste', vanaf: 0, limiet: 50 };
const LEEG = { ...staat };
let keuzes = null; // partners e.d., één keer per pagina

function uitAdres() {
  const m = /^#aanvragen\?(.*)$/.exec(location.hash);
  if (!m) return;
  const p = new URLSearchParams(m[1]);
  Object.assign(staat, LEEG);
  for (const k of Object.keys(LEEG)) {
    if (!p.has(k)) continue;
    const v = p.get(k);
    staat[k] = k === 'fast_lane' ? v === '1' : ['vanaf', 'limiet'].includes(k) ? Math.max(0, Number(v) || 0) : v.slice(0, 100);
  }
  if (!PER.includes(staat.limiet)) staat.limiet = 50;
}
function naarAdres() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(staat)) if (v !== LEEG[k] && v !== '' && v !== false) p.set(k, k === 'fast_lane' ? '1' : String(v));
  const doel = p.toString() ? `#aanvragen?${p}` : '#aanvragen';
  if (location.hash !== doel) history.replaceState(null, '', doel);
  try { sessionStorage.setItem('kant-lijst', doel); } catch { /* geen opslag: de kruimel gaat naar de hele lijst */ }
}
/** De vraag aan de server: periode wordt van en tot. */
function vraag() {
  const p = new URLSearchParams();
  const vandaag = dag(new Date());
  for (const k of ['status', 'soort', 'bron', 'partner_id', 'zoek', 'sorteer']) if (staat[k]) p.set(k, staat[k].trim?.() ?? staat[k]);
  if (staat.fast_lane) p.set('fast_lane', 'true');
  if (staat.periode === 'vandaag') p.set('van', vandaag);
  else if (['7', '30', '90'].includes(staat.periode)) p.set('van', plusDag(vandaag, -Number(staat.periode) + 1));
  else if (staat.periode === 'eigen') { if (staat.van) p.set('van', staat.van); if (staat.tot) p.set('tot', staat.tot); }
  p.set('limiet', staat.limiet); p.set('vanaf', staat.vanaf);
  return p.toString();
}
const filtersAan = () => ['soort', 'bron', 'partner_id', 'periode', 'zoek'].some(k => staat[k]) || staat.fast_lane || staat.status;

/** Het scherm. ctx: { api, openAanvraag, nieuweAanvraag, uitgelogd, ... } (zie beheer.js, schermCtx). */
export async function scherm(ctx) {
  uitAdres();
  if (!keuzes) keuzes = await ctx.api('/beheer/aanvragen/keuzes');
  let vraagNr = 0, zoekTimer = null;

  const telStand = h('p', { class: 'kant-tel', role: 'status', 'aria-live': 'polite' });
  const statusRij = h('div', { class: 'kant-statusrij', role: 'group', 'aria-label': 'Filter op status' });
  const resultaat = h('div', { class: 'kant-resultaat', 'aria-busy': 'false' });
  const blader = h('nav', { class: 'kant-blader', 'aria-label': 'Bladeren' });

  // Zoeken: kort na de laatste toets; Enter zoekt meteen.
  const zoek = h('input', { type: 'search', class: 'kant-zoek', value: staat.zoek, placeholder: 'Zoek op nummer, naam, e-mail, telefoon, postcode of merk', 'aria-label': 'Zoek in aanvragen', enterkeyhint: 'search', autocomplete: 'off', spellcheck: 'false',
    oninput: () => { clearTimeout(zoekTimer); zoekTimer = setTimeout(() => { staat.zoek = zoek.value; staat.vanaf = 0; laad(); }, 250); },
    onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(zoekTimer); staat.zoek = zoek.value; staat.vanaf = 0; laad(); } } });

  const kies = (label, naam, opties) => h('label', { class: 'kant-filter' }, h('span', {}, label),
    h('select', { 'data-filter': naam, onchange: e => { staat[naam] = e.target.value; staat.vanaf = 0; if (naam === 'periode') { tekenFilters(); filters.querySelector('[data-filter="periode"]')?.focus(); } laad(); } },
      Object.entries(opties).map(([w, t]) => h('option', { value: w, selected: String(staat[naam]) === w }, t))));
  const filters = h('div', { class: 'kant-filters' });
  function tekenFilters() {
    const partners = Object.fromEntries([['', 'Alle partners'], ...keuzes.partners.map(p => [String(p.id), p.naam])]);
    // replaceChildren is de gewone DOM-functie: null en arrays eerst wegwerken, anders staat er "null" in beeld.
    filters.replaceChildren(...[
      kies('Soort', 'soort', { '': 'Alle soorten', ...SOORT }),
      kies('Bron', 'bron', { '': 'Alle bronnen', ...BRON }),
      keuzes.partners.length ? kies('Partner', 'partner_id', partners) : null,
      kies('Binnengekomen', 'periode', PERIODE),
      staat.periode === 'eigen' ? [
        h('label', { class: 'kant-filter' }, h('span', {}, 'Van'), h('input', { type: 'date', value: staat.van, onchange: e => { staat.van = e.target.value; staat.vanaf = 0; laad(); } })),
        h('label', { class: 'kant-filter' }, h('span', {}, 'Tot en met'), h('input', { type: 'date', value: staat.tot, onchange: e => { staat.tot = e.target.value; staat.vanaf = 0; laad(); } }))] : null,
      h('label', { class: 'kant-schakel' }, h('input', { type: 'checkbox', checked: staat.fast_lane, onchange: e => { staat.fast_lane = e.target.checked; staat.vanaf = 0; laad(); } }), h('span', {}, 'Alleen Fast Lane')),
      kies('Volgorde', 'sorteer', SORTEER),
      wis].flat().filter(Boolean));
    wis.hidden = !filtersAan();
  }
  const wisAlles = () => { Object.assign(staat, LEEG, { limiet: staat.limiet }); zoek.value = ''; tekenFilters(); laad(); zoek.focus(); };
  const wis = h('button', { type: 'button', class: 'mini kant-wis', onclick: wisAlles }, 'Wis filters');

  function tekenStatus(tellers) {
    const totaal = Object.values(tellers || {}).reduce((a, b) => a + b, 0);
    const pil = (waarde, tekst, n) => h('button', { type: 'button', class: 'kant-statuspil' + (staat.status === waarde ? ' actief' : '') + (waarde ? ` s-${waarde}` : ''), 'aria-pressed': String(staat.status === waarde), 'data-fk': `st-${waarde || 'alle'}`,
      onclick: () => { staat.status = waarde; staat.vanaf = 0; laad(); } }, h('span', {}, tekst), h('span', { class: 'kant-statusgetal' }, getal(n ?? 0)));
    const fk = statusRij.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
    statusRij.replaceChildren(pil('', 'Alle', totaal), ...VOLGORDE.map(s => pil(s, STATUS[s][0], tellers?.[s])));
    if (fk) statusRij.querySelector(`[data-fk="${fk}"]`)?.focus();
  }

  function regel(a, nu) {
    const open = e => { if (e.target.closest('a, button')) return; ctx.openAanvraag(a.nummer); };
    const wacht = ['nieuw', 'afwachting'].includes(a.status);
    const lang = wacht && (new Date(nu) - new Date(a.aangemaakt_op)) > 2 * 864e5;
    const fase = a.fases?.length ? a.fases.map(f => `${f.aantal > 1 ? `${f.aantal}× ` : ''}${f.tekst}`).join(', ') : null;
    const afspraak = a.afspraak ? `${a.afspraak.datum_tekst}${a.afspraak.van ? `, ${a.afspraak.van}–${a.afspraak.tot}` : ''}` : null;
    const stand = a.status === 'afwachting' ? (keuzes.afwachting_redenen.find(r => r.code === a.afwachting_reden)?.tekst || 'In afwachting')
      : afspraak || fase || (a.status === 'goedgekeurd' ? a.klant_status?.tekst : null);
    return h('tr', { class: 'kant-regel' + (a.fast_lane ? ' snel' : ''), onclick: open },
      h('td', { class: 'kant-nr', 'data-kop': 'Nummer' }, h('a', { href: `#aanvraag/${a.nummer}`, onclick: e => { e.preventDefault(); ctx.openAanvraag(a.nummer); } }, a.nummer),
        a.fast_lane ? h('span', { class: 'kant-snel-pil', title: 'Fast Lane' }, 'Fast Lane') : null),
      h('td', { class: 'kant-klant', 'data-kop': 'Klant' }, h('strong', {}, a.naam || 'Zonder naam'),
        h('span', { class: 'zacht klein' }, [a.bedrijfsnaam, [a.postcode, a.plaats].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || a.email || '')),
      h('td', { 'data-kop': 'Soort' }, h('span', {}, SOORT[a.soort] || a.soort),
        h('span', { class: 'zacht klein' }, a.bron === 'partner' ? `via ${a.partner_naam || 'partner'}` : a.bron === 'kantoor' ? 'door kantoor' : 'door klant')),
      h('td', { 'data-kop': 'Fietsen' }, h('span', {}, a.fietsen_tekst || (a.aantal_fietsen === 1 ? '1 fiets' : `${a.aantal_fietsen} fietsen`)),
        a.aantal_fietsen > 1 && a.fietsen_tekst ? h('span', { class: 'zacht klein' }, `${a.aantal_fietsen} fietsen`) : null,
        a.aantal_bijlagen ? h('span', { class: 'zacht klein' }, `${a.aantal_bijlagen} ${a.aantal_bijlagen === 1 ? 'bijlage' : 'bijlagen'}`) : null),
      h('td', { 'data-kop': 'Status' }, statusLabel(a.status)),
      h('td', { class: 'kant-stand', 'data-kop': 'Afspraak of fase' }, stand ? h('span', {}, stand) : h('span', { class: 'zacht' }, '–')),
      h('td', { class: 'kant-wacht' + (lang ? ' lang' : ''), 'data-kop': wacht ? 'Wacht' : 'Binnen' },
        wacht ? h('span', { title: `Binnen op ${new Date(a.aangemaakt_op).toLocaleString('nl-NL')}` }, duur(a.aangemaakt_op, nu)) : h('span', { class: 'zacht' }, datumKort(a.aangemaakt_op))));
  }

  function tekenLijst(d) {
    if (!d.aanvragen.length) {
      resultaat.replaceChildren(leeg({ icoon: 'info', titel: filtersAan() ? 'Geen aanvragen gevonden' : 'Nog geen aanvragen',
        tekst: filtersAan() ? 'Probeer een ander woord of zet een filter uit.' : 'Zodra een klant, partner of kantoor een aanvraag doet, staat hij hier.',
        knop: filtersAan() ? h('button', { type: 'button', onclick: wisAlles }, 'Wis filters') : null }));
      return;
    }
    resultaat.replaceChildren(h('div', { class: 'kant-tabel-wrap' }, h('table', { class: 'kant-tabel' },
      h('caption', { class: 'alleen-lezer' }, 'Aanvragen'),
      h('thead', {}, h('tr', {}, ['Nummer', 'Klant', 'Soort', 'Fietsen', 'Status', 'Afspraak of fase', staat.status && !['nieuw', 'afwachting'].includes(staat.status) ? 'Binnen' : 'Wacht'].map(k => h('th', { scope: 'col' }, k)))),
      h('tbody', {}, d.aanvragen.map(a => regel(a, d.nu))))));
  }

  function tekenBlader(d) {
    const van = d.totaal ? staat.vanaf + 1 : 0, tot = Math.min(staat.vanaf + staat.limiet, d.totaal);
    blader.replaceChildren(
      h('span', { class: 'zacht klein' }, d.totaal ? `${getal(van)}–${getal(tot)} van ${getal(d.totaal)}` : ''),
      h('span', { class: 'kant-rek' }),
      h('label', { class: 'kant-per' }, h('span', { class: 'zacht klein' }, 'Per bladzijde'),
        h('select', { onchange: e => { staat.limiet = Number(e.target.value); staat.vanaf = 0; laad(); } }, PER.map(n => h('option', { value: n, selected: n === staat.limiet }, n)))),
      h('button', { type: 'button', class: 'mini', disabled: staat.vanaf === 0, onclick: () => { staat.vanaf = Math.max(0, staat.vanaf - staat.limiet); laad(true); } }, 'Vorige'),
      h('button', { type: 'button', class: 'mini', disabled: tot >= d.totaal, onclick: () => { staat.vanaf += staat.limiet; laad(true); } }, 'Volgende'));
    blader.hidden = d.totaal <= PER[0] && staat.vanaf === 0;
  }

  async function laad(naarBoven = false) {
    const nr = ++vraagNr;
    naarAdres();
    resultaat.setAttribute('aria-busy', 'true'); resultaat.classList.add('laden');
    try {
      const d = await ctx.api(`/beheer/aanvragen?${vraag()}`);
      if (nr !== vraagNr) return;
      // Bladzijde voorbij het einde (bv. na een filter): terug naar de eerste.
      if (!d.aanvragen.length && staat.vanaf > 0) { staat.vanaf = 0; return laad(); }
      tekenStatus(d.tellers); tekenLijst(d); tekenBlader(d);
      const n = d.totaal;
      telStand.textContent = `${getal(n)} ${n === 1 ? 'aanvraag' : 'aanvragen'}${filtersAan() ? ' gevonden' : ''}${d.op_merk ? ' (gevonden op merk of model)' : ''}`;
      wis.hidden = !filtersAan();
      if (naarBoven) kop.scrollIntoView({ block: 'start' });
    } catch (e) {
      if (nr !== vraagNr) return;
      if (e.status === 401) return ctx.uitgelogd();
      resultaat.replaceChildren(h('div', { class: 'melding fout', role: 'alert' }, `De aanvragen konden niet worden opgehaald: ${e.message} `,
        h('button', { type: 'button', class: 'mini', onclick: () => laad() }, 'Opnieuw proberen')));
    } finally {
      if (nr === vraagNr) { resultaat.setAttribute('aria-busy', 'false'); resultaat.classList.remove('laden'); }
    }
  }

  const kop = h('div', { class: 'kant-kop' },
    h('div', {}, h('h1', {}, 'Aanvragen'), telStand),
    h('div', { class: 'kant-kop-knoppen' }, h('button', { type: 'button', class: 'primair', 'data-fk': 'nieuwe-aanvraag', onclick: () => ctx.nieuweAanvraag() }, ctx.icoon('plus'), 'Nieuwe aanvraag')));
  tekenFilters();
  tekenStatus(null);
  await laad();
  return [h('div', { class: 'kant-aanvragen' }, kop, statusRij, h('div', { class: 'kant-zoekbalk' }, ctx.icoon('zoek'), zoek), filters, resultaat, blader)];
}

