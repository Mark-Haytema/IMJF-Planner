// Monteur-app (v0.15), het tabblad Meer (komende dagen, navigatie-app, uitloggen) en het dagoverzicht
// ("Lekker gewerkt!" na het beëindigen van de dienst, "Mijn dag" tussendoor via Meer).
import { h, api, staat, acties, icoon, svg, alertje, lees, schrijf, NAVIGATIE, navKeuze, zetNavKeuze, inApp, cap, wachtrij, aantalStops, OPEN } from './kern.js';
import { bevestig } from './vensters.js';

let paneel = null;
export function bouwMeer(p) { paneel = p; }
export function wisMeer() { vooruit = null; for (const k of Object.keys(dagVakken)) delete dagVakken[k]; paneel?.replaceChildren(); }

// ---- De week vooruit --------------------------------------------------------------------------------
// Het antwoord blijft twee minuten geldig en staat ook op het toestel, zodat het zonder bereik zichtbaar blijft.
let vooruit = null;
async function haalVooruit() {
  if (vooruit && Date.now() - vooruit.tijd < 120000) return vooruit;
  try {
    const r = await api('/monteur/vooruit');
    vooruit = { dagen: r.dagen || [], tijd: Date.now(), bewaard: false };
    schrijf('imjf-vooruit', { dagen: vooruit.dagen, tijd: vooruit.tijd });
  } catch (e) {
    if (e.status === 401) { acties.toonLogin(); return null; }
    const oud = lees('imjf-vooruit');
    // Een bewaarde vooruitblik is bruikbaar zolang hij van vandaag is.
    if (!oud?.dagen || new Date(oud.tijd).toDateString() !== new Date().toDateString()) return null;
    return { dagen: oud.dagen, tijd: oud.tijd, bewaard: true };
  }
  return vooruit;
}
const WEEKDAG = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const waar = rit => rit.regio || (rit.plaatsen || []).join(', ') || '';
const ritRegel = rit => `${aantalStops(rit.stops)}${rit.start ? ` · start ${rit.start}` : ''}`;
const ritLabel = rit => h('span', { class: `label ${rit.definitief ? 'goed' : ''}` }, rit.definitief ? 'Definitief' : 'Voorlopig');

function dagRij(dag) {
  const d = new Date(`${dag.datum}T12:00:00Z`);
  const blok = h('div', { class: 'm-datum', 'aria-hidden': 'true' }, h('span', {}, WEEKDAG[d.getUTCDay()]), h('b', {}, d.getUTCDate()));
  const lezer = h('span', { class: 'alleen-lezer' }, `${dag.datum_tekst}: `);
  if (dag.rit) {
    return h('li', {}, blok, h('div', { class: 'm-dagtekst' }, lezer, h('strong', {}, ritRegel(dag.rit)), waar(dag.rit) ? h('span', { class: 'zacht' }, waar(dag.rit)) : null),
      h('div', { class: 'm-daglabels' }, ritLabel(dag.rit), dag.afwezig ? h('span', { class: 'label let-op' }, 'Afwezig gemeld') : null));
  }
  return h('li', { class: 'm-rustdag' }, blok, h('div', { class: 'm-dagtekst' }, lezer, h('span', { class: 'zacht' }, dag.afwezig ? 'Afwezig' : 'Vrij')),
    dag.afwezig ? h('div', { class: 'm-daglabels' }, h('span', { class: 'label let-op' }, 'Afwezig')) : null);
}

// ---- Het tabblad Meer -------------------------------------------------------------------------------
export function openMeer(sub) {
  if (!paneel) return;
  if (sub === 'dag') return tekenDagScherm();
  const dagen = h('ul', { class: 'm-dagen' }, h('li', { class: 'zacht m-dagenleeg' }, 'De komende dagen worden geladen...'));
  const keuze = navKeuze();
  const nav = h('div', { class: 'm-keus m-radio', role: 'radiogroup', 'aria-labelledby': 'kop-navigatie' }, NAVIGATIE.map(([code, naam]) =>
    h('label', {}, h('input', { type: 'radio', name: 'navigatie', value: code, checked: code === keuze, onchange: () => {
      zetNavKeuze(code);
      acties.tekenVandaag();
      alertje(`Navigeren gaat voortaan met ${naam}.`);
    } }), h('span', {}, naam))));
  const rij = (beeld, tekst, actie, klasse = '') => h('li', {}, h('button', { type: 'button', class: klasse, onclick: actie }, icoon(beeld), h('span', {}, tekst), icoon('rechts', 'm-chevron')));
  paneel.replaceChildren(
    h('div', { class: 'm-tabkop' }, h('h1', {}, 'Meer')),
    h('section', { class: 'kaart m-vak', 'aria-labelledby': 'kop-komend' }, h('h2', { id: 'kop-komend' }, 'Komende dagen'), dagen),
    h('section', { class: 'kaart m-vak', 'aria-labelledby': 'kop-navigatie' }, h('h2', { id: 'kop-navigatie' }, 'Navigeren met'), nav,
      h('p', { class: 'zacht klein m-vakuitleg' }, 'Elke knop "Navigeer" opent de app die je hier kiest.')),
    h('ul', { class: 'kaart m-menu' },
      rij('cijfers', 'Mijn dag in cijfers', () => acties.naarTab('meer', 'dag')),
      inApp ? rij('pin', 'Adres van de planner', naarAdresscherm) : null,
      rij('uit', 'Uitloggen', uitloggen, 'm-rood')),
    staat.vandaag?.naam ? h('p', { class: 'zacht klein m-voet' }, `Ingelogd als ${staat.vandaag.naam}`) : null);
  haalVooruit().then(v => {
    if (!dagen.isConnected) return;
    if (!v) return dagen.replaceChildren(h('li', { class: 'zacht m-dagenleeg' }, 'De komende dagen zijn nu niet op te halen. Probeer het opnieuw zodra je bereik hebt.'));
    dagen.replaceChildren(...v.dagen.map(dagRij));
    if (v.bewaard) dagen.append(h('li', { class: 'zacht klein m-dagenleeg' }, 'Geen verbinding: dit is de stand van eerder vandaag.'));
    acties.naInhoud?.();
  });
}

async function uitloggen() {
  const n = wachtrij().length;
  if (n && !await bevestig({ titel: 'Toch uitloggen?', tekst: n === 1 ? 'Er wacht nog 1 melding op verbinding. Die blijft op deze telefoon staan en wordt pas verstuurd als je weer bent ingelogd.' : `Er wachten nog ${n} meldingen op verbinding. Ze blijven op deze telefoon staan en worden pas verstuurd als je weer bent ingelogd.`, ja: 'Toch uitloggen', nee: 'Ingelogd blijven' })) return;
  acties.uitloggen();
}

// Alleen in de app: terug naar het scherm waar het adres van de planner wordt ingevuld.
async function naarAdresscherm() {
  if (!await bevestig({ titel: 'Naar het adresscherm?', tekst: 'Je verlaat de route en gaat naar het scherm waar het adres van de planner staat. Tijdens een dienst stopt het delen van je locatie tot je weer bent ingelogd.', ja: 'Naar het adresscherm', nee: 'Hier blijven' })) return;
  try {
    const basis = cap?.getServerUrl?.();
    if (!basis || typeof basis !== 'string') throw new Error('het adres van de app is niet bekend');
    location.href = `${basis.replace(/\/+$/, '')}/index.html#adres`;
  } catch (e) {
    console.warn('Het adresscherm kan niet worden geopend:', e);
    alertje('Het adresscherm kan hier niet worden geopend. Sluit de app helemaal af en tik bij het opstarten op "Ander adres".', 'let-op');
  }
}

// ---- Het dagoverzicht -------------------------------------------------------------------------------
// Eén blok per soort (na de dienst, of tussendoor) dat blijft bestaan en zichzelf hooguit eens per halve minuut
// ververst; zo knippert het niet als Vandaag elke minuut opnieuw wordt getekend.
const dagVakken = {};
export function dagoverzicht(na, vers = false) {
  const vak = dagVakken[na ? 'na' : 'nu'] ||= { el: h('div', { class: 'm-dagoverzicht' }), tijd: 0, d: null, morgen: undefined, mislukt: false };
  if (vers || Date.now() - vak.tijd > 30000) { vak.tijd = Date.now(); vulDag(vak, na); }
  if (!vak.el.childNodes.length) tekenDag(vak, na);
  return vak.el;
}
async function vulDag(vak, na) {
  const [dag, week] = await Promise.allSettled([api('/monteur/dagoverzicht'), haalVooruit()]);
  if (dag.status === 'rejected' && dag.reason?.status === 401) return acties.toonLogin();
  if (dag.status === 'fulfilled') { vak.d = dag.value; vak.mislukt = false; } else vak.mislukt = true;
  if (week.status === 'fulfilled' && week.value) vak.morgen = week.value.dagen[0] || null;
  tekenDag(vak, na);
  acties.naInhoud?.();
}
function sterren(score) {
  const n = Math.max(0, Math.min(5, Math.round(Number(score) || 0)));
  const el = h('span', { class: 'm-sterren', role: 'img', 'aria-label': `${n} van 5 sterren` });
  el.innerHTML = Array.from({ length: 5 }, (_, i) => svg('ster').replace('<svg ', `<svg class="${i < n ? 'aan' : 'uit'}" `)).join('');
  return el;
}
const uurTekst = min => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
const komma = getal => String(getal).replace('.', ',');

function tekenDag(vak, na) {
  const d = vak.d, v = staat.vandaag;
  // Zolang de cijfers er niet zijn (of zonder bereik): wat het toestel zelf al weet.
  const gedaan = d ? d.afgerond : v?.stops.filter(s => s.status === 'afgerond').length;
  const nietGelukt = d ? d.niet_gelukt : v?.stops.filter(s => s.status === 'niet_gelukt').length ?? 0;
  const open = d ? d.open : v?.stops.filter(s => OPEN.includes(s.status)).length ?? 0;
  const tegel = (waarde, tekst) => h('div', { class: 'm-tegel' }, h('b', {}, waarde ?? '–'), h('span', {}, tekst));
  const datum = d?.datum_tekst || v?.datum_tekst || '';
  const held = h('section', { class: 'held m-klaar' },
    h('p', { class: 'oogje' }, na ? 'Dienst beëindigd' : datum),
    na ? h('h1', {}, 'Lekker ', h('em', {}, 'gewerkt!')) : h('h1', { class: 'm-neutraal' }, 'Mijn dag'),
    na ? h('p', { class: 'm-klaardatum hoofd' }, datum) : null,
    h('div', { class: 'm-tegels' },
      tegel(gedaan, gedaan === 1 ? 'stop gedaan' : 'stops gedaan'),
      tegel(d ? d.op_tijd : null, 'op tijd'),
      tegel(d ? uurTekst(d.werk_min) : null, 'uur gewerkt')));
  const bij = [
    !na && open ? `Nog ${aantalStops(open)} te doen` : null,
    nietGelukt ? `${aantalStops(nietGelukt)} niet gelukt` : null,
    d?.fotos ? `${d.fotos} ${d.fotos === 1 ? 'foto' : "foto's"} gemaakt` : null,
  ].filter(Boolean);
  if (bij.length) held.append(h('p', { class: 'm-klaarbij' }, bij.join(' · ')));
  const delen = [held];
  if (vak.mislukt && !d) delen.push(h('div', { class: 'melding let-op' }, 'De cijfers van je dag komen zodra je weer bereik hebt.'));
  if (d?.beoordelingen?.length) {
    delen.push(h('section', { class: 'kaart m-vak', 'aria-labelledby': `kop-klanten-${na ? 'na' : 'nu'}` }, h('h2', { id: `kop-klanten-${na ? 'na' : 'nu'}` }, 'Wat klanten zeiden'),
      h('ul', { class: 'm-oordelen' }, d.beoordelingen.map(b => h('li', {}, sterren(b.score), h('div', {}, b.tekst ? h('p', {}, `“${b.tekst}”`) : null, h('span', { class: 'zacht' }, b.klant)))))));
  } else if (d?.laatste_30_dagen?.aantal > 0 && d.laatste_30_dagen.gemiddelde != null) {
    const g = d.laatste_30_dagen;
    delen.push(h('section', { class: 'kaart m-vak', 'aria-labelledby': `kop-klanten-${na ? 'na' : 'nu'}` }, h('h2', { id: `kop-klanten-${na ? 'na' : 'nu'}` }, 'Wat klanten zeiden'),
      h('div', { class: 'm-gemiddeld' }, h('b', {}, komma(g.gemiddelde)), h('div', {}, sterren(g.gemiddelde), h('span', { class: 'zacht' }, `gemiddeld uit ${g.aantal} ${g.aantal === 1 ? 'beoordeling' : 'beoordelingen'} in de laatste 30 dagen`)))));
  }
  if (vak.morgen !== undefined) {
    const m = vak.morgen;
    delen.push(h('section', { class: 'kaart m-vak m-morgen' },
      h('div', { class: 'm-morgenkop' }, h('h2', {}, 'Morgen'), m?.rit ? ritLabel(m.rit) : null),
      m?.rit ? [h('strong', {}, ritRegel(m.rit)), waar(m.rit) ? h('span', { class: 'zacht' }, waar(m.rit)) : null]
        : h('strong', {}, m?.afwezig ? 'Afwezig' : 'Vrij'),
      m?.rit && m.afwezig ? h('span', { class: 'label let-op' }, 'Afwezig gemeld') : null));
  }
  vak.el.replaceChildren(...delen);
}

function tekenDagScherm() {
  paneel.replaceChildren(
    h('a', { class: 'm-terug', href: '#meer' }, icoon('links'), 'Meer'),
    dagoverzicht(false, true));
}
