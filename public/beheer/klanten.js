// v2 kantoor: Klanten. Zoeken en bladeren (ook bij duizenden klanten), de klantkaart met gegevens, fietsen, aanvragen,
// abonnement en garantie, en de acties: wijzigen, nieuwe klant, samenvoegen, link voor een wachtwoord, inzage (AVG) en
// een aanvraag starten. Routes: src/routes/kantoor-klanten.js.
//
// Contract met beheer.js (deel A): export async function scherm(ctx) -> [knopen]. ctx = { api, h, ververs, meld,
// openAanvraag(id), openKlant(id), ik, klantId? }. Wat er open staat houdt deze module zelf bij, zodat ververs() de plek bewaart.
// Onderaan staan kleine hulpfuncties die partners.js, kortingscodes.js, garantie.js en servicegebied.js ook gebruiken.
import { api, h, veld, leeg, toast, bevestig, icoon, keuzekaarten } from '/gedeeld.js';

// ==== Gedeelde hulpjes voor de relatie-schermen ===========================================================
/** Zoals api() uit gedeeld.js, maar de fout houdt het antwoord vast (e.data.veld: bij welk veld de melding hoort). */
export async function vraag(pad, opties = {}) {
  const res = await fetch('/api' + pad, {
    method: opties.method || (opties.body ? 'POST' : 'GET'),
    headers: opties.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opties.body ? JSON.stringify(opties.body) : undefined, credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* geen inhoud */ }
  if (!res.ok) { const e = new Error(data?.fout || (res.status === 429 ? 'Even te veel tegelijk. Probeer het zo opnieuw.' : `Fout ${res.status}`)); e.status = res.status; e.data = data || {}; throw e; }
  return data;
}
const DATUM = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Amsterdam' });
const DATUMTIJD = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
export const datum = v => (v ? DATUM.format(new Date(/^\d{4}-\d\d-\d\d$/.test(v) ? `${v}T12:00:00Z` : v)).replace('.', '') : '');
export const datumTijd = v => (v ? DATUMTIJD.format(new Date(v)).replace('.', '') : '');
export const pil = (tekst, soort = '') => h('span', { class: `kant-rel-pil ${soort}`.trim() }, tekst);
export const meervoud = (n, een, meer) => `${n.toLocaleString('nl-NL')} ${n === 1 ? een : meer}`;
export const initialen = naam => String(naam || '?').split(/\s+/).filter(w => w && /^\p{Lu}/u.test(w)).slice(0, 2).map(w => w[0]).join('') || String(naam || '?')[0]?.toUpperCase() || '?';
export const adresRegel = a => [[a?.straat, a?.huisnummer].filter(Boolean).join(' '), [a?.postcode?.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2'), a?.plaats].filter(Boolean).join(' ')].filter(Boolean).join(', ');
/** '29,95', '29.95', '€ 29', '29' -> 2995; leeg -> null; onzin -> NaN. */
export function leesEuro(v) {
  const s = String(v ?? '').replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '');
  if (!s) return null;
  if (!/^\d+([.,]\d{1,2})?$/.test(s)) return NaN;
  return Math.round(Number(s.replace(',', '.')) * 100);
}
export const euroInvoer = cent => (cent == null ? '' : (cent / 100).toLocaleString('nl-NL', { minimumFractionDigits: cent % 100 ? 2 : 0, maximumFractionDigits: 2 }));
const STATUS = {
  nieuw: ['Nieuw', 'let-op'], afwachting: ['In afwachting', 'let-op'], goedgekeurd: ['Goedgekeurd', 'live'], afgerond: ['Afgerond', 'goed'],
  afgewezen: ['Afgewezen', 'fout'], geannuleerd: ['Geannuleerd', ''],
};
export const statusPil = s => pil(STATUS[s]?.[0] || s, STATUS[s]?.[1] || '');
export const SOORT_TEKST = { op_locatie: 'Op locatie', ophalen_brengen: 'Ophalen en brengen', werkplaats: 'Werkplaats' };
/** Kop van een scherm: kruimelpad, grote titel, pillen, knoppen rechts (zoals docs/ontwerp-v2/kantoor-aanvraag.png). */
export function schermKop({ kruimel = null, titel, pillen = [], knoppen = [], sub = null }) {
  return h('header', { class: 'kant-rel-kop' },
    h('div', { class: 'kant-rel-kop-tekst' },
      kruimel ? h('nav', { class: 'kant-rel-kruimel', 'aria-label': 'Kruimelpad' }, kruimel) : null,
      h('h1', {}, titel),
      sub ? h('p', { class: 'kant-rel-sub' }, sub) : null,
      pillen.filter(Boolean).length ? h('div', { class: 'kant-rel-pillen' }, pillen) : null),
    knoppen.filter(Boolean).length ? h('div', { class: 'kant-rel-kopknoppen' }, knoppen) : null);
}
export const kaart = (titel, inhoud, { extra = null, klasse = '', id = null } = {}) =>
  h('section', { class: `kaart kant-rel-kaart ${klasse}`.trim(), 'aria-labelledby': id || null },
    titel ? h('div', { class: 'kant-rel-kaartkop' }, h('h2', { id }, titel), extra) : null, inhoud);
export const laden = (tekst = 'Laden...') => h('p', { class: 'kant-rel-laden', role: 'status' }, h('span', { class: 'kant-rel-draai', 'aria-hidden': 'true' }), tekst);
export function foutBlok(e, opnieuw) {
  return h('div', { class: 'kaart kant-rel-fout', role: 'alert' }, h('p', {}, e?.status === 403 ? 'Je hebt geen toegang tot dit onderdeel.' : e?.message || 'Er ging iets mis.'),
    opnieuw ? h('button', { type: 'button', onclick: opnieuw }, 'Opnieuw proberen') : null);
}

/**
 * Een venster met een formulier. velden: elementen (veld()-elementen krijgen hun fout via data.veld); opslaan(): async,
 * gooit bij een fout. Dubbel verzenden kan niet (de knop staat uit tot het antwoord er is). Geeft een Promise met het
 * resultaat van opslaan, of null als het venster dicht ging.
 */
export function formulierVenster({ titel, intro = null, inhoud = [], velden = {}, opslaan, knop = 'Opslaan', gevaarlijk = false, breed = false }) {
  return new Promise(klaar => {
    let uitkomst = null;
    const melding = h('p', { class: 'kant-rel-formfout', role: 'alert' });
    const ok = h('button', { type: 'submit', class: gevaarlijk ? 'primair gevaar-vol' : 'primair' }, knop);
    const venster = h('dialog', { class: `kant-rel-venster${breed ? ' breed' : ''}`, 'aria-labelledby': 'kant-rel-venster-titel' });
    const form = h('form', { method: 'dialog', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      if (ok.disabled) return;
      for (const v of Object.values(velden)) v.zetFout?.(null);
      melding.textContent = '';
      ok.disabled = true; ok.setAttribute('aria-busy', 'true');
      try { uitkomst = await opslaan(); venster.close('ja'); }
      catch (fout) {
        const v = velden[fout.data?.veld];
        if (v?.zetFout) { v.zetFout(fout.message); v.invoer?.focus(); } else melding.textContent = fout.message;
      } finally { ok.disabled = false; ok.removeAttribute('aria-busy'); }
    } },
      h('h2', { id: 'kant-rel-venster-titel' }, titel), intro ? h('p', { class: 'zacht' }, intro) : null,
      inhoud, melding,
      h('div', { class: 'kant-rel-vensterknoppen' }, h('button', { type: 'button', onclick: () => venster.close('nee') }, 'Annuleren'), ok));
    venster.append(form);
    const opener = document.activeElement;
    venster.addEventListener('close', () => { klaar(venster.returnValue === 'ja' ? uitkomst : null); venster.remove(); focusTerug(opener); });
    document.body.append(venster);
    venster.showModal();
    form.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select')?.focus();
  });
}
/**
 * Na een venster de focus terug naar de knop die het opende. Vaak tekent het scherm zich daarna opnieuw (de knop is dan
 * vervangen): dan een knop met dezelfde tekst in het werkvlak. Alleen zolang de focus nergens anders staat, en hooguit
 * twee seconden lang (het opnieuw tekenen wacht op de server). Zo hoeft wie met het toetsenbord werkt niet van boven af
 * opnieuw te beginnen.
 */
export function focusTerug(opener) {
  if (!opener || opener === document.body) return;
  const tekst = opener.textContent?.trim(), fk = opener.dataset?.fk;
  let n = 0;
  const probeer = () => {
    const a = document.activeElement;
    if (a && a !== document.body && a !== document.documentElement && a !== opener) return; // de gebruiker of het scherm zette de focus al
    let doel = opener.isConnected ? opener : null;
    if (!doel && fk) doel = document.querySelector(`#app [data-fk="${CSS.escape(fk)}"]`);
    if (!doel && tekst) doel = [...document.querySelectorAll('#app button, #app a')].find(b => b.textContent.trim() === tekst && !b.disabled);
    if (doel && doel !== a) doel.focus();
    if (++n < 20 && (!doel || !doel.isConnected)) setTimeout(probeer, 100);
    else if (n < 20 && opener.isConnected === false) setTimeout(probeer, 100); // het scherm kan nog een keer worden vervangen
  };
  setTimeout(probeer, 0);
}
export const vink = (label, aan = false, extra = {}) => {
  const invoer = h('input', { type: 'checkbox', checked: aan, ...extra });
  const el = h('label', { class: 'vink kant-rel-vink' }, invoer, h('span', {}, label));
  el.invoer = invoer;
  return el;
};
/** Wacht met zoeken tot er even niet getypt wordt. */
export const vertraag = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const mailStatus = s => (s === 'verzonden' ? ['Mail verstuurd.', 'goed'] : /SMTP/.test(s || '') ? ['De mail is klaargezet, maar niet verstuurd: er is (in deze omgeving) geen mailserver ingesteld.', 'let-op'] : [`De mail is niet verstuurd (${s || 'onbekend'}).`, 'fout']);

// ==== Toestand van dit scherm (blijft staan bij ververs()) ================================================
const st = {
  open: null, gevraagd: null,                   // open klant-id; het laatst via ctx.klantId gevraagde id
  zoek: '', filter: '', sorteer: '', vanaf: 0,  // de lijst
  lijst: null, kaart: null,                     // laatste antwoorden
};
const PER_BLAD = 25;
const FILTERS = [['', 'Alle'], ['particulier', 'Particulier'], ['zakelijk', 'Zakelijk'], ['account', 'Met account'], ['abonnement', 'Abonnement'], ['garantie', 'Open garantie']];

export async function scherm(ctx) {
  // Met ctx.zetKlant volgt de open klant het adres (#klanten/<id>) van beheer.js; anders houdt deze module het zelf bij.
  const volgt = typeof ctx.zetKlant === 'function';
  if (volgt) st.open = ctx.klantId ? Number(ctx.klantId) : null;
  else if (ctx.klantId != null && ctx.klantId !== st.gevraagd) { st.gevraagd = ctx.klantId; st.open = Number(ctx.klantId); }
  const wortel = h('div', { class: 'kant-rel' });
  let vorige = st.open;
  const teken = async () => {
    if (volgt && st.open !== vorige) { vorige = st.open; ctx.zetKlant(st.open); }
    wortel.replaceChildren(laden());
    try { wortel.replaceChildren(...(st.open ? await klantkaart(ctx, teken) : await lijst(ctx, teken)).flat().filter(x => x != null)); }
    catch (e) {
      if (e.status === 404 && st.open) { st.open = null; toast('Deze klant bestaat niet (meer).', { soort: 'let-op' }); return teken(); }
      wortel.replaceChildren(foutBlok(e, teken));
    }
  };
  await teken();
  return [wortel];
}

// ==== De lijst ============================================================================================
async function lijst(ctx, teken) {
  const telEl = h('p', { class: 'kant-rel-sub', 'aria-live': 'polite' });
  const lijstEl = h('div', { class: 'kant-rel-lijstvak' });
  const bladEl = h('nav', { class: 'kant-rel-blad', 'aria-label': 'Bladeren' });
  let vraagNr = 0;

  async function haal({ stil = false } = {}) {
    const nr = ++vraagNr;
    if (!stil) lijstEl.setAttribute('aria-busy', 'true');
    const p = new URLSearchParams({ limiet: PER_BLAD, vanaf: st.vanaf });
    if (st.zoek) p.set('zoek', st.zoek);
    if (st.filter) p.set('filter', st.filter);
    if (st.sorteer) p.set('sorteer', st.sorteer);
    try {
      const d = await vraag(`/beheer/klanten?${p}`);
      if (nr !== vraagNr) return;
      st.lijst = d;
      vul(d);
    } catch (e) { if (nr === vraagNr) lijstEl.replaceChildren(foutBlok(e, () => haal())); }
    finally { if (nr === vraagNr) lijstEl.removeAttribute('aria-busy'); }
  }
  function vul(d) {
    telEl.textContent = st.zoek || st.filter ? `${meervoud(d.totaal, 'klant gevonden', 'klanten gevonden')}` : meervoud(d.totaal, 'klant', 'klanten');
    if (!d.klanten.length) {
      lijstEl.replaceChildren(leeg({ icoon: 'persoon', titel: st.zoek ? `Geen klant gevonden voor "${st.zoek}"` : 'Nog geen klanten',
        tekst: st.zoek ? 'Zoek op naam, e-mail, telefoon, postcode, bedrijfsnaam of aanvraagnummer.' : 'Klanten ontstaan vanzelf bij een aanvraag, of maak er een aan.' }));
      bladEl.replaceChildren();
      return;
    }
    lijstEl.replaceChildren(h('ul', { class: 'kant-rel-rijen', role: 'list' }, d.klanten.map(k => h('li', {},
      h('button', { type: 'button', class: 'kant-rel-rij', onclick: () => { st.open = k.id; teken(); } },
        h('span', { class: 'kant-rel-avatar', 'aria-hidden': 'true' }, initialen(k.naam)),
        h('span', { class: 'kant-rel-rij-hoofd' },
          h('strong', {}, k.naam || 'Zonder naam'),
          h('span', { class: 'zacht' }, [k.bedrijfsnaam, k.email].filter(Boolean).join(' · '))),
        h('span', { class: 'kant-rel-rij-mid zacht' }, k.telefoon || '', h('br'), [k.postcode?.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2'), k.plaats].filter(Boolean).join(' ')),
        h('span', { class: 'kant-rel-rij-pillen' },
          k.zakelijk ? pil('Zakelijk', 'donker') : null, k.heeft_account ? pil('Account', 'goed') : null,
          k.abonnement ? pil('Abonnement', 'merk') : null, k.taal === 'en' ? pil('EN') : null),
        h('span', { class: 'kant-rel-rij-eind' },
          h('strong', {}, meervoud(k.aantal_aanvragen, 'aanvraag', 'aanvragen')),
          h('span', { class: 'zacht' }, k.lopend ? `${k.lopend} lopend` : k.laatste_aanvraag ? `laatst ${datum(k.laatste_aanvraag)}` : 'nog geen')))))));
    const tot = Math.min(d.totaal, st.vanaf + d.klanten.length);
    bladEl.replaceChildren(
      h('span', { class: 'zacht' }, `${(st.vanaf + 1).toLocaleString('nl-NL')}–${tot.toLocaleString('nl-NL')} van ${d.totaal.toLocaleString('nl-NL')}`),
      h('button', { type: 'button', class: 'mini', disabled: st.vanaf === 0, onclick: () => { st.vanaf = Math.max(0, st.vanaf - PER_BLAD); haal(); lijstEl.scrollIntoView({ block: 'start' }); } }, 'Vorige'),
      h('button', { type: 'button', class: 'mini', disabled: tot >= d.totaal, onclick: () => { st.vanaf += PER_BLAD; haal(); lijstEl.scrollIntoView({ block: 'start' }); } }, 'Volgende'));
  }

  const zoek = h('input', { type: 'search', value: st.zoek, placeholder: 'Zoek op naam, e-mail, telefoon, postcode of bedrijf', 'aria-label': 'Klanten zoeken', autocomplete: 'off', spellcheck: 'false', maxlength: 100,
    oninput: vertraag(() => { st.zoek = zoek.value.trim(); st.vanaf = 0; haal(); }) });
  const filters = h('div', { class: 'kant-rel-filters', role: 'group', 'aria-label': 'Filter' }, FILTERS.map(([w, t]) =>
    h('button', { type: 'button', class: 'kant-rel-filter', 'aria-pressed': String(st.filter === w), onclick: e => {
      st.filter = w; st.vanaf = 0;
      for (const b of filters.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      haal();
    } }, t)));
  const sorteer = h('select', { 'aria-label': 'Sorteren', onchange: () => { st.sorteer = sorteer.value; st.vanaf = 0; haal(); } },
    [['', 'Laatste aanvraag eerst'], ['naam', 'Op naam'], ['nieuwste', 'Nieuwste klant eerst']].map(([w, t]) => h('option', { value: w, selected: st.sorteer === w }, t)));

  if (st.lijst) vul(st.lijst); // eerst wat er was (geen flits), dan stil verversen
  await haal({ stil: !!st.lijst });
  setTimeout(() => { if (st.zoek) zoek.focus(); }, 0);
  return [
    schermKop({ titel: 'Klanten', sub: telEl, knoppen: [h('button', { type: 'button', class: 'primair', onclick: () => nieuweKlant(ctx, teken) }, '+ Nieuwe klant')] }),
    h('div', { class: 'kaart kant-rel-zoekbalk' }, h('div', { class: 'kant-rel-zoekveld' }, icoon('persoon'), zoek), h('div', { class: 'kant-rel-zoekrij' }, filters, sorteer)),
    lijstEl, bladEl,
  ];
}

// ==== Formulier voor klantgegevens ========================================================================
function klantVelden(k = {}) {
  const v = {
    naam: veld({ label: 'Naam', naam: 'naam', waarde: k.naam || '', verplicht: true, autocomplete: 'off', maxlength: 200 }),
    email: veld({ label: 'E-mailadres', naam: 'email', type: 'email', waarde: k.email || '', verplicht: true, autocomplete: 'off', inputmode: 'email', maxlength: 200,
      hulp: k.id && k.heeft_account ? 'De klant logt met dit adres in. Een nieuw adres moet de klant opnieuw bevestigen.' : null }),
    telefoon: veld({ label: 'Telefoon', naam: 'telefoon', type: 'tel', waarde: k.telefoon || '', autocomplete: 'off', inputmode: 'tel', maxlength: 40 }),
    bedrijfsnaam: veld({ label: 'Bedrijfsnaam', naam: 'bedrijfsnaam', waarde: k.bedrijfsnaam || '', autocomplete: 'off', maxlength: 200 }),
    straat: veld({ label: 'Straat', naam: 'straat', waarde: k.straat || '', autocomplete: 'off', maxlength: 200 }),
    huisnummer: veld({ label: 'Huisnummer', naam: 'huisnummer', waarde: k.huisnummer || '', autocomplete: 'off', maxlength: 20 }),
    postcode: veld({ label: 'Postcode', naam: 'postcode', waarde: k.postcode?.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2') || '', autocomplete: 'off', maxlength: 7, placeholder: '1012 AB' }),
    plaats: veld({ label: 'Plaats', naam: 'plaats', waarde: k.plaats || '', autocomplete: 'off', maxlength: 120 }),
    taal: veld({ label: 'Taal van berichten', naam: 'taal', type: 'select', waarde: k.taal || 'nl', verplicht: true, opties: [{ waarde: 'nl', tekst: 'Nederlands' }, { waarde: 'en', tekst: 'Engels' }] }),
  };
  const zakelijk = vink('Zakelijke klant', !!k.zakelijk);
  const wa = vink('Toestemming voor berichten via WhatsApp', !!k.whatsapp_toestemming);
  const mk = vink('Toestemming voor de nieuwsbrief', !!k.marketing_toestemming);
  const toonBedrijf = () => { v.bedrijfsnaam.hidden = !zakelijk.invoer.checked; };
  zakelijk.invoer.addEventListener('change', toonBedrijf); toonBedrijf();
  const inhoud = h('div', { class: 'kant-rel-form' },
    h('div', { class: 'kant-rel-form2' }, v.naam, v.email, v.telefoon, v.taal),
    h('div', { class: 'kant-rel-vinken' }, zakelijk), v.bedrijfsnaam,
    h('fieldset', { class: 'kant-rel-groep' }, h('legend', {}, 'Adres'), h('div', { class: 'kant-rel-form-adres' }, v.straat, v.huisnummer, v.postcode, v.plaats)),
    h('fieldset', { class: 'kant-rel-groep' }, h('legend', {}, 'Toestemmingen'), h('div', { class: 'kant-rel-vinken' }, wa, mk)));
  const waarden = () => ({
    naam: v.naam.invoer.value, email: v.email.invoer.value, telefoon: v.telefoon.invoer.value, taal: v.taal.invoer.value,
    zakelijk: zakelijk.invoer.checked, bedrijfsnaam: zakelijk.invoer.checked ? v.bedrijfsnaam.invoer.value : (k.bedrijfsnaam ?? ''),
    straat: v.straat.invoer.value, huisnummer: v.huisnummer.invoer.value, postcode: v.postcode.invoer.value, plaats: v.plaats.invoer.value,
    whatsapp_toestemming: wa.invoer.checked, marketing_toestemming: mk.invoer.checked,
  });
  return { velden: v, inhoud, waarden };
}

async function nieuweKlant(ctx, teken) {
  const f = klantVelden();
  const k = await formulierVenster({ titel: 'Nieuwe klant', inhoud: f.inhoud, velden: f.velden, knop: 'Klant aanmaken', breed: true,
    intro: 'Een klant ontstaat meestal vanzelf bij een aanvraag. Maak er hier een aan voor een klant die belt of langskomt.',
    opslaan: async () => {
      try { return await vraag('/beheer/klanten', { body: f.waarden() }); }
      catch (e) {
        if (e.status === 409 && e.data?.klant_id && await bevestig({ titel: 'Deze klant bestaat al', tekst: 'Er is al een klant met dit e-mailadres. Wil je die openen?', ja: 'Klant openen', nee: 'Terug' })) return { id: e.data.klant_id, bestond: true };
        throw e;
      }
    } });
  if (!k) return;
  if (!k.bestond) toast('Klant aangemaakt.');
  st.open = k.id; teken();
}

// ==== De klantkaart =======================================================================================
async function klantkaart(ctx, teken) {
  const d = await vraag(`/beheer/klanten/${st.open}`);
  st.kaart = d;
  const k = d.klant;
  const beheerder = ctx.ik?.rol === 'beheerder';
  const terug = () => { st.open = null; teken(); };
  const actief = d.abonnementen.find(a => a.status === 'actief');
  const meerMenu = h('details', { class: 'kant-rel-meer' },
    h('summary', { class: 'knop' }, '··· Meer'),
    h('div', { class: 'kant-rel-meer-lijst', role: 'menu' },
      h('button', { type: 'button', role: 'menuitem', onclick: () => stuurLink(k) }, k.heeft_account ? 'Link voor nieuw wachtwoord sturen' : 'Link sturen om een account te maken'),
      h('button', { type: 'button', role: 'menuitem', onclick: () => samenvoegen(ctx, teken, k), disabled: !beheerder, title: beheerder ? null : 'Alleen een beheerder kan klanten samenvoegen' }, 'Samenvoegen met een andere klant'),
      h('a', { role: 'menuitem', class: 'knop', href: `/api/beheer/klanten/${k.id}/inzage`, download: '' }, 'Inzage (AVG): gegevens downloaden')));
  meerMenu.addEventListener('toggle', () => { if (meerMenu.open) setTimeout(() => document.addEventListener('click', function weg(e) { if (!meerMenu.contains(e.target)) { meerMenu.open = false; } document.removeEventListener('click', weg); }), 0); });
  meerMenu.addEventListener('click', e => { if (e.target.closest('[role=menuitem]')) meerMenu.open = false; });

  const kop = schermKop({
    kruimel: [h('button', { type: 'button', class: 'kant-rel-link', onclick: terug }, 'Klanten'), h('span', { 'aria-hidden': 'true' }, ' › '), h('span', { 'aria-current': 'page' }, k.naam || 'Klant')],
    titel: k.naam || 'Zonder naam',
    pillen: [k.zakelijk ? pil('Zakelijk', 'donker') : pil('Particulier'), k.heeft_account ? pil('Account', 'goed') : pil('Geen account'),
      actief ? pil(`Abonnement: ${actief.plan}`, 'merk') : null, k.taal === 'en' ? pil('Engelstalig') : null, !k.actief ? pil('Account staat uit', 'fout') : null],
    knoppen: [
      h('button', { type: 'button', class: 'primair', onclick: () => nieuweAanvraag(ctx, d) }, '+ Nieuwe aanvraag'),
      h('button', { type: 'button', onclick: () => wijzig(ctx, teken, k) }, 'Bewerk klant'),
      meerMenu,
    ],
  });

  // ---- Linkerkolom: aanvragen, fietsen, garantie
  const aanvragen = kaart('Aanvragen', d.aanvragen.length
    ? h('ul', { class: 'kant-rel-aanvragen', role: 'list' }, d.aanvragen.map(a => h('li', {},
      h('button', { type: 'button', class: 'kant-rel-aanvraag', onclick: () => ctx.openAanvraag?.(a.id) },
        h('span', { class: 'kant-rel-nummer' }, a.nummer),
        h('span', { class: 'kant-rel-aanvraag-mid' }, h('strong', {}, SOORT_TEKST[a.soort] || a.soort, a.fast_lane ? ' · Fast Lane' : '', a.garantie ? ' · Garantie' : ''),
          h('span', { class: 'zacht' }, `${datum(a.aangemaakt_op)} · ${meervoud(a.aantal_fietsen, 'fiets', 'fietsen')}${a.partner_naam ? ` · via ${a.partner_naam}` : ''}`)),
        h('span', { class: 'kant-rel-aanvraag-eind' }, statusPil(a.status), h('span', { class: 'zacht klein' }, a.klant_status?.tekst || ''))))))
    : leeg({ icoon: 'document', titel: 'Nog geen aanvragen', tekst: 'Start er een met "Nieuwe aanvraag".' }),
  { extra: d.aantal_aanvragen > d.aanvragen.length ? h('span', { class: 'zacht klein' }, `laatste ${d.aanvragen.length} van ${d.aantal_aanvragen}`) : h('span', { class: 'zacht klein' }, meervoud(d.aantal_aanvragen, 'aanvraag', 'aanvragen')) });

  const fietsen = kaart('Fietsen', d.fietsen.length
    ? h('ul', { class: 'kant-rel-fietsen', role: 'list' }, d.fietsen.map(f => h('li', { class: f.actief ? '' : 'uit' },
      h('span', { class: 'kant-rel-fiets-icoon' }, icoon('fiets')),
      h('span', { class: 'kant-rel-fiets-tekst' },
        h('strong', {}, [f.merk, f.model].filter(Boolean).join(' ') || f.type || 'Fiets'),
        h('span', { class: 'zacht' }, [f.type, f.kleur, f.framenummer ? `frame ${f.framenummer}` : null].filter(Boolean).join(' · ') || '—'),
        f.notitie ? h('span', { class: 'zacht klein' }, f.notitie) : null,
        h('span', { class: 'klein' }, f.qr_token ? h('span', {}, 'QR: ', h('code', {}, f.qr_token)) : null, !f.actief ? pil('Niet meer in gebruik') : null)),
      h('span', { class: 'kant-rel-fiets-knoppen' },
        h('button', { type: 'button', class: 'mini', onclick: () => fietsVenster(teken, k, f) }, 'Wijzig'),
        !f.qr_token ? h('button', { type: 'button', class: 'mini', onclick: async e => {
          e.currentTarget.disabled = true;
          try { await vraag(`/beheer/klanten/${k.id}/fietsen/${f.id}/qr`, { body: {} }); toast('QR-code gemaakt.'); teken(); } catch (x) { toast(x.message, { soort: 'fout' }); e.target.disabled = false; }
        } }, 'QR maken') : null))))
    : leeg({ icoon: 'fiets', titel: 'Nog geen fietsen', tekst: 'Fietsen uit aanvragen komen hier, of voeg er een toe.' }),
  { extra: h('button', { type: 'button', class: 'mini', onclick: () => fietsVenster(teken, k, null) }, '+ Fiets') });

  const garantie = d.garantie.length ? kaart('Garantie', h('ul', { class: 'kant-rel-garantie', role: 'list' }, d.garantie.map(g => h('li', {},
    h('div', { class: 'rij tussen' }, h('strong', {}, g.aanvraag_nummer ? `Op ${g.aanvraag_nummer}` : 'Garantieaanvraag'), pil({ nieuw: 'Nieuw', in_behandeling: 'In behandeling', goedgekeurd: 'Toegekend', afgewezen: 'Afgewezen' }[g.status], { nieuw: 'let-op', in_behandeling: 'live', goedgekeurd: 'goed', afgewezen: 'fout' }[g.status])),
    h('p', { class: 'zacht' }, g.omschrijving),
    h('p', { class: 'klein zacht' }, `Ingediend ${datum(g.aangemaakt_op)}`, g.nieuwe_aanvraag_id ? [' · ', h('button', { type: 'button', class: 'kant-rel-link', onclick: () => ctx.openAanvraag?.(g.nieuwe_aanvraag_id) }, `nieuwe aanvraag ${g.nieuwe_aanvraag_nummer}`)] : null))))) : null;

  // ---- Rechterkolom: klant, abonnement, mogelijke dubbelen
  const regel = (ic, inhoud) => inhoud ? h('li', {}, icoon(ic), h('span', {}, inhoud)) : null;
  const klantKaart = kaart('Klant', h('div', { class: 'kant-rel-klant' },
    h('div', { class: 'kant-rel-klant-top' }, h('span', { class: 'kant-rel-avatar groot', 'aria-hidden': 'true' }, initialen(k.naam)),
      h('div', {}, h('strong', { class: 'kant-rel-klant-naam' }, k.naam), k.bedrijfsnaam ? h('span', { class: 'zacht' }, k.bedrijfsnaam) : null)),
    h('ul', { class: 'kant-rel-gegevens', role: 'list' },
      regel('mail', h('a', { href: `mailto:${k.email}` }, k.email)),
      regel('telefoon', k.telefoon ? h('a', { href: `tel:${k.telefoon.replace(/[^\d+]/g, '')}` }, k.telefoon) : h('span', { class: 'zacht' }, 'Geen telefoonnummer')),
      regel('locatie', adresRegel(k) || h('span', { class: 'zacht' }, 'Geen adres'))),
    h('dl', { class: 'kant-rel-dl' },
      h('dt', {}, 'Account'), h('dd', {}, k.heeft_account ? `Ja${k.laatst_ingelogd ? `, laatst ingelogd ${datumTijd(k.laatst_ingelogd)}` : ', nog nooit ingelogd'}` : 'Nee'),
      h('dt', {}, 'E-mail bevestigd'), h('dd', {}, k.email_bevestigd_op ? datum(k.email_bevestigd_op) : 'Nee'),
      h('dt', {}, 'WhatsApp'), h('dd', {}, k.whatsapp_toestemming ? 'Toestemming gegeven' : 'Geen toestemming'),
      h('dt', {}, 'Nieuwsbrief'), h('dd', {}, k.marketing_toestemming ? 'Toestemming gegeven' : 'Geen toestemming'),
      h('dt', {}, 'Klant sinds'), h('dd', {}, datum(k.aangemaakt_op))),
    d.accountmails.length ? h('p', { class: 'klein zacht' }, `Laatste accountmail: ${datumTijd(d.accountmails[0].op)} (${d.accountmails[0].status})`) : null),
  { extra: h('button', { type: 'button', class: 'mini', onclick: () => wijzig(ctx, teken, k) }, 'Wijzig') });

  const abonnement = kaart('Abonnement', d.abonnementen.length ? h('ul', { class: 'kant-rel-abo', role: 'list' }, d.abonnementen.map(a => h('li', {},
    h('div', { class: 'rij tussen' }, h('strong', {}, a.plan), pil({ actief: 'Actief', gepauzeerd: 'Gepauzeerd', opgezegd: 'Opgezegd', verlopen: 'Verlopen' }[a.status] || a.status, a.status === 'actief' ? 'goed' : '')),
    h('p', { class: 'klein zacht' }, [a.sinds ? `sinds ${datum(a.sinds)}` : null, a.tot ? `tot ${datum(a.tot)}` : null, { plugandpay: 'via Plug&Pay', kantoor: 'door kantoor', oud: 'uit het oude portaal' }[a.bron]].filter(Boolean).join(' · ')))))
    : h('p', { class: 'zacht' }, 'Geen abonnement.'), { extra: h('span', { class: 'zacht klein' }, 'alleen lezen') });

  const dubbel = d.dubbelen.length ? kaart('Mogelijk dubbel', [
    h('p', { class: 'klein' }, 'Deze klanten lijken op deze klant (zelfde telefoon of naam). Is het dezelfde persoon, voeg ze dan samen.'),
    h('ul', { class: 'kant-rel-dubbel', role: 'list' }, d.dubbelen.map(x => h('li', {},
      h('span', {}, h('strong', {}, x.naam), h('br'), h('span', { class: 'zacht klein' }, [x.email, x.telefoon, `${meervoud(x.aantal_aanvragen, 'aanvraag', 'aanvragen')}`].filter(Boolean).join(' · '))),
      h('span', { class: 'rij' }, h('button', { type: 'button', class: 'mini', onclick: () => { st.open = x.id; teken(); } }, 'Bekijk'),
        h('button', { type: 'button', class: 'mini', disabled: !beheerder, title: beheerder ? null : 'Alleen een beheerder kan samenvoegen', onclick: () => samenvoegen(ctx, teken, k, x) }, 'Samenvoegen')))))],
  { klasse: 'kant-rel-memo' }) : null;

  // Wat de klant rond zijn aanvragen aan berichten kreeg (onderwerp en status; de tekst staat bij de aanvraag).
  const ab = d.aanvraagberichten || [];
  const berichten = ab.length ? kaart('Berichten aan de klant', h('ul', { class: 'kant-rel-berichten', role: 'list' }, ab.map(b => h('li', {},
    h('button', { type: 'button', class: 'kant-rel-bericht', onclick: () => ctx.openAanvraag?.(b.aanvraag_id) },
      h('span', { class: 'kant-rel-nummer' }, b.aanvraag_nummer),
      h('span', { class: 'kant-rel-aanvraag-mid' }, h('strong', {}, b.onderwerp || b.soort), h('span', { class: 'zacht klein' }, datumTijd(b.op))),
      h('span', { class: 'zacht klein' }, b.status))))),
  { extra: h('span', { class: 'zacht klein' }, `laatste ${ab.length}`) }) : null;

  return [kop, h('div', { class: 'kant-rel-raster' },
    h('div', { class: 'kant-rel-kolom' }, aanvragen, fietsen, garantie, berichten),
    h('div', { class: 'kant-rel-kolom' }, klantKaart, dubbel, abonnement))];
}

async function wijzig(ctx, teken, k) {
  const f = klantVelden(k);
  const uit = await formulierVenster({ titel: 'Klant wijzigen', inhoud: f.inhoud, velden: f.velden, breed: true,
    opslaan: async () => {
      try { return await vraag(`/beheer/klanten/${k.id}`, { method: 'PUT', body: f.waarden() }); }
      catch (e) {
        if (e.status === 409 && e.data?.klant_id) e.message += ' (Gebruik "Meer > Samenvoegen".)';
        throw e;
      }
    } });
  if (uit) { toast('Gegevens opgeslagen.'); teken(); }
}

async function fietsVenster(teken, k, f) {
  const v = {
    merk: veld({ label: 'Merk', naam: 'merk', waarde: f?.merk || '', autocomplete: 'off', maxlength: 80 }),
    model: veld({ label: 'Model', naam: 'model', waarde: f?.model || '', autocomplete: 'off', maxlength: 80 }),
    type: veld({ label: 'Soort fiets', naam: 'type', waarde: f?.type || '', autocomplete: 'off', maxlength: 80, placeholder: 'stadsfiets, e-bike, bakfiets...' }),
    kleur: veld({ label: 'Kleur', naam: 'kleur', waarde: f?.kleur || '', autocomplete: 'off', maxlength: 80 }),
    framenummer: veld({ label: 'Framenummer', naam: 'framenummer', waarde: f?.framenummer || '', autocomplete: 'off', maxlength: 80, spellcheck: 'false' }),
    notitie: veld({ label: 'Notitie', naam: 'notitie', type: 'textarea', waarde: f?.notitie || '', maxlength: 2000, rows: 3 }),
  };
  const inGebruik = f ? vink('Nog in gebruik', f.actief) : null;
  const uit = await formulierVenster({ titel: f ? 'Fiets wijzigen' : 'Fiets toevoegen',
    inhoud: [h('div', { class: 'kant-rel-form2' }, v.merk, v.model, v.type, v.kleur), v.framenummer, v.notitie, inGebruik], velden: v, knop: f ? 'Opslaan' : 'Toevoegen',
    opslaan: () => {
      const body = Object.fromEntries(Object.entries(v).map(([n, x]) => [n, x.invoer.value]));
      if (inGebruik) body.actief = inGebruik.invoer.checked;
      return vraag(f ? `/beheer/klanten/${k.id}/fietsen/${f.id}` : `/beheer/klanten/${k.id}/fietsen`, { method: f ? 'PUT' : 'POST', body });
    } });
  if (uit) { toast(f ? 'Fiets opgeslagen.' : 'Fiets toegevoegd.'); teken(); }
}

async function stuurLink(k) {
  const ja = await bevestig({ titel: k.heeft_account ? 'Link voor een nieuw wachtwoord sturen?' : 'Link sturen om een account te maken?',
    tekst: `${k.email} krijgt een mail met een link om ${k.heeft_account ? 'een nieuw' : 'een'} wachtwoord te kiezen. De link werkt één keer en is drie dagen geldig.${k.heeft_account ? ' Het huidige wachtwoord blijft werken tot er een nieuw is gekozen.' : ''}`,
    ja: 'Link sturen', nee: 'Annuleren' });
  if (!ja) return;
  try { const u = await vraag(`/beheer/klanten/${k.id}/wachtwoordlink`, { body: {} }); const [t, s] = mailStatus(u.status); toast(t, { soort: s, ms: 7000 }); }
  catch (e) { toast(e.message, { soort: 'fout' }); }
}

// ==== Samenvoegen =========================================================================================
async function samenvoegen(ctx, teken, k, voorstel = null) {
  let gekozen = voorstel, blijftHier = true, plan = null;
  const zoekLijst = h('ul', { class: 'kant-rel-kieslijst', role: 'listbox', 'aria-label': 'Kies de andere klant' });
  const planEl = h('div', { class: 'kant-rel-plan', 'aria-live': 'polite' });
  const zoek = h('input', { type: 'search', placeholder: 'Zoek de andere klant (naam, e-mail, telefoon)', 'aria-label': 'Andere klant zoeken', autocomplete: 'off', maxlength: 100,
    oninput: vertraag(async () => {
      const z = zoek.value.trim();
      if (z.length < 2) return zoekLijst.replaceChildren();
      try {
        const d = await vraag(`/beheer/klanten?limiet=8&zoek=${encodeURIComponent(z)}`);
        const anderen = d.klanten.filter(x => x.id !== k.id);
        zoekLijst.replaceChildren(...(anderen.length ? anderen.map(x => h('li', {}, h('button', { type: 'button', role: 'option', 'aria-selected': String(gekozen?.id === x.id), onclick: () => { gekozen = x; zoekLijst.replaceChildren(); zoek.value = ''; toonPlan(); } },
          h('strong', {}, x.naam), ' ', h('span', { class: 'zacht' }, [x.email, x.telefoon].filter(Boolean).join(' · '))))) : [h('li', { class: 'zacht' }, 'Geen andere klant gevonden.')]));
      } catch (e) { zoekLijst.replaceChildren(h('li', { class: 'zacht' }, e.message)); }
    }) });
  const richting = h('div', { class: 'kant-rel-richting', role: 'radiogroup', 'aria-label': 'Welke klant blijft bestaan?' });
  async function toonPlan() {
    if (!gekozen) { planEl.replaceChildren(h('p', { class: 'zacht' }, 'Kies eerst de andere klant.')); return; }
    const [blijft, weg] = blijftHier ? [k.id, gekozen.id] : [gekozen.id, k.id];
    richting.replaceChildren(...[[true, k], [false, gekozen]].map(([hier, x]) => h('label', { class: 'kant-rel-keus' },
      h('input', { type: 'radio', name: 'kant-rel-blijft', checked: blijftHier === hier, onchange: () => { blijftHier = hier; toonPlan(); } }),
      h('span', {}, h('strong', {}, `${x.naam} blijft`), h('br'), h('span', { class: 'zacht klein' }, x.email)))));
    planEl.replaceChildren(laden('Bekijken wat er gebeurt...'));
    try {
      plan = await vraag(`/beheer/klanten/${blijft}/samenvoegen/${weg}`);
      const v = plan.verplaatsen;
      planEl.replaceChildren(
        h('h3', {}, 'Wat er gebeurt'),
        h('ul', { class: 'kant-rel-stappen' },
          h('li', {}, h('strong', {}, plan.blijft.naam), ` (${plan.blijft.email}) blijft bestaan.`),
          h('li', {}, `Van ${plan.vervalt.naam} (${plan.vervalt.email}) gaan naar deze klant: ${[meervoud(v.aanvragen, 'aanvraag', 'aanvragen'), meervoud(v.fietsen, 'fiets', 'fietsen'), meervoud(v.garantieaanvragen, 'garantieaanvraag', 'garantieaanvragen'), meervoud(v.abonnementen, 'abonnement', 'abonnementen')].join(', ')}.`),
          plan.aanvullen.map(a => h('li', {}, `${a.label} wordt aangevuld met "${a.waarde}".`)),
          plan.adres ? h('li', {}, `Adres wordt aangevuld met ${plan.adres.waarde}.`) : null,
          plan.toestemmingen.map(t => h('li', {}, `${t.label}: wordt ja.`)),
          h('li', {}, `Wat ${plan.blijft.naam} al heeft, blijft staan. De klant ${plan.vervalt.email} wordt daarna verwijderd.`)),
        plan.waarschuwingen.length ? h('div', { class: 'melding let-op' }, plan.waarschuwingen.map(w => h('p', {}, w))) : null,
        h('p', { class: 'klein zacht' }, 'Dit is niet terug te draaien. Aanvragen houden hun eigen naam en e-mailadres zoals ze zijn ingediend.'));
    } catch (e) { plan = null; planEl.replaceChildren(h('p', { class: 'kant-rel-formfout' }, e.message)); }
  }
  await toonPlan();
  const uit = await formulierVenster({ titel: 'Klanten samenvoegen', breed: true, knop: 'Samenvoegen', gevaarlijk: true,
    intro: 'Voor een klant die twee keer in het bestand staat (dubbele invoer of een tweede e-mailadres).',
    inhoud: [voorstel ? null : h('div', { class: 'kant-rel-zoekkeus' }, zoek, zoekLijst), richting, planEl],
    opslaan: async () => {
      if (!gekozen || !plan) throw new Error('Kies eerst de andere klant.');
      return vraag(`/beheer/klanten/${plan.blijft.id}/samenvoegen`, { body: { weg_id: plan.vervalt.id } });
    } });
  if (!uit) return;
  toast(`Samengevoegd: ${meervoud(uit.verplaatste_aanvragen, 'aanvraag', 'aanvragen')} verplaatst.`);
  st.open = uit.klant.id; st.lijst = null; teken();
}

// ==== Een aanvraag starten voor deze klant ================================================================
async function nieuweAanvraag(ctx, d) {
  // Heeft het kantoor (deel A) een eigen scherm om een aanvraag te maken, dan dat; anders dit korte formulier.
  const k = d.klant;
  if (typeof ctx.nieuweAanvraag === 'function') {
    return ctx.nieuweAanvraag({ klant: { naam: k.naam, email: k.email, telefoon: k.telefoon, zakelijk: k.zakelijk, bedrijfsnaam: k.bedrijfsnaam },
      whatsapp_toestemming: k.whatsapp_toestemming, taal: k.taal, adres: { straat: k.straat, huisnummer: k.huisnummer, postcode: k.postcode, plaats: k.plaats } });
  }
  let soort = 'op_locatie';
  const fietsKeus = veld({ label: 'Fiets', naam: 'fiets', type: 'select', verplicht: true, opties: [...d.fietsen.filter(f => f.actief).map(f => ({ waarde: f.id, tekst: [f.merk, f.model].filter(Boolean).join(' ') || f.type || `Fiets ${f.id}` })), { waarde: '', tekst: 'Een andere fiets...' }] });
  const merk = veld({ label: 'Merk', naam: 'merk', autocomplete: 'off', maxlength: 80 });
  const model = veld({ label: 'Model', naam: 'model', autocomplete: 'off', maxlength: 80 });
  const andere = h('div', { class: 'kant-rel-form2' }, merk, model);
  const toonAndere = () => { andere.hidden = fietsKeus.invoer.value !== ''; };
  fietsKeus.invoer.addEventListener('change', toonAndere); toonAndere();
  const klacht = veld({ label: 'Wat moet er gebeuren?', naam: 'klacht', type: 'textarea', verplicht: true, maxlength: 2000, rows: 3 });
  const a = {
    straat: veld({ label: 'Straat', naam: 'straat', waarde: k.straat || '', autocomplete: 'off' }), huisnummer: veld({ label: 'Huisnummer', naam: 'huisnummer', waarde: k.huisnummer || '', autocomplete: 'off' }),
    postcode: veld({ label: 'Postcode', naam: 'postcode', waarde: k.postcode || '', autocomplete: 'off', maxlength: 7 }), plaats: veld({ label: 'Plaats', naam: 'plaats', waarde: k.plaats || '', autocomplete: 'off' }),
  };
  const adres = h('fieldset', { class: 'kant-rel-groep' }, h('legend', {}, 'Adres'), h('div', { class: 'kant-rel-form-adres' }, a.straat, a.huisnummer, a.postcode, a.plaats));
  const instructies = veld({ label: 'Instructies voor de monteur (intern)', naam: 'instructies', type: 'textarea', maxlength: 2000, rows: 2 });
  const fast = vink('Fast Lane');
  const soorten = keuzekaarten({ label: 'Soort aanvraag', waarde: soort, opKeuze: w => { soort = w; adres.hidden = w === 'werkplaats'; }, opties: [
    { waarde: 'op_locatie', titel: 'Op locatie', icoon: 'locatie' }, { waarde: 'ophalen_brengen', titel: 'Ophalen en brengen', icoon: 'bus' }, { waarde: 'werkplaats', titel: 'Werkplaats', icoon: 'werkplaats' }] });
  const uit = await formulierVenster({ titel: `Nieuwe aanvraag voor ${k.naam}`, breed: true, knop: 'Aanvraag maken',
    intro: 'De aanvraag komt binnen als "nieuw" en staat daarna in Nieuw binnen.',
    inhoud: [h('div', { class: 'kant-rel-soorten' }, soorten), fietsKeus, andere, klacht, adres, instructies, fast],
    velden: { klacht, postcode: a.postcode, huisnummer: a.huisnummer },
    opslaan: async () => {
      if (!klacht.invoer.value.trim()) { const e = new Error('Vertel wat er moet gebeuren.'); e.data = { veld: 'klacht' }; throw e; }
      const fiets = fietsKeus.invoer.value ? { fiets_id: Number(fietsKeus.invoer.value) } : { merk: merk.invoer.value, model: model.invoer.value };
      try {
        return await vraag(`/beheer/klanten/${k.id}/aanvraag`, { body: { soort, fietsen: [{ ...fiets, klacht: klacht.invoer.value }], instructies: instructies.invoer.value, fast_lane: fast.invoer.checked,
          adres: soort === 'werkplaats' ? undefined : Object.fromEntries(Object.entries(a).map(([n, x]) => [n, x.invoer.value])) } });
      } catch (e) { if (/postcode/i.test(e.message)) e.data = { veld: 'postcode' }; else if (/huisnummer/i.test(e.message)) e.data = { veld: 'huisnummer' }; throw e; }
    } });
  if (!uit) return;
  toast(`Aanvraag ${uit.nummer} gemaakt.`);
  if (ctx.openAanvraag) ctx.openAanvraag(uit.id); else ctx.ververs?.();
}
