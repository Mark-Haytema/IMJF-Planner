// v2: de statuspagina zonder account (/status/<token>). Laat zien waar de aanvraag staat (statuslijn uit klantStatus),
// de fietsen met hun fase, de afspraak met de link om te plannen of te volgen, en wat de klant nu kan doen: de opmerking
// aanpassen, een foto nasturen, annuleren (zolang dat mag). Wie alleen de link heeft, ziet geen telefoon, straat of volledig
// e-mailadres (dat filtert de server al: src/routes/aanvraag.js, voorDeLink). Teksten: /aanvraag/teksten.js.
import { api, h, merk, paginaKop, tokenUitPad, statuslijn, leeg, toast, bevestig, bestandskiezer, icoon, euro, veld } from '/gedeeld.js';
import { teksten, beginTaal, bewaarTaal } from '/aanvraag/teksten.js';

const app = document.getElementById('app');
const token = tokenUitPad();
let taal = beginTaal();
let T = teksten(taal);
let huisstijl = null, a = null;

const datum = d => new Date(d).toLocaleString(taal === 'en' ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || (f.type ? T('types')[f.type] || f.type : T('fiets_n', ''));
const foutTekst = e => (e?.status === 429 ? T('te_veel') : e?.status ? e.message : T('fout_verbinding'));
const bijlageUrl = b => `/api/aanvraag/status/${token}/bijlage/${b.id}`;

function taalKnop() {
  return h('button', { type: 'button', class: 'mini aanv-taal', lang: T('taal_wissel_lang'), onclick: () => { taal = taal === 'en' ? 'nl' : 'en'; T = teksten(taal); bewaarTaal(taal); laad(); } }, T('taal_wissel'));
}
const kop = () => paginaKop({ merk: huisstijl, extra: taalKnop() });

async function laad({ stil = false } = {}) {
  if (!stil && !a) app.replaceChildren(kop(), h('p', { class: 'zacht', role: 'status' }, T('laden')));
  try {
    a = await api(`/aanvraag/status/${token}?taal=${taal}`);
  } catch (e) {
    document.title = `${T('st_onbekend_kop')} · IkMaakJeFiets`;
    if (e.status === 404) {
      app.replaceChildren(kop(), leeg({ icoon: 'info', titel: T('st_onbekend_kop'), tekst: T('st_onbekend_tekst'), knop: h('a', { class: 'knop primair', href: '/' }, T('st_nieuw')) }));
    } else {
      app.replaceChildren(kop(), leeg({ icoon: 'info', titel: T('fout_kop'), tekst: foutTekst(e), knop: h('button', { type: 'button', class: 'primair', onclick: () => laad() }, T('st_ververs')) }));
    }
    return;
  }
  teken();
}

function teken() {
  document.documentElement.lang = taal;
  document.title = `${T('st_oog', a.nummer)} · IkMaakJeFiets`;
  app.replaceChildren(...[kop(),
    h('section', { class: 'held aanv-held aanv-st-held' },
      h('p', { class: 'oogje' }, T('st_oog', a.nummer)),
      h('h1', { tabindex: '-1' }, T('st_kop'), ' ', h('em', {}, T('st_nadruk'))),
      h('p', {}, a.voornaam ? T('st_hallo', a.voornaam) : T('st_soort')[a.soort]),
      h('p', { class: 'aanv-st-soort' }, icoon(a.soort === 'werkplaats' ? 'werkplaats' : a.soort === 'ophalen_brengen' ? 'bus' : 'locatie'), T('st_soort')[a.soort],
        a.fast_lane ? h('span', { class: 'aanv-st-fl' }, icoon('bliksem'), 'Fast Lane') : null)),
    h('div', { 'aria-live': 'polite' }, statuslijn(a.klant_status)),
    a.reden ? h('div', { class: 'melding let-op' }, T('st_reden', a.reden)) : null,
    afspraak(), fietsen(), doen(), geschiedenis(), contact()].filter(Boolean));
}

function afspraak() {
  const w = a.afspraak;
  if (!w || (!w.plan_url && !w.volg_url)) return null;
  const st = a.klant_status;
  return h('section', { class: 'kaart aanv-st-afspraak' }, h('h2', {}, T('st_afspraak')),
    st?.afspraak ? h('p', { class: 'aanv-st-datum' }, icoon('locatie'), h('span', {}, h('strong', {}, st.afspraak.datum_tekst), st.afspraak.van ? ` · ${st.afspraak.van} – ${st.afspraak.tot}` : '')) : null, // één span: in de flexrij werd de tijd anders een eigen kolom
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
    const v = veld({ label: T('st_opmerking'), naam: 'opmerking', type: 'textarea', waarde: a.klant_opmerking || '', hulp: T('st_opmerking_hulp'), maxlength: 2000, rows: 3, verplicht: false });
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
      bestandskiezer({ uploadUrl: `/api/aanvraag/status/${token}/upload`, tekst: T('fotos_knop'), max: Math.max(0, 12 - a.bijlagen.length),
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
    h('ol', { class: 'aanv-tijdlijn' }, [...a.logboek].reverse().map(r => h('li', {}, h('time', { datetime: r.op }, datum(r.op)), h('span', {}, r.tekst)))),
    a.prijsindicatie_cent ? h('p', { class: 'zacht klein' }, T('st_prijs', euro(a.prijsindicatie_cent))) : null);
}

function contact() {
  return huisstijl?.whatsapp ? h('p', { class: 'aanv-st-contact' }, h('a', { class: 'knop', href: huisstijl.whatsapp, target: '_blank', rel: 'noopener' }, T('st_contact'))) : null;
}

huisstijl = await merk();
laad();
// Verversen als de klant terugkomt op het tabblad (bv. na het kiezen van een dag), niet terwijl hij typt.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && a && document.activeElement?.tagName !== 'TEXTAREA') laad({ stil: true }); });
