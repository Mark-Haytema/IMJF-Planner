// Klantaccount: wat alle schermen delen. De toestand (wie is ingelogd), navigeren zonder de pagina te herladen
// (history API: de terugknop werkt en elke link is deelbaar), de kop, de tabbladen, en kleine hulpjes voor formulieren.
import { api, h, veld, icoon, toast, logoVan } from '/gedeeld.js';
import { t, zetTaal, huidigeTaal } from './taal.js';

export const staat = { ik: null, merk: null, terugNa: null };

/** api() met een vertaalde melding bij een fout zonder tekst, geen verbinding of te veel pogingen. */
export async function vraag(pad, opties) {
  try {
    return await api(pad, opties);
  } catch (e) {
    if (e.status === 429) e.message = t('te_veel');
    else if (!e.status) e.message = t('geen_verbinding');
    else if (e.status >= 500) e.message = t('fout_algemeen');
    throw e;
  }
}

// ---- Navigeren --------------------------------------------------------------------------------------
let tekenaar = null;
export const zetTekenaar = fn => { tekenaar = fn; };
export function ga(pad, { vervang = false } = {}) {
  if (vervang) history.replaceState(null, '', pad); else history.pushState(null, '', pad);
  window.scrollTo(0, 0);
  return tekenaar?.();
}
/** Een link binnen het account: zonder herladen (met Ctrl/Cmd of de middelste knop gewoon een nieuw tabblad). */
export function link(pad, attrs = {}, ...kinderen) {
  if (!/^\/account(\/|$|#)/.test(pad)) return h('a', { href: pad, ...attrs }, ...kinderen); // buiten het account: gewoon een link
  return h('a', { href: pad, ...attrs, onclick: e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); ga(pad);
  } }, ...kinderen);
}

// ---- Eigen iconen (aanvulling op icoon() uit gedeeld.js; vaste tekenreeksen) ----------------------------
const PAD = {
  huis: '<path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z"/>',
  lijst: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  terug: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  pijl: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  kalender: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  sleutel: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17v3h3l5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  slot: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  post: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>',
  telefoon: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>',
  wereld: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/>',
  chat: '<path d="M4 18.5V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8z"/>',
  prullenbak: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
  potlood: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  rechts: '<path d="m9 6 6 6-6 6"/>',
};
export function ico(naam, klasse = '') {
  if (!PAD[naam]) return icoon(naam, { klasse });
  const el = h('span', { class: `v2-icoon ${klasse}`.trim(), 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PAD[naam]}</svg>`;
  return el;
}

// ---- Kop en tabbladen --------------------------------------------------------------------------------
/** De kop: logo (naar het overzicht), rechts de taalknop (vóór inloggen) of uitloggen. Eigen versie van paginaKop() omdat die alleen Nederlands kent. */
export function kop({ opTaal = null } = {}) {
  const rechts = [];
  if (staat.ik) {
    rechts.push(h('button', { type: 'button', class: 'mini v2-kop-uit', onclick: uitloggen }, icoon('uitloggen'), t('uitloggen')));
  } else if (opTaal) {
    rechts.push(h('button', { type: 'button', class: 'mini acc-taalknop', lang: huidigeTaal() === 'en' ? 'nl' : 'en', 'aria-label': t('andere_taal_label'),
      onclick: () => { zetTaal(huidigeTaal() === 'en' ? 'nl' : 'en'); opTaal(); } }, ico('wereld'), t('andere_taal')));
  }
  return h('header', { class: 'v2-kop' },
    link(staat.ik ? '/account' : '/account/inloggen', { class: 'v2-kop-logo' }, staat.merk?.logo
      ? h('img', { src: logoVan(staat.merk, !staat.ik), alt: staat.merk?.naam || 'IkMaakJeFiets' })
      // Vóór het inloggen staat het logo op de donkere achtergrond: altijd dat met de lichte ondertitel.
      : !staat.ik ? h('img', { src: logoVan(staat.merk, true), alt: staat.merk?.naam || 'IkMaakJeFiets' })
      // Donkere modus: het logo met lichte ondertitel (zoals paginaKop in gedeeld.js).
      : h('picture', {}, h('source', { srcset: logoVan(staat.merk, true), media: '(prefers-color-scheme: dark)' }), h('img', { src: logoVan(staat.merk), alt: staat.merk?.naam || 'IkMaakJeFiets' }))),
    h('div', { class: 'v2-kop-rechts' }, rechts));
}

export async function uitloggen() {
  try { await vraag('/account/uitloggen', { body: {} }); } catch { /* het cookie is hoe dan ook weg bij de volgende keer */ }
  staat.ik = null;
  ga('/account/inloggen');
}

const TABS = [['overzicht', '/account', 'huis'], ['reparaties', '/account/reparaties', 'lijst'], ['fietsen', '/account/fietsen', 'fiets'], ['account', '/account/gegevens', 'persoon']];
export function tabbladen(actief) {
  return h('nav', { class: 'acc-tabs', 'aria-label': t('menu') },
    TABS.map(([naam, pad, ic]) => link(pad, { class: 'acc-tab' + (naam === actief ? ' actief' : ''), 'aria-current': naam === actief ? 'page' : null },
      ico(ic), h('span', {}, t(`tab_${naam}`)))));
}

/** Een schermkop zoals in het ontwerp: klein bovenschrift, grote kop in kapitalen. De kop krijgt de focus na het navigeren. */
export function schermkop(oogje, titel, { rechts = null, sub = null } = {}) {
  return h('div', { class: 'acc-schermkop' },
    h('div', { class: 'acc-schermkop-tekst' }, oogje ? h('p', { class: 'acc-oogje' }, oogje) : null, h('h1', { tabindex: '-1' }, titel), sub ? h('p', { class: 'zacht acc-sub' }, sub) : null),
    rechts);
}
export function terugLink(pad, tekst) {
  return link(pad, { class: 'acc-terug' }, ico('terug'), h('span', {}, tekst || t('terug')));
}

// ---- Laden en fouten ------------------------------------------------------------------------------------
export const laadVlak = () => h('div', { class: 'acc-laden', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'acc-draai', 'aria-hidden': 'true' }), t('laden'));
export function foutVlak(e, opnieuw) {
  return h('div', { class: 'v2-leeg', role: 'alert' }, icoon('info', { klasse: 'v2-leeg-icoon' }),
    h('p', { class: 'v2-leeg-titel' }, e?.message || t('fout_algemeen')),
    opnieuw ? h('button', { type: 'button', onclick: opnieuw }, t('opnieuw')) : null);
}

// ---- Formulieren -------------------------------------------------------------------------------------------
/** veld() uit gedeeld.js, met "(niet verplicht)" in de taal van de klant. */
export function invoer(opties) {
  const v = veld(opties);
  const opt = v.querySelector('.v2-optioneel');
  if (opt) opt.textContent = t('niet_verplicht');
  // Een foutmelding verdwijnt zodra de klant het veld aanpast.
  v.invoer.addEventListener(v.invoer.tagName === 'SELECT' ? 'change' : 'input', () => { if (v.classList.contains('met-fout')) v.zetFout(null); });
  return v;
}
/** Een wachtwoordveld met een knop om het te tonen, en (bij een nieuw wachtwoord) een eerlijke sterkte-aanwijzing. */
export function wachtwoordVeld({ label, nieuw = false, naam = 'wachtwoord', hulp = null } = {}) {
  const v = invoer({ label, naam, type: 'password', verplicht: true, hulp, autocomplete: nieuw ? 'new-password' : 'current-password', maxlength: 200 });
  const knop = h('button', { type: 'button', class: 'mini acc-toon', 'aria-pressed': 'false', 'aria-label': t('toon_ww') }, t('toon'));
  knop.addEventListener('click', () => {
    const zien = v.invoer.type === 'password';
    v.invoer.type = zien ? 'text' : 'password';
    knop.textContent = zien ? t('verberg') : t('toon');
    knop.setAttribute('aria-pressed', String(zien));
    knop.setAttribute('aria-label', zien ? t('verberg_ww') : t('toon_ww'));
  });
  const vak = h('div', { class: 'acc-ww-vak' });
  v.invoer.replaceWith(vak);
  vak.append(v.invoer, knop);
  if (nieuw) {
    const balk = h('span', { class: 'acc-sterkte-balk' }, h('span'));
    const tekst = h('span', { class: 'acc-sterkte-tekst' });
    const meter = h('div', { class: 'acc-sterkte', 'aria-live': 'polite' }, balk, tekst);
    v.insertBefore(meter, v.querySelector('.v2-veld-fout'));
    const bij = () => {
      const s = sterkte(v.invoer.value);
      meter.dataset.niveau = v.invoer.value ? s.niveau : 'leeg';
      tekst.textContent = v.invoer.value ? s.tekst : '';
    };
    v.invoer.addEventListener('input', bij);
    bij();
  }
  return v;
}

/**
 * Eerlijke sterkte: lengte telt het zwaarst; verschillende soorten tekens helpen een beetje; herhaling, oplopende reeksen
 * en bekende wachtwoorden maken hem zwak. Geen belofte van "onkraakbaar": alleen een aanwijzing.
 */
const BEKEND = /^(wachtwoord|password|welkom|welcome|qwerty|azerty|123456|abc123|iloveyou|letmein|admin|fiets|ikmaakjefiets)/i;
export function sterkte(w) {
  const n = w.length;
  if (n < 10) return { niveau: 0, tekst: t('ww_te_kort', { n: 10 - n }) };
  const soorten = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(w)).length;
  const uniek = new Set(w.toLowerCase()).size;
  let punten = n >= 16 ? 3 : n >= 13 ? 2 : 1;
  if (soorten >= 3) punten += 1;
  if (/\s/.test(w.trim()) && n >= 15) punten += 1; // een zin van losse woorden
  if (uniek <= 4 || BEKEND.test(w.replace(/[^a-z0-9]/gi, '')) || /(0123|1234|2345|3456|4567|5678|6789|abcd|qwer)/i.test(w)) punten = 0;
  if (punten <= 1) return { niveau: 1, tekst: t('ww_zwak') };
  if (punten === 2) return { niveau: 2, tekst: t('ww_redelijk') };
  return { niveau: 3, tekst: t('ww_sterk') };
}

/**
 * Verzenden zonder dubbel: de knop gaat uit en toont "Bezig…" tot het klaar is. werk() mag een fout gooien; die gaat
 * naar opFout (standaard een toast). Niets in het formulier gaat verloren.
 */
export async function verzend(knop, werk, { opFout = e => toast(e.message, { soort: 'fout' }) } = {}) {
  if (knop.disabled) return;
  const oud = [...knop.childNodes];
  knop.disabled = true;
  knop.setAttribute('aria-busy', 'true');
  knop.replaceChildren(t('bezig'));
  try { return await werk(); }
  catch (e) { opFout(e); }
  finally { knop.disabled = false; knop.removeAttribute('aria-busy'); if (knop.isConnected) knop.replaceChildren(...oud); }
}
export const geldigEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e).trim());
/** Een melding in een formulier (bij het formulier, met aria-live), voor wat niet bij één veld hoort. */
export function formMelding() {
  const el = h('p', { class: 'melding acc-formmelding verborgen', role: 'alert' });
  el.zet = (tekst, soort = 'fout') => { el.textContent = tekst || ''; el.className = `melding acc-formmelding ${soort}` + (tekst ? '' : ' verborgen'); };
  return el;
}

export { h, toast };
