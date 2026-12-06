// v2: één aanvraag voor kantoor (#aanvraag/A-10012). Alles op één plek: klant en contact, adres, fietsen met klacht en
// fase, foto's en video's, prijsindicatie, wat de klant ziet, de werkorders in de planner, het logboek en de interne memo's.
// Besluiten lopen via dezelfde kernfuncties als Nieuw binnen (src/aanvragen.js, via src/routes/kantoor-aanvragen.js);
// welke knoppen er staan volgt uit de overgangen die de kern toestaat (mag_naar). Een nieuwe aanvraag beoordeel en plan
// je in Nieuw binnen (op Vandaag): de knop "Beoordelen en inplannen" brengt je daar met deze aanvraag gekozen.
import { h, euro, toast, bevestig, statusLabel as woStatus } from '/gedeeld.js';
import { STATUS, SOORT, statusLabel, duur } from '/beheer/aanvragen.js';

const moment = t => new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const kortMoment = t => new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || f.type || 'Fiets';
const adresRegels = a => [[a.straat, a.huisnummer].filter(Boolean).join(' '), [a.postcode?.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2'), a.plaats].filter(Boolean).join(' ')].filter(Boolean);
const initialen = naam => String(naam || '?').split(/\s+/).filter(w => w && /^[A-Za-zÀ-ÿ]/.test(w)).map(w => w[0].toUpperCase()).filter((_, i, l) => i === 0 || i === l.length - 1).join('') || '?';
const WO_SOORT = { stop: 'Op locatie', ophalen: 'Ophalen', afleveren: 'Terugbrengen' };
const ROL = { klant: 'klant', partner: 'partner', kantoor: 'kantoor', werkplaats: 'werkplaats', monteur: 'monteur', systeem: 'systeem' };
/** Een Nederlands mobiel nummer als internationaal nummer voor WhatsApp (alleen cijfers), of null. */
const waNummer = tel => { const c = String(tel || '').replace(/[^\d+]/g, ''); const n = c.startsWith('+') ? c.slice(1) : c.startsWith('00') ? c.slice(2) : c.startsWith('0') ? `31${c.slice(1)}` : c; return /^\d{10,15}$/.test(n) ? n : null; };
/** Terug naar de lijst zoals je hem achterliet (met filters), als dat bekend is. */
const BERICHT_SOORT = { aanvraag_ingediend: 'Bevestiging van de aanvraag', aanvraag_afwachting: 'In afwachting', aanvraag_afgewezen: 'Afgewezen', aanvraag_goedgekeurd: 'Goedgekeurd', aanvraag_klaar: 'Fiets is klaar', aanvraag_geannuleerd: 'Geannuleerd' };
/** De melding na een besluit of na aanmaken: wat er met het bericht aan de klant is gebeurd, zonder iets mooier te maken. */
export function berichtMelding(tekst, status) {
  if (status == null) return tekst;
  if (status === 'verzonden') return `${tekst} De klant heeft een e-mail gekregen.`;
  const waarom = String(status).replace(/^niet verzonden\s*/i, '').replace(/^\((.*)\)$/, '$1').replace(/^mislukt:\s*/i, 'versturen mislukt: ');
  return { tekst: `${tekst} Er is geen e-mail verstuurd${waarom ? ` (${waarom})` : ''}.`, soort: 'let-op', ms: 9000 };
}
const lijstAdres = () => { try { const l = sessionStorage.getItem('kant-lijst'); return /^#aanvragen(\?[\w=&%.+-]*)?$/.test(l || '') ? l : '#aanvragen'; } catch { return '#aanvragen'; } };
const bijlageUrl = (a, b) => `/api/beheer/aanvragen/${a.id}/bijlagen/${b.id}`;

let nr = 0;
function veldje(label, el, hulp) {
  const id = el.id || (el.id = `kant-v-${++nr}`);
  const fout = h('p', { class: 'kant-veld-fout', id: `${id}-fout`, role: 'alert' });
  el.setAttribute('aria-describedby', [hulp ? `${id}-hulp` : null, `${id}-fout`].filter(Boolean).join(' '));
  const wrap = h('div', { class: 'kant-veld' }, h('label', { for: id }, label), hulp ? h('p', { class: 'kant-veld-hulp', id: `${id}-hulp` }, hulp) : null, el, fout);
  wrap.zetFout = t => { fout.textContent = t || ''; el.setAttribute('aria-invalid', t ? 'true' : 'false'); wrap.classList.toggle('met-fout', !!t); };
  return wrap;
}
/** Een venster met een formulier; `bij(form)` levert de velden, `doe()` voert uit (gooit bij een fout). */
function venster({ titel, uitleg = null, inhoud, ja, gevaarlijk = false, doe, breed = false }) {
  const fout = h('div', { 'aria-live': 'polite' });
  const knop = h('button', { type: 'submit', class: gevaarlijk ? 'primair gevaar-vol' : 'primair' }, ja);
  const dlg = h('dialog', { class: 'v2-venster kant-venster' + (breed ? ' breed' : ''), 'aria-labelledby': 'kant-venster-titel' });
  const form = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault();
    if (knop.disabled) return;
    fout.replaceChildren(); knop.disabled = true;
    try { if ((await doe()) !== false) dlg.close(); }
    catch (err) { fout.replaceChildren(h('div', { class: 'melding fout' }, err.message)); }
    finally { knop.disabled = false; }
  } }, h('h2', { id: 'kant-venster-titel' }, titel), uitleg ? h('p', { class: 'zacht' }, uitleg) : null, fout, inhoud,
    h('div', { class: 'v2-venster-knoppen' }, h('button', { type: 'button', onclick: () => dlg.close() }, 'Terug'), knop));
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('input:not([type=hidden]), select, textarea')?.focus();
  return dlg;
}

/** Het scherm. ctx: zie beheer.js (schermCtx), met aanvraagId = id of nummer. */
export async function scherm(ctx) {
  const wortel = h('div', { class: 'kant-aanvraag' });
  let a, keuzes = null, alleLog = false;

  async function haal() {
    try { a = await ctx.api(`/beheer/aanvragen/${encodeURIComponent(ctx.aanvraagId)}`); return true; }
    catch (e) {
      if (e.status === 401) { ctx.uitgelogd(); return false; }
      wortel.replaceChildren(kruimel(ctx.aanvraagId), h('section', { class: 'kaart' }, h('h1', {}, e.status === 404 ? 'Aanvraag niet gevonden' : 'Dat lukte niet'),
        h('p', {}, e.status === 404 ? `Er is geen aanvraag ${ctx.aanvraagId}. Misschien is het nummer verkeerd overgenomen.` : e.message),
        h('a', { class: 'knop', href: '#aanvragen' }, 'Naar alle aanvragen')));
      return false;
    }
  }
  /** Opnieuw ophalen en tekenen; de focus blijft op de knop met dezelfde sleutel (data-fk) als die er nog is. */
  async function herlaad() {
    const fk = wortel.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    if (!(await haal())) return;
    teken();
    if (fk) wortel.querySelector(`[data-fk="${fk}"]:not(:disabled)`)?.focus({ preventScroll: true });
  }
  /** Voert een handeling uit met een melding; bij een fout de melding van de server. */
  async function doe(fn, klaar) {
    try {
      const uit = await fn();
      const m = typeof klaar === 'function' ? klaar(uit) : klaar;
      if (m) typeof m === 'string' ? toast(m) : toast(m.tekst, { soort: m.soort, ms: m.ms });
      await herlaad(); return uit;
    }
    catch (e) { if (e.status === 401) return ctx.uitgelogd(); toast(e.message, { soort: 'fout', ms: 7000 }); if (e.status === 409) await herlaad(); throw e; }
  }
  const stil = p => p.catch(() => {});
  /** Melding na een besluit, met eerlijk wat er met het bericht aan de klant is gebeurd (klant_bericht van de kern). */
  const metBericht = tekst => uit => berichtMelding(tekst, uit?.klant_bericht);

  const kruimel = nummer => h('nav', { class: 'kant-kruimel', 'aria-label': 'Kruimelpad' },
    h('a', { href: lijstAdres() }, 'Aanvragen'),
    h('span', { 'aria-hidden': 'true' }, '›'), h('span', { 'aria-current': 'page' }, nummer));

  // ---- Besluiten ----------------------------------------------------------------------------------
  const zet = (status, body = {}) => ctx.api(`/beheer/aanvragen/${a.id}/status`, { body: { status, ...body } });
  function inAfwachting() {
    const reden = h('select', { required: true }, h('option', { value: '' }, 'Kies een reden'), keuzes.afwachting_redenen.map(r => h('option', { value: r.code }, r.tekst)));
    const toel = h('textarea', { rows: 3, maxlength: 1000, placeholder: 'Bijvoorbeeld: remschijf besteld, komt donderdag binnen' });
    const vR = veldje('Reden', reden), vT = veldje('Toelichting', toel, 'Bij "Anders" verplicht. Let op: de klant krijgt de reden én deze toelichting in de e-mail.');
    venster({ titel: 'In afwachting zetten', uitleg: `${a.nummer} van ${a.naam}. Er wordt niets ingepland; de klant ziet "In behandeling".`, inhoud: [vR, vT], ja: 'In afwachting zetten',
      doe: async () => {
        vR.zetFout(null); vT.zetFout(null);
        if (!reden.value) { vR.zetFout('Kies een reden.'); reden.focus(); return false; }
        if (reden.value === 'anders' && !toel.value.trim()) { vT.zetFout('Geef bij "Anders" een toelichting.'); toel.focus(); return false; }
        await doe(() => zet('afwachting', { afwachting_reden: reden.value, reden: toel.value }), metBericht('In afwachting gezet.'));
      } });
  }
  function afwijzen() {
    const toel = h('textarea', { rows: 4, maxlength: 1000, required: true, placeholder: 'Bijvoorbeeld: buiten ons werkgebied, of een dubbele aanvraag' });
    const v = veldje('Reden', toel, 'De klant ziet deze reden op de statuspagina.');
    venster({ titel: 'Aanvraag afwijzen', uitleg: `${a.nummer} van ${a.naam}. Dit is definitief: een afgewezen aanvraag kan niet worden heropend.`, inhoud: [v], ja: 'Afwijzen', gevaarlijk: true,
      doe: async () => { v.zetFout(null); if (!toel.value.trim()) { v.zetFout('Geef een reden voor het afwijzen.'); toel.focus(); return false; } await doe(() => zet('afgewezen', { reden: toel.value }), metBericht('Aanvraag afgewezen.')); } });
  }
  function annuleren() {
    const lopend = a.werkorders.filter(w => ['adres_onbekend', 'planbaar', 'dag_gekozen', 'ingepland'].includes(w.status));
    const toel = h('textarea', { rows: 3, maxlength: 1000, placeholder: 'Bijvoorbeeld: klant belde af' });
    venster({ titel: 'Aanvraag annuleren', uitleg: `${a.nummer} van ${a.naam}.${lopend.length ? ` ${lopend.length === 1 ? 'De werkorder' : `De ${lopend.length} werkorders`} in de planner ${lopend.length === 1 ? 'gaat' : 'gaan'} mee uit de planning.` : ''} Dit is definitief.`,
      inhoud: [veldje('Toelichting (intern)', toel)], ja: 'Annuleren', gevaarlijk: true,
      doe: () => doe(() => zet('geannuleerd', { reden: toel.value || undefined }), metBericht('Aanvraag geannuleerd.')) });
  }
  async function goedkeuren() {
    const werkplaats = a.soort === 'werkplaats';
    if (!(await bevestig({ titel: 'Aanvraag goedkeuren?', tekst: werkplaats ? 'De klant kan de fiets daarna naar de werkplaats brengen.' : 'Er wordt nog niets ingepland. Daarna maak je hier de werkorder voor de planner (de klant kiest dan zelf een moment), of je plant hem in via Planning.', ja: 'Goedkeuren' }))) return;
    await stil(doe(() => zet('goedgekeurd'), metBericht('Goedgekeurd.')));
  }
  async function afronden() {
    if (!(await bevestig({ titel: 'Aanvraag afronden?', tekst: 'Gewoonlijk gaat dit vanzelf (de monteur meldt klaar, of de fiets is opgehaald). Rond alleen met de hand af als het werk echt klaar is.', ja: 'Afronden' }))) return;
    await stil(doe(() => zet('afgerond'), 'Aanvraag afgerond.'));
  }

  // ---- Gegevens wijzigen --------------------------------------------------------------------------
  function wijzigen() {
    const inv = (naam, attrs = {}) => h('input', { name: naam, value: a[naam] ?? '', ...attrs });
    const vink = (naam, tekst) => h('label', { class: 'kant-vink' }, h('input', { type: 'checkbox', name: naam, checked: !!a[naam] }), tekst);
    const velden = {
      naam: veldje('Naam', inv('naam', { autocomplete: 'off', maxlength: 200, required: true })),
      email: veldje('E-mailadres', inv('email', { type: 'email', inputmode: 'email', autocomplete: 'off', maxlength: 200 })),
      telefoon: veldje('Telefoon', inv('telefoon', { type: 'tel', inputmode: 'tel', autocomplete: 'off', maxlength: 40 })),
      bedrijfsnaam: veldje('Bedrijfsnaam', inv('bedrijfsnaam', { maxlength: 200 })),
      straat: veldje('Straat', inv('straat', { maxlength: 200 })),
      huisnummer: veldje('Huisnummer', inv('huisnummer', { maxlength: 20, inputmode: 'text' })),
      postcode: veldje('Postcode', inv('postcode', { maxlength: 7, autocapitalize: 'characters', value: a.postcode?.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2') || '' })),
      plaats: veldje('Plaats', inv('plaats', { maxlength: 120 })),
      klant_opmerking: veldje('Opmerking van de klant', h('textarea', { name: 'klant_opmerking', rows: 2, maxlength: 2000 }, a.klant_opmerking || '')),
      instructies: veldje('Instructies (intern, voor de monteur)', h('textarea', { name: 'instructies', rows: 2, maxlength: 2000 }, a.instructies || '')),
      duur_min: veldje('Duur in minuten', inv('duur_min', { type: 'number', min: 5, max: 600, step: 5, inputmode: 'numeric' }), 'Leeg: de duur van de werksoort.'),
      taal: veldje('Taal van de klant', h('select', { name: 'taal' }, h('option', { value: 'nl', selected: a.taal !== 'en' }, 'Nederlands'), h('option', { value: 'en', selected: a.taal === 'en' }, 'Engels'))),
    };
    const vinkjes = h('div', { class: 'kant-vinkjes' }, vink('zakelijk', 'Zakelijk'), vink('fast_lane', 'Fast Lane'), vink('garantie', 'Garantie'), vink('whatsapp_toestemming', 'WhatsApp mag'));
    const groep = (kop, ...k) => h('fieldset', { class: 'kant-groep-velden' }, h('legend', {}, kop), ...k);
    venster({ titel: `${a.nummer} wijzigen`, breed: true, ja: 'Opslaan',
      inhoud: [groep('Klant', velden.naam, velden.email, velden.telefoon, velden.bedrijfsnaam),
        a.soort !== 'werkplaats' ? groep('Adres', velden.straat, velden.huisnummer, velden.postcode, velden.plaats) : null,
        groep('Werk', velden.klant_opmerking, velden.instructies, velden.duur_min, velden.taal), vinkjes],
      doe: async () => {
        Object.values(velden).forEach(v => v.zetFout(null));
        const f = name => wortelDlg().querySelector(`[name="${name}"]`);
        const body = {};
        for (const k of Object.keys(velden)) body[k] = f(k).value.trim();
        for (const k of ['zakelijk', 'fast_lane', 'garantie', 'whatsapp_toestemming']) body[k] = f(k).checked;
        if (!body.naam) { velden.naam.zetFout('Vul een naam in.'); f('naam').focus(); return false; }
        if (body.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) { velden.email.zetFout('Vul een geldig e-mailadres in.'); f('email').focus(); return false; }
        if (body.postcode && !/^\d{4}\s?[A-Za-z]{2}$/.test(body.postcode)) { velden.postcode.zetFout('Bijvoorbeeld 1012 AB.'); f('postcode').focus(); return false; }
        if (body.duur_min && !(Number(body.duur_min) >= 5 && Number(body.duur_min) <= 600)) { velden.duur_min.zetFout('Tussen 5 en 600 minuten.'); f('duur_min').focus(); return false; }
        if (a.soort === 'werkplaats') for (const k of ['straat', 'huisnummer', 'postcode', 'plaats']) delete body[k];
        await doe(() => ctx.api(`/beheer/aanvragen/${a.id}`, { method: 'PUT', body }), 'Opgeslagen.');
      } });
  }
  const wortelDlg = () => document.querySelector('dialog.kant-venster[open]');

  // ---- Werkorders ---------------------------------------------------------------------------------
  function werkorderMaken() {
    const soort = a.soort === 'ophalen_brengen' ? (a.werkorders.some(w => w.soort === 'ophalen' && w.status !== 'geannuleerd') ? 'afleveren' : 'ophalen') : 'stop';
    const passend = keuzes.werksoorten.filter(w => w.soort === soort);
    const ws = h('select', { name: 'werksoort' }, passend.length ? passend.map(w => h('option', { value: w.code }, `${w.naam} (${w.duur_min} min)`)) : h('option', { value: '' }, 'Standaard'));
    const duurIn = h('input', { type: 'number', min: 5, max: 600, step: 5, inputmode: 'numeric', value: a.duur_min ?? '', placeholder: 'van de werksoort' });
    const link = h('input', { type: 'checkbox', checked: !!(a.email || a.telefoon) });
    const vD = veldje('Duur in minuten', duurIn, 'Leeg: de duur van de werksoort.');
    venster({ titel: `Werkorder maken: ${WO_SOORT[soort].toLowerCase()}`, uitleg: 'De werkorder komt in de planner bij "Nog in te plannen", met het aanvraagnummer als referentie.',
      inhoud: [veldje('Soort klus', ws), vD, h('label', { class: 'kant-vink' }, link, 'Stuur de klant een link om zelf een dag en tijdvak te kiezen')],
      ja: 'Werkorder maken',
      doe: async () => {
        vD.zetFout(null);
        if (duurIn.value && !(Number(duurIn.value) >= 5 && Number(duurIn.value) <= 600)) { vD.zetFout('Tussen 5 en 600 minuten.'); return false; }
        await doe(() => ctx.api(`/beheer/aanvragen/${a.id}/werkorder`, { body: { soort, werksoort: ws.value || undefined, duur_min: duurIn.value || undefined, stuur_planlink: link.checked } }),
          u => `Werkorder ${u.werkorder.extern_ref} staat in de planner${link.checked ? '; de klant krijgt de planlink' : ''}.`);
      } });
  }
  function werkorderKoppelen() {
    let gekozen = null, timer = null;
    const lijst = h('div', { class: 'kant-kieslijst', role: 'radiogroup', 'aria-label': 'Werkorders' });
    const zoekIn = h('input', { type: 'search', placeholder: 'Naam, referentie of postcode', autocomplete: 'off', value: a.postcode || '' });
    const laad = async () => {
      try {
        const rijen = await ctx.api(`/beheer/aanvragen/${a.id}/werkorders-zoek?zoek=${encodeURIComponent(zoekIn.value.trim())}`);
        lijst.replaceChildren(...(rijen.length ? rijen.map(w => h('label', { class: 'kant-kies' }, h('input', { type: 'radio', name: 'wo', value: w.id, onchange: () => { gekozen = w.id; } }),
          h('span', {}, h('strong', {}, w.klant_naam || 'Klant'), h('span', { class: 'zacht klein' }, ` ${w.extern_ref}${w.datum ? ` · ${w.datum}` : ''}`)), woStatus(w.status))) : [h('p', { class: 'zacht' }, 'Geen werkorder zonder aanvraag gevonden.')]));
      } catch (e) { lijst.replaceChildren(h('p', { class: 'melding fout' }, e.message)); }
    };
    zoekIn.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(laad, 250); });
    venster({ titel: 'Bestaande werkorder koppelen', uitleg: 'Voor een werkorder die al in de planner stond (bijvoorbeeld met de hand aangemaakt). Alleen werkorders zonder aanvraag staan hier.',
      inhoud: [veldje('Zoek', zoekIn), lijst], ja: 'Koppelen',
      doe: async () => { if (!gekozen) { toast('Kies eerst een werkorder.', { soort: 'let-op' }); return false; } await doe(() => ctx.api(`/beheer/aanvragen/${a.id}/koppel`, { body: { werkorder_id: gekozen } }), 'Werkorder gekoppeld.'); } });
    laad();
  }

  // ---- Bijlagen -----------------------------------------------------------------------------------
  function bekijk(lijst, i, terug) {
    let n = i;
    const beeld = h('div', { class: 'kant-beeld' }), onder = h('p', { class: 'kant-beeld-onder' });
    const zet_ = () => {
      const b = lijst[n], url = bijlageUrl(a, b);
      beeld.replaceChildren(b.soort === 'foto' && b.mime !== 'image/heic' ? h('img', { src: url, alt: `Foto ${n + 1} van ${lijst.length}${b.naam ? `: ${b.naam}` : ''}` })
        : b.soort === 'video' ? h('video', { src: url, controls: true, preload: 'metadata' })
        : h('div', { class: 'kant-beeld-bestand' }, ctx.icoon('werkorders'), h('p', {}, b.naam || 'Bestand'), h('a', { class: 'knop primair', href: `${url}?download=1` }, b.mime === 'image/heic' ? 'Download (HEIC)' : 'Openen of downloaden')));
      onder.replaceChildren(h('span', {}, `${n + 1} van ${lijst.length}`), b.naam ? h('span', { class: 'zacht' }, ` · ${b.naam}`) : '', h('span', { class: 'zacht' }, ` · ${b.rol === 'kantoor' ? 'kantoor' : b.rol || 'klant'}, ${kortMoment(b.aangemaakt_op)}`),
        h('a', { href: `${url}?download=1`, class: 'kant-beeld-dl' }, 'Download'));
    };
    const stap = d => { n = (n + d + lijst.length) % lijst.length; zet_(); };
    const dlg = h('dialog', { class: 'kant-kijker', 'aria-label': 'Bijlage bekijken', onkeydown: e => { if (e.key === 'ArrowRight') stap(1); if (e.key === 'ArrowLeft') stap(-1); } },
      h('div', { class: 'kant-kijker-kop' }, onder, h('button', { class: 'rond', 'aria-label': 'Sluiten', onclick: () => dlg.close() }, ctx.icoon('kruis'))),
      beeld,
      lijst.length > 1 ? h('div', { class: 'kant-kijker-knoppen' }, h('button', { 'aria-label': 'Vorige', onclick: () => stap(-1) }, ctx.icoon('vorige'), 'Vorige'), h('button', { 'aria-label': 'Volgende', onclick: () => stap(1) }, 'Volgende', ctx.icoon('volgende'))) : null);
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => { dlg.remove(); terug?.focus?.({ preventScroll: true }); });
    document.body.append(dlg);
    zet_(); dlg.showModal();
  }
  const duim = (b, lijst, i) => h('button', { type: 'button', class: `kant-duim ${b.soort}`, 'data-fk': `duim-${b.id}`, 'aria-label': `${b.soort === 'foto' ? 'Foto' : b.soort === 'video' ? 'Video' : 'Bestand'} ${i + 1} groot bekijken${b.naam ? `: ${b.naam}` : ''}`,
    onclick: e => bekijk(lijst, i, e.currentTarget) },
    b.soort === 'foto' && b.mime !== 'image/heic' ? h('img', { src: bijlageUrl(a, b), alt: '', loading: 'lazy' })
      : h('span', { class: 'kant-duim-icoon' }, b.soort === 'video' ? '▶' : b.mime === 'application/pdf' ? 'PDF' : 'HEIC'));
  async function voegBijlagenToe(bestanden, knop) {
    knop.disabled = true;
    let gelukt = 0;
    for (const f of bestanden) {
      try {
        const res = await fetch(`/api/beheer/aanvragen/${a.id}/bijlagen`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Bestandsnaam': encodeURIComponent(f.name).slice(0, 200) }, body: f });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${f.name}: ${d.fout || `fout ${res.status}`}`);
        gelukt++;
      } catch (e) { toast(e.message, { soort: 'fout', ms: 7000 }); }
    }
    knop.disabled = false;
    if (gelukt) { toast(gelukt === 1 ? 'Bijlage toegevoegd.' : `${gelukt} bijlagen toegevoegd.`); await herlaad(); }
  }

  // ---- Memo's -------------------------------------------------------------------------------------
  function memoKaart() {
    const tekst = h('textarea', { rows: 3, maxlength: 4000, id: 'kant-memo', placeholder: 'Bijvoorbeeld: klant belt liever na 17:00' });
    const knop = h('button', { type: 'submit', class: 'mini primair', 'data-fk': 'memo' }, 'Memo toevoegen');
    const form = h('form', { class: 'kant-memo-form', onsubmit: async e => {
      e.preventDefault();
      if (!tekst.value.trim()) { tekst.focus(); return toast('Een memo mag niet leeg zijn.', { soort: 'let-op' }); }
      knop.disabled = true;
      try { await doe(() => ctx.api(`/beheer/aanvragen/${a.id}/memos`, { body: { tekst: tekst.value } }), 'Memo opgeslagen.'); wortel.querySelector('#kant-memo')?.focus(); }
      catch { knop.disabled = false; }
    } }, h('label', { for: 'kant-memo', class: 'alleen-lezer' }, 'Nieuwe memo'), tekst, knop);
    return h('section', { class: 'kaart kant-memos', 'aria-labelledby': 'kant-memo-kop' },
      h('h2', { id: 'kant-memo-kop' }, "Interne memo's"),
      h('p', { class: 'zacht klein' }, 'Alleen voor kantoor; de klant en de partner zien dit nooit.'),
      a.memos.length ? h('ul', { class: 'kant-memolijst' }, [...a.memos].reverse().map(m => h('li', {}, h('p', {}, m.tekst), h('p', { class: 'kant-memo-wie' }, `${m.door}, ${kortMoment(m.aangemaakt_op)}`)))) : null,
      form);
  }

  // ---- Tekenen ------------------------------------------------------------------------------------
  function knoppen() {
    const mag = s => a.mag_naar.includes(s);
    const lopend = a.werkorders.filter(w => !['geannuleerd', 'niet_gelukt'].includes(w.status));
    const kanWerkorder = a.status === 'goedgekeurd' && a.soort !== 'werkplaats' && (a.soort === 'op_locatie' ? !lopend.length : !lopend.some(w => w.status !== 'afgerond'));
    const hoofd = [], meer = [];
    if (a.status === 'nieuw') {
      hoofd.push(h('button', { class: 'primair', 'data-fk': 'beoordeel', onclick: () => ctx.naarNieuwBinnen(a.id) }, 'Beoordelen en inplannen'));
      hoofd.push(h('button', { 'data-fk': 'wacht', onclick: inAfwachting }, 'In afwachting'));
      hoofd.push(h('button', { class: 'kant-afwijzen', 'data-fk': 'afwijzen', onclick: afwijzen }, 'Afwijzen'));
      meer.push(['Goedkeuren zonder in te plannen', goedkeuren]);
    } else if (a.status === 'afwachting') {
      // Waar op gewacht werd is er: terug naar Nieuw binnen, waar je hem beoordeelt en inplant. De klant krijgt hier geen bericht van.
      if (mag('nieuw')) hoofd.push(h('button', { class: 'primair', 'data-fk': 'verder', onclick: async () => { try { await doe(() => zet('nieuw')); ctx.naarNieuwBinnen(a.id); } catch { /* de melding staat er al */ } } }, 'Verder: beoordelen en inplannen'));
      hoofd.push(h('button', { class: 'kant-afwijzen', 'data-fk': 'afwijzen', onclick: afwijzen }, 'Afwijzen'));
      meer.push(['Goedkeuren zonder in te plannen', goedkeuren]);
    } else if (a.status === 'goedgekeurd') {
      if (kanWerkorder) hoofd.push(h('button', { class: 'primair', 'data-fk': 'werkorder', onclick: werkorderMaken }, 'Werkorder maken'));
      if (a.soort !== 'werkplaats') meer.push(['Bestaande werkorder koppelen', werkorderKoppelen]);
      if (mag('afgerond')) meer.push(['Afronden', afronden]);
    } else {
      hoofd.push(h('button', { 'data-fk': 'kopie', onclick: () => ctx.nieuweAanvraag(kopieVan(a)) }, 'Nieuwe aanvraag met deze gegevens'));
    }
    if (!['afgewezen', 'geannuleerd', 'afgerond'].includes(a.status)) hoofd.push(h('button', { 'data-fk': 'wijzig', onclick: wijzigen }, 'Gegevens wijzigen'));
    if (mag('geannuleerd')) meer.push(['Aanvraag annuleren', annuleren, true]);
    meer.push(['Link naar deze aanvraag kopiëren', async () => { try { await navigator.clipboard.writeText(`${location.origin}/beheer#aanvraag/${a.nummer}`); toast('Link gekopieerd'); } catch { toast('Kopiëren lukte niet', { soort: 'fout' }); } }]);
    if (a.token) meer.push(['Statuspagina van de klant openen', () => window.open(`/status/${a.token}`, '_blank', 'noopener')]);
    const menu = h('details', { class: 'kant-meer' }, h('summary', { class: 'knop', 'data-fk': 'meer' }, 'Meer'),
      h('div', { class: 'kant-meer-lijst', role: 'menu' }, meer.map(([t, fn, gevaar]) => h('button', { type: 'button', role: 'menuitem', class: gevaar ? 'gevaar' : '', onclick: e => { e.currentTarget.closest('details').open = false; fn(); } }, t))));
    menu.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
    return h('div', { class: 'kant-kop-knoppen' }, hoofd, menu);
  }

  function klantKaart() {
    const k = a.klant;
    const tel = a.telefoon, wa = a.whatsapp_toestemming ? waNummer(tel) : null;
    return h('section', { class: 'kaart kant-klantkaart', 'aria-labelledby': 'kant-klant-kop' },
      h('h2', { id: 'kant-klant-kop' }, 'Klant'),
      h('div', { class: 'kant-klant-rij' }, h('span', { class: 'kant-avatar', 'aria-hidden': 'true' }, initialen(a.naam)),
        h('div', { class: 'kant-klant-gegevens' }, h('strong', { class: 'kopletter' }, a.naam || 'Zonder naam'), a.bedrijfsnaam ? h('span', {}, a.bedrijfsnaam) : null,
          a.email ? h('a', { href: `mailto:${a.email}` }, a.email) : h('span', { class: 'zacht' }, 'Geen e-mailadres'),
          tel ? h('a', { href: `tel:${tel.replace(/[^\d+]/g, '')}` }, tel) : h('span', { class: 'zacht' }, 'Geen telefoonnummer'),
          adresRegels(a).map(r => h('span', {}, r)))),
      h('div', { class: 'kant-contact' },
        tel ? h('a', { class: 'knop mini', href: `tel:${tel.replace(/[^\d+]/g, '')}` }, 'Bellen') : null,
        a.email ? h('a', { class: 'knop mini', href: `mailto:${a.email}?subject=${encodeURIComponent(`Je aanvraag ${a.nummer}`)}` }, 'Mailen') : null,
        wa ? h('a', { class: 'knop mini', href: `https://wa.me/${wa}`, target: '_blank', rel: 'noopener', title: 'Opent WhatsApp; je stuurt het bericht zelf' }, 'WhatsApp') : null,
        a.klant_id ? h('button', { class: 'mini', 'data-fk': 'klant', onclick: () => ctx.openKlant(a.klant_id) }, 'Klantkaart') : null),
      h('p', { class: 'zacht klein kant-klant-voet' },
        k ? [k.heeft_wachtwoord ? 'Heeft een account' : 'Geen account', k.email_bevestigd_op ? ', e-mail bevestigd' : '', a.whatsapp_toestemming ? '. WhatsApp mag.' : '. Geen WhatsApp.'] : 'Niet gekoppeld aan het klantenbestand (geen e-mailadres).'));
  }

  function prijsKaart() {
    // Opgeslagen zijn alleen de voorrijkosten, de korting en het totaal; wat er verder bij kwam (ophalen en brengen,
    // Fast Lane) is het verschil. Zo telt de kaart op tot de indicatie.
    const extraWat = [a.soort === 'ophalen_brengen' ? 'Ophalen en brengen' : null, a.fast_lane ? 'Fast Lane' : null].filter(Boolean);
    const extra = a.prijsindicatie_cent != null ? a.prijsindicatie_cent + (a.korting_cent || 0) - (a.soort !== 'werkplaats' ? a.voorrijkosten_cent || 0 : 0) : null;
    const regels = [
      a.voorrijkosten_cent != null && a.soort !== 'werkplaats' ? ['Voorrijkosten', euro(a.voorrijkosten_cent)] : null,
      extraWat.length && extra > 0 ? [extraWat.join(' en '), euro(extra)] : a.fast_lane ? ['Fast Lane', 'ja'] : null,
      a.kortingscode ? [`Kortingscode ${a.kortingscode}`, a.korting_cent ? `− ${euro(a.korting_cent)}` : 'geen korting'] : null,
    ].filter(Boolean);
    return h('section', { class: 'kaart kant-prijs', 'aria-labelledby': 'kant-prijs-kop' }, h('h2', { id: 'kant-prijs-kop' }, 'Prijsindicatie'),
      h('dl', {}, regels.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]), h('dt', { class: 'totaal' }, 'Indicatie'), h('dd', { class: 'totaal' }, a.prijsindicatie_cent != null ? euro(a.prijsindicatie_cent) : 'onbekend')),
      h('p', { class: 'zacht klein' }, 'Een indicatie bij het aanvragen, geen factuur. Onderdelen en arbeid komen erbij.'));
  }

  function fietsKaart() {
    const vrij = a.bijlagen.filter(b => !b.aanvraag_fiets_id || !a.fietsen.some(f => f.id === b.aanvraag_fiets_id));
    const invoer = h('input', { type: 'file', multiple: true, accept: 'image/jpeg,image/png,image/webp,image/heic,.heic,video/mp4,video/quicktime,application/pdf', class: 'alleen-lezer', id: 'kant-bijlage-in',
      onchange: e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) voegBijlagenToe(f, knop); } });
    const knop = h('button', { type: 'button', class: 'mini', 'data-fk': 'bijlage', disabled: ['afgewezen', 'geannuleerd'].includes(a.status), onclick: () => invoer.click() }, ctx.icoon('plus'), 'Bijlage toevoegen');
    return h('section', { class: 'kaart kant-fietsen', 'aria-labelledby': 'kant-fiets-kop' },
      h('div', { class: 'kant-kaartkop' }, h('h2', { id: 'kant-fiets-kop' }, a.fietsen.length > 1 ? `Fietsen en klachten (${a.fietsen.length})` : 'Fiets en klacht'), knop, invoer),
      a.fietsen.map(f => {
        const eigen = a.bijlagen.filter(b => b.aanvraag_fiets_id === f.id);
        return h('article', { class: 'kant-fiets' },
          eigen.length ? h('div', { class: 'kant-duimen' }, eigen.map((b, i) => duim(b, eigen, i))) : null,
          h('div', { class: 'kant-fiets-tekst' },
            h('h3', {}, fietsNaam(f), f.type ? h('span', { class: 'zacht' }, ` · ${f.type}`) : null),
            f.klacht ? h('p', {}, f.klacht) : h('p', { class: 'zacht' }, 'Geen klacht opgegeven.'),
            f.fase_tekst ? h('p', { class: 'kant-fase' }, h('span', { class: `label ${f.werkplaats_fase === 'klaar' || f.werkplaats_fase === 'opgehaald' ? 'goed' : f.werkplaats_fase === 'wacht_op_onderdelen' ? 'let-op' : 'live'}` }, f.fase_tekst), ' in de werkplaats') : null));
      }),
      vrij.length ? h('div', { class: 'kant-vrij' }, h('p', { class: 'oogje' }, a.fietsen.length ? "Foto's, video's en bestanden" : 'Bijlagen'), h('div', { class: 'kant-duimen' }, vrij.map((b, i) => duim(b, vrij, i)))) : null,
      !a.bijlagen.length ? h('p', { class: 'zacht klein' }, "Geen foto's of bestanden bij deze aanvraag.") : null);
  }

  function werkKaart() {
    const ks = a.klant_status;
    return h('section', { class: 'kaart kant-werk', 'aria-labelledby': 'kant-werk-kop' },
      h('h2', { id: 'kant-werk-kop' }, 'Afspraak en werkorders'),
      h('div', { class: 'kant-klantziet' }, h('p', { class: 'oogje' }, 'De klant ziet'), h('p', { class: 'kant-klantziet-tekst' }, ks.tekst),
        ks.afspraak ? h('p', { class: 'kant-afspraak' }, ctx.icoon('vandaag'), h('span', {}, ks.afspraak.datum_tekst, ks.afspraak.van ? `, ${ks.afspraak.van} – ${ks.afspraak.tot}` : '')) : null,
        ks.toelichting ? h('p', { class: 'zacht klein' }, ks.toelichting) : null,
        a.status === 'afwachting' ? h('p', { class: 'melding let-op' }, `In afwachting: ${keuzes.afwachting_redenen.find(r => r.code === a.afwachting_reden)?.tekst || a.afwachting_reden}${a.reden ? `. ${a.reden}` : ''}`) : null,
        a.status === 'afgewezen' && a.reden ? h('p', { class: 'melding fout' }, `Afgewezen: ${a.reden}`) : null),
      a.werkorders.length ? h('ul', { class: 'kant-wolijst' }, a.werkorders.map(w => h('li', {},
        h('div', { class: 'kant-wo-tekst' }, h('strong', {}, w.extern_ref), h('span', { class: 'zacht' }, ` · ${WO_SOORT[w.soort] || w.soort}${w.werksoort ? ` (${w.werksoort})` : ''}`),
          h('div', { class: 'klein' }, woStatus(w.status), w.datum ? h('span', { class: 'zacht' }, ` ${w.datum_tekst}${w.venster_van != null ? `, ${String(Math.floor(w.venster_van / 60)).padStart(2, '0')}:${String(w.venster_van % 60).padStart(2, '0')}–${String(Math.floor(w.venster_tot / 60)).padStart(2, '0')}:${String(w.venster_tot % 60).padStart(2, '0')}` : ''}`) : null)),
        h('div', { class: 'kant-wo-knoppen' },
          h('button', { class: 'mini', 'data-fk': `wo-${w.id}`, onclick: () => ctx.openWerkorder(w.id) }, 'Open werkorder'),
          w.datum ? h('button', { class: 'mini', onclick: () => ctx.naarPlanbord(w.datum) }, 'Planbord') : null,
          w.plan_url && ['planbaar', 'dag_gekozen', 'adres_onbekend'].includes(w.status) ? h('a', { class: 'knop mini', href: w.plan_url, target: '_blank', rel: 'noopener' }, 'Planlink') : null,
          w.volg_url && ['ingepland', 'onderweg', 'aangekomen'].includes(w.status) ? h('a', { class: 'knop mini', href: w.volg_url, target: '_blank', rel: 'noopener' }, 'Volglink') : null)))) :
        h('p', { class: 'zacht' }, a.soort === 'werkplaats' ? 'Werkplaats: de planner plant hier niets voor. De fases staan bij de fiets.' : a.status === 'nieuw' ? 'Nog geen werkorder. Beoordeel en plan in via Nieuw binnen.' : a.status === 'goedgekeurd' ? 'Nog geen werkorder in de planner.' : 'Geen werkorder.'));
  }

  /** Wat de kern aan de klant of partner heeft gestuurd (src/aanvraagberichten.js), nieuwste eerst; de tekst klapt uit. */
  function berichtKaart() {
    const lijst = a.berichten || [];
    return h('section', { class: 'kaart kant-berichten', 'aria-labelledby': 'kant-bericht-kop' },
      h('h2', { id: 'kant-bericht-kop' }, 'Berichten aan de klant'),
      lijst.length ? h('ul', { class: 'kant-berichtlijst' }, lijst.map(b => {
        const ok = b.status === 'verzonden';
        return h('li', {},
          h('details', {},
            h('summary', {},
              h('span', { class: 'kant-bericht-onderwerp' }, b.onderwerp || BERICHT_SOORT[b.soort] || b.soort),
              h('span', { class: 'zacht klein' }, `${kortMoment(b.aangemaakt_op)}${b.aan ? ` · aan ${b.aan}` : ''}`),
              h('span', { class: `label ${ok ? 'goed' : /^mislukt/.test(b.status) ? 'fout' : 'let-op'}` }, ok ? 'Verzonden' : /^mislukt/.test(b.status) ? 'Mislukt' : 'Niet verzonden')),
            !ok ? h('p', { class: 'zacht klein' }, b.status) : null,
            h('pre', { class: 'kant-bericht-tekst' }, b.tekst || '')));
      })) : h('p', { class: 'zacht' }, 'Er is nog geen bericht over deze aanvraag verstuurd.'));
  }

  function logKaart() {
    const regels = [...a.logboek].reverse();
    const toon = alleLog ? regels : regels.slice(0, 8);
    const soortIcoon = s => ({ status: 'vink', werkorder: 'ritten', aangemaakt: 'plus', fase: 'werksoorten', wijziging: 'instellingen' }[s] || 'berichten');
    return h('section', { class: 'kaart kant-log', 'aria-labelledby': 'kant-log-kop' },
      h('h2', { id: 'kant-log-kop' }, 'Logboek'),
      h('ol', { class: 'kant-tijdlijn' }, toon.map(l => h('li', { class: `s-${l.soort}` },
        h('span', { class: 'kant-tijdlijn-icoon' }, ctx.icoon(soortIcoon(l.soort))),
        h('div', { class: 'kant-tijdlijn-tekst' }, h('p', {}, l.tekst), h('p', { class: 'zacht klein' }, `${kortMoment(l.op)} · ${l.door}${l.rol && l.rol !== 'systeem' && ROL[l.rol] && l.door !== ROL[l.rol] ? ` (${ROL[l.rol]})` : ''}`, l.voor_klant ? h('span', { class: 'kant-ziet', title: 'Deze regel ziet de klant (en de partner) ook' }, ' · klant ziet dit') : null))))),
      regels.length > 8 ? h('button', { class: 'mini kant-meer-log', 'data-fk': 'log', onclick: () => { alleLog = !alleLog; teken(); } }, alleLog ? 'Toon minder' : `Toon alles (${regels.length})`) : null);
  }

  function notitieKaart() {
    if (!a.klant_opmerking && !a.instructies && !a.duur_min) return null;
    return h('section', { class: 'kaart kant-notities' },
      a.klant_opmerking ? [h('h2', {}, 'Opmerking van de klant'), h('p', {}, a.klant_opmerking)] : null,
      a.instructies ? [h('h2', {}, 'Instructies (intern)'), h('p', {}, a.instructies)] : null,
      a.duur_min ? h('p', { class: 'zacht klein' }, `Geschatte duur: ${a.duur_min} min`) : null);
  }

  function teken() {
    document.title = `${a.nummer} ${a.naam || ''} - IMJF planner`;
    const pillen = [statusLabel(a.status), h('span', { class: 'kant-pil' }, SOORT[a.soort] || a.soort),
      a.bron === 'partner' ? h('span', { class: 'kant-pil' }, `Via ${a.partner?.naam || 'partner'}`) : a.bron === 'kantoor' ? h('span', { class: 'kant-pil' }, 'Door kantoor') : null,
      a.fast_lane ? h('span', { class: 'kant-pil snel' }, 'Fast Lane') : null, a.garantie ? h('span', { class: 'kant-pil' }, 'Garantie') : null,
      a.zakelijk ? h('span', { class: 'kant-pil' }, 'Zakelijk') : null, a.taal === 'en' ? h('span', { class: 'kant-pil' }, 'Engelstalig') : null];
    const wacht = ['nieuw', 'afwachting'].includes(a.status);
    wortel.replaceChildren(
      kruimel(a.nummer),
      h('header', { class: 'kant-aanvraagkop' },
        h('div', {}, h('p', { class: 'kant-nummer' }, `Aanvraag ${a.nummer}`, h('span', { class: 'zacht' }, ` · binnen ${kortMoment(a.aangemaakt_op)}${wacht ? `, wacht ${duur(a.aangemaakt_op, a.nu)}` : ''}${a.beslist_door ? ` · beslist door ${a.beslist_door}` : ''}`)),
          h('h1', {}, a.naam || 'Zonder naam'), h('div', { class: 'kant-pillen' }, pillen)),
        knoppen()),
      h('div', { class: 'kant-raster' },
        h('div', { class: 'kant-hoofd' }, fietsKaart(), werkKaart(), berichtKaart(), logKaart()),
        h('aside', { class: 'kant-zij' }, klantKaart(), notitieKaart(), memoKaart(), prijsKaart())));
  }

  [keuzes] = await Promise.all([ctx.api('/beheer/aanvragen/keuzes'), haal()]);
  if (a) teken();
  return [wortel];
}

/** De gegevens van een (afgesloten) aanvraag als begin van een nieuwe, voor "Nieuwe aanvraag met deze gegevens". */
function kopieVan(a) {
  return {
    soort: a.soort, klant: { naam: a.naam, email: a.email, telefoon: a.telefoon, zakelijk: a.zakelijk, bedrijfsnaam: a.bedrijfsnaam },
    adres: { straat: a.straat, huisnummer: a.huisnummer, postcode: a.postcode, plaats: a.plaats },
    fietsen: a.fietsen.map(f => ({ fiets_id: f.fiets_id, merk: f.merk, model: f.model, type: f.type, klacht: '' })), klant_id: a.klant_id,
    taal: a.taal, whatsapp_toestemming: a.whatsapp_toestemming, instructies: a.instructies,
  };
}
export { STATUS };
