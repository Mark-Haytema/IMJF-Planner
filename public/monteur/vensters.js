// Monteur-app (v0.15), de bladen die van onderaf in beeld schuiven: de akkoordverklaring met handtekening,
// een vraag met snelle keuzes (niet gelukt, opgehaald), een bevestiging, en het kiezen van een foto.
import { h, api, icoon, alertje, acties } from './kern.js';

/** Een blad van onderaf: kop met een sluitknop, daaronder de inhoud. Sluiten haalt het blad weg. */
function blad(titel, klasse = '') {
  const dlg = h('dialog', { class: `m-blad ${klasse}`.trim() });
  dlg.append(h('div', { class: 'm-bladkop' }, h('h2', {}, titel),
    h('button', { type: 'button', class: 'm-sluit', 'aria-label': 'Sluiten', onclick: () => dlg.close() }, icoon('kruis'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  return dlg;
}

// ---- Handtekening ---------------------------------------------------------------------------------
// De klant tekent met de vinger (of de muis) op een bescheiden tekenvlak van 600 bij 200 punten. De server neemt
// hooguit 80.000 tekens aan; hier is de grens de helft, zodat een bewaarde afmelding zonder bereik klein blijft.
const MAX_HANDTEKENING = 40_000;
function tekenvlak() {
  const doek = h('canvas', { width: 600, height: 200, class: 'm-tekenvlak', role: 'img', 'aria-label': 'Tekenvlak: hier zet de klant een handtekening' });
  const pen = doek.getContext('2d');
  const hint = h('span', { class: 'm-tekenhint', 'aria-hidden': 'true' }, 'Teken hier met je vinger');
  const wisKnop = h('button', { type: 'button', class: 'm-wis', disabled: true, onclick: () => wis() }, 'Wissen');
  let leeg = true, vinger = null, vorige = null, midden = null;
  const stijl = () => { pen.strokeStyle = pen.fillStyle = '#141414'; pen.lineWidth = 4.5; pen.lineCap = pen.lineJoin = 'round'; };
  const plek = e => { const r = doek.getBoundingClientRect(); return { x: (e.clientX - r.left) * doek.width / r.width, y: (e.clientY - r.top) * doek.height / r.height }; };
  function wis() { pen.clearRect(0, 0, doek.width, doek.height); leeg = true; wisKnop.disabled = true; hint.hidden = false; }
  function begin(e) {
    if (vinger != null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    vinger = e.pointerId;
    try { doek.setPointerCapture(e.pointerId); } catch { /* niet elk toestel kan dit; tekenen werkt ook zonder */ }
    vorige = midden = plek(e);
    stijl();
    // Een tik zonder beweging is een punt (de punt op de i).
    pen.beginPath(); pen.arc(vorige.x, vorige.y, pen.lineWidth / 2, 0, Math.PI * 2); pen.fill();
    leeg = false; wisKnop.disabled = false; hint.hidden = true;
  }
  function lijn(e) {
    if (e.pointerId !== vinger) return;
    e.preventDefault();
    // De tussenliggende punten die de browser heeft samengevoegd tekenen we mee: dat geeft een vloeiende lijn.
    for (const stap of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      const p = plek(stap), m = { x: (vorige.x + p.x) / 2, y: (vorige.y + p.y) / 2 };
      stijl();
      pen.beginPath(); pen.moveTo(midden.x, midden.y); pen.quadraticCurveTo(vorige.x, vorige.y, m.x, m.y); pen.stroke();
      vorige = p; midden = m;
    }
  }
  function eind(e) {
    if (e.pointerId !== vinger) return;
    if (vorige && midden) { stijl(); pen.beginPath(); pen.moveTo(midden.x, midden.y); pen.lineTo(vorige.x, vorige.y); pen.stroke(); }
    vinger = null;
  }
  doek.addEventListener('pointerdown', begin);
  doek.addEventListener('pointermove', lijn);
  for (const soort of ['pointerup', 'pointercancel']) doek.addEventListener(soort, eind);
  // Extra slot op de deur voor toestellen die touch-action niet volgen: tijdens het tekenen schuift de pagina niet mee.
  for (const soort of ['touchstart', 'touchmove']) doek.addEventListener(soort, e => e.preventDefault(), { passive: false });
  /** De handtekening als PNG op wit, of null als er niet getekend is. Te groot: een maat kleiner; lukt niets, dan { teGroot: true }. */
  function data() {
    if (leeg) return null;
    for (const breedte of [600, 480, 360, 270]) {
      const kopie = Object.assign(document.createElement('canvas'), { width: breedte, height: Math.round(breedte / 3) });
      const k = kopie.getContext('2d');
      k.fillStyle = '#FFFFFF'; k.fillRect(0, 0, kopie.width, kopie.height);
      k.drawImage(doek, 0, 0, kopie.width, kopie.height);
      const png = kopie.toDataURL('image/png');
      if (png.startsWith('data:image/png;base64,') && png.length <= MAX_HANDTEKENING) return png;
    }
    return { teGroot: true };
  }
  const el = h('div', { class: 'm-teken' },
    h('div', { class: 'm-tekenkop' }, h('span', {}, 'Handtekening van de klant'), wisKnop),
    h('div', { class: 'm-tekenveld' }, doek, hint));
  return { el, data };
}

/** Akkoordverklaring: de monteur geeft de telefoon aan de klant, die bevestigt dat het werk gedaan is, zijn naam
 *  invult, het vinkje zet en (als hij wil) tekent. Naam en vinkje zijn verplicht, de handtekening niet. */
export function akkoordVenster(s, verplicht) {
  const jaNee = vraagTekst => {
    let waarde = true;
    const ja = h('button', { type: 'button', 'aria-pressed': 'true' }, 'Ja'), nee = h('button', { type: 'button', 'aria-pressed': 'false' }, 'Nee');
    // Bij "Nee" hoort uitleg: het veld voor de toelichting komt dan vanzelf in beeld.
    const zet = v => { waarde = v; ja.setAttribute('aria-pressed', String(v)); nee.setAttribute('aria-pressed', String(!v)); if (!v) erbij.toelichting.toon(false); };
    ja.onclick = () => zet(true); nee.onclick = () => zet(false);
    return { el: h('div', { class: 'm-janee' }, h('div', { class: 'm-vraag' }, vraagTekst), h('div', { class: 'm-keus', role: 'group', 'aria-label': vraagTekst }, ja, nee)), waarde: () => waarde };
  };
  const afleveren = s.soort === 'afleveren';
  const uitgevoerd = jaNee(afleveren ? 'Is de fiets compleet afgeleverd?' : 'Zijn de afgesproken werkzaamheden volledig uitgevoerd?'), werkt = jaNee('Functioneert de fiets naar behoren?');
  const toelichting = h('textarea', { rows: 2 }), naam = h('input', { autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done' }), akkoord = h('input', { type: 'checkbox' }), notitie = h('textarea', { rows: 2 }), fout = h('div', { role: 'alert' });
  const teken = tekenvlak();
  const dlg = blad(`Klaar bij ${s.klant_naam}`, 'm-akkoord');
  // De twee velden die meestal leeg blijven (toelichting van de klant, notitie van de monteur) staan achter een knop,
  // zodat het blad kort blijft: vragen, naam, handtekening, vinkje en Afronden.
  const erbijRij = h('div', { class: 'm-erbijrij' });
  const maakErbij = (knopTekst, kop, veld) => {
    const vak = h('label', { hidden: true }, kop, veld);
    const knop = h('button', { type: 'button', class: 'm-erbij', onclick: () => toon(true) }, knopTekst);
    function toon(metFocus) { vak.hidden = false; knop.remove(); erbijRij.hidden = !erbijRij.childElementCount; if (metFocus) veld.focus(); }
    erbijRij.append(knop);
    return { vak, toon };
  };
  const erbij = {
    toelichting: maakErbij('+ Toelichting klant', 'Toelichting van de klant (mag leeg blijven)', toelichting),
    notitie: maakErbij('+ Notitie kantoor', 'Notitie voor kantoor (van de monteur, mag leeg blijven)', notitie),
  };
  const stuur = metAkkoord => {
    let handtekening = null;
    if (metAkkoord) {
      if (!naam.value.trim() || !akkoord.checked) return fout.replaceChildren(h('div', { class: 'melding fout' }, 'Vul de naam in en zet het vinkje bij de verklaring.'));
      handtekening = teken.data();
      if (handtekening?.teGroot) return fout.replaceChildren(h('div', { class: 'melding fout' }, 'De handtekening is te groot om te versturen. Tik op Wissen en laat de klant opnieuw tekenen, of rond af zonder handtekening.'));
    }
    dlg.close();
    acties.doe(`/monteur/stop/${s.id}/klaar`, { notitie: notitie.value, ...(metAkkoord ? { akkoord: { uitgevoerd: uitgevoerd.waarde(), werkt: werkt.waarde(), toelichting: toelichting.value, naam: naam.value, verklaard: true, ...(handtekening ? { handtekening } : {}) } } : {}) });
  };
  dlg.append(
    h('p', { class: 'zacht m-bladuitleg' }, 'Geef de telefoon even aan de klant.'),
    uitgevoerd.el, werkt.el,
    erbij.toelichting.vak,
    h('label', {}, 'Naam van de klant', naam),
    teken.el,
    h('label', { class: 'vink' }, akkoord, h('span', {}, afleveren ? 'Ik verklaar dat de fiets is afgeleverd en bij oplevering goed werkt. Zichtbare gebreken of opmerkingen staan hierboven.' : 'Ik verklaar dat de reparatie naar behoren is uitgevoerd en dat de fiets bij oplevering goed werkt. Zichtbare gebreken of opmerkingen staan hierboven.')),
    erbij.notitie.vak, erbijRij, fout,
    h('div', { class: 'm-bladknoppen' },
      h('button', { type: 'button', class: 'primair', onclick: () => stuur(true) }, 'Afronden'),
      verplicht ? null : h('button', { type: 'button', onclick: () => stuur(false) }, 'Afronden zonder verklaring')));
  dlg.showModal();
}

/** Een vraag met een tekstveld en snelle keuzes: grote knoppen, goed te bedienen met een duim. */
export function vraag({ titel, hulp, knop, keuzes = [], verplicht = false, klaar }) {
  const tekst = h('textarea', { rows: 3, 'aria-label': hulp });
  const fout = h('div', { role: 'alert' });
  const dlg = blad(titel);
  dlg.append(h('p', { class: 'zacht m-bladuitleg' }, hulp),
    keuzes.length ? h('div', { class: 'snelkeuze' }, keuzes.map(k => h('button', { type: 'button', 'aria-pressed': 'false', onclick: e => { tekst.value = k; dlg.querySelectorAll('.snelkeuze button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, k))) : null,
    tekst, fout,
    h('div', { class: 'm-bladknoppen' },
      h('button', { type: 'button', class: 'primair', onclick: () => { const v = tekst.value.trim(); if (verplicht && !v) return fout.replaceChildren(h('div', { class: 'melding fout' }, 'Kies of typ een reden.')); dlg.close(); klaar(v); } }, knop),
      h('button', { type: 'button', onclick: () => dlg.close() }, 'Terug')));
  dlg.showModal();
}

/** Een korte bevestiging. Geeft true terug als de monteur doorzet, false bij terug of sluiten. */
export function bevestig({ titel, tekst, ja, nee = 'Terug' }) {
  return new Promise(klaar => {
    let antwoord = false;
    const dlg = blad(titel);
    dlg.append(h('p', { class: 'm-bladuitleg' }, tekst),
      h('div', { class: 'm-bladknoppen' },
        h('button', { type: 'button', class: 'primair', onclick: () => dlg.close() }, nee),
        h('button', { type: 'button', class: 'gevaar', onclick: () => { antwoord = true; dlg.close(); } }, ja)));
    dlg.addEventListener('close', () => klaar(antwoord));
    dlg.showModal();
  });
}

/** Foto bij een stop: het toestel verkleint de foto tot hooguit 1280 punten breed of hoog voor het versturen. */
export function kiesFoto(stopId) {
  const kies = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none' });
  kies.addEventListener('change', async () => {
    const bestand = kies.files[0];
    kies.remove();
    if (!bestand) return;
    try {
      const adres = URL.createObjectURL(bestand);
      const beeld = await new Promise((ok, fout) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fout; i.src = adres; });
      const schaal = Math.min(1, 1280 / Math.max(beeld.naturalWidth, beeld.naturalHeight));
      const doek = Object.assign(document.createElement('canvas'), { width: Math.round(beeld.naturalWidth * schaal), height: Math.round(beeld.naturalHeight * schaal) });
      doek.getContext('2d').drawImage(beeld, 0, 0, doek.width, doek.height);
      URL.revokeObjectURL(adres);
      await api(`/monteur/stop/${stopId}/foto`, { body: { data: doek.toDataURL('image/jpeg', 0.72) } });
      alertje('Foto verstuurd.');
    } catch (e) { alert(e.status ? e.message : 'De foto kon niet worden verstuurd. Probeer het opnieuw zodra je bereik hebt.'); }
    acties.laad();
  });
  document.body.append(kies);
  kies.click();
}
