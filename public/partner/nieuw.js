// Partnerportaal: een nieuwe werkorder. Eén formulier voor één of meer fietsen, snel in te vullen aan de balie:
// soort (op locatie, ophalen en brengen, of de partner brengt de fietsen), de klant (ook te kiezen uit eerdere werkorders),
// het adres met postcodecontrole, de fietsen met de klacht, eigen kenmerk, opmerking, Fast Lane en foto's.
// Na indienen: "nog een, zelfde adres" voor wie veel achter elkaar invoert.
import { h, icoon, veld, keuzekaarten, bestandskiezer, toast } from '/gedeeld.js';
import { vraag, link, zetVeldfouten, metKnop, titel, adresRegel, SOORTEN } from './hulp.js';

const FIETSTYPES = ['', 'Stadsfiets', 'E-bike', 'Bakfiets', 'Racefiets', 'Mountainbike', 'Hybride', 'Kinderfiets', 'Speed pedelec', 'Vouwfiets', 'Anders'];
const PC = /^\d{4}\s?[a-zA-Z]{2}$/;
const nieuwConcept = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));

/** Het formulier. `vooraf` vult soort, klant en adres in (na "nog een, zelfde adres"). */
export function nieuweWerkorder(ik, vooraf = null) {
  titel('Nieuwe werkorder');
  const concept = nieuwConcept();
  let soort = vooraf?.soort || 'op_locatie';
  let fastLaneMogelijk = vooraf?.fastLaneMogelijk ?? true;
  let coord = vooraf?.coord || null;
  const scherm = h('div', { class: 'prt-scherm prt-nieuw' });

  // ---- Soort ----
  const soortKaarten = keuzekaarten({ naam: 'soort', label: 'Hoe gaat de reparatie?', waarde: soort, opKeuze: w => { soort = w; pasSoortAan(); },
    opties: Object.entries(SOORTEN).map(([w, s]) => ({ waarde: w, titel: s.tekst, tekst: s.uitleg, icoon: s.icoon })) });

  // ---- Klant ----
  const v = {
    naam: veld({ label: 'Naam klant', naam: 'naam', verplicht: true, autocomplete: 'off', maxlength: 200, waarde: vooraf?.klant?.naam || '' }),
    telefoon: veld({ label: 'Telefoon klant', naam: 'telefoon', type: 'tel', verplicht: true, inputmode: 'tel', autocomplete: 'off', maxlength: 40, waarde: vooraf?.klant?.telefoon || '', hulp: 'De monteur belt als hij eraan komt.' }),
    email: veld({ label: 'E-mail klant', naam: 'email', type: 'email', inputmode: 'email', autocomplete: 'off', autocapitalize: 'off', maxlength: 200, waarde: vooraf?.klant?.email || '',
      hulp: 'Dan kiest de klant zelf een moment.' }),
    postcode: veld({ label: 'Postcode', naam: 'postcode', verplicht: true, autocomplete: 'off', maxlength: 7, autocapitalize: 'characters', waarde: vooraf?.adres?.postcode || '' }),
    huisnummer: veld({ label: 'Huisnummer', naam: 'huisnummer', verplicht: true, autocomplete: 'off', maxlength: 20, waarde: vooraf?.adres?.huisnummer || '' }),
    straat: veld({ label: 'Straat', naam: 'straat', verplicht: true, autocomplete: 'off', maxlength: 200, waarde: vooraf?.adres?.straat || '' }),
    plaats: veld({ label: 'Plaats', naam: 'plaats', verplicht: true, autocomplete: 'off', maxlength: 120, waarde: vooraf?.adres?.plaats || '' }),
  };
  const pcMelding = h('p', { class: 'prt-pc-melding', 'aria-live': 'polite' });
  const adresBlok = h('div', { class: 'prt-adresblok' }, h('div', { class: 'prt-twee' }, v.postcode, v.huisnummer), pcMelding, h('div', { class: 'prt-twee prt-straat' }, v.straat, v.plaats));

  let pcTimer = null, pcNr = 0, autoStraat = '', autoPlaats = '';
  async function controleerPostcode() {
    const pc = v.postcode.invoer.value.trim(), nr = v.huisnummer.invoer.value.trim();
    coord = null;
    if (!PC.test(pc)) { pcMelding.replaceChildren(); return; }
    const mijn = ++pcNr;
    pcMelding.className = 'prt-pc-melding zacht'; pcMelding.replaceChildren('Adres controleren...');
    try {
      const r = await vraag(`/postcode?postcode=${encodeURIComponent(pc)}${nr ? `&huisnummer=${encodeURIComponent(nr)}` : ''}`);
      if (mijn !== pcNr) return;
      fastLaneMogelijk = r.fast_lane_mogelijk; pasFastLaneAan();
      if (!r.in_gebied) {
        pcMelding.className = 'prt-pc-melding fout';
        pcMelding.replaceChildren(icoon('info'), 'Op dit adres komen we (nog) niet. Kies "Naar de werkplaats" of bel kantoor.');
        v.postcode.zetFout('Buiten ons werkgebied.'); return;
      }
      v.postcode.zetFout(null);
      // Straat en plaats invullen, tenzij iemand ze zelf al heeft getypt.
      if (r.straat && (!v.straat.invoer.value || v.straat.invoer.value === autoStraat)) { v.straat.invoer.value = autoStraat = r.straat; v.straat.zetFout(null); }
      if (r.plaats && (!v.plaats.invoer.value || v.plaats.invoer.value === autoPlaats)) { v.plaats.invoer.value = autoPlaats = r.plaats; v.plaats.zetFout(null); }
      if (r.lat != null) coord = { lat: r.lat, lon: r.lon };
      pcMelding.className = 'prt-pc-melding goed';
      pcMelding.replaceChildren(icoon('vink'), r.straat ? `${r.straat} ${nr}, ${r.plaats}` : `In ons werkgebied${r.regio ? ` (${r.regio})` : ''}`);
    } catch (e) {
      if (mijn !== pcNr) return;
      pcMelding.className = 'prt-pc-melding fout'; pcMelding.replaceChildren(e.message);
    }
  }
  const plan = () => { clearTimeout(pcTimer); pcTimer = setTimeout(controleerPostcode, 350); };
  v.postcode.invoer.addEventListener('input', plan);
  v.huisnummer.invoer.addEventListener('input', plan);
  v.postcode.invoer.addEventListener('blur', () => { const x = v.postcode.invoer.value.trim(); if (/^\d{4}[a-zA-Z]{2}$/.test(x)) v.postcode.invoer.value = `${x.slice(0, 4)} ${x.slice(4).toUpperCase()}`; });

  // Eerdere klant kiezen
  const zoek = h('input', { type: 'search', id: 'prt-eerder', placeholder: 'Zoek op naam, postcode of telefoon', autocomplete: 'off', 'aria-controls': 'prt-eerder-lijst' });
  const resultaten = h('ul', { class: 'prt-eerder-lijst', id: 'prt-eerder-lijst', 'aria-live': 'polite' });
  let zoekTimer = null, zoekNr = 0;
  async function zoekEerder() {
    const mijn = ++zoekNr;
    try {
      const lijst = await vraag(`/eindklanten?zoek=${encodeURIComponent(zoek.value.trim())}`);
      if (mijn !== zoekNr) return;
      resultaten.replaceChildren(...(lijst.length ? lijst.map(k => h('li', {}, h('button', { type: 'button', class: 'prt-eerder-knop', onclick: () => kiesKlant(k) },
        h('strong', {}, k.naam), h('span', { class: 'zacht' }, [adresRegel(k), k.telefoon].filter(Boolean).join(' · ') || 'geen adres')))) : [h('li', { class: 'zacht klein' }, zoek.value.trim() ? 'Geen eerdere klant gevonden.' : 'Nog geen eerdere klanten.')]));
    } catch (e) { resultaten.replaceChildren(h('li', { class: 'fout klein' }, e.message)); }
  }
  zoek.addEventListener('input', () => { clearTimeout(zoekTimer); zoekTimer = setTimeout(zoekEerder, 250); });
  const eerder = h('details', { class: 'prt-eerder', ontoggle: e => { if (e.currentTarget.open) { zoekEerder(); zoek.focus(); } } },
    h('summary', {}, icoon('persoon'), 'Kies een klant uit eerdere werkorders'),
    h('label', { for: 'prt-eerder', class: 'alleen-lezer' }, 'Eerdere klant zoeken'), zoek, resultaten);
  function kiesKlant(k) {
    v.naam.invoer.value = k.naam || ''; v.telefoon.invoer.value = k.telefoon || ''; v.email.invoer.value = k.email || '';
    if (soort !== 'werkplaats') {
      v.postcode.invoer.value = k.postcode ? k.postcode.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2') : ''; v.huisnummer.invoer.value = k.huisnummer || '';
      v.straat.invoer.value = autoStraat = k.straat || ''; v.plaats.invoer.value = autoPlaats = k.plaats || '';
      controleerPostcode();
    }
    Object.values(v).forEach(x => x.zetFout(null));
    eerder.open = false;
    toast(`${k.naam} ingevuld`);
    fietsBlok.querySelector('input')?.focus();
  }

  const klantSectie = h('section', { class: 'kaart prt-blok prt-sectie', 'aria-labelledby': 'prt-n-klant' },
    h('h2', { id: 'prt-n-klant' }, h('span', { class: 'prt-nr' }, '2'), 'Klant'),
    eerder, v.naam, h('div', { class: 'prt-twee' }, v.telefoon, v.email), adresBlok);

  // ---- Fietsen ----
  const fietsBlok = h('ol', { class: 'prt-fietsinvoer' });
  const fietsMelding = h('p', { class: 'v2-veld-fout', role: 'alert' });
  const fietsRijen = [];
  function voegFietsToe(f = {}) {
    if (fietsRijen.length >= 10) return toast('Hooguit tien fietsen per werkorder', { soort: 'let-op' });
    const r = {
      merk: veld({ label: 'Merk', naam: 'merk', maxlength: 80, autocomplete: 'off', waarde: f.merk || '' }),
      model: veld({ label: 'Model', naam: 'model', maxlength: 80, autocomplete: 'off', waarde: f.model || '' }),
      type: veld({ label: 'Soort fiets', naam: 'type', type: 'select', opties: FIETSTYPES.map(t => ({ waarde: t, tekst: t || 'Kies...' })), waarde: f.type || '' }),
      klacht: veld({ label: 'Wat moet er gebeuren?', naam: 'klacht', type: 'textarea', rows: 2, verplicht: true, maxlength: 2000, waarde: f.klacht || '' }),
    };
    // Merk, model en soort zijn niet verplicht; zonder "(niet verplicht)" blijft de rij rustig.
    [r.merk, r.model, r.type].forEach(x => x.querySelector('.v2-optioneel')?.remove());
    const titelEl = h('h3', { class: 'prt-fiets-titel' });
    const weg = h('button', { type: 'button', class: 'mini prt-fiets-weg', onclick: () => {
      if (fietsRijen.length === 1) return toast('Er moet minstens één fiets in', { soort: 'let-op' });
      fietsRijen.splice(fietsRijen.indexOf(r), 1); r.el.remove(); nummer(); fietsRijen.at(-1)?.merk.invoer.focus();
    } }, icoon('kruis'), h('span', {}, 'Weghalen'));
    r.el = h('li', { class: 'prt-fietsrij' }, h('div', { class: 'prt-fiets-boven' }, titelEl, weg),
      h('div', { class: 'prt-drie' }, r.merk, r.model, r.type), r.klacht);
    r.titel = titelEl; r.weg = weg;
    fietsRijen.push(r); fietsBlok.append(r.el); nummer();
    return r;
  }
  function nummer() {
    fietsRijen.forEach((r, i) => { r.titel.textContent = `Fiets ${i + 1}`; r.weg.hidden = fietsRijen.length === 1; r.weg.setAttribute('aria-label', `Fiets ${i + 1} weghalen`); });
    plusKnop.disabled = fietsRijen.length >= 10;
  }
  const plusKnop = h('button', { type: 'button', class: 'prt-plusfiets', onclick: () => voegFietsToe().merk.invoer.focus() }, h('span', { 'aria-hidden': 'true' }, '+'), 'Nog een fiets');
  const kopieKnop = h('button', { type: 'button', class: 'prt-plusfiets', onclick: () => {
    const laatste = fietsRijen.at(-1);
    voegFietsToe({ merk: laatste.merk.invoer.value, model: laatste.model.invoer.value, type: laatste.type.invoer.value, klacht: laatste.klacht.invoer.value }).klacht.invoer.focus();
  } }, 'Kopie van de vorige');
  voegFietsToe();
  const fietsSectie = h('section', { class: 'kaart prt-blok prt-sectie', 'aria-labelledby': 'prt-n-fietsen' },
    h('h2', { id: 'prt-n-fietsen' }, h('span', { class: 'prt-nr' }, '3'), 'Fietsen'), fietsBlok, fietsMelding, h('div', { class: 'rij' }, plusKnop, kopieKnop));

  // ---- Overig ----
  const kenmerk = veld({ label: 'Jullie kenmerk of ordernummer', naam: 'kenmerk', maxlength: 60, autocomplete: 'off', hulp: 'Staat op de lijst, in de export en is doorzoekbaar.' });
  const opmerking = veld({ label: 'Opmerking voor IkMaakJeFiets', naam: 'opmerking', type: 'textarea', rows: 3, maxlength: 2000, hulp: 'Bijvoorbeeld waar de fiets staat of wie de sleutel heeft. De klant ziet dit niet.' });
  const fastLane = h('input', { type: 'checkbox', id: 'prt-fast', name: 'fast_lane' });
  const fastBlok = h('div', { class: 'prt-fastlane' }, h('label', { for: 'prt-fast', class: 'vink' }, fastLane, icoon('bliksem'), h('strong', {}, 'Fast Lane')),
    h('p', { class: 'zacht klein' }, 'Met voorrang ingepland. De toeslag volgens jullie afspraak met IkMaakJeFiets.'));
  const fastUit = h('p', { class: 'zacht klein', hidden: true }, 'Fast Lane is op dit adres niet mogelijk.');
  function pasFastLaneAan() { const mag = soort === 'werkplaats' || fastLaneMogelijk; fastBlok.hidden = !mag; fastUit.hidden = mag; if (!mag) fastLane.checked = false; }
  const kiezer = bestandskiezer({ uploadUrl: `/api/partner/upload?concept=${encodeURIComponent(concept)}`, tekst: "Foto's of bestanden toevoegen",
    opVerwijder: b => vraag(`/upload/${b.id}?concept=${encodeURIComponent(concept)}`, { method: 'DELETE' }) });
  const overigSectie = h('section', { class: 'kaart prt-blok prt-sectie', 'aria-labelledby': 'prt-n-overig' },
    h('h2', { id: 'prt-n-overig' }, h('span', { class: 'prt-nr' }, '4'), 'Kenmerk, foto\'s en opmerking'),
    h('div', { class: 'prt-twee prt-overig' }, h('div', {}, kenmerk, opmerking, fastBlok, fastUit),
      h('div', {}, h('p', { class: 'prt-label' }, "Foto's"), h('p', { class: 'zacht klein' }, 'Een foto van de schade of het framenummer helpt de monteur. Foto, video of pdf.'), kiezer)));

  function pasSoortAan() {
    const werkplaats = soort === 'werkplaats';
    adresBlok.hidden = werkplaats;
    v.telefoon.querySelector('.v2-optioneel')?.remove();
    v.naam.querySelector('.v2-optioneel')?.remove();
    if (werkplaats) {
      v.telefoon.querySelector('label').append(h('span', { class: 'v2-optioneel' }, ' (niet verplicht)'));
      v.naam.querySelector('label').append(h('span', { class: 'v2-optioneel' }, ' (niet verplicht)'));
    }
    v.naam.querySelector('.v2-veld-hulp')?.remove();
    if (werkplaats) v.naam.querySelector('label').after(h('p', { class: 'v2-veld-hulp' }, `Leeg laten als de fiets van ${ik.partner_naam} zelf is.`));
    v.telefoon.invoer.required = !werkplaats; v.naam.invoer.required = !werkplaats;
    ['postcode', 'huisnummer', 'straat', 'plaats'].forEach(k => v[k].zetFout(null));
    pasFastLaneAan();
  }

  // ---- Indienen ----
  const melding = h('div', { class: 'melding fout', role: 'alert', hidden: true });
  const knop = h('button', { type: 'submit', class: 'primair prt-indienen' }, 'Werkorder indienen');
  const samenvatting = h('p', { class: 'zacht prt-samen', 'aria-live': 'polite' });
  const werkSamen = () => { samenvatting.textContent = `${fietsRijen.length} ${fietsRijen.length === 1 ? 'fiets' : 'fietsen'} · ${SOORTEN[soort].tekst}`; };

  function controleer() {
    const f = {}, w = k => v[k].invoer.value.trim();
    const opLocatie = soort !== 'werkplaats';
    if (opLocatie && !w('naam')) f.naam = 'Vul de naam van de klant in.';
    if (opLocatie && !w('telefoon')) f.telefoon = 'Vul het telefoonnummer van de klant in.';
    else if (w('telefoon') && w('telefoon').replace(/\D/g, '').length < 9) f.telefoon = 'Dit telefoonnummer klopt niet.';
    if (w('email') && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(w('email'))) f.email = 'Dit e-mailadres klopt niet.';
    if (opLocatie) {
      if (!PC.test(w('postcode'))) f.postcode = 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.';
      if (!w('huisnummer')) f.huisnummer = 'Vul het huisnummer in.';
      if (!w('straat')) f.straat = 'Vul de straat in.';
      if (!w('plaats')) f.plaats = 'Vul de plaats in.';
    }
    return f;
  }
  const form = h('form', { novalidate: true, class: 'prt-formulier', oninput: werkSamen, onsubmit: async e => {
    e.preventDefault();
    melding.hidden = true;
    let fout = zetVeldfouten(v, controleer());
    let fietsFout = false;
    for (const r of fietsRijen) {
      const leegKlacht = !r.klacht.invoer.value.trim();
      r.klacht.zetFout(leegKlacht ? 'Vertel wat er moet gebeuren.' : null);
      if (leegKlacht && !fout && !fietsFout) r.klacht.invoer.focus();
      fietsFout ||= leegKlacht;
    }
    if (fout || fietsFout) return;
    await metKnop(knop, async () => {
      const werkplaats = soort === 'werkplaats';
      const body = {
        soort, concept, kenmerk: kenmerk.invoer.value.trim(), opmerking: opmerking.invoer.value.trim(), fast_lane: fastLane.checked && !fastBlok.hidden,
        klant: { naam: v.naam.invoer.value.trim(), telefoon: v.telefoon.invoer.value.trim(), email: v.email.invoer.value.trim() },
        adres: werkplaats ? {} : { postcode: v.postcode.invoer.value.trim(), huisnummer: v.huisnummer.invoer.value.trim(), straat: v.straat.invoer.value.trim(), plaats: v.plaats.invoer.value.trim(), ...(coord || {}) },
        fietsen: fietsRijen.map(r => ({ merk: r.merk.invoer.value.trim(), model: r.model.invoer.value.trim(), type: r.type.invoer.value, klacht: r.klacht.invoer.value.trim() })),
      };
      try {
        const uit = await vraag('/werkorders', { body });
        toast(`Werkorder ${uit.nummer} is ingediend`);
        scherm.replaceChildren(gelukt(uit, body));
        window.scrollTo(0, 0);
      } catch (err) {
        const velden = err.velden || {};
        let bij = zetVeldfouten(v, velden);
        fietsRijen.forEach((r, i) => { if (velden[`klacht_${i}`]) { r.klacht.zetFout(velden[`klacht_${i}`]); if (!bij) r.klacht.invoer.focus(); bij = true; } });
        if (!bij) { melding.textContent = err.message; melding.hidden = false; melding.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      }
    }, 'Indienen...');
  } },
  melding,
  h('section', { class: 'kaart prt-blok prt-sectie', 'aria-labelledby': 'prt-n-soort' }, h('h2', { id: 'prt-n-soort' }, h('span', { class: 'prt-nr' }, '1'), 'Hoe gaat de reparatie?'), soortKaarten),
  h('div', { class: 'prt-nieuw-raster' }, klantSectie, fietsSectie),
  overigSectie,
  h('div', { class: 'prt-indienbalk' }, samenvatting, h('div', { class: 'rij' }, link('/partner', { class: 'knop' }, 'Annuleren'), knop)));

  // Wie op Enter drukt in een gewoon veld, verstuurt niet per ongeluk een half formulier.
  form.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && e.target.type !== 'radio') e.preventDefault(); });

  scherm.append(h('div', { class: 'prt-paginakop' }, h('div', {}, link('/partner', { class: 'prt-terug' }, '‹ Overzicht'), h('h1', {}, 'Nieuwe werkorder'),
    h('p', { class: 'zacht' }, 'Vul in wat je weet; kantoor neemt de werkorder binnen een werkdag in behandeling.'))), form);
  pasSoortAan(); werkSamen();
  if (vooraf?.adres?.postcode) controleerPostcode();
  setTimeout(() => (vooraf ? fietsRijen[0].merk.invoer : v.naam.invoer).focus({ preventScroll: true }));
  return scherm;

  function gelukt(uit, body) {
    const zelfde = { soort: body.soort, klant: body.klant, adres: body.adres, coord, fastLaneMogelijk };
    return h('div', { class: 'prt-gelukt' },
      h('section', { class: 'held' }, h('p', { class: 'oogje' }, 'Ingediend'), h('h1', {}, uit.nummer),
        h('p', {}, `${body.fietsen.length === 1 ? 'De werkorder' : `De werkorder met ${body.fietsen.length} fietsen`} voor ${body.klant.naam || ik.partner_naam} staat bij kantoor. Je ziet hem meteen in je lijst.`),
        uit.aantal_bijlagen ? h('p', {}, `${uit.aantal_bijlagen} ${uit.aantal_bijlagen === 1 ? 'bestand' : 'bestanden'} meegestuurd.`) : null),
      h('div', { class: 'kaart prt-blok prt-verder' }, h('h2', {}, 'Wat nu?'),
        h('div', { class: 'prt-verder-knoppen' },
          h('button', { type: 'button', class: 'primair', onclick: () => { scherm.replaceWith(nieuweWerkorder(ik, zelfde)); } }, h('span', { 'aria-hidden': 'true' }, '+'), body.soort === 'werkplaats' ? 'Nog een, zelfde klant' : 'Nog een, zelfde adres'),
          h('button', { type: 'button', onclick: () => { scherm.replaceWith(nieuweWerkorder(ik, { soort: body.soort })); } }, 'Nog een, andere klant'),
          link(`/partner/werkorders/${uit.id}`, { class: 'knop' }, 'Bekijk de werkorder'),
          link('/partner', { class: 'knop' }, 'Naar het overzicht'))));
  }
}
