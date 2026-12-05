// v2: de statuspagina zonder account (/status/<token>). Laat zien waar de aanvraag staat (statuslijn uit klantStatus),
// de fietsen met hun fase, de afspraak met de link om te plannen of te volgen, en wat de klant nu kan doen: de opmerking
// aanpassen, een foto nasturen, annuleren (zolang dat mag). Wie alleen de link heeft, ziet geen telefoon, straat of volledig
// e-mailadres (dat filtert de server al: src/routes/aanvraag.js, voorDeLink). Teksten: /aanvraag/teksten.js.
// Opmaak zoals het formulier (altijd donker): de bovenbalk en de titel, de werkbon met het aanvraagnummer en de stand
// als stempel (/aanvraag/werkbon.js), en het blad met de statuslijn en de kaarten.
import { api, h, merk, tokenUitPad, statuslijn, leeg, toast, bevestig, icoon, euro } from '/gedeeld.js';
import { teksten, beginTaal, bewaarTaal } from '/aanvraag/teksten.js';
import { bovenbalk, taalVeld, uploadKnop } from '/aanvraag/delen.js';
import { maakWerkbon } from '/aanvraag/werkbon.js';

const app = document.getElementById('app');
const token = tokenUitPad();
let taal = beginTaal();
let T = teksten(taal);
let huisstijl = null, a = null;

const datum = d => new Date(d).toLocaleString(taal === 'en' ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || (f.type ? T('types')[f.type] || f.type : T('fiets_n', '').trim());
const foutTekst = e => (e?.status === 429 ? T('te_veel') : e?.status ? e.message : T('fout_verbinding'));
const bijlageUrl = b => `/api/aanvraag/status/${token}/bijlage/${b.id}`;

function taalKnop() {
  return h('button', { type: 'button', class: 'mini aanv-taal', lang: T('taal_wissel_lang'), onclick: () => { taal = taal === 'en' ? 'nl' : 'en'; T = teksten(taal); bewaarTaal(taal); laad(); } }, T('taal_wissel'));
}
const bon = maakWerkbon();
/** De bovenbalk en de titel; `tekst` zijn de regels eronder. */
function kop(oogje, titel, nadruk, ...tekst) {
  return [bovenbalk({ huisstijl, rechts: [taalKnop()] }),
    h('section', { class: 'aanv-kop', 'aria-labelledby': 'aanv-titel' }, h('div', { class: 'aanv-kop-tekst' }, oogje ? h('p', { class: 'aanv-stap' }, oogje) : null,
      h('h1', { id: 'aanv-titel', class: 'aanv-h1', tabindex: '-1' }, titel, ' ', h('em', {}, nadruk)), ...tekst))];
}
/** De werkbon van deze aanvraag: nummer, service, afspraak, fietsen, vaste kosten, en de stand als stempel. */
function werkbon() {
  const st = a.klant_status;
  const eind = ['afgewezen', 'geannuleerd'].includes(st?.code);
  bon.zet({ titel: T('bon_titel'), nummer: a.nummer,
    rijen: [
      { sleutel: 'service', icoon: a.soort === 'werkplaats' ? 'werkplaats' : a.soort === 'ophalen_brengen' ? 'bus' : 'locatie', label: T('bon_service'), waarde: T(`soort_${a.soort}`), sub: a.fast_lane ? 'Fast Lane' : null },
      st?.afspraak ? { sleutel: 'afspraak', icoon: 'agenda', label: T('bon_afspraak'), waarde: st.afspraak.datum_tekst, sub: st.afspraak.van ? `${st.afspraak.van} – ${st.afspraak.tot}` : null } : null,
      ...a.fietsen.map((f, i) => ({ sleutel: `fiets-${f.id}`, icoon: 'fiets', label: a.fietsen.length > 1 ? T('fiets_n', i + 1) : T('bon_fiets'),
        waarde: [f.type ? T('types')[f.type] || f.type : '', [f.merk, f.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || fietsNaam(f) }))],
    prijs: a.prijsindicatie_cent ? { regels: [], totaal: { tekst: T('prijs_totaal'), bedrag: euro(a.prijsindicatie_cent) } } : null,
    stempel: st?.tekst ? { tekst: st.tekst, soort: eind ? 'eind' : 'echt' } : null });
  return h('aside', { class: 'aanv-bon-vak' }, bon.el);
}

async function laad({ stil = false } = {}) {
  if (!stil && !a) app.replaceChildren(...kop(null, T('st_kop'), T('st_nadruk')), h('div', { class: 'aanv-blad' }, h('p', { class: 'zacht', role: 'status' }, T('laden'))));
  try {
    a = await api(`/aanvraag/status/${token}?taal=${taal}`);
  } catch (e) {
    document.title = `${T('st_onbekend_kop')} · IkMaakJeFiets`;
    document.documentElement.lang = taal;
    const melding = e.status === 404
      ? leeg({ icoon: 'info', titel: T('st_onbekend_kop'), tekst: T('st_onbekend_tekst'), knop: h('a', { class: 'knop primair', href: '/' }, T('st_nieuw')) })
      : leeg({ icoon: 'info', titel: T('fout_kop'), tekst: foutTekst(e), knop: h('button', { type: 'button', class: 'primair', onclick: () => laad() }, T('st_ververs')) });
    app.dataset.stap = 'melding';
    app.replaceChildren(...kop(null, T('st_kop'), T('st_nadruk')), h('div', { class: 'aanv-blad' }, melding));
    return;
  }
  teken();
}

function teken() {
  document.documentElement.lang = taal;
  document.title = `${T('st_oog', a.nummer)} · IkMaakJeFiets`;
  app.dataset.stap = 'status';
  app.replaceChildren(
    ...kop(T('st_oog', a.nummer), T('st_kop'), T('st_nadruk'), h('p', { class: 'aanv-intro' }, a.voornaam ? T('st_hallo', a.voornaam) : T('st_soort')[a.soort])),
    werkbon(),
    h('div', { class: 'aanv-blad' }, ...[
      h('div', { 'aria-live': 'polite' }, statuslijn(a.klant_status)),
      a.reden ? h('div', { class: 'melding let-op' }, T('st_reden', a.reden)) : null,
      afspraak(), fietsen(), doen(), geschiedenis(), contact()].filter(Boolean)));
}

function afspraak() {
  const w = a.afspraak;
  if (!w || (!w.plan_url && !w.volg_url)) return null;
  const st = a.klant_status;
  return h('section', { class: 'kaart aanv-st-afspraak' }, h('h2', {}, T('st_afspraak')),
    st?.afspraak ? h('p', { class: 'aanv-st-datum' }, icoon('agenda'), h('span', {}, h('strong', {}, st.afspraak.datum_tekst), st.afspraak.van ? ` · ${st.afspraak.van} – ${st.afspraak.tot}` : '')) : null, // één span: in de flexrij werd de tijd anders een eigen kolom
    w.status === 'planbaar' ? h('p', { class: 'zacht' }, T('st_plan_tekst')) : null,
    h('div', { class: 'aanv-st-knoppen' },
      w.status === 'planbaar' && w.plan_url ? h('a', { class: 'knop primair groot', href: w.plan_url }, T('st_plan'), h('span', { 'aria-hidden': 'true' }, '→')) : null,
      w.volg_url ? h('a', { class: 'knop primair groot', href: w.volg_url }, T('st_volg'), h('span', { 'aria-hidden': 'true' }, '→')) : null,
      w.status !== 'planbaar' && w.plan_url ? h('a', { class: 'knop groot', href: w.plan_url }, T('st_verzet')) : null));
}

function fietsen() {
  const losse = a.bijlagen.filter(b => !b.aanvraag_fiets_id || !a.fietsen.some(f => f.id === b.aanvraag_fiets_id));
  return h('section', { class: 'kaart aanv-st-fietsen' }, h('h2', {}, T('st_fietsen')),
    h('ul', { class: 'aanv-st-fietslijst' }, a.fietsen.map(f => h('li', {},
      h('div', { class: 'aanv-st-fiets-kop' }, icoon('fiets'), h('strong', {}, fietsNaam(f)),
        f.fase_tekst && a.soort !== 'op_locatie' ? h('span', { class: `label ${f.fase === 'klaar' || f.fase === 'opgehaald' ? 'goed' : ''}` }, T('st_fase', f.fase_tekst)) : null),
      f.klacht ? h('p', { class: 'zacht aanv-st-klacht' }, f.klacht) : null,
      duimpjes(a.bijlagen.filter(b => b.aanvraag_fiets_id === f.id))))),
    losse.length ? [h('h3', {}, T('st_bestanden')), duimpjes(losse)] : null);
}
function duimpjes(lijst) {
  if (!lijst.length) return null;
  return h('ul', { class: 'aanv-duimpjes' }, lijst.map(b => h('li', {}, h('a', { href: bijlageUrl(b), target: '_blank', rel: 'noopener', 'aria-label': b.naam || b.soort },
    b.soort === 'foto' && b.mime !== 'image/heic' ? h('img', { src: bijlageUrl(b), alt: '', loading: 'lazy' }) : icoon(b.soort === 'video' ? 'video' : b.soort === 'foto' ? 'foto' : 'document')))));
}

function doen() {
  const delen = [];
  if (a.mag.opmerking) {
    const v = taalVeld(T, { label: T('st_opmerking'), naam: 'opmerking', type: 'textarea', waarde: a.klant_opmerking || '', hulp: T('st_opmerking_hulp'), maxlength: 2000, rows: 3, verplicht: false });
    let bezig = false;
    const knop = h('button', { type: 'button', onclick: async () => {
      if (bezig) return;
      bezig = true; knop.disabled = true;
      try { a = await api(`/aanvraag/status/${token}/opmerking?taal=${taal}`, { body: { opmerking: v.invoer.value } }); toast(T('st_opgeslagen')); v.zetFout(null); }
      catch (e) { v.zetFout(foutTekst(e)); }
      bezig = false; knop.disabled = false;
    } }, T('st_opslaan'));
    delen.push(h('div', { class: 'aanv-st-blok' }, v, knop));
  }
  if (a.mag.upload) {
    delen.push(h('div', { class: 'aanv-st-blok' }, h('p', { class: 'aanv-label' }, T('st_foto')), h('p', { class: 'v2-veld-hulp' }, T('st_foto_hulp')),
      uploadKnop({ T, uploadUrl: `/api/aanvraag/status/${token}/upload`, tekst: T('fotos_knop'), max: Math.max(0, 12 - a.bijlagen.length),
        opGeupload: () => { toast(T('st_foto_klaar')); laad({ stil: true }); } })));
  }
  if (a.mag.annuleren) {
    delen.push(h('div', { class: 'aanv-st-blok aanv-st-annuleer' }, h('button', { type: 'button', class: 'gevaar', onclick: annuleer }, T('st_annuleer'))));
  }
  return h('section', { class: 'kaart aanv-st-doen' }, h('h2', {}, T('st_doen')),
    delen.length ? delen : h('p', { class: 'zacht' }, T('st_geen_actie')));
}

async function annuleer(e) {
  const knop = e.currentTarget;
  if (!(await bevestig({ titel: T('st_annuleer_vraag'), tekst: T('st_annuleer_tekst'), ja: T('st_annuleer_ja'), nee: T('st_annuleer_nee'), gevaarlijk: true }))) return;
  knop.disabled = true;
  try {
    a = await api(`/aanvraag/status/${token}/annuleren?taal=${taal}`, { body: {} });
    teken(); toast(T('st_geannuleerd'));
    app.querySelector('h1')?.focus();
  } catch (fout) { knop.disabled = false; toast(foutTekst(fout), { soort: 'fout' }); }
}

function geschiedenis() {
  if (!a.logboek.length) return null;
  return h('section', { class: 'kaart aanv-st-geschiedenis' }, h('h2', {}, T('st_geschiedenis')),
    h('ol', { class: 'aanv-tijdlijn' }, [...a.logboek].reverse().map(r => h('li', {}, h('time', { datetime: r.op }, datum(r.op)), h('span', {}, r.tekst)))));
}

function contact() {
  return huisstijl?.whatsapp ? h('p', { class: 'aanv-st-contact' }, h('a', { class: 'knop', href: huisstijl.whatsapp, target: '_blank', rel: 'noopener' }, T('st_contact'))) : null;
}

huisstijl = await merk();
laad();
// Verversen als de klant terugkomt op het tabblad (bv. na het kiezen van een dag), niet terwijl hij typt.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && a && document.activeElement?.tagName !== 'TEXTAREA') laad({ stil: true }); });
