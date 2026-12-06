// Partnerportaal: kleine hulpmiddelen die de schermen van /partner delen (navigatie, aanroepen, datums, statuslabels).
import { h } from '/gedeeld.js';

/**
 * Een aanroep naar /api/partner. Anders dan api() uit gedeeld.js houdt deze bij een fout ook `velden` vast
 * (de server stuurt bij een formulier { fout, velden: { naam: 'tekst' } }), zodat de fout bij het juiste veld komt.
 */
export async function vraag(pad, { method, body } = {}) {
  let res;
  try {
    res = await fetch('/api/partner' + pad, {
      method: method || (body ? 'POST' : 'GET'), credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const f = new Error('Geen verbinding met de server. Controleer je internet en probeer het opnieuw.'); f.status = 0; throw f;
  }
  let data = null;
  try { data = await res.json(); } catch { /* geen inhoud */ }
  if (!res.ok) {
    const f = new Error(data?.fout || `Fout ${res.status}`);
    f.status = res.status; f.velden = data?.velden || null;
    throw f;
  }
  return data;
}

// ---- Navigatie: elk scherm heeft een eigen adres onder /partner (deelbaar, de terugknop werkt) ----
let opNavigeer = null;
export const zetNavigatie = fn => { opNavigeer = fn; };
/** Naar een ander scherm binnen het portaal, zonder de pagina te herladen. */
export function ga(pad, { vervang = false } = {}) {
  if (pad === location.pathname + location.search) return opNavigeer?.();
  history[vervang ? 'replaceState' : 'pushState']({}, '', pad);
  opNavigeer?.();
}
/** Een link binnen het portaal: werkt als gewone link (nieuw tabblad, kopiëren), maar laadt de pagina niet opnieuw. */
export const link = (pad, attrs, ...kinderen) => h('a', { ...attrs, href: pad, 'data-intern': '' }, ...kinderen);

// ---- Datums en tijden (Europe/Amsterdam) ----
const tz = { timeZone: 'Europe/Amsterdam' };
export const datum = m => (m ? new Intl.DateTimeFormat('nl-NL', { ...tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(m)) : '');
export const datumTijd = m => (m ? new Intl.DateTimeFormat('nl-NL', { ...tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(m)).replace(',', '') : '');
export const kortMoment = m => (m ? new Intl.DateTimeFormat('nl-NL', { ...tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(m)) : '');
/** Vandaag als JJJJ-MM-DD in Amsterdam. */
export const vandaag = () => new Intl.DateTimeFormat('en-CA', { ...tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const SOORTEN = {
  op_locatie: { tekst: 'Op locatie', uitleg: 'De monteur komt naar de klant', icoon: 'locatie' },
  ophalen_brengen: { tekst: 'Ophalen en brengen', uitleg: 'Wij halen de fiets op en brengen hem terug', icoon: 'bus' },
  werkplaats: { tekst: 'Naar de werkplaats', uitleg: 'Jullie brengen de fietsen naar onze werkplaats', icoon: 'werkplaats' },
};

/** Het statuslabel zoals de server het voor de partner bepaalt ({ tekst, soort }). */
export function statusLabel(s) {
  const klasse = { goed: 'goed', 'let-op': 'let-op', fout: 'fout', live: 'live', nieuw: 'prt-nieuw', bezig: 'prt-bezig', uit: '' }[s?.soort] ?? '';
  return h('span', { class: `label ${klasse}` }, s?.tekst || '');
}

/** Korte omschrijving van de fietsen: 'Gazelle Orange' of 'Gazelle Orange + 2'. */
export function fietsKort(fietsen = []) {
  if (!fietsen.length) return '';
  const f = fietsen[0];
  const naam = [f.merk, f.model].filter(Boolean).join(' ') || f.type || 'Fiets';
  return fietsen.length > 1 ? `${naam} + ${fietsen.length - 1}` : naam;
}
export const adresRegel = a => [[a.straat, a.huisnummer].filter(Boolean).join(' '), [a.postcode?.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2'), a.plaats].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** Zet de foutmeldingen uit de server bij de velden ({ naam: veld() }); geeft true als er een veld bij hoorde. */
export function zetVeldfouten(velden, fouten) {
  let eerste = null;
  for (const [k, v] of Object.entries(velden)) { const f = fouten?.[k] || null; v.zetFout(f); if (f && !eerste) eerste = v; }
  eerste?.invoer?.focus();
  return !!eerste;
}

/** Een knop die tijdens het werk uit staat en "Bezig..." toont: dubbel versturen kan niet. */
export async function metKnop(knop, werk, bezigTekst = 'Bezig...') {
  if (knop.disabled) return;
  const oud = [...knop.childNodes];
  knop.disabled = true; knop.setAttribute('aria-busy', 'true'); knop.replaceChildren(bezigTekst);
  try { return await werk(); } finally { knop.disabled = false; knop.removeAttribute('aria-busy'); knop.replaceChildren(...oud); }
}

/** Een titel voor het tabblad. */
export const titel = t => { document.title = `${t} · Partnerportaal · IkMaakJeFiets`; };
