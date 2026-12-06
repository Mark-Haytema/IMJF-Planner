// v2: een aanvraag aanmaken door kantoor (#aanvragen/nieuw), bijvoorbeeld als een klant belt. Snel: klant zoeken op naam,
// e-mail of telefoon (of nieuw), soort, adres, fiets en klacht, eventueel een bijlage. De server maakt hem met
// maakAanvraag(..., { bron: 'kantoor' }) (src/routes/kantoor-aanvragen.js): mag buiten het servicegebied en zonder e-mail.
// Daarna gaat het scherm direct door naar Nieuw binnen om te beoordelen en in te plannen.
// Na een fout blijft alles staan wat is ingevuld; de melding staat bij het veld waar hij over gaat.
import { h, veld, keuzekaarten, bestandskiezer, toast } from '/gedeeld.js';
import { berichtMelding } from './aanvraag.js';

const SOORTEN = [
  { waarde: 'op_locatie', titel: 'Op locatie', tekst: 'De monteur komt langs', icoon: 'locatie' },
  { waarde: 'ophalen_brengen', titel: 'Ophalen en brengen', tekst: 'Wij halen op en brengen terug', icoon: 'bus' },
  { waarde: 'werkplaats', titel: 'Werkplaats', tekst: 'De klant brengt de fiets', icoon: 'werkplaats' },
];
const nieuwConcept = () => (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40).padEnd(16, 'x');

export async function scherm(ctx) {
  const v = ctx.voorinvullen || {};
  let soort = v.soort || 'op_locatie', klant = null, bezig = false;
  const concept = nieuwConcept();

  // ---- Klant ----------------------------------------------------------------------------------------
  const vk = v.klant || {};
  const naam = veld({ label: 'Naam', naam: 'naam', waarde: vk.naam || '', verplicht: true, autocomplete: 'off', maxlength: 200 });
  const email = veld({ label: 'E-mailadres', naam: 'email', type: 'email', waarde: vk.email || '', autocomplete: 'off', inputmode: 'email', maxlength: 200, hulp: 'Zonder e-mailadres krijgt de klant geen berichten en komt hij niet in het klantenbestand.' });
  const telefoon = veld({ label: 'Telefoon', naam: 'telefoon', type: 'tel', waarde: vk.telefoon || '', autocomplete: 'off', inputmode: 'tel', maxlength: 40 });
  const bedrijf = veld({ label: 'Bedrijfsnaam', naam: 'bedrijfsnaam', waarde: vk.bedrijfsnaam || '', maxlength: 200 });
  const zakelijk = h('input', { type: 'checkbox', checked: !!vk.zakelijk, onchange: () => { bedrijf.hidden = !zakelijk.checked; } });
  bedrijf.hidden = !zakelijk.checked;
  const whatsapp = h('input', { type: 'checkbox', checked: !!v.whatsapp_toestemming });
  const taal = veld({ label: 'Taal van de klant', naam: 'taal', type: 'select', waarde: v.taal || 'nl', opties: [{ waarde: 'nl', tekst: 'Nederlands' }, { waarde: 'en', tekst: 'Engels' }] });

  const zoekStand = h('p', { class: 'alleen-lezer', role: 'status' });
  const treffers = h('div', { class: 'kant-treffers' });
  const gekozenEl = h('div', { class: 'kant-gekozen', hidden: true });
  let zoekTimer = null, zoekNr = 0;
  const zoekIn = h('input', { type: 'search', id: 'kant-klantzoek', placeholder: 'Naam, e-mailadres of telefoonnummer', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'kant-klantzoek-hulp',
    oninput: () => { clearTimeout(zoekTimer); zoekTimer = setTimeout(zoekKlant, 220); } });
  async function zoekKlant() {
    const t = zoekIn.value.trim(), n = ++zoekNr;
    if (t.length < 2) { treffers.replaceChildren(); zoekStand.textContent = ''; return; }
    try {
      const lijst = await ctx.api(`/beheer/aanvragen/klanten?zoek=${encodeURIComponent(t)}`);
      if (n !== zoekNr) return;
      zoekStand.textContent = lijst.length ? `${lijst.length} ${lijst.length === 1 ? 'klant' : 'klanten'} gevonden` : 'Geen klant gevonden';
      treffers.replaceChildren(...(lijst.length ? lijst.map(k => h('button', { type: 'button', class: 'kant-treffer', onclick: () => kiesKlant(k) },
        h('strong', {}, k.naam || k.email), h('span', { class: 'zacht klein' }, [k.email, k.telefoon, [k.postcode, k.plaats].filter(Boolean).join(' ')].filter(Boolean).join(' · ')),
        k.fietsen.length ? h('span', { class: 'zacht klein' }, `${k.fietsen.length} ${k.fietsen.length === 1 ? 'fiets' : 'fietsen'}`) : null))
        : [h('p', { class: 'zacht klein' }, 'Geen klant gevonden. Vul de gegevens hieronder in; de klant wordt aangemaakt op het e-mailadres.')]));
    } catch (e) { if (e.status === 401) return ctx.uitgelogd(); treffers.replaceChildren(h('p', { class: 'melding fout' }, e.message)); }
  }
  function kiesKlant(k) {
    klant = k;
    naam.invoer.value = k.naam || ''; email.invoer.value = k.email || ''; telefoon.invoer.value = k.telefoon || '';
    zakelijk.checked = !!k.zakelijk; bedrijf.invoer.value = k.bedrijfsnaam || ''; bedrijf.hidden = !k.zakelijk;
    whatsapp.checked = !!k.whatsapp_toestemming; taal.invoer.value = k.taal === 'en' ? 'en' : 'nl';
    if (k.postcode && !pc.invoer.value) { pc.invoer.value = k.postcode.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2'); hn.invoer.value = k.huisnummer || ''; straat.invoer.value = k.straat || ''; plaats.invoer.value = k.plaats || ''; }
    treffers.replaceChildren(); zoekIn.value = ''; zoekStand.textContent = `${k.naam} gekozen`;
    gekozenEl.hidden = false;
    gekozenEl.replaceChildren(h('span', {}, 'Bestaande klant: ', h('strong', {}, k.naam || k.email)), h('button', { type: 'button', class: 'mini', onclick: () => { klant = null; gekozenEl.hidden = true; tekenFietsen(); zoekIn.focus(); } }, 'Andere klant'));
    tekenFietsen();
    fietsenEl.querySelector('select, input')?.focus();
  }

  // ---- Adres ----------------------------------------------------------------------------------------
  const va = v.adres || {};
  const pc = veld({ label: 'Postcode', naam: 'postcode', waarde: va.postcode?.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2') || '', verplicht: true, maxlength: 7, autocomplete: 'off', autocapitalize: 'characters', hulp: 'Bijvoorbeeld 1012 AB' });
  const hn = veld({ label: 'Huisnummer', naam: 'huisnummer', waarde: va.huisnummer || '', verplicht: true, maxlength: 20, autocomplete: 'off' });
  const straat = veld({ label: 'Straat', naam: 'straat', waarde: va.straat || '', maxlength: 200, autocomplete: 'off' });
  const plaats = veld({ label: 'Plaats', naam: 'plaats', waarde: va.plaats || '', maxlength: 120, autocomplete: 'off' });
  const adresBlok = h('section', { class: 'kaart kant-nieuw-deel', 'aria-labelledby': 'kant-n-adres' }, h('h2', { id: 'kant-n-adres' }, 'Adres'),
    h('div', { class: 'kant-twee' }, pc, hn), h('div', { class: 'kant-twee' }, straat, plaats),
    h('p', { class: 'zacht klein' }, 'Kantoor mag ook buiten het servicegebied een aanvraag maken; de planner zoekt de plek op de kaart zelf op.'));
  const soortKeuze = keuzekaarten({ naam: 'kant-soort', label: 'Soort reparatie', waarde: soort, opties: SOORTEN, opKeuze: w => { soort = w; adresBlok.hidden = w === 'werkplaats'; } });
  adresBlok.hidden = soort === 'werkplaats';

  // ---- Fietsen --------------------------------------------------------------------------------------
  const fietsen = (v.fietsen?.length ? v.fietsen : [{}]).map(f => ({ fiets_id: f.fiets_id || '', merk: f.merk || '', model: f.model || '', type: f.type || '', klacht: f.klacht || '' }));
  const fietsenEl = h('div', { class: 'kant-fietslijst' });
  function tekenFietsen() {
    fietsenEl.replaceChildren(...fietsen.map((f, i) => {
      const bekend = klant?.fietsen || [];
      if (f.fiets_id && !bekend.some(b => String(b.id) === String(f.fiets_id))) f.fiets_id = '';
      const zet = k => e => { f[k] = e.target.value; };
      const keuze = bekend.length ? veld({ label: 'Fiets van de klant', type: 'select', waarde: f.fiets_id, opties: [{ waarde: '', tekst: 'Een andere fiets' }, ...bekend.map(b => ({ waarde: b.id, tekst: [b.merk, b.model, b.kleur].filter(Boolean).join(' ') || `Fiets ${b.id}` }))],
        onchange: e => { f.fiets_id = e.target.value; const b = bekend.find(x => String(x.id) === e.target.value); if (b) Object.assign(f, { merk: b.merk || '', model: b.model || '', type: b.type || '' }); tekenFietsen(); fietsenEl.querySelectorAll('textarea')[i]?.focus(); } }) : null;
      const vrij = !f.fiets_id;
      const merk = veld({ label: 'Merk', waarde: f.merk, maxlength: 80, autocomplete: 'off', oninput: zet('merk'), disabled: !vrij });
      const model = veld({ label: 'Model', waarde: f.model, maxlength: 80, autocomplete: 'off', oninput: zet('model'), disabled: !vrij });
      const type = veld({ label: 'Soort fiets', waarde: f.type, maxlength: 80, autocomplete: 'off', placeholder: 'stadsfiets, e-bike, bakfiets ...', oninput: zet('type'), disabled: !vrij });
      const klacht = veld({ label: 'Klacht', type: 'textarea', waarde: f.klacht, rows: 3, maxlength: 2000, placeholder: 'Wat is er mis, in de woorden van de klant', oninput: zet('klacht') });
      f.klachtVeld = klacht;
      return h('fieldset', { class: 'kant-fiets-invoer' }, h('legend', {}, fietsen.length > 1 ? `Fiets ${i + 1}` : 'Fiets'),
        keuze, h('div', { class: 'kant-drie' }, merk, model, type), klacht,
        fietsen.length > 1 ? h('button', { type: 'button', class: 'mini gevaar', onclick: () => { fietsen.splice(i, 1); tekenFietsen(); } }, `Fiets ${i + 1} weghalen`) : null);
    }), fietsen.length < 10 ? h('button', { type: 'button', class: 'mini', onclick: () => { fietsen.push({ fiets_id: '', merk: '', model: '', type: '', klacht: '' }); tekenFietsen(); fietsenEl.querySelectorAll('fieldset')[fietsen.length - 1]?.querySelector('select, input')?.focus(); } }, ctx.icoon('plus'), 'Nog een fiets') : null);
  }
  tekenFietsen();

  // ---- Extra ----------------------------------------------------------------------------------------
  const opmerking = veld({ label: 'Opmerking van de klant', type: 'textarea', rows: 2, maxlength: 2000, placeholder: 'Bijvoorbeeld: bel even aan, 2e verdieping' });
  const instructies = veld({ label: 'Instructies (intern, voor de monteur)', type: 'textarea', rows: 2, maxlength: 2000, waarde: v.instructies || '' });
  const duurVeld = veld({ label: 'Duur in minuten', type: 'number', min: 5, max: 600, step: 5, inputmode: 'numeric', hulp: 'Leeg: de duur van de werksoort.' });
  const code = veld({ label: 'Kortingscode', maxlength: 40, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const fastLane = h('input', { type: 'checkbox' });
  const kiezer = bestandskiezer({ uploadUrl: `/api/beheer/aanvragen/upload?concept=${concept}`, tekst: "Foto's, video of aankoopnota toevoegen" });

  // ---- Versturen ------------------------------------------------------------------------------------
  const algemeen = h('div', { 'aria-live': 'assertive' });
  const knop = h('button', { type: 'submit', class: 'primair' }, 'Aanvraag aanmaken');
  const velden = [naam, email, telefoon, bedrijf, pc, hn, straat, plaats, duurVeld, code];
  function foutBij(tekst) {
    const t = tekst.toLowerCase();
    const doel = /postcode|servicegebied|werkgebied/.test(t) ? pc : /huisnummer/.test(t) ? hn : /e-mail/.test(t) ? email : /naam/.test(t) ? naam : /kortingscode/.test(t) ? code : /duur/.test(t) ? duurVeld : /telefoon/.test(t) ? telefoon : null;
    if (doel) { doel.zetFout(tekst); doel.invoer.focus(); doel.scrollIntoView({ block: 'center' }); }
    else { algemeen.replaceChildren(h('div', { class: 'melding fout' }, tekst)); algemeen.scrollIntoView({ block: 'center' }); }
  }
  async function verstuur(e) {
    e.preventDefault();
    if (bezig) return;
    algemeen.replaceChildren(); velden.forEach(x => x.zetFout(null)); fietsen.forEach(f => f.klachtVeld?.zetFout(null));
    // Eerst wat hier al te zien is; de server controleert alles nog een keer.
    if (!naam.invoer.value.trim()) return foutBij('Vul een naam in.');
    if (email.invoer.value.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.invoer.value.trim())) return foutBij('Vul een geldig e-mailadres in.');
    if (soort !== 'werkplaats') {
      if (!/^\d{4}\s?[A-Za-z]{2}$/.test(pc.invoer.value.trim())) return foutBij('Vul een geldige postcode in, bijvoorbeeld 1012 AB.');
      if (!hn.invoer.value.trim()) return foutBij('Vul een huisnummer in.');
    }
    const leegFiets = fietsen.findIndex(f => !f.fiets_id && !f.merk.trim() && !f.klacht.trim());
    if (leegFiets >= 0) { const kv = fietsen[leegFiets].klachtVeld; kv.zetFout('Vul het merk of de klacht in (of haal deze fiets weg).'); kv.invoer.focus(); return; }
    const d = duurVeld.invoer.value;
    if (d && !(Number(d) >= 5 && Number(d) <= 600)) return foutBij('De duur moet tussen 5 en 600 minuten liggen.');
    if (kiezer.querySelector('.v2-bestand.bezig')) { algemeen.replaceChildren(h('div', { class: 'melding let-op' }, 'Wacht even tot de bestanden zijn geüpload.')); return; }

    const body = {
      soort, taal: taal.invoer.value, whatsapp_toestemming: whatsapp.checked, fast_lane: fastLane.checked,
      klant: { naam: naam.invoer.value.trim(), email: email.invoer.value.trim() || undefined, telefoon: telefoon.invoer.value.trim() || undefined, zakelijk: zakelijk.checked, bedrijfsnaam: zakelijk.checked ? bedrijf.invoer.value.trim() || undefined : undefined },
      adres: soort === 'werkplaats' ? undefined : { postcode: pc.invoer.value.trim(), huisnummer: hn.invoer.value.trim(), straat: straat.invoer.value.trim() || undefined, plaats: plaats.invoer.value.trim() || undefined },
      fietsen: fietsen.map(f => ({ fiets_id: f.fiets_id || undefined, merk: f.merk.trim() || undefined, model: f.model.trim() || undefined, type: f.type.trim() || undefined, klacht: f.klacht.trim() || undefined })),
      klant_opmerking: opmerking.invoer.value.trim() || undefined, instructies: instructies.invoer.value.trim() || undefined,
      duur_min: d || undefined, kortingscode: code.invoer.value.trim() || undefined, concept: kiezer.bijlagen().length ? concept : undefined,
    };
    bezig = true; knop.disabled = true; knop.textContent = 'Bezig met aanmaken...';
    try {
      const a = await ctx.api('/beheer/aanvragen', { body });
      const m = berichtMelding(`Aanvraag ${a.nummer} is aangemaakt.`, a.klant_bericht);
      typeof m === 'string' ? toast(m) : toast(m.tekst, { soort: m.soort, ms: m.ms });
      ctx.naarNieuwBinnen(a.id);
    } catch (err) {
      bezig = false; knop.disabled = false; knop.textContent = 'Aanvraag aanmaken';
      if (err.status === 401) return ctx.uitgelogd();
      foutBij(err.message);
    }
  }

  const deel = (id, kop, ...inhoud) => h('section', { class: 'kaart kant-nieuw-deel', 'aria-labelledby': id }, h('h2', { id }, kop), ...inhoud);
  const form = h('form', { class: 'kant-nieuw', novalidate: true, onsubmit: verstuur },
    h('nav', { class: 'kant-kruimel', 'aria-label': 'Kruimelpad' }, h('a', { href: '#aanvragen' }, 'Aanvragen'), h('span', { 'aria-hidden': 'true' }, '›'), h('span', { 'aria-current': 'page' }, 'Nieuwe aanvraag')),
    h('div', { class: 'kant-kop' }, h('div', {}, h('h1', {}, 'Nieuwe aanvraag'), h('p', { class: 'zacht' }, 'Voor een klant die belt of langskomt. Daarna beoordeel en plan je hem meteen in.'))),
    algemeen,
    h('div', { class: 'kant-nieuw-raster' },
      h('div', {},
        deel('kant-n-klant', 'Klant',
          h('div', { class: 'kant-veld kant-klantzoek' }, h('label', { for: 'kant-klantzoek' }, 'Zoek een bestaande klant'), h('p', { class: 'kant-veld-hulp', id: 'kant-klantzoek-hulp' }, 'Of vul hieronder een nieuwe klant in.'), zoekIn, zoekStand, treffers),
          gekozenEl, naam, h('div', { class: 'kant-twee' }, email, telefoon),
          h('label', { class: 'kant-vink' }, zakelijk, 'Zakelijke klant'), bedrijf,
          h('div', { class: 'kant-twee' }, taal, h('label', { class: 'kant-vink kant-vink-los' }, whatsapp, 'De klant wil berichten via WhatsApp'))),
        deel('kant-n-soort', 'Soort reparatie', soortKeuze),
        adresBlok),
      h('div', {},
        deel('kant-n-fiets', 'Fiets en klacht', fietsenEl),
        deel('kant-n-extra', 'Verder', opmerking, instructies, h('div', { class: 'kant-twee' }, duurVeld, code), h('label', { class: 'kant-vink' }, fastLane, 'Fast Lane (met voorrang)')),
        deel('kant-n-bijlage', 'Bijlagen', kiezer))),
    h('div', { class: 'kant-verstuur' }, knop, h('a', { class: 'knop', href: '#aanvragen' }, 'Annuleren')));
  setTimeout(() => (vk.naam ? naam.invoer : zoekIn).focus(), 0);
  return [form];
}
