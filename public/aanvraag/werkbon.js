// De werkbon: het kaartje dat op het aanvraagformulier meeloopt en zich vult met wat de klant kiest, in stap 4 het
// overzicht ís, na het versturen het aanvraagnummer en de stempel "Ontvangen" krijgt, en op de statuspagina de stand toont.
//
//   const bon = maakWerkbon();
//   bon.zet({
//     titel: 'Jouw werkbon', nummer: 'A-10021' | null, nummerLeeg: 'Concept',
//     rijen: [{ sleutel: 'service', icoon: 'locatie', label: 'Service', waarde: 'Bij jou op locatie', sub: 'Fast Lane',
//               leeg: 'nog kiezen', stap: 0 }],
//     prijs: { regels: [{ tekst: 'Voorrijkosten', bedrag: '€ 24,95', korting: false }], totaal: { tekst, bedrag }, uitleg } | null,
//     stempel: { tekst: 'Concept', soort: 'concept' | 'echt' | 'eind', slaan: false },
//     wijzig: { tekst: 'Wijzig', namen: ['Service', 'Fiets', ...], op: stap => ... } | null,   (stap 4: een kopje met Wijzig per stap)
//   });
//   ergens.append(bon.el);
//
// Alle teksten komen als tekst het scherm in (h() uit /gedeeld.js); een rij zonder waarde toont `leeg` als stippellijn.
// Een rij die net is ingevuld licht kort op, de stempel slaat één keer (alleen als de bezoeker beweging toestaat: de
// opmaak staat onder "== v2 aanvraag ==" in stijl.css).
import { h, icoon } from '/gedeeld.js';

export function maakWerkbon() {
  const el = h('article', { class: 'bon' });
  let gevuld = new Set();     // sleutels van de rijen die bij de vorige keer een waarde hadden
  let eerste = true;

  function zet({ titel, nummer = null, nummerLeeg = '', rijen = [], prijs = null, stempel = null, wijzig = null } = {}) {
    el.setAttribute('aria-label', titel);
    const nu = new Set();
    const maakRij = r => {
      const heeft = !!r.waarde;
      if (heeft) nu.add(r.sleutel);
      const vers = heeft && !eerste && !gevuld.has(r.sleutel);
      return h('div', { class: `bon-rij${heeft ? '' : ' leeg'}${vers ? ' vers' : ''}` },
        h('dt', {}, icoon(r.icoon || 'info'), h('span', {}, r.label)),
        h('dd', {}, h('span', { class: 'bon-waarde' }, heeft ? r.waarde : r.leeg || ''), heeft && r.sub ? h('span', { class: 'bon-sub' }, r.sub) : null));
    };
    const alle = rijen.filter(Boolean);
    let lijst;
    if (wijzig) {
      // Stap 4: de rijen per stap bij elkaar, met een kopje en Wijzig.
      const groepen = [];
      for (const r of alle) { if (groepen.at(-1)?.stap !== r.stap) groepen.push({ stap: r.stap, rijen: [] }); groepen.at(-1).rijen.push(r); }
      lijst = h('div', { class: 'bon-groepen' }, groepen.map(g => h('section', { class: 'bon-groep' },
        h('div', { class: 'bon-groep-kop' }, h('h3', {}, wijzig.namen?.[g.stap] || ''),
          g.stap != null ? h('button', { type: 'button', class: 'bon-wijzig', 'aria-label': `${wijzig.tekst}: ${wijzig.namen?.[g.stap] || ''}`, onclick: () => wijzig.op(g.stap) }, wijzig.tekst) : null),
        h('dl', { class: 'bon-rijen' }, g.rijen.map(maakRij)))));
    } else lijst = h('dl', { class: 'bon-rijen' }, alle.map(maakRij));
    const prijsDeel = prijs ? h('div', { class: 'bon-prijs' },
      prijs.regels?.length ? h('dl', { class: 'bon-prijsregels' }, prijs.regels.map(r => [h('dt', {}, r.tekst), h('dd', { class: r.korting ? 'korting' : '' }, r.bedrag)])) : null,
      prijs.totaal ? h('p', { class: 'bon-totaal' }, h('span', {}, prijs.totaal.tekst), h('strong', {}, prijs.totaal.bedrag)) : null,
      prijs.uitleg ? h('p', { class: 'bon-uitleg' }, prijs.uitleg) : null) : null;
    el.replaceChildren(...[
      h('span', { class: 'bon-gat', 'aria-hidden': 'true' }),
      h('header', { class: 'bon-kop' }, h('h2', { class: 'bon-titel' }, titel), h('p', { class: `bon-nr${nummer ? '' : ' leeg'}` }, nummer || nummerLeeg)),
      lijst,
      h('div', { class: 'bon-scheur', 'aria-hidden': 'true' }),
      prijsDeel,
      stempel ? h('div', { class: 'bon-voet' }, h('span', { class: `bon-stempel ${stempel.soort || 'concept'}${stempel.slaan ? ' slaat' : ''}` }, stempel.tekst)) : null].filter(Boolean));
    gevuld = nu; eerste = false;
  }
  return { el, zet };
}
