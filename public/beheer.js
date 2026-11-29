import { api, h, statusLabel, statusTekst, maakKaart, speld, merk, logoVan } from '/gedeeld.js';
let huis = null; // huisstijl uit Instellingen (naam, kleur, logo); komt binnen terwijl het scherm al wordt opgebouwd
const huisKlaar = merk().then(m => { huis = m; });

const app = document.getElementById('app'), balk = document.getElementById('balk');
const TABS = [['vandaag', 'Vandaag'], ['planning', 'Planning'], ['ritten', 'Ritten'], ['werkorders', 'Werkorders'], ['regios', "Regio's"], ['monteurs', 'Monteurs'], ['werksoorten', 'Werksoorten'], ['rapport', 'Rapportage'], ['berichten', 'Berichten'], ['meldingen', 'Meldingen'], ['gebruikers', 'Gebruikers'], ['instellingen', 'Instellingen'], ['systeem', 'Systeem']];
let ik = null, portaalUrl, ticketUrl = ''; // wie is er ingelogd: { naam, rol }
let tab = 'vandaag', datum = vandaag(), timer = null, kaart = null, laag = null, melding = null;
// Het kaartvlak blijft bestaan tussen verversingen; alleen de spelden worden opnieuw getekend.
const kaartEl = h('div', { class: 'kaartvlak' });

function vandaag() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date()); }
function plusDag(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
const dagNaam = d => new Date(d + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const naarMin = t => { const [u, m] = t.split(':').map(Number); return u * 60 + m; };
const naarTijd = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const veld = (tekst, el) => h('label', {}, tekst, el);

// Lijn-iconen voor het menu en de ronde knoppen: eigen tekeningen op een raster van 24, in de kleur van de tekst.
const ICOON = {
  vandaag: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/><circle cx="12" cy="15" r="1.3" fill="currentColor" stroke="none"/>',
  planning: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H14a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h5.5"/>',
  ritten: '<path d="M2.5 6.5h11v10h-11zM13.5 10h4l3.5 3v3.5h-7.5"/><circle cx="7" cy="17.5" r="1.9"/><circle cx="17" cy="17.5" r="1.9"/>',
  werkorders: '<rect x="5" y="4.5" width="14" height="16" rx="2.5"/><path d="M9 4.5v-1h6v1M9 10.5h6M9 14.5h6"/>',
  regios: '<path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.3"/>',
  monteurs: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/>',
  werksoorten: '<path d="M14.6 6.4a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a5.6 5.6 0 0 1-7.4 7.4l-6.6 6.6a2 2 0 0 1-2.9-2.9l6.6-6.6a5.6 5.6 0 0 1 7.4-7.4z"/>',
  rapport: '<path d="M4 20h16M7 20v-6M12 20V6M17 20v-9"/>',
  berichten: '<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5z"/>',
  meldingen: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
  gebruikers: '<circle cx="9" cy="8.5" r="3"/><path d="M3 19.5c0-3 2.6-5 6-5s6 2 6 5M16 5.8a3 3 0 0 1 0 5.4M17.5 14.8c2 .6 3.5 2.2 3.5 4.7"/>',
  instellingen: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  systeem: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
  portaal: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  telefoon: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
  uit: '<path d="M10 4H6a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 6 20h4M15 8l4 4-4 4M19 12H9"/>',
  vorige: '<path d="M14.5 6l-6 6 6 6"/>', volgende: '<path d="M9.5 6l6 6-6 6"/>', omhoog: '<path d="M6 14.5l6-6 6 6"/>', omlaag: '<path d="M6 9.5l6 6 6-6"/>', kruis: '<path d="M7 7l10 10M17 7L7 17"/>',
};
function icoon(naam) {
  const el = h('span', { class: 'icoon', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" focusable="false">${ICOON[naam]}</svg>`; // vaste tekeningen uit de lijst hierboven, geen invoer van buiten
  return el;
}
const merkBlok = () => h('div', { class: 'balk-merk' }, h('img', { src: logoVan(huis, true), alt: huis?.naam || 'IkMaakJeFiets' }), h('span', {}, 'planner'));

function zeg(tekst, soort = '') { melding = h('div', { class: 'melding ' + soort }, tekst); }
async function doe(fn, klaar) {
  try { const uit = await fn(); if (klaar) zeg(typeof klaar === 'function' ? klaar(uit) : klaar); }
  catch (e) { if (e.status === 401) return toonLogin(); zeg(e.message, 'fout'); }
  toon();
}

function tekenBalk() {
  balk.classList.remove('verborgen');
  document.body.classList.remove('uitgelogd');
  const schuif = balk.scrollLeft;
  balk.replaceChildren(merkBlok(),
    portaalUrl ? h('a', { class: 'knop portaal', href: portaalUrl, target: '_blank', rel: 'noopener', title: 'Werkbonnen beoordelen in het portaal' }, icoon('portaal'), 'Naar het portaal') : null,
    ...TABS.filter(([id]) => ik?.rol === 'beheerder' || !['gebruikers', 'instellingen', 'systeem'].includes(id)).map(([id, naam]) => h('button', { class: id === tab ? 'actief' : '', 'aria-current': id === tab ? 'page' : null, onclick: () => { tab = id; melding = null; toon(); } }, icoon(id), naam)),
    h('span', { class: 'balk-rek' }),
    ik ? h('div', { class: 'zacht klein balk-wie' }, ik.naam, ik.rol === 'planner' ? ' (planner)' : '') : null,
    h('a', { class: 'knop', href: '/monteur', target: '_blank' }, icoon('telefoon'), 'Monteur-pagina'),
    h('button', { onclick: async () => { await api('/beheer/uitloggen', { method: 'POST' }); ik = null; toonLogin(); } }, icoon('uit'), 'Uitloggen'));
  // Op een smal scherm is het menu een strook die opzij schuift: houd de plek vast en zorg dat de actieve keuze in beeld staat.
  balk.scrollLeft = schuif;
  const actief = balk.querySelector('.actief');
  if (actief && balk.scrollWidth > balk.clientWidth) {
    const a = actief.getBoundingClientRect(), b = balk.getBoundingClientRect();
    if (a.left < b.left + 8 || a.right > b.right - 8) balk.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  }
}

async function toon() {
  clearInterval(timer); timer = null;
  try {
    ik ??= await api('/beheer/ik');
    await huisKlaar;
    if (portaalUrl === undefined) { const o = await api('/beheer/instellingen'); portaalUrl = o.instellingen.portaal_url || ''; ticketUrl = o.instellingen.portaal_ticket_url || ''; }
    tekenBalk();
    const inhoud = await ({ planning, ritten, werkorders, berichten, vandaag: vandaagScherm, instellingen, rapport, gebruikers, meldingen, systeem, regios: regioScherm, monteurs: async () => [...await stam('monteurs'), ...await stam('voertuigen')], werksoorten: () => stam('werksoorten') })[tab]();
    app.replaceChildren(...[melding, ...inhoud].filter(Boolean));
    melding = null;
    if (tab === 'planning') { tekenKaart(); timer = setInterval(() => { if (!document.hidden && !sleep && !document.querySelector('select:focus, input:focus, dialog[open]')) toon(); }, 30000); }
  } catch (e) {
    if (e.status === 401) return toonLogin();
    app.replaceChildren(h('div', { class: 'melding fout' }, e.message));
  }
}

function toonLogin() {
  clearInterval(timer);
  balk.classList.add('verborgen');
  document.body.classList.add('uitgelogd');
  const ww = h('input', { type: 'password', autocomplete: 'current-password' }), mail = h('input', { type: 'email', autocomplete: 'username', placeholder: 'leeg bij het algemene wachtwoord' });
  const fout = h('div', {});
  const kop = h('header', { class: 'inlog-kop' }, merkBlok());
  huisKlaar.then(() => kop.replaceChildren(merkBlok()));
  app.replaceChildren(h('div', { class: 'smal inlog' }, kop, h('h1', {}, 'Inloggen'), h('form', { class: 'kaart', onsubmit: async e => {
    e.preventDefault();
    try { await api('/beheer/login', { body: { wachtwoord: ww.value, email: mail.value.trim() || undefined } }); ik = null; toon(); }
    catch (err) { fout.replaceChildren(h('div', { class: 'melding fout' }, err.message)); }
  } }, fout, veld('E-mailadres', mail), veld('Wachtwoord', ww), h('button', { class: 'primair' }, 'Inloggen'))));
}

// ---- Planning (planbord) ----------------------------------------------------------------------
let dagData = null;
async function planning() {
  const [d, stand, punten, monteurs] = await Promise.all([api(`/beheer/dag/${datum}`), api('/beheer/inrichting'), api('/beheer/aandacht'), api('/beheer/monteurs')]);
  dagData = d;
  const bewerkbaar2 = d.ritten.filter(r => ['open', 'gesloten'].includes(r.status)).length > 1;
  const kop = h('div', { class: 'dagkop' },
    h('h1', { class: 'hoofd' }, dagNaam(datum)),
    h('button', { class: 'rond', 'aria-label': 'Vorige dag', title: 'Vorige dag', onclick: () => { datum = plusDag(datum, -1); toon(); } }, icoon('vorige')),
    h('button', { class: 'rond', 'aria-label': 'Volgende dag', title: 'Volgende dag', onclick: () => { datum = plusDag(datum, 1); toon(); } }, icoon('volgende')),
    h('input', { type: 'date', value: datum, 'aria-label': 'Datum', onchange: e => { if (e.target.value) { datum = e.target.value; toon(); } } }),
    datum !== vandaag() ? h('button', { onclick: () => { datum = vandaag(); toon(); } }, 'Vandaag') : null,
    h('span', { class: 'rek' }),
    bewerkbaar2 ? h('button', { title: 'Verdeelt alle werkorders van deze dag opnieuw over de monteurs en berekent de routes', onclick: () => doe(() => api(`/beheer/dag/${datum}/verdeel`, { method: 'POST' }), u => `Dag verdeeld met ${u.motor}: ${u.per_rit.join(' + ')} stops, ${u.verplaatst} naar een andere monteur gezet${u.gelijk ? '' : ' (gelijk verdelen kon niet door regio of vaardigheden)'}${u.nietToegewezen.length ? `, ${u.nietToegewezen.length} passen nergens` : ''}.`) }, 'Verdeel over monteurs') : null);
  const alle = d.ritten.flatMap(r => r.stops);
  const tegels = alle.length ? h('div', { class: 'tegels' },
    tegel('Stops', alle.length, `${d.ritten.filter(r => r.stops.length).length} ${d.ritten.filter(r => r.stops.length).length === 1 ? 'rit' : 'ritten'}`),
    tegel('Afgerond', alle.filter(s => s.status === 'afgerond').length, `${alle.filter(s => s.status === 'niet_gelukt').length} niet gelukt`),
    tegel('Nu bezig', alle.filter(s => ['onderweg', 'aangekomen'].includes(s.status)).length, 'onderweg of bij de klant'),
    tegel('Loopt uit', alle.filter(s => s.loopt_uit).length, 'later dan aan de klant gemeld', alle.some(s => s.loopt_uit)),
    tegel('Nog in te plannen', d.wachtrij.length, 'zonder dag')) : null;
  // Kaart links, de ritten rechts ernaast (op een smal scherm onder elkaar).
  const rechts = h('div', { class: 'planbord-ritten' }, d.ritten.some(r => ['open', 'gesloten'].includes(r.status) && r.stops.length) ? h('p', { class: 'zacht klein' }, 'Sleep een regel om de volgorde te wijzigen of een werkorder naar een andere monteur te zetten.') : null);
  const delen = [kop, tegels, tijdlijn(d), h('div', { class: 'planbord' }, kaartEl, rechts)];

  if (!d.ritten.length) rechts.append(h('div', { class: 'kaart zacht' }, 'Er staan op deze dag geen ritten open. Zet een rit open via het tabblad Ritten.'));
  d.ritten.forEach((r, ri) => {
    const bewerkbaar = ['open', 'gesloten'].includes(r.status);
    const zonderPlek = r.stops.filter(s => s.volgorde == null).length;
    const werk = r.stops.reduce((t, s) => t + s.duur_min, 0);
    const ids = r.stops.map(s => s.id);
    const schuif = (i, stap) => { const n = [...ids]; [n[i], n[i + stap]] = [n[i + stap], n[i]]; doe(() => api(`/beheer/ritten/${r.id}/volgorde`, { body: { ids: n } }).then(u => { if (!u.haalbaar) throw new Error('Volgorde opgeslagen, maar niet elk tijdvak of de eindtijd wordt gehaald.'); })); };
    rechts.append(h('div', { class: 'kaart ritkaart', ...sleepDoel(r, bewerkbaar, null) },
      h('div', { class: 'rij tussen ritkop' },
        h('div', {}, h('h2', {}, h('span', { class: `speld r${ri % 3}` }, ri + 1), r.monteur_naam, r.naam ? h('span', { class: 'zacht', style: 'font-weight:500' }, ` ${r.naam}`) : null), statusLabel(r.status), ' ',
          r.werk !== 'alles' ? h('span', { class: 'label' }, WERK[r.werk]) : null, ' ',
          r.status === 'open' ? h('span', { class: 'label ' + (r.boekbaar ? 'goed' : '') }, r.boekbaar ? 'Kiesbaar voor klanten' : 'Gesloten voor klanten') : null,
          h('div', { class: 'zacht klein' }, `${r.regio_naam || 'Alle regio\'s'}${r.voertuig_naam ? `, ${r.voertuig_naam}` : ''}, ${r.start} tot ${r.eind}, ${r.stops.length} stops, ${werk} min werk`, r.pauze ? `, pauze ${r.pauze}` : r.pauze_min ? `, pauze ${r.pauze_min} min` : ', geen pauze', r.alleen_zakelijk ? ', alleen zakelijk' : '')),
        h('div', { class: 'rij' },
          ['open', 'gesloten', 'vastgezet'].includes(r.status) && datum >= vandaag() ? h('button', { title: 'Rit overdragen aan een collega, of de stops verdelen als de monteur uitvalt', onclick: () => andereMonteur(r, d, monteurs) }, 'Andere monteur') : null,
          bewerkbaar ? h('button', { disabled: !r.stops.length, onclick: () => doe(() => api(`/beheer/ritten/${r.id}/optimaliseer`, { method: 'POST' }), u => u.nietToegewezen.length ? `Route berekend, maar ${u.nietToegewezen.length} werkorder(s) passen niet binnen tijdvak of werktijd.` : `Route berekend met ${u.motor}: ${u.reis_min} min rijden, terug om ${naarTijd(u.terug_min)}.`) }, 'Optimaliseer') : null,
          bewerkbaar ? h('button', { class: 'primair', disabled: !r.stops.length || zonderPlek > 0, title: zonderPlek ? 'Optimaliseer eerst' : '', onclick: () => { if (confirm(`Rit vastzetten? ${r.stops.length} klanten krijgen hun tijdvak van een uur per e-mail.`)) doe(() => api(`/beheer/ritten/${r.id}/vastzetten`, { method: 'POST' }), u => (u.gemeld === u.stops ? 'Rit vastgezet; klanten zijn geïnformeerd.' : `Rit vastgezet. ${u.gemeld} van ${u.stops} klanten kregen een nieuw uur; de rest hield het uur dat al gemeld was.`)); } }, 'Zet vast') : null,
          r.status === 'vastgezet' ? h('button', { onclick: () => doe(() => api(`/beheer/ritten/${r.id}/heropen`, { method: 'POST' }), 'Rit heropend.') }, 'Heropen') : null,
          r.stops.some(s => s.volgorde != null) ? h('a', { class: 'knop', href: `/beheer/afdruk?datum=${d.datum}&rit=${r.id}`, target: '_blank', title: 'Routelijst om af te drukken of als pdf te bewaren' }, 'Afdrukken') : null)),
      !r.stops.length ? h('p', { class: 'zacht' }, 'Nog geen werkorders op deze rit.') : h('div', { class: 'tabel-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['#', 'Gepland', ['Klant ziet', h('div', { class: 'gekozen' }, 'Gekozen')], 'Klant', 'Adres', 'Klus', 'Status', ''].map(k => h('th', {}, k)))),
        h('tbody', {}, r.stops.map((s, i) => h('tr', sleepRij(r, s, bewerkbaar),
          h('td', {}, s.volgorde ?? h('span', { class: 'label let-op' }, 'geen plek')),
          h('td', {}, r.pauze_start_min != null && s.gepland_aankomst_min > r.pauze_start_min && !(r.stops[i - 1]?.gepland_aankomst_min > r.pauze_start_min) ? h('div', { class: 'zacht klein' }, 'na pauze') : null, s.gepland, s.te_laat ? h('span', { class: 'label fout', style: 'margin-left:.3rem' }, 'te laat') : null, s.verwacht && s.verwacht !== s.gepland ? h('div', { class: 'zacht klein' }, `nu ${s.verwacht}`) : null),
          h('td', { class: 'vast' }, s.klant_venster, h('div', { class: 'zacht klein gekozen' }, s.tijdvak)),
          h('td', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); details(s.id); } }, s.klant_naam), s.spoed ? h('span', { class: 'label let-op', style: 'margin-left:.3rem' }, 'spoed') : null, h('div', { class: 'zacht klein' }, s.extern_ref), s.klant_opmerking ? h('div', { class: 'klein', style: 'max-width:16rem' }, `Klant: ${s.klant_opmerking}`) : null),
          h('td', {}, `${s.straat || ''} ${s.huisnummer || ''}`, h('div', { class: 'zacht klein' }, `${s.postcode || ''} ${s.plaats || ''}`)),
          h('td', {}, s.soort !== 'stop' ? h('span', { class: 'label ' + s.soort }, SOORT[s.soort]) : (s.werksoort || ''), h('div', { class: 'zacht klein' }, `${s.duur_min} min`)),
          h('td', {}, statusLabel(s.status), s.afmeld_reden ? h('div', { class: 'zacht klein' }, s.afmeld_reden) : null, s.monteur_notitie ? h('div', { class: 'zacht klein' }, `Notitie: ${s.monteur_notitie}`) : null, s.fotos ? h('button', { class: 'mini', style: 'margin-top:.3rem', onclick: () => toonFotos(s) }, `${s.fotos} ${s.fotos === 1 ? 'foto' : "foto's"}`) : null),
          h('td', { style: 'white-space:nowrap' },
            bewerkbaar && s.volgorde != null ? [h('button', { class: 'mini rond', 'aria-label': 'Eerder in de rit', title: 'Eerder in de rit', disabled: i === 0, onclick: () => schuif(i, -1) }, icoon('omhoog')), ' ', h('button', { class: 'mini rond', 'aria-label': 'Later in de rit', title: 'Later in de rit', disabled: i === r.stops.length - 1 || r.stops[i + 1].volgorde == null, onclick: () => schuif(i, 1) }, icoon('omlaag')), ' '] : null,
            ['dag_gekozen', 'ingepland'].includes(s.status) && r.status !== 'onderweg' ? h('button', { class: 'mini gevaar rond', title: 'Van de rit halen', 'aria-label': `${s.klant_naam} van de rit halen`, onclick: () => { if (confirm(`${s.klant_naam} van deze rit halen?`)) doe(() => api(`/beheer/werkorders/${s.id}/loskoppelen`, { method: 'POST' })); } }, icoon('kruis')) : null))))))));
  });

  const start = aanDeSlag(stand);
  if (start) delen.unshift(start);
  if (punten.length) delen.unshift(aandachtKaart(punten));
  // Wachtrij: werkorders die nog geen dag hebben.
  const vast = d.ritten.filter(r => ['vastgezet', 'onderweg'].includes(r.status));
  const ritOpties = d.ritten.filter(r => ['open', 'gesloten'].includes(r.status));
  delen.push(h('div', { class: 'kaart' }, h('h2', {}, `Nog in te plannen (${d.wachtrij.length})`),
    !d.wachtrij.length ? h('p', { class: 'zacht' }, 'Geen openstaande werkorders.') : h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Klant', 'Adres', 'Klus', 'Status', 'Op deze dag zetten'].map(k => h('th', {}, k)))),
      h('tbody', {}, d.wachtrij.map(w => {
        const rit = h('select', {}, ritOpties.map(r => h('option', { value: r.id }, r.monteur_naam)));
        const tv = h('select', {}, d.tijdvakken.map(t => h('option', { value: t.code }, t.label)));
        return h('tr', {},
          h('td', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); details(w.id); } }, w.klant_naam), h('div', { class: 'zacht klein' }, w.extern_ref)),
          h('td', {}, `${w.straat || ''} ${w.huisnummer || ''}`, h('div', { class: 'zacht klein' }, `${w.postcode || ''} ${w.plaats || ''}`)),
          h('td', {}, w.prioriteit > 0 ? h('span', { class: 'label let-op', style: 'margin-right:.3rem' }, 'voorrang') : null, w.soort !== 'stop' ? h('span', { class: 'label ' + w.soort }, SOORT[w.soort]) : (w.werksoort || ''), h('div', { class: 'zacht klein' }, `${w.duur_min} min`)),
          h('td', {}, statusLabel(w.status)),
          h('td', {}, w.status === 'adres_onbekend' ? h('button', { class: 'mini', onclick: () => bewerk(w) }, 'Adres corrigeren') : !ritOpties.length && !vast.length ? h('span', { class: 'zacht klein' }, 'Geen rit op deze dag') : [
            ritOpties.length ? h('div', { class: 'rij' }, rit, tv, h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/werkorders/${w.id}/toewijzen`, { body: { rit_id: Number(rit.value), tijdvak: tv.value } }), 'Werkorder op de rit gezet. Optimaliseer de rit opnieuw.') }, 'Zet op rit')) : null,
            vast.length ? h('div', { class: 'rij', style: 'margin-top:.3rem' }, vast.map(r => h('button', { class: 'mini', title: 'Invoegen op de plek met de minste omweg; de klant krijgt direct een tijdvak', onclick: () => { if (confirm(`${w.klant_naam} met spoed invoegen op de rit van ${r.monteur_naam}? De rit staat al vast; latere klanten kunnen iets opschuiven.`)) doe(() => api(`/beheer/werkorders/${w.id}/invoegen`, { body: { rit_id: r.id } }), u => `Ingevoegd, verwacht rond ${u.gepland}. De klant heeft een bericht gekregen.`); } }, `Spoed bij ${r.monteur_naam}`))) : null]));
      }))))));
  return delen;
}

const tegel = (kop, waarde, sub, letOp = false) => h('div', { class: 'tegel' + (letOp ? ' let-op' : '') }, h('div', { class: 'zacht klein' }, kop), h('div', { class: 'groot-tijd' }, waarde), h('div', { class: 'zacht klein' }, sub || ''));

// Tijdlijn: per monteur de dag als balk, met elke stop als blok op zijn geplande tijd.
function tijdlijn(d) {
  const ritten = d.ritten.filter(r => r.stops.some(s => s.gepland_aankomst_min != null));
  if (!ritten.length) return null;
  const van = Math.floor(Math.min(...ritten.map(r => r.start_min)) / 60) * 60;
  const tot = Math.ceil(Math.max(...ritten.map(r => Math.max(r.eind_min, ...r.stops.map(s => (s.gepland_aankomst_min ?? 0) + s.duur_min)))) / 60) * 60;
  const pct = min => `${Math.max(0, Math.min(100, (min - van) / (tot - van) * 100))}%`;
  const uren = [];
  for (let u = van; u <= tot; u += 60) uren.push(u);
  const stapUren = uren.length > 9 ? 2 : 1;
  const nuMin = d.datum === vandaag() ? (() => { const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':'); return t[0] * 60 + Number(t[1]); })() : null;
  const klasse = s => (s.status === 'afgerond' ? 'klaar' : s.status === 'niet_gelukt' ? 'mislukt' : ['onderweg', 'aangekomen'].includes(s.status) ? 'bezig' : '') + (s.te_laat || s.loopt_uit ? ' laat' : '');
  return h('div', { class: 'kaart tijdlijn' }, h('h2', {}, 'Dagverloop'),
    h('div', { class: 'tl-as' }, h('span'), h('div', { class: 'tl-uren' }, uren.filter((_, i) => i % stapUren === 0).map(u => h('span', { class: u === tot ? 'laatste' : '', style: `left:${pct(u)}` }, naarTijd(u))))),
    ritten.map(r => h('div', { class: 'tl-rij' }, h('div', { class: 'tl-naam', title: r.monteur_naam }, r.monteur_naam),
      h('div', { class: 'tl-baan', style: `--uur:${100 / ((tot - van) / 60)}%` },
        r.pauze_start_min != null && r.pauze_min ? h('div', { class: 'tl-blok pauze', title: `Pauze ${r.pauze}`, style: `left:${pct(r.pauze_start_min)};width:calc(${pct(r.pauze_start_min + r.pauze_min)} - ${pct(r.pauze_start_min)})` }) : null,
        r.stops.filter(s => s.gepland_aankomst_min != null).map(s => { const start = s.eta_min ?? s.gepland_aankomst_min; return h('div', { class: `tl-blok ${klasse(s)}`, title: `${s.volgorde}. ${s.klant_naam}, ${naarTijd(start)}, ${s.duur_min} min`, style: `left:${pct(start)};width:calc(${pct(start + s.duur_min)} - ${pct(start)})` }, s.volgorde); }),
        nuMin != null && nuMin >= van && nuMin <= tot ? h('div', { class: 'tl-nu', title: 'Nu', style: `left:${pct(nuMin)}` }) : null))),
    h('div', { class: 'tl-legenda' }, h('span', {}, h('i', { style: 'background:var(--merk)' }), 'gepland'), h('span', {}, h('i', { style: 'background:var(--live)' }), 'bezig'), h('span', {}, h('i', { style: 'background:var(--goed)' }), 'afgerond'), h('span', {}, h('i', { style: 'background:var(--fout)' }), 'niet gelukt'), h('span', {}, h('i', { style: 'outline:2px solid var(--fout);outline-offset:1px' }), 'te laat')));
}

// Slepen: een regel op een andere regel laten vallen zet hem ervoor; op een rit-kaart laten vallen zet hem achteraan.
let sleep = null;
function sleepRij(r, s, bewerkbaar) {
  if (!bewerkbaar || s.status !== 'dag_gekozen') return {};
  return { draggable: 'true', class: 'sleepbaar', ...sleepDoel(r, bewerkbaar, s.id),
    ondragstart: e => { sleep = { id: s.id, rit: r.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(s.id)); },
    ondragend: () => { sleep = null; document.querySelectorAll('.doel').forEach(el => el.classList.remove('doel')); } };
}
function sleepDoel(r, bewerkbaar, voorId) {
  if (!bewerkbaar) return {};
  return {
    ondragover: e => { if (sleep && sleep.id !== voorId) { e.preventDefault(); e.stopPropagation(); document.querySelectorAll('.doel').forEach(el => el.classList.remove('doel')); e.currentTarget.classList.add('doel'); } },
    ondrop: e => { e.preventDefault(); e.stopPropagation(); laatVallen(r, voorId); } };
}
function laatVallen(r, voorId) {
  const bron = sleep;
  sleep = null;
  if (!bron || bron.id === voorId) return;
  const ids = r.stops.map(s => s.id).filter(id => id !== bron.id);
  ids.splice(voorId == null ? ids.length : ids.indexOf(voorId), 0, bron.id);
  doe(async () => {
    if (bron.rit !== r.id) {
      await api(`/beheer/werkorders/${bron.id}/verplaats`, { body: { rit_id: r.id } });
      await api(`/beheer/ritten/${bron.rit}/volgorde`, { body: { ids: [] } }); // tijden van de oude rit opnieuw doorrekenen
    }
    const u = await api(`/beheer/ritten/${r.id}/volgorde`, { body: { ids } });
    if (!u.haalbaar) throw new Error('Opgeslagen, maar niet elk tijdvak of de eindtijd wordt zo gehaald.');
  });
}

// Foto's die de monteur bij een stop heeft gemaakt.
async function toonFotos(s) {
  const lijst = await api(`/beheer/werkorders/${s.id}/fotos`);
  const dlg = h('dialog', {}, h('h2', {}, `Foto's bij ${s.klant_naam}`),
    h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(14rem,1fr));gap:.6rem;margin-bottom:1rem' }, lijst.map(f => h('a', { href: `/api/beheer/fotos/${f.id}`, target: '_blank' }, h('img', { src: `/api/beheer/fotos/${f.id}`, alt: `Foto van ${new Date(f.aangemaakt_op).toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' })}`, style: 'width:100%;border-radius:8px;display:block' })))),
    h('button', { onclick: () => dlg.close() }, 'Sluiten'));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// Rit bewerken: regio, werktijden, pauze.
function bewerkRit(r, regios, voertuigen = []) {
  const opt = ritKeuzes(regios, voertuigen, r);
  const regio = h('select', {}, h('option', { value: '' }, "Alle regio's"), regios.map(g => h('option', { value: g.id, selected: g.id === r.regio_id }, g.naam)));
  const start = h('input', { type: 'time', value: naarTijd(r.start_min) }), eind = h('input', { type: 'time', value: naarTijd(r.eind_min) });
  const pauze = h('input', { type: 'number', min: 0, step: 5, value: r.pauze_min }), zakelijk = h('input', { type: 'checkbox', checked: r.alleen_zakelijk });
  const dlg = h('dialog', {}, h('h2', {}, `Rit ${dagNaam(r.datum)} - ${r.monteur_naam}`),
    h('div', { class: 'kolommen' }, veld('Regio', regio), veld('Vertrek depot', start), veld('Terug op depot', eind), veld('Pauze (min, 0 = geen)', pauze), ...opt.velden),
    opt.zones,
    h('div', { class: 'rij', style: 'margin:.25rem 0 .75rem' }, h('label', { class: 'vink' }, zakelijk, 'alleen zakelijke klanten')),
    r.stops ? h('p', { class: 'zacht klein' }, `Er staan ${r.stops} werkorders op deze rit. Een andere regio geldt alleen voor nieuwe boekingen; de tijden worden opnieuw doorgerekend.`) : null,
    h('div', { class: 'rij' },
      h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/ritten/${r.id}`, { method: 'PUT', body: { ...opt.waarde(), regio_id: regio.value || null, start_min: naarMin(start.value), eind_min: naarMin(eind.value), pauze_min: Number(pauze.value), alleen_zakelijk: zakelijk.checked } }), 'Rit opgeslagen.'); } }, 'Opslaan'),
      h('button', { onclick: () => dlg.close() }, 'Annuleren')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// Werkorder bewerken in een venster (adres corrigeren, duur of werksoort aanpassen).
async function bewerk(w) {
  const soorten = await api('/beheer/werksoorten');
  const f = { naam: h('input', { value: w.klant_naam || '' }), email: h('input', { type: 'email', value: w.email || '' }), telefoon: h('input', { value: w.telefoon || '' }),
    postcode: h('input', { value: w.postcode || '' }), huisnummer: h('input', { value: w.huisnummer || '' }), straat: h('input', { value: w.straat || '' }), plaats: h('input', { value: w.plaats || '' }),
    werksoort: h('select', {}, h('option', { value: '' }, 'Geen'), soorten.map(s => h('option', { value: s.code, selected: s.code === w.werksoort_code }, s.naam))),
    duur: h('input', { type: 'number', min: 5, value: w.duur_min }), omschrijving: h('input', { value: w.omschrijving || '' }),
    klanttype: h('select', {}, h('option', { value: 'particulier' }, 'Particulier'), h('option', { value: 'zakelijk', selected: w.klanttype === 'zakelijk' }, 'Zakelijk')),
    prioriteit: h('select', {}, [['gewoon', 'Gewoon', 0], ['hoog', 'Voorrang', 1], ['laag', 'Geen haast', -1]].map(([v, t, n]) => h('option', { value: v, selected: (w.prioriteit || 0) === n }, t))) };
  const dlg = h('dialog', {}, h('h2', {}, `Werkorder ${w.extern_ref} bewerken`),
    w.status === 'adres_onbekend' ? h('div', { class: 'melding let-op' }, 'Het adres is niet gevonden. Controleer postcode en huisnummer.') : null,
    h('div', { class: 'kolommen' }, veld('Naam', f.naam), veld('E-mail', f.email), veld('Telefoon', f.telefoon), veld('Postcode', f.postcode), veld('Huisnummer', f.huisnummer), veld('Straat', f.straat), veld('Plaats', f.plaats), veld('Werksoort', f.werksoort), veld('Duur (min)', f.duur), veld('Klanttype', f.klanttype), veld('Prioriteit', f.prioriteit), veld('Omschrijving', f.omschrijving)),
    h('div', { class: 'rij' },
      h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/werkorders/${w.id}`, { method: 'PUT', body: { klant: { naam: f.naam.value, email: f.email.value, telefoon: f.telefoon.value }, adres: { straat: f.straat.value, huisnummer: f.huisnummer.value, postcode: f.postcode.value, plaats: f.plaats.value }, prioriteit: f.prioriteit.value, werksoort: f.werksoort.value || undefined, duur_min: Number(f.duur.value), omschrijving: f.omschrijving.value, klanttype: f.klanttype.value, vaardigheden: f.werksoort.value ? undefined : w.vaardigheden } }), u => u.adres_gevonden ? 'Werkorder opgeslagen.' : 'Opgeslagen, maar het adres is nog steeds niet gevonden.'); } }, 'Opslaan'),
      h('button', { onclick: () => dlg.close() }, 'Annuleren')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

function tekenKaart() {
  if (!window.L || !dagData) return;
  const d = dagData;
  if (!kaart) { kaart = maakKaart(kaartEl, d.depot); laag = L.layerGroup().addTo(kaart); }
  kaart.invalidateSize();
  laag.clearLayers();
  const punten = [[d.depot.lat, d.depot.lon]];
  L.marker(punten[0], { icon: speld('D', 'depot'), title: d.depot.adres }).addTo(laag);
  d.ritten.forEach((r, ri) => {
    const lijn = [[d.depot.lat, d.depot.lon]];
    for (const s of r.stops) {
      if (s.lat == null) continue;
      punten.push([s.lat, s.lon]);
      L.marker([s.lat, s.lon], { icon: speld(s.volgorde ?? '?', `r${ri % 3}`), title: `${s.klant_naam} - ${s.gepland || 'nog geen tijd'}` }).addTo(laag);
      if (s.volgorde != null) lijn.push([s.lat, s.lon]);
    }
    if (lijn.length > 1) L.polyline([...lijn, lijn[0]], { color: [getComputedStyle(document.documentElement).getPropertyValue('--merk').trim() || '#F18C25', '#1269CF', '#7A3FF2'][ri % 3], weight: 4, opacity: .75 }).addTo(laag);
    if (r.positie) L.marker([r.positie.lat, r.positie.lon], { icon: speld('M', 'bus'), title: `${r.monteur_naam} (live)`, zIndexOffset: 1000 }).addTo(laag);
  });
  const sleutel = `${d.datum}|${punten.length}`;
  if (sleutel !== kaart._imjfSleutel) { kaart._imjfSleutel = sleutel; kaart.fitBounds(L.latLngBounds(punten).pad(0.15), { animate: false, maxZoom: 14 }); }
}

// ---- Ritten -----------------------------------------------------------------------------------
async function ritten() {
  const [lijst, monteurs, regios, inst, voertuigen] = await Promise.all([api('/beheer/ritten'), api('/beheer/monteurs'), api('/beheer/regios'), api('/beheer/instellingen'), api('/beheer/voertuigen')]);
  const opt = ritKeuzes(regios, voertuigen);
  const pauze = h('input', { type: 'number', min: 0, step: 5, value: inst.instellingen.pauze_min });
  const van = h('input', { type: 'date', value: plusDag(vandaag(), 1) }), tot = h('input', { type: 'date', value: plusDag(vandaag(), 14) });
  const monteur = h('select', {}, monteurs.filter(m => m.actief).map(m => h('option', { value: m.id }, m.naam)));
  const regio = h('select', {}, h('option', { value: '' }, "Alle regio's"), regios.map(r => h('option', { value: r.id }, r.naam)));
  const start = h('input', { type: 'time', value: '08:30' }), eind = h('input', { type: 'time', value: '18:30' });
  const zakelijk = h('input', { type: 'checkbox' }), feest = h('input', { type: 'checkbox', checked: true });
  const dagen = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map((n, i) => ({ nr: (i + 1) % 7, el: h('input', { type: 'checkbox', checked: i < 5 }), n }));
  const formulier = h('div', { class: 'kaart' }, h('h2', {}, 'Ritten openzetten'),
    !monteurs.length ? h('div', { class: 'melding let-op' }, 'Voeg eerst een monteur toe via het tabblad Monteurs.') : null,
    h('div', { class: 'kolommen' }, veld('Van', van), veld('Tot en met', tot), veld('Monteur', monteur), veld('Regio', regio), veld('Vertrek depot', start), veld('Terug op depot', eind), veld('Pauze (min, 0 = geen)', pauze), ...opt.velden),
    opt.zones,
    h('div', { class: 'rij', style: 'margin:.25rem 0 .75rem' }, dagen.map(d => h('label', { class: 'vink' }, d.el, d.n)), h('label', { class: 'vink', style: 'margin-left:1rem' }, zakelijk, 'alleen zakelijke klanten'), h('label', { class: 'vink', style: 'margin-left:1rem' }, feest, 'feestdagen overslaan')),
    h('button', { class: 'primair', disabled: !monteurs.length, onclick: () => doe(() => api('/beheer/ritten', { body: { ...opt.waarde(), van: van.value, tot: tot.value, monteur_id: Number(monteur.value), regio_id: regio.value || null, start_min: naarMin(start.value), eind_min: naarMin(eind.value), pauze_min: Number(pauze.value), alleen_zakelijk: zakelijk.checked, sla_feestdagen_over: feest.checked, weekdagen: dagen.filter(d => d.el.checked).map(d => d.nr) } }), u => `${u.gemaakt} ritten opengezet${u.overgeslagen ? `, ${u.overgeslagen} bestonden al` : ''}${u.feestdagen.length ? `. Overgeslagen: ${u.feestdagen.join(', ')}` : ''}.`) }, 'Openzetten'));
  const tabel = h('div', { class: 'kaart' }, h('h2', {}, 'Komende ritten'), !lijst.length ? h('p', { class: 'zacht' }, 'Nog geen ritten.') : h('div', { class: 'tabel-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Datum', 'Monteur', 'Regio', 'Tijd', 'Status', 'Stops', 'Werk', ''].map(k => h('th', {}, k)))),
    h('tbody', {}, lijst.map(r => h('tr', {},
      h('td', { class: 'vast' }, h('a', { href: '#', onclick: e => { e.preventDefault(); datum = r.datum; tab = 'planning'; toon(); } }, dagNaam(r.datum))),
      h('td', {}, r.monteur_naam, r.naam ? h('div', { class: 'zacht klein' }, r.naam) : null), h('td', {}, r.regio_naam || "Alle regio's", r.alleen_zakelijk ? ' (zakelijk)' : '', r.werk !== 'alles' ? h('div', { class: 'zacht klein' }, WERK[r.werk]) : null),
      h('td', { class: 'vast' }, `${naarTijd(r.start_min)} - ${naarTijd(r.eind_min)}`),
      h('td', {}, statusLabel(r.status), r.status === 'open' && !r.boekbaar ? h('div', { class: 'zacht klein' }, 'sluitmoment voorbij') : null),
      h('td', {}, r.stops), h('td', { class: 'vast' }, `${r.werk_min} min`),
      h('td', { style: 'white-space:nowrap' },
        ['open', 'gesloten'].includes(r.status) ? [h('button', { class: 'mini', onclick: () => bewerkRit(r, regios, voertuigen) }, 'Bewerk'), ' '] : null,
        r.status === 'open' ? h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/ritten/${r.id}`, { method: 'PUT', body: { status: 'gesloten' } })) }, 'Sluit') : null,
        r.status === 'gesloten' ? h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/ritten/${r.id}`, { method: 'PUT', body: { status: 'open' } })) }, 'Open') : null, ' ',
        r.stops === 0 ? h('button', { class: 'mini gevaar', onclick: () => doe(() => api(`/beheer/ritten/${r.id}`, { method: 'DELETE' })) }, 'Verwijder') : null)))))));
  return [await weekOverzicht(), await vasteWeek(monteurs, regios, voertuigen), formulier, tabel, ...await stam('geblokkeerd')];
}

// ---- Werkorders -------------------------------------------------------------------------------
let zoekterm = '', statusFilter = '';
async function werkorders() {
  const [lijst, soorten] = await Promise.all([api(`/beheer/werkorders?zoek=${encodeURIComponent(zoekterm)}&status=${statusFilter}`), api('/beheer/werksoorten')]);
  const f = { naam: h('input'), email: h('input', { type: 'email' }), telefoon: h('input'), postcode: h('input', { placeholder: '1101 AM' }), huisnummer: h('input'), straat: h('input'), plaats: h('input'),
    werksoort: h('select', {}, soorten.map(s => h('option', { value: s.code }, `${s.naam} (${s.duur_min} min)`))), omschrijving: h('input'),
    klanttype: h('select', {}, h('option', { value: 'particulier' }, 'Particulier'), h('option', { value: 'zakelijk' }, 'Zakelijk')) };
  const nieuw = h('details', { class: 'kaart' }, h('summary', {}, h('strong', {}, 'Werkorder handmatig toevoegen')),
    h('p', { class: 'zacht klein', style: 'margin-top:.5rem' }, 'Normaal levert het portaal werkorders aan via de API. Gebruik dit voor testen of telefonische afspraken.'),
    h('div', { class: 'kolommen' }, veld('Naam', f.naam), veld('E-mail', f.email), veld('Telefoon', f.telefoon), veld('Postcode', f.postcode), veld('Huisnummer', f.huisnummer), veld('Straat', f.straat), veld('Plaats', f.plaats), veld('Werksoort', f.werksoort), veld('Klanttype', f.klanttype), veld('Omschrijving', f.omschrijving)),
    h('button', { class: 'primair', onclick: () => doe(() => api('/beheer/werkorders', { body: { klant: { naam: f.naam.value, email: f.email.value, telefoon: f.telefoon.value }, adres: { straat: f.straat.value, huisnummer: f.huisnummer.value, postcode: f.postcode.value, plaats: f.plaats.value }, werksoort: f.werksoort.value, omschrijving: f.omschrijving.value, klanttype: f.klanttype.value } }), w => w.lat == null ? 'Werkorder toegevoegd, maar het adres is niet gevonden.' : 'Werkorder toegevoegd; de klant heeft een planlink gekregen.') }, 'Toevoegen'));
  const zoek = h('input', { type: 'search', placeholder: 'Zoek op naam, referentie, postcode', value: zoekterm, onchange: e => { zoekterm = e.target.value; toon(); } });
  const tabel = h('div', { class: 'kaart' }, h('div', { class: 'rij tussen', style: 'margin-bottom:.5rem' }, h('h2', {}, 'Werkorders'), h('div', { class: 'rij' }, h('select', { 'aria-label': 'Status', onchange: e => { statusFilter = e.target.value; toon(); } }, [['', 'Alle statussen'], ['adres_onbekend', 'Adres niet gevonden'], ['planbaar', 'Nog in te plannen'], ['dag_gekozen', 'Dag gekozen'], ['ingepland', 'Ingepland'], ['afgerond', 'Afgerond'], ['niet_gelukt', 'Niet gelukt'], ['geannuleerd', 'Geannuleerd']].map(([v, t]) => h('option', { value: v, selected: v === statusFilter }, t))), zoek)), h('div', { class: 'tabel-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Referentie', 'Klant', 'Adres', 'Klus', 'Status', 'Afspraak', ''].map(k => h('th', {}, k)))),
    h('tbody', {}, lijst.map(w => h('tr', {},
      h('td', { class: 'vast' }, h('a', { href: '#', onclick: e => { e.preventDefault(); details(w.id); } }, w.extern_ref)), h('td', {}, w.klant_naam, h('div', { class: 'zacht klein' }, w.email || '')),
      h('td', { class: 'vast' }, `${w.straat || ''} ${w.huisnummer || ''}`, h('div', { class: 'zacht klein' }, `${w.postcode || ''} ${w.plaats || ''}`)),
      h('td', {}, w.werksoort || '', h('div', { class: 'zacht klein' }, `${w.duur_min} min`)),
      h('td', {}, statusLabel(w.status)),
      h('td', { class: 'vast' }, w.datum ? [h('a', { href: '#', onclick: e => { e.preventDefault(); datum = w.datum; tab = 'planning'; toon(); } }, dagNaam(w.datum)), h('div', { class: 'zacht klein' }, w.klant_venster || w.tijdvak)] : ''),
      h('td', { class: 'acties' }, ['adres_onbekend', 'planbaar', 'dag_gekozen'].includes(w.status) ? [h('button', { class: 'mini', onclick: () => bewerk(w) }, 'Bewerk'), ' '] : null, h('a', { class: 'knop mini', href: w.plan_url, target: '_blank' }, 'Planlink'), ' ', h('a', { class: 'knop mini', href: w.volg_url, target: '_blank' }, 'Volglink'), ' ',
        !['afgerond', 'geannuleerd', 'onderweg', 'aangekomen'].includes(w.status) ? h('button', { class: 'mini gevaar', onclick: () => { if (confirm(`Werkorder ${w.extern_ref} annuleren?`)) doe(() => api(`/beheer/werkorders/${w.id}/annuleren`, { method: 'POST' })); } }, 'Annuleer') : null)))))));
  return [nieuw, tabel];
}

// ---- Stamgegevens: regio's, monteurs, werksoorten ---------------------------------------------
const SOORT = { stop: 'Op locatie', ophalen: 'Ophalen', afleveren: 'Afleveren' };
const WERK = { alles: 'Alle werk', stop: 'Op locatie (reparatie)', transport: 'Ophalen en afleveren' };
const WA_BERICHTEN = { planlink: 'Uitnodiging om te plannen', herinnering: 'Herinnering', bevestiging: 'Bevestiging van de dag', tijdvak: 'Tijdvak van een uur', gewijzigd: 'Nieuw tijdvak', onderweg: 'Monteur onderweg', vertraging: 'Vertraging', afgerond: 'Bedankt na afronden', afgezegd: 'Afspraak afgezegd', plek: 'Plek vrijgekomen (wachtlijst)' };
const STAM = {
  regios: { titel: "Regio's", uitleg: 'Een regio is een lijst viercijferige postcodes. Losse postcodes en reeksen mogen door elkaar: 1101-1109, 1011, 1012.', velden: [['naam', 'Naam'], ['postcodes', 'Postcodes', 'breed']] },
  monteurs: { titel: 'Monteurs', uitleg: 'De pincode gebruikt de monteur om in te loggen op de monteur-pagina. Vaardigheden zijn vrije woorden, gescheiden door komma\'s (bv. e-bike).', velden: [['naam', 'Naam'], ['pincode', 'Pincode'], ['vaardigheden', 'Vaardigheden', 'lijst'], ['actief', 'Actief', 'vink']] },
  werksoorten: { titel: 'Soorten werk', uitleg: 'De code stuurt het portaal mee bij een werkorder. Het soort bepaalt de teksten voor de klant en op welke ritten het werk past: "Op locatie" op reparatieritten, ophalen en afleveren op de ritten daarvoor. Met eigen boekregels krijgt een soort werk eigen tijdvakken en sluittijden.', velden: [['code', 'Code'], ['naam', 'Naam'], ['soort', 'Soort', SOORT], ['duur_min', 'Duur (min)', 'getal'], ['vaardigheden', 'Vereiste vaardigheden', 'lijst']],
    extra: rij => h('button', { class: 'mini', onclick: () => regelsVenster(rij) }, rij.regels ? 'Eigen boekregels' : 'Boekregels: standaard') },
  voertuigen: { titel: 'Voertuigen', uitleg: 'Kies bij een rit met welke bus er wordt gereden; het staat op het planbord.', velden: [['naam', 'Naam'], ['kenteken', 'Kenteken'], ['actief', 'Actief', 'vink']] },
  geblokkeerd: { titel: 'Geblokkeerde dagen', uitleg: 'Op deze dagen rijdt niemand: er worden geen ritten opengezet en klanten kunnen de dag niet kiezen. Bijvoorbeeld bedrijfsvakantie of de APK van de bussen.', velden: [['datum', 'Datum', 'datum'], ['omschrijving', 'Omschrijving', 'breed']] },
};
async function stam(naam) {
  const def = STAM[naam], rijen = await api(`/beheer/${naam}`);
  const invoer = (soort, waarde) => soort === 'vink' ? h('input', { type: 'checkbox', checked: waarde ?? true })
    : typeof soort === 'object' ? h('select', {}, Object.entries(soort).map(([k, v]) => h('option', { value: k, selected: k === waarde }, v)))
    : soort === 'datum' ? h('input', { type: 'date', value: waarde || '' })
    : h('input', { type: soort === 'getal' ? 'number' : 'text', value: soort === 'lijst' ? (waarde || []).join(', ') : waarde ?? '', style: soort === 'breed' ? 'min-width:22rem;width:100%' : 'width:100%' });
  const lees = els => Object.fromEntries(def.velden.map(([k, , soort], i) => [k, soort === 'vink' ? els[i].checked : soort === 'getal' ? Number(els[i].value) : els[i].value]));
  const regel = rij => {
    const els = def.velden.map(([k, , soort]) => invoer(soort, rij?.[k]));
    return h('tr', {}, els.map(el => h('td', {}, el)), h('td', { style: 'white-space:nowrap' },
      rij ? [def.extra ? [def.extra(rij), ' '] : null, h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/${naam}/${rij.id}`, { method: 'PUT', body: lees(els) }), 'Opgeslagen.') }, 'Bewaar'), ' ', h('button', { class: 'mini gevaar', onclick: () => { if (confirm('Verwijderen?')) doe(() => api(`/beheer/${naam}/${rij.id}`, { method: 'DELETE' })); } }, 'Verwijder')]
        : h('button', { class: 'mini primair', onclick: () => doe(() => api(`/beheer/${naam}`, { body: lees(els) }), 'Toegevoegd.') }, 'Voeg toe')));
  };
  return [h('div', { class: 'kaart' }, h('h2', {}, def.titel), h('p', { class: 'zacht klein' }, def.uitleg), h('div', { class: 'tabel-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, def.velden.map(v => h('th', {}, v[1])), h('th', {}))), h('tbody', {}, rijen.map(regel), regel(null)))))];
}

// ---- Berichten --------------------------------------------------------------------------------
async function berichten() {
  const lijst = await api('/beheer/berichten');
  return [h('div', { class: 'kaart' }, h('h2', {}, 'Berichten'), h('p', { class: 'zacht klein' }, 'E-mails aan klanten en statusmeldingen aan het portaal. Zonder SMTP-instelling worden e-mails bewaard maar niet verstuurd.'),
    !lijst.length ? h('p', { class: 'zacht' }, 'Nog geen berichten.') : h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Wanneer', 'Klant', 'Onderwerp', 'Status'].map(k => h('th', {}, k)))),
      h('tbody', {}, lijst.map(b => h('tr', {},
        h('td', { style: 'white-space:nowrap' }, new Date(b.aangemaakt_op).toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' })),
        h('td', {}, b.klant_naam, h('div', { class: 'zacht klein', style: 'word-break:break-all' }, b.soort === 'webhook' ? `portaal: ${b.aan}` : b.aan || 'geen e-mail')),
        h('td', {}, h('details', {}, h('summary', {}, b.onderwerp), h('pre', { style: 'white-space:pre-wrap;font:inherit;margin:.5rem 0 0' }, b.tekst))),
        h('td', {}, h('span', { class: 'label ' + (b.status === 'verzonden' ? 'goed' : '') }, b.status))))))))];
}

// ---- Instellingen -----------------------------------------------------------------------------
async function instellingen() {
  const d = await api('/beheer/instellingen'), i = d.instellingen, motor = await api('/beheer/rekenmotor');
  const naam = h('input', { value: d.naam }), adres = h('input', { value: d.depot_adres });
  const kleur = h('input', { type: 'color', value: i.merkkleur }), logo = h('input', { type: 'url', placeholder: 'https://...', value: i.logo_url || '' });
  const getal = k => h('input', { type: 'number', step: 'any', value: i[k] });
  const g = Object.fromEntries(['sluit_uur', 'min_dagen_vooruit', 'max_dagen_vooruit', 'venster_min', 'snelheid_kmh', 'omrijfactor', 'parkeer_min', 'standaard_duur_min', 'pauze_min', 'vertraging_min', 'bewaar_maanden', 'weken_vooruit', 'herinnering_dagen', 'laad_start_min', 'laad_eind_min'].map(k => [k, getal(k)]));
  const akkoord = h('input', { type: 'checkbox', checked: !!i.akkoord_verplicht }), dank = h('input', { type: 'checkbox', checked: !!i.bedankmail }), wa = h('input', { value: i.whatsapp_nummer || '', placeholder: '06 12345678' });
  const sj = Object.fromEntries(Object.keys(WA_BERICHTEN).map(k => [k, h('input', { value: i.whatsapp_sjablonen?.[k] || '', placeholder: 'niet via WhatsApp', 'aria-label': `WATI-sjabloon voor ${WA_BERICHTEN[k]}` })]));
  const pUrl = h('input', { type: 'url', value: i.portaal_url || '', placeholder: 'https://portal.ikmaakjefiets.nl' }), pTicket = h('input', { type: 'url', value: i.portaal_ticket_url || '', placeholder: 'https://portal.ikmaakjefiets.nl/ticket/{referentie}' });
  const regelsEl = regelsEditor(i.regels, i, 'Tijdvakken en sluittijd per weekdag instellen (anders: elke dag dezelfde tijdvakken en het sluituur hieronder)');
  const kantoorMail = h('input', { type: 'email', value: i.kantoor_email || '', placeholder: 'planning@voorbeeld.nl' });
  const pauzeVan = h('input', { type: 'time', value: naarTijd(i.pauze_van) }), pauzeTot = h('input', { type: 'time', value: naarTijd(i.pauze_tot) });
  const autoOpt = h('input', { type: 'checkbox', checked: !!i.auto_optimaliseer }), autoVast = h('input', { type: 'checkbox', checked: !!i.auto_vastzetten });
  const tvRij = t => ({ code: h('input', { value: t?.code || '', placeholder: 'code, bv. avond', disabled: !!t, style: 'width:8rem' }), label: h('input', { value: t?.label || '', placeholder: '18:00 - 21:00' }), van: h('input', { type: 'time', value: t ? naarTijd(t.van) : '' }), tot: h('input', { type: 'time', value: t ? naarTijd(t.tot) : '' }), standaard: h('input', { type: 'checkbox', checked: t ? t.standaard !== false : true }) });
  const tv = [...i.tijdvakken.map(tvRij), tvRij(null)];
  const motorTekst = !motor.ingesteld ? 'Ingebouwde rekenmotor (VROOM_URL is niet ingesteld).' : motor.bereikbaar ? `VROOM op ${motor.adres} is bereikbaar.` : `VROOM op ${motor.adres} reageert niet; de ingebouwde rekenmotor neemt het over tot hij terug is.`;
  return [h('div', { class: 'melding ' + (motor.ingesteld && motor.bereikbaar ? '' : 'let-op') }, h('strong', {}, 'Rekenmotor: '), motorTekst, ' Reistijden: ', motor.osrm ? 'OSRM (echte rijtijden).' : 'schatting op afstand (OSRM_URL is niet ingesteld).'),
    inDelen(h('div', { class: 'kaart' }, h('h2', {}, 'Instellingen'),
    h('div', { class: 'kolommen' }, veld('Bedrijfsnaam', naam), veld('Depot (start en einde van elke rit)', adres)),
    h('p', { class: 'zacht klein' }, `Depot op de kaart: ${d.depot_lat?.toFixed(5)}, ${d.depot_lon?.toFixed(5)}`),
    h('h3', { style: 'margin-top:.5rem' }, 'Huisstijl'),
    h('div', { class: 'kolommen' }, veld('Huiskleur', kleur), veld('Logo (https-adres, leeg = bedrijfsnaam als tekst)', logo)),
    h('p', { class: 'zacht klein' }, 'Geldt voor de klantpagina\'s, de monteur-pagina en de e-mails. Tekst op de huiskleur wordt vanzelf zwart of wit, wat het best leesbaar is.'),
    h('h3', { style: 'margin-top:1rem' }, 'Tijdvakken voor de klant'),
    h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Code', 'Tekst voor de klant', 'Van', 'Tot', 'Standaard'].map(k => h('th', {}, k)))), h('tbody', {}, tv.map(t => h('tr', {}, h('td', {}, t.code), h('td', {}, t.label), h('td', {}, t.van), h('td', {}, t.tot), h('td', {}, t.standaard)))))),
    h('p', { class: 'zacht klein' }, 'Een tijdvak zonder vinkje bij Standaard geldt alleen waar de boekregels het noemen, bijvoorbeeld een blok van 10:00 tot 18:00 voor ophalen en afleveren. De onderste regel voegt een tijdvak toe.'),
    h('h3', { style: 'margin-top:1rem' }, 'Standaard boekregels'), regelsEl.el,
    h('h3', { style: 'margin-top:1rem' }, 'Regels'),
    h('div', { class: 'kolommen' }, veld('Dag sluit de dag ervoor om (uur)', g.sluit_uur), veld('Minimaal dagen vooruit', g.min_dagen_vooruit), veld('Maximaal dagen vooruit', g.max_dagen_vooruit), veld('Tijdvak in track & trace (min)', g.venster_min), veld('Standaardduur klus (min)', g.standaard_duur_min), veld('Vertragingsbericht vanaf (min later, 0 = nooit)', g.vertraging_min), veld('Klantgegevens wissen na (maanden, 0 = nooit)', g.bewaar_maanden), veld('Vaste week openzetten (weken vooruit)', g.weken_vooruit), veld('Herinnering als klant niet plant (na dagen, 0 = nooit)', g.herinnering_dagen)),
    h('h3', { style: 'margin-top:1rem' }, 'Bij de klant'),
    h('div', { class: 'rij', style: 'margin-bottom:.5rem' }, h('label', { class: 'vink' }, akkoord, 'Akkoordverklaring verplicht bij afronden (reparatie en afleveren)'), h('label', { class: 'vink', style: 'margin-left:1rem' }, dank, 'Bedankmail na afronden, met de vraag om een beoordeling')),
    h('div', { class: 'kolommen' }, veld('WhatsApp-nummer voor klanten', wa), veld('Laden bij vertrek depot (min)', g.laad_start_min), veld('Lossen bij terugkomst (min)', g.laad_eind_min)),
    h('p', { class: 'zacht klein' }, 'Met een WhatsApp-nummer krijgen klanten op hun pagina een knop om jullie een bericht te sturen. Laden en lossen gaat van de rijtijd af: de bus vertrekt zoveel minuten na de starttijd van de rit.'),
    h('h3', { style: 'margin-top:1rem' }, 'Automatisch via WhatsApp (WATI)'),
    h('p', { class: 'zacht klein' }, 'Vul per bericht de naam in van het sjabloon zoals het in WATI heet. Een leeg veld betekent: dat bericht gaat alleen per e-mail. De teksten en variabelen voor de sjablonen staan in deploy/whatsapp-sjablonen.md. Testen doe je op de Systeem-pagina.'),
    h('div', { class: 'kolommen' }, Object.entries(sj).map(([k, el]) => veld(WA_BERICHTEN[k], el))),
    h('h3', { style: 'margin-top:1rem' }, 'Portaal'),
    h('p', { class: 'zacht klein' }, 'Het portaal is waar werkbonnen binnenkomen en worden beoordeeld; goedgekeurde bonnen komen vanzelf in de planner. Met het eerste adres staat er in het menu een knop naar het portaal. Met het tweede opent "Open in portaal" bij een werkorder direct het juiste ticket; zet {referentie} op de plek van het ticketnummer.'),
    h('div', { class: 'kolommen' }, veld('Adres van het portaal', pUrl), veld('Adres van één ticket (optioneel)', pTicket)),
    h('h3', { style: 'margin-top:1rem' }, 'Meldingen aan kantoor'),
    h('div', { class: 'kolommen' }, veld('E-mailadres van kantoor', kantoorMail)),
    h('p', { class: 'zacht klein' }, 'Hier komt een bericht bij een niet gelukt bezoek, bij een melding van een monteur en elke dag na het sluitmoment een overzicht voor morgen (alleen als er iets te doen is).'),
    h('h3', { style: 'margin-top:1rem' }, 'Op het sluitmoment'),
    h('div', { class: 'rij', style: 'margin-bottom:.5rem' }, h('label', { class: 'vink' }, autoOpt, 'Rit automatisch optimaliseren'), h('label', { class: 'vink', style: 'margin-left:1rem' }, autoVast, 'en daarna automatisch vastzetten (klanten krijgen direct hun tijdvak van een uur)')),
    h('p', { class: 'zacht klein' }, 'Automatisch vastzetten gebeurt alleen als elke werkorder in de route past. Past er iets niet, dan blijft de rit open staan voor kantoor.'),
    h('h3', { style: 'margin-top:1rem' }, 'Pauze van de monteur'),
    h('div', { class: 'kolommen' }, veld('Standaardpauze nieuwe ritten (min)', g.pauze_min), veld('Pauze begint op zijn vroegst', pauzeVan), veld('Uiterlijk gepauzeerd voor', pauzeTot)),
    h('h3', { style: 'margin-top:1rem' }, 'Reistijdschatting'),
    h('div', { class: 'kolommen' }, veld('Gemiddelde snelheid (km/u)', g.snelheid_kmh), veld('Omrijfactor', g.omrijfactor), veld('Parkeren per stop (min)', g.parkeer_min)),
    h('button', { class: 'primair', style: 'margin-top:.5rem', onclick: () => doe(() => api('/beheer/instellingen', { method: 'PUT', body: { naam: naam.value, depot_adres: adres.value, instellingen: { ...Object.fromEntries(Object.entries(g).map(([k, el]) => [k, Number(el.value)])), kantoor_email: kantoorMail.value, pauze_van: naarMin(pauzeVan.value), pauze_tot: naarMin(pauzeTot.value), auto_optimaliseer: autoOpt.checked ? 1 : 0, auto_vastzetten: autoVast.checked ? 1 : 0, merkkleur: kleur.value, logo_url: logo.value.trim(), tijdvakken: tv.filter(t => t.code.value.trim() && t.van.value && t.tot.value).map(t => ({ code: t.code.value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'), label: t.label.value || `${t.van.value} - ${t.tot.value}`, van: naarMin(t.van.value), tot: naarMin(t.tot.value), standaard: t.standaard.checked })), regels: regelsEl.waarde(), akkoord_verplicht: akkoord.checked ? 1 : 0, bedankmail: dank.checked ? 1 : 0, whatsapp_nummer: wa.value, portaal_url: pUrl.value, portaal_ticket_url: pTicket.value, whatsapp_sjablonen: Object.fromEntries(Object.entries(sj).map(([k, el]) => [k, el.value.trim()])) } } }).then(u => { merk(); if (!u.adres_gevonden) throw new Error('Opgeslagen, maar het depotadres is niet gevonden; de oude plek op de kaart is behouden.'); }), 'Instellingen opgeslagen.') }, 'Opslaan')))];
}

// ---- Rapportage --------------------------------------------------------------------------------
let rapVan = plusDag(vandaag(), -30), rapTot = vandaag();
async function rapport() {
  const d = await api(`/beheer/rapport?van=${rapVan}&tot=${rapTot}`), t = d.totaal;
  const pct = (a, b) => (b ? `${Math.round(a / b * 100)}%` : '-');
  const afw = m => (m == null ? '-' : m === 0 ? 'op schema' : `${Math.abs(m)} min ${m > 0 ? 'later' : 'eerder'}`);
  return [
    h('div', { class: 'kaart' }, h('div', { class: 'rij tussen' }, h('h2', {}, 'Rapportage'),
      h('div', { class: 'rij' }, h('input', { type: 'date', value: rapVan, onchange: e => { rapVan = e.target.value; toon(); } }), 'tot en met', h('input', { type: 'date', value: rapTot, onchange: e => { rapTot = e.target.value; toon(); } }),
        h('a', { class: 'knop', href: `/api/beheer/rapport.csv?van=${rapVan}&tot=${rapTot}` }, 'Download CSV'))),
      h('div', { class: 'tegels', style: 'margin-top:1rem' },
        tegel('Bezoeken', t.stops, `${d.ritten.length} ${d.ritten.length === 1 ? 'rit' : 'ritten'}`),
        tegel('Afgerond', t.afgerond, `${t.niet_gelukt} niet gelukt`),
        tegel('Binnen gemeld tijdvak', pct(t.op_tijd, t.bezocht), `${t.op_tijd} van ${t.bezocht} bezochte adressen`),
        tegel('Gemiddelde afwijking', t.gem_afwijking == null ? '-' : `${t.gem_afwijking > 0 ? '+' : ''}${t.gem_afwijking} min`, 'aankomst ten opzichte van planning'),
        tegel('Beoordeling', t.gem_beoordeling == null ? '-' : `${String(t.gem_beoordeling).replace('.', ',')} ★`, `${t.beoordelingen} ${t.beoordelingen === 1 ? 'beoordeling' : 'beoordelingen'} van klanten`),
        tegel('Werk gepland', `${Math.round(t.werk_min / 60)} uur`, 'som van de klusduur')),
      h('p', { class: 'zacht klein' }, '"Binnen gemeld tijdvak" telt een bezoek als de monteur aankwam binnen het uur dat bij het vastzetten aan de klant is gemeld.')),
    h('div', { class: 'kaart' }, h('h2', {}, 'Per rit'), !d.ritten.length ? h('p', { class: 'zacht' }, 'Geen ritten met werkorders in deze periode.') : h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Datum', 'Monteur', 'Status', 'Stops', 'Afgerond', 'Niet gelukt', 'Binnen tijdvak', 'Afwijking', 'Eerste aankomst', 'Laatste vertrek'].map(k => h('th', {}, k)))),
      h('tbody', {}, d.ritten.map(r => h('tr', {},
        h('td', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); datum = r.datum; tab = 'planning'; toon(); } }, dagNaam(r.datum))),
        h('td', {}, r.monteur_naam), h('td', {}, statusLabel(r.rit_status)), h('td', {}, r.stops), h('td', {}, r.afgerond), h('td', {}, r.niet_gelukt),
        h('td', {}, r.bezocht ? `${pct(r.op_tijd, r.bezocht)} (${r.op_tijd}/${r.bezocht})` : '-'), h('td', {}, afw(r.gem_afwijking)), h('td', {}, r.eerste_aankomst), h('td', {}, r.laatste_vertrek))))))),
    d.beoordelingen.length ? h('div', { class: 'kaart' }, h('h2', {}, 'Beoordelingen van klanten'), h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Datum', 'Klant', 'Monteur', 'Sterren', 'Opmerking'].map(k => h('th', {}, k)))),
      h('tbody', {}, d.beoordelingen.map(w => h('tr', {}, h('td', {}, dagNaam(w.datum)), h('td', {}, w.klant_naam, h('div', { class: 'zacht klein' }, w.extern_ref)), h('td', {}, w.monteur_naam), h('td', { style: 'white-space:nowrap;color:var(--merk);font-size:1.05rem', 'aria-label': `${w.score} van 5` }, '★'.repeat(w.score), h('span', { style: 'color:var(--lijn)' }, '★'.repeat(5 - w.score))), h('td', {}, w.tekst || ''))))))) : null,
    d.niet_gelukt.length ? h('div', { class: 'kaart' }, h('h2', {}, 'Niet gelukte bezoeken'), h('div', { class: 'tabel-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Datum', 'Referentie', 'Klant', 'Monteur', 'Reden'].map(k => h('th', {}, k)))),
      h('tbody', {}, d.niet_gelukt.map(w => h('tr', {}, h('td', {}, dagNaam(w.datum)), h('td', {}, w.extern_ref), h('td', {}, w.klant_naam), h('td', {}, w.monteur_naam), h('td', {}, w.reden))))))) : null,
  ];
}


// ---- Aan de slag: wat ontbreekt er nog voor de eerste planning? -------------------------------
function aanDeSlag(st) {
  const stappen = [[st.monteurs > 0, 'Voeg een monteur toe', 'monteurs'], [st.regios > 0, "Maak regio's aan (mag later)", 'regios'], [st.ritten > 0, 'Zet ritten open of leg een vaste week vast', 'ritten'], [st.werkorders > 0, 'Voeg een werkorder toe of koppel het portaal', 'werkorders']];
  if (stappen.every(x => x[0]) || (st.monteurs && st.ritten && st.werkorders)) return null;
  return h('div', { class: 'kaart' }, h('h2', {}, 'Aan de slag'), h('ul', { class: 'afvink' }, stappen.map(([klaar, tekst, naar]) =>
    h('li', { class: klaar ? 'klaar' : '' }, klaar ? tekst : h('a', { href: '#', onclick: e => { e.preventDefault(); tab = naar; toon(); } }, tekst)))));
}

// ---- Werkorder: alles op één plek -------------------------------------------------------------
const moment = t => new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
async function details(id) {
  let w;
  try { w = await api(`/beheer/werkorders/${id}/details`); } catch (e) { zeg(e.message, 'fout'); return toon(); }
  const regel = (k, v) => (v ? h('div', {}, h('div', { class: 'zacht klein' }, k), h('div', {}, v)) : null);
  const dlg = h('dialog', {}, h('div', { class: 'rij tussen' }, h('h2', { style: 'margin:0' }, `${w.klant_naam || 'Klant'} (${w.extern_ref})`), statusLabel(w.status)),
    h('div', { class: 'kolommen', style: 'margin:1rem 0' },
      regel('Adres', `${w.straat || ''} ${w.huisnummer || ''}, ${w.postcode || ''} ${w.plaats || ''}`), regel('Contact', [w.email, w.telefoon].filter(Boolean).join(', ')),
      regel('Klus', `${w.werksoort || 'onbekend'}${w.soort !== 'stop' ? ` (${SOORT[w.soort].toLowerCase()})` : ''}, ${w.duur_min} min${w.prioriteit > 0 ? ', voorrang' : ''}`), regel('Afspraak', w.datum ? `${dagNaam(w.datum)}${w.tijdvak ? `, ${w.tijdvak}` : ''}${w.monteur_naam ? `, ${w.monteur_naam}` : ''}` : ''),
      regel('Omschrijving', w.omschrijving), regel('Taal van de klant', w.taal === 'en' ? 'Engels' : ''),
      regel('Opmerking van de klant', w.klant_opmerking), regel('Notitie van de monteur', w.monteur_notitie), regel('Reden niet gelukt', w.afmeld_reden),
      regel('Beoordeling', w.beoordeling ? `${'★'.repeat(w.beoordeling)} ${w.beoordeling_tekst || ''}` : '')),
    w.akkoord ? h('div', {}, h('h3', {}, 'Akkoordverklaring van de klant'), h('p', { style: 'margin:.2rem 0' }, `${w.akkoord.naam}, ${moment(w.akkoord.op)}. Werk volledig uitgevoerd: ${w.akkoord.uitgevoerd ? 'ja' : 'nee'}. Werkt naar behoren: ${w.akkoord.werkt ? 'ja' : 'nee'}.${w.akkoord.toelichting ? ` Toelichting: ${w.akkoord.toelichting}` : ''}`)) : null,
    notitieBlok(w),
    h('h3', {}, 'Geschiedenis'),
    !w.geschiedenis.length ? h('p', { class: 'zacht' }, 'Nog niets vastgelegd.') : h('ol', { class: 'logboek' }, w.geschiedenis.map(g => h('li', {}, h('div', {}, g.tekst), h('div', { class: 'zacht klein' }, `${moment(g.op)}, ${g.door}`)))),
    w.berichten.length ? [h('h3', {}, 'Berichten aan de klant'), h('ul', { class: 'zacht', style: 'padding-left:1.1rem;margin-top:.3rem' }, w.berichten.map(b => h('li', {}, `${moment(b.aangemaakt_op)}: ${b.onderwerp}${b.status === 'verzonden' ? '' : ` (${b.status})`}`)))] : null,
    h('div', { class: 'rij', style: 'margin-top:1rem' },
      ['niet_gelukt', 'geannuleerd'].includes(w.status) && w.lat != null ? h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/werkorders/${w.id}/opnieuw`, { method: 'POST', body: {} }), 'Er staat een nieuwe poging klaar; de klant heeft een planlink gekregen.'); } }, 'Opnieuw plannen') : null,
      w.fotos.length ? h('button', { onclick: () => { dlg.close(); toonFotos(w); } }, `${w.fotos.length} ${w.fotos.length === 1 ? 'foto' : "foto's"}`) : null,
      w.email && ['planbaar', 'dag_gekozen', 'ingepland', 'onderweg'].includes(w.status) ? h('button', { title: 'Stuurt het bericht dat bij de huidige stand hoort nog een keer', onclick: () => { dlg.close(); doe(() => api(`/beheer/werkorders/${w.id}/stuur-opnieuw`, { method: 'POST', body: {} }), u => `Bericht opnieuw gestuurd: ${u.status}.`); } }, 'Stuur bericht opnieuw') : null,
      ticketUrl ? h('a', { class: 'knop', href: ticketUrl.replace('{referentie}', encodeURIComponent(String(w.extern_ref).split('~')[0])), target: '_blank', rel: 'noopener' }, 'Open in portaal') : null,
      w.whatsapp_url ? h('a', { class: 'knop wa', href: w.whatsapp_url, target: '_blank', rel: 'noopener', title: 'Opent WhatsApp met het bericht dat bij de huidige stand hoort; je verstuurt het zelf' }, 'WhatsApp de klant') : null,
      h('a', { class: 'knop', href: w.plan_url, target: '_blank' }, 'Planlink'), h('a', { class: 'knop', href: w.volg_url, target: '_blank' }, 'Volglink'),
      h('span', { style: 'flex:1' }), h('button', { onclick: () => dlg.close() }, 'Sluiten')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// ---- Weekoverzicht en vaste weekindeling ------------------------------------------------------
let week = null;
const maandagVan = d => plusDag(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
async function weekOverzicht() {
  week ??= maandagVan(vandaag());
  const w = await api(`/beheer/week/${week}`);
  const kort = d => new Date(d + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  const cel = dag => {
    if (!dag.rit) return h('td', { class: dag.afwezig ? 'wk afwezig' : 'wk leeg' }, dag.afwezig || '');
    const r = dag.rit, deel = Math.min(100, Math.round(r.werk_min / r.ruimte_min * 100));
    return h('td', { class: 'wk' }, h('a', { href: '#', class: 'wk-rit', title: `${r.stops} stops, ${r.werk_min} min werk op ${r.ruimte_min} min werktijd (zonder reistijd)`, onclick: e => { e.preventDefault(); datum = dag.datum; tab = 'planning'; toon(); } },
      h('div', { class: 'rij tussen' }, h('strong', {}, `${r.stops} ${r.stops === 1 ? 'stop' : 'stops'}`), r.status === 'open' ? null : h('span', { class: 'zacht klein' }, statusTekst(r.status))),
      h('div', { class: 'vulling', role: 'img', 'aria-label': `${deel}% van de werktijd gevuld` }, h('span', { style: `width:${deel}%`, class: deel > 75 ? 'vol' : '' })),
      h('div', { class: 'zacht klein' }, r.regio_naam || "alle regio's"), dag.afwezig ? h('div', { class: 'label let-op' }, `afwezig: ${dag.afwezig}`) : null));
  };
  return h('div', { class: 'kaart' }, h('div', { class: 'rij tussen' }, h('h2', {}, `Week van ${dagNaam(week)}`), h('div', { class: 'rij' },
    h('button', { class: 'rond', 'aria-label': 'Vorige week', title: 'Vorige week', onclick: () => { week = plusDag(week, -7); toon(); } }, icoon('vorige')), h('button', { onclick: () => { week = maandagVan(vandaag()); toon(); } }, 'Deze week'), h('button', { class: 'rond', 'aria-label': 'Volgende week', title: 'Volgende week', onclick: () => { week = plusDag(week, 7); toon(); } }, icoon('volgende')))),
    !w.monteurs.length ? h('p', { class: 'zacht' }, 'Nog geen monteurs.') : h('div', { class: 'tabel-wrap' }, h('table', { class: 'weekrooster' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Monteur'), w.dagen.map(d => h('th', { class: d === vandaag() ? 'vandaag' : '' }, kort(d))))),
      h('tbody', {}, w.monteurs.map(m => h('tr', {}, h('th', { scope: 'row' }, m.naam), m.dagen.map(cel)))))),
    h('p', { class: 'zacht klein' }, 'De balk laat zien hoeveel van de werktijd al met klussen is gevuld, zonder reistijd. Vanaf driekwart kleurt hij donker.'));
}

async function vasteWeek(monteurs, regios, voertuigen = []) {
  const opt = ritKeuzes(regios, voertuigen), weken = h('select', {}, h('option', { value: 'alle' }, 'Elke week'), h('option', { value: 'even' }, 'Even weken'), h('option', { value: 'oneven' }, 'Oneven weken'));
  const [vast, weg] = await Promise.all([api('/beheer/weekindeling'), api('/beheer/afwezigheid')]);
  const actief = monteurs.filter(m => m.actief), DAG = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const kies = () => h('select', {}, actief.map(m => h('option', { value: m.id }, m.naam)));
  const m1 = kies(), regio = h('select', {}, h('option', { value: '' }, "Alle regio's"), regios.map(r => h('option', { value: r.id }, r.naam)));
  const start = h('input', { type: 'time', value: '08:30' }), eind = h('input', { type: 'time', value: '18:30' }), pauze = h('input', { type: 'number', min: 0, step: 5, value: 30 });
  const dagen = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map((n, i) => ({ nr: (i + 1) % 7, el: h('input', { type: 'checkbox' }), n }));
  const m2 = kies(), van = h('input', { type: 'date', value: plusDag(vandaag(), 1) }), tot = h('input', { type: 'date', value: plusDag(vandaag(), 1) }), reden = h('input', { placeholder: 'vakantie, ziek, cursus' });
  const perMonteur = Object.entries(Object.groupBy ? Object.groupBy(vast, v => v.monteur_naam) : vast.reduce((a, v) => ((a[v.monteur_naam] ??= []).push(v), a), {}));
  return h('div', { class: 'kaart' }, h('h2', {}, 'Vaste weekindeling'),
    h('p', { class: 'zacht klein' }, 'Leg vast welke monteur op welke weekdag rijdt. De planner zet deze ritten elk uur vanzelf open, zo ver vooruit als bij Instellingen staat. Feestdagen en afwezigheid worden overgeslagen.'),
    perMonteur.length ? h('div', { class: 'tabel-wrap' }, h('table', {}, h('tbody', {}, perMonteur.map(([naam, rijen]) => h('tr', {}, h('th', { scope: 'row' }, naam),
      h('td', {}, h('div', { class: 'rij' }, rijen.map(v => h('span', { class: 'label' }, `${DAG[v.weekdag]} ${naarTijd(v.start_min)}-${naarTijd(v.eind_min)}${v.naam ? `, ${v.naam}` : ''}${v.regio_naam ? `, ${v.regio_naam}` : ''}${v.werk !== 'alles' ? `, ${WERK[v.werk].toLowerCase()}` : ''}${v.weken !== 'alle' ? `, ${v.weken}e weken` : ''} `,
        h('button', { class: 'mini rond klein-kruis', 'aria-label': `${DAG[v.weekdag]} van ${naam} verwijderen`, onclick: () => doe(() => api(`/beheer/weekindeling/${v.id}`, { method: 'DELETE' }), 'Vaste dag verwijderd. Ritten die al openstaan blijven staan.') }, icoon('kruis'))))))))))) : null,
    h('div', { class: 'kolommen', style: 'margin-top:.75rem' }, veld('Monteur', m1), veld('Regio', regio), veld('Vertrek depot', start), veld('Terug op depot', eind), veld('Pauze (min)', pauze), ...opt.velden, veld('Herhaling', weken)),
    opt.zones,
    h('div', { class: 'rij', style: 'margin:.25rem 0 .75rem' }, dagen.map(d => h('label', { class: 'vink' }, d.el, d.n))),
    h('button', { class: 'primair', disabled: !actief.length, onclick: () => doe(() => api('/beheer/weekindeling', { body: { ...opt.waarde(), weken: weken.value, monteur_id: Number(m1.value), regio_id: regio.value || null, start_min: naarMin(start.value), eind_min: naarMin(eind.value), pauze_min: Number(pauze.value), weekdagen: dagen.filter(d => d.el.checked).map(d => d.nr) } }), u => `Vastgelegd. ${u.ritten} ritten opengezet.`) }, 'Vastleggen'),
    h('h3', { style: 'margin-top:1.5rem' }, 'Afwezigheid'),
    weg.length ? h('ul', { style: 'padding-left:1.1rem' }, weg.map(a => h('li', {}, `${a.monteur_naam}: ${a.van === a.tot ? dagNaam(a.van) : `${dagNaam(a.van)} tot en met ${dagNaam(a.tot)}`}${a.reden ? ` (${a.reden})` : ''} `,
      h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/afwezigheid/${a.id}`, { method: 'DELETE' }), u => `Afwezigheid ingetrokken${u.ritten ? `, ${u.ritten} ritten weer opengezet` : ''}.`) }, 'Intrekken')))) : h('p', { class: 'zacht klein' }, 'Niemand afwezig gemeld.'),
    h('div', { class: 'kolommen' }, veld('Monteur', m2), veld('Van', van), veld('Tot en met', tot), veld('Reden', reden)),
    h('button', { disabled: !actief.length, onclick: () => doe(() => api('/beheer/afwezigheid', { body: { monteur_id: Number(m2.value), van: van.value, tot: tot.value, reden: reden.value } }),
      u => `Afwezigheid vastgelegd. ${u.ritten_vervallen} lege ritten vervallen.${u.ritten_met_werk.length ? ` Let op: op ${u.ritten_met_werk.map(r => `${dagNaam(r.datum)} (${r.stops})`).join(', ')} staan al klanten; verplaats die via het planbord.` : ''}`) }, 'Afwezig melden'));
}

// ---- Gebruikers (alleen beheerder) ------------------------------------------------------------
async function gebruikers() {
  const lijst = await api('/beheer/gebruikers');
  const regel = g => {
    const naam = h('input', { value: g?.naam || '' }), email = h('input', { type: 'email', value: g?.email || '' }), ww = h('input', { type: 'password', autocomplete: 'new-password', placeholder: g ? 'ongewijzigd' : 'minstens 10 tekens' });
    const rol = h('select', {}, h('option', { value: 'planner' }, 'Planner'), h('option', { value: 'beheerder', selected: g?.rol === 'beheerder' }, 'Beheerder')), actief = h('input', { type: 'checkbox', checked: g?.actief ?? true });
    const body = () => ({ naam: naam.value, email: email.value, rol: rol.value, actief: actief.checked, wachtwoord: ww.value || undefined });
    return h('tr', {}, h('td', {}, naam), h('td', {}, email), h('td', {}, rol), h('td', {}, ww), h('td', {}, actief), h('td', { class: 'zacht klein' }, g?.laatst_ingelogd ? moment(g.laatst_ingelogd) : ''),
      h('td', { style: 'white-space:nowrap' }, g ? [h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/gebruikers/${g.id}`, { method: 'PUT', body: body() }), 'Opgeslagen.') }, 'Bewaar'), ' ', h('button', { class: 'mini gevaar', onclick: () => { if (confirm(`${g.naam} verwijderen?`)) doe(() => api(`/beheer/gebruikers/${g.id}`, { method: 'DELETE' })); } }, 'Verwijder')]
        : h('button', { class: 'mini primair', onclick: () => doe(() => api('/beheer/gebruikers', { body: body() }), 'Gebruiker toegevoegd.') }, 'Voeg toe')));
  };
  return [h('div', { class: 'kaart' }, h('h2', {}, 'Gebruikers'),
    h('p', { class: 'zacht klein' }, 'Geef iedereen op kantoor een eigen account; in de geschiedenis van een werkorder staat dan wie wat deed. Een planner kan alles behalve instellingen en gebruikers wijzigen. Het algemene wachtwoord van de server blijft werken als noodingang.'),
    h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Naam', 'E-mail', 'Rol', 'Nieuw wachtwoord', 'Actief', 'Laatst ingelogd', ''].map(k => h('th', {}, k)))), h('tbody', {}, lijst.map(regel), regel(null)))))];
}


// ---- Aandachtslijst: wat moet kantoor nu doen? ------------------------------------------------
function aandachtKaart(punten) {
  const ga = p => e => { e.preventDefault(); tab = p.naar.tab; if (p.naar.datum) datum = p.naar.datum; if (p.naar.status !== undefined) { statusFilter = p.naar.status; zoekterm = ''; } toon(); };
  const dringend = punten.filter(p => p.ernst === 'hoog').length;
  return h('div', { class: 'kaart aandacht' + (dringend ? ' dringend' : '') }, h('h2', {}, dringend ? `Vraagt nu aandacht (${dringend})` : 'Even naar kijken'),
    h('ul', {}, punten.map(p => h('li', { class: p.ernst }, h('a', { href: '#', onclick: ga(p) }, p.tekst)))));
}

// ---- Andere monteur: rit overdragen of monteur valt uit ---------------------------------------
function andereMonteur(r, d, monteurs) {
  const vrij = monteurs.filter(m => m.actief && !d.ritten.some(x => x.monteur_naam === m.naam));
  const anderen = d.ritten.filter(x => x.id !== r.id && ['open', 'gesloten', 'vastgezet'].includes(x.status));
  const kies = h('select', {}, vrij.map(m => h('option', { value: m.id }, m.naam))), reden = h('input', { placeholder: 'ziek, pech met de bus' });
  const dlg = h('dialog', {}, h('h2', {}, `Rit van ${r.monteur_naam} op ${dagNaam(r.datum)}`),
    h('h3', {}, 'Overdragen aan een collega'),
    vrij.length ? [h('p', { class: 'zacht klein' }, 'De rit blijft zoals hij is: zelfde volgorde, zelfde tijden. Klanten krijgen geen nieuw bericht; op hun volgpagina staat de nieuwe naam.'),
      h('div', { class: 'rij' }, kies, h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/ritten/${r.id}/overdragen`, { body: { monteur_id: Number(kies.value) } }), u => `Rit overgedragen aan ${u.monteur} (${u.stops} stops).`); } }, 'Draag over'))]
      : h('p', { class: 'zacht' }, 'Er is geen actieve monteur zonder rit op deze dag.'),
    h('h3', { style: 'margin-top:1.25rem' }, `${r.monteur_naam} valt uit`),
    !r.stops.length || anderen.length ? [h('p', { class: 'zacht klein' }, r.stops.length ? `De ${r.stops.length} stops worden verdeeld over ${anderen.map(x => x.monteur_naam).join(' en ')}. Ritten die al vaststonden worden opnieuw vastgezet; alleen klanten met een ander uur krijgen een e-mail. Wat niet meer past blijft zonder plek staan, met het telefoonnummer erbij.` : 'Er staan geen klanten op deze rit; hij vervalt.'),
      h('div', { class: 'rij' }, reden, h('button', { class: 'gevaar', onclick: () => { dlg.close(); doe(() => api(`/beheer/ritten/${r.id}/uitval`, { body: { reden: reden.value } }),
        u => `${u.verdeeld} stops verdeeld${u.over.length ? ` over ${u.over.join(' en ')}` : ''}. ${u.opnieuw_gemeld} klanten kregen een nieuw uur.${u.zonder_plek.length ? ` Past niet meer, graag bellen: ${u.zonder_plek.map(k => `${k.klant_naam} ${k.telefoon || '(geen nummer)'}`).join(', ')}.` : ''}${u.niet_vastgezet ? ' Zet de rit zelf vast zodra alles past.' : ''}`); } }, 'Verdeel de stops'))]
      : h('p', { class: 'zacht' }, 'Er rijdt die dag niemand anders. Draag de rit over, of haal de klanten van de rit zodat ze een nieuwe dag kunnen kiezen.'),
    h('div', { class: 'rij', style: 'margin-top:1.25rem' }, h('span', { style: 'flex:1' }), h('button', { onclick: () => dlg.close() }, 'Sluiten')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// Notitie van kantoor in het venster van de werkorder.
function notitieBlok(w) {
  const veldje = h('textarea', { rows: 2, placeholder: 'Alleen zichtbaar voor kantoor', 'aria-label': 'Notitie van kantoor' });
  veldje.value = w.kantoor_notitie || '';
  const knop = h('button', { class: 'mini', onclick: async () => { try { await api(`/beheer/werkorders/${w.id}/notitie`, { method: 'PUT', body: { tekst: veldje.value } }); knop.textContent = 'Opgeslagen'; } catch (e) { knop.textContent = e.message; } } }, 'Bewaar notitie');
  return h('div', {}, h('h3', {}, 'Notitie van kantoor'), veldje, h('div', { style: 'margin-top:.35rem' }, knop));
}

// ---- Meldingen uit het team -------------------------------------------------------------------
async function meldingen() {
  const lijst = await api('/beheer/meldingen');
  const nieuw = h('textarea', { rows: 2, placeholder: 'Wat klopt er niet, of wat mis je?' });
  const open = lijst.filter(m => !m.afgehandeld_op), klaar = lijst.filter(m => m.afgehandeld_op);
  const kaartje = m => {
    const antwoord = h('input', { placeholder: 'Wat is ermee gedaan? (mag leeg)' });
    return h('li', { class: 'kaart', style: 'margin:.6rem 0' }, h('div', { class: 'rij tussen' }, h('strong', {}, `${m.van} (${m.rol})`), h('span', { class: 'zacht klein' }, moment(m.aangemaakt_op))),
      h('p', { style: 'margin:.4rem 0;white-space:pre-wrap' }, m.tekst), m.klant_naam ? h('p', { class: 'zacht klein' }, `Bij ${m.klant_naam} (${m.extern_ref})`) : null,
      m.afgehandeld_op ? h('p', { class: 'zacht klein', style: 'margin:0' }, `Afgehandeld door ${m.afgehandeld_door}, ${moment(m.afgehandeld_op)}${m.antwoord ? `: ${m.antwoord}` : ''}`)
        : h('div', { class: 'rij' }, antwoord, h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/meldingen/${m.id}/afhandelen`, { body: { antwoord: antwoord.value } }), 'Melding afgehandeld.') }, 'Afgehandeld')));
  };
  return [h('div', { class: 'kaart' }, h('div', { class: 'rij tussen' }, h('h2', {}, 'Meldingen uit het team'), h('a', { class: 'knop', href: '/api/beheer/meldingen.csv' }, 'Download CSV')),
    h('p', { class: 'zacht klein' }, 'Tijdens de proef komt hier alles samen wat monteurs en kantoor tegenkomen. Monteurs melden via de knop onderaan hun pagina.'),
    h('label', {}, 'Zelf iets melden', nieuw), h('button', { class: 'primair', onclick: () => doe(() => api('/beheer/meldingen', { body: { tekst: nieuw.value } }), 'Melding vastgelegd.') }, 'Vastleggen')),
    h('h2', { style: 'margin-top:1rem' }, `Open (${open.length})`), open.length ? h('ul', { style: 'list-style:none;padding:0;margin:0' }, open.map(kaartje)) : h('p', { class: 'zacht' }, 'Geen openstaande meldingen.'),
    klaar.length ? [h('h2', { style: 'margin-top:1rem' }, 'Afgehandeld, laatste 30 dagen'), h('ul', { style: 'list-style:none;padding:0;margin:0' }, klaar.map(kaartje))] : null];
}

// ---- Systeem: draait alles? (alleen beheerder) ------------------------------------------------
async function systeem() {
  const s = await api('/beheer/systeem'), m = s.rekenmotor;
  return [h('div', { class: 'kaart' }, h('h2', {}, 'Systeem'),
    h('div', { class: 'tegels' },
      tegel('Versie', s.versie, `gestart ${moment(s.gestart)}`),
      tegel('Rekenmotor', m.motor === 'VROOM' ? 'VROOM' : 'Ingebouwd', !m.ingesteld ? 'VROOM_URL niet ingesteld' : m.bereikbaar ? 'bereikbaar' : 'VROOM reageert niet', m.ingesteld && !m.bereikbaar),
      tegel('E-mails verstuurd, 24 uur', s.database.mails_24u, `${s.database.mislukt_24u} mislukt`, s.database.mislukt_24u > 0),
      tegel('Database', s.database.grootte, `${s.database.werkorders} werkorders, ${s.database.fotos} foto's`)),
    h('h3', { style: 'margin-top:1rem' }, 'Klaar voor gebruik?'),
    h('ul', { class: 'afvink' }, s.inrichting.map(i => h('li', { class: i.ok ? 'klaar' : '' }, i.tekst, i.advies ? h('div', { class: 'klein', style: 'color:var(--inkt)' }, i.advies) : null))),
    h('button', { onclick: () => doe(() => api('/beheer/systeem/testmail', { method: 'POST', body: {} }), u => `Testbericht aan kantoor: ${u.status}.`) }, 'Stuur testbericht aan kantoor'),
    h('h3', { style: 'margin-top:1.25rem' }, 'WhatsApp via WATI testen'),
    h('p', { class: 'zacht klein' }, 'Stuurt het gekozen sjabloon met voorbeeldwaarden naar je eigen telefoon. Zo zie je of het adres, de sleutel en de sjabloonnaam kloppen.'),
    waTest()),
  h('div', { class: 'kaart' }, h('div', { class: 'rij tussen' }, h('h2', {}, `Fouten (${s.fouten.length})`), s.fouten.length ? h('button', { class: 'mini', onclick: () => doe(() => api('/beheer/systeem/fouten', { method: 'DELETE' }), 'Foutenlijst geleegd.') }, 'Leeg de lijst') : null),
    !s.fouten.length ? h('p', { class: 'zacht' }, 'Geen fouten vastgelegd.') : [h('p', { class: 'zacht klein' }, 'Dit zijn onverwachte fouten in de planner zelf. Stuur ze mee als je een probleem meldt.'),
      h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Wanneer', 'Waar', 'Wat'].map(k => h('th', {}, k)))), h('tbody', {}, s.fouten.map(f => h('tr', {}, h('td', { style: 'white-space:nowrap' }, moment(f.op)), h('td', {}, f.plek), h('td', {}, f.tekst))))))])];
}


// ---- Rit: soort werk, extra zones, voertuig en naam --------------------------------------------
function ritKeuzes(regios, voertuigen, r = {}) {
  const werk = h('select', {}, Object.entries(WERK).map(([k, v]) => h('option', { value: k, selected: k === (r.werk || 'alles') }, v)));
  const voertuig = h('select', {}, h('option', { value: '' }, 'Geen'), voertuigen.filter(v => v.actief).map(v => h('option', { value: v.id, selected: v.id === r.voertuig_id }, v.naam)));
  const naam = h('input', { value: r.naam || '', placeholder: 'bv. Route AMST', maxlength: 60 });
  const extra = regios.map(g => ({ id: g.id, el: h('input', { type: 'checkbox', checked: (r.extra_regio_ids || []).includes(g.id) }), naam: g.naam }));
  return {
    velden: [veld('Soort werk', werk), veld('Voertuig', voertuig), veld('Naam van de rit', naam)],
    zones: regios.length > 1 ? h('div', { class: 'rij', style: 'margin:.25rem 0' }, h('span', { class: 'zacht klein' }, 'Rijdt ook in:'), extra.map(x => h('label', { class: 'vink' }, x.el, x.naam))) : null,
    waarde: () => ({ werk: werk.value, voertuig_id: voertuig.value ? Number(voertuig.value) : null, naam: naam.value, extra_regio_ids: extra.filter(x => x.el.checked).map(x => x.id) }),
  };
}

// ---- Boekregels: tijdvakken per dag van de afspraak en sluittijd per dag waarop de klant boekt ----
const WEEK = [1, 2, 3, 4, 5, 6, 0], DAGNAAM = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
function regelsEditor(regels, inst, vinkTekst) {
  const r = regels || {}, eigen = h('input', { type: 'checkbox', checked: !!regels });
  const stdSluit = { min: inst.sluit_uur * 60, voor: inst.min_dagen_vooruit, na: inst.min_dagen_vooruit + 1 };
  const eersteDag = (d, n, wat) => h('select', { 'aria-label': `Op ${DAGNAAM[d]}, ${wat}` }, [...Array(8)].map((_, o) => h('option', { value: o, selected: o === n }, o === 0 ? 'dezelfde dag' : `${DAGNAAM[(d + o) % 7]}${o === 7 ? ' (week later)' : ''}`)));
  const rijen = WEEK.map(d => {
    const sl = r.sluiting?.[d] || stdSluit;
    return { d, vakken: inst.tijdvakken.map(t => ({ code: t.code, el: h('input', { type: 'checkbox', 'aria-label': `${DAGNAAM[d]} ${t.label}`, checked: r.per_dag ? (r.per_dag[d] || []).includes(t.code) : t.standaard !== false }) })),
      tijd: h('input', { type: 'time', value: naarTijd(Math.min(sl.min, 1439)), 'aria-label': `Sluittijd op ${DAGNAAM[d]}` }), voor: eersteDag(d, Math.min(sl.voor, 7), 'eerste dag voor de sluittijd'), na: eersteDag(d, Math.min(sl.na, 7), 'eerste dag na de sluittijd') };
  });
  const max = h('input', { type: 'number', min: 1, max: 120, value: r.max_dagen ?? inst.max_dagen_vooruit, style: 'width:6rem' });
  const blok = h('div', { style: regels ? '' : 'display:none' },
    h('p', { class: 'zacht klein', style: 'margin:.5rem 0 .2rem' }, 'Welke tijdvakken kan de klant kiezen, per dag van de afspraak? Geen vinkje op een dag betekent: die dag is niet te boeken.'),
    h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Afspraak op'), inst.tijdvakken.map(t => h('th', {}, t.label)))),
      h('tbody', {}, rijen.map(x => h('tr', {}, h('th', { scope: 'row' }, DAGNAAM[x.d]), x.vakken.map(v => h('td', {}, v.el))))))),
    h('p', { class: 'zacht klein', style: 'margin:.75rem 0 .2rem' }, 'Tot wanneer kan de klant boeken en verzetten? Per dag waarop hij dat doet: voor de sluittijd is de eerste dag nog te kiezen, daarna pas de tweede.'),
    h('div', { class: 'tabel-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Klant boekt op', 'Sluittijd', 'Daarvoor: eerste dag', 'Daarna: eerste dag'].map(k => h('th', {}, k)))),
      h('tbody', {}, rijen.map(x => h('tr', {}, h('th', { scope: 'row' }, DAGNAAM[x.d]), h('td', {}, x.tijd), h('td', {}, x.voor), h('td', {}, x.na)))))),
    h('label', { style: 'margin-top:.5rem;max-width:16rem' }, 'Maximaal dagen vooruit', max));
  eigen.addEventListener('change', () => { blok.style.display = eigen.checked ? '' : 'none'; });
  return {
    el: h('div', {}, h('label', { class: 'vink' }, eigen, vinkTekst), blok),
    waarde: () => (!eigen.checked ? null : {
      per_dag: Object.fromEntries(rijen.map(x => [x.d, x.vakken.filter(v => v.el.checked).map(v => v.code)])),
      sluiting: Object.fromEntries(rijen.map(x => [x.d, { min: naarMin(x.tijd.value || '17:00'), voor: Number(x.voor.value), na: Math.max(Number(x.voor.value), Number(x.na.value)) }])),
      max_dagen: Number(max.value) || inst.max_dagen_vooruit,
    }),
  };
}
async function regelsVenster(soort) {
  const { instellingen: inst } = await api('/beheer/instellingen');
  const ed = regelsEditor(soort.regels, inst, `Eigen boekregels voor ${soort.naam} (anders gelden de standaardregels uit Instellingen)`);
  const dlg = h('dialog', { class: 'breed' }, h('h2', {}, `Boekregels: ${soort.naam}`), ed.el,
    h('div', { class: 'rij', style: 'margin-top:1rem' },
      h('button', { class: 'primair', onclick: () => { dlg.close(); doe(() => api(`/beheer/werksoorten/${soort.id}/regels`, { method: 'PUT', body: { regels: ed.waarde() } }), 'Boekregels opgeslagen.'); } }, 'Opslaan'),
      h('button', { onclick: () => dlg.close() }, 'Annuleren')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}


function waTest() {
  const nummer = h('input', { type: 'tel', placeholder: '06 12345678', 'aria-label': 'Je eigen telefoonnummer' }), soort = h('select', { 'aria-label': 'Soort bericht' }, Object.entries(WA_BERICHTEN).map(([k, v]) => h('option', { value: k }, v)));
  return h('div', { class: 'rij' }, nummer, soort, h('button', { onclick: () => doe(() => api('/beheer/systeem/testwhatsapp', { body: { nummer: nummer.value, soort: soort.value } }), u => `WhatsApp-test: ${u.status}.`) }, 'Stuur test'));
}


// ================= Vandaag: het dashboard =======================================================
const RITKLEUR = ['#F18C25', '#2F6FDE', '#1E9E6A', '#B4479A', '#7A5AE0', '#0E9AA7'];
let dashKaart = null, dashLaag = null;
const dashKaartEl = h('div', { class: 'kaartvlak groot' });
async function vandaagScherm() {
  const dag = vandaag(), [d, punten, w] = await Promise.all([api(`/beheer/dag/${dag}`), api('/beheer/aandacht'), api(`/beheer/week/${maandagVan(dag)}`)]);
  const stops = d.ritten.flatMap(r => r.stops), klaar = stops.filter(s => s.status === 'afgerond').length, mislukt = stops.filter(s => s.status === 'niet_gelukt').length;
  const bezig = stops.filter(s => ['onderweg', 'aangekomen'].includes(s.status)).length, laat = stops.filter(s => s.loopt_uit || s.te_laat).length;
  const uur = new Date().getHours(), groet = uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond';
  const morgen = w.monteurs.reduce((n, m) => n + (m.dagen.find(x => x.datum === plusDag(dag, 1))?.rit?.stops || 0), 0);
  const kop = h('div', { class: 'held dash-held' }, h('div', {}, h('p', { class: 'oogje' }, dagNaam(dag)),
      h('h1', {}, `${groet}${ik?.naam && ik.naam !== 'Beheer' ? ` ${ik.naam.split(' ')[0]}` : ''}`, h('em', {}, stops.length ? `${stops.length} ${stops.length === 1 ? 'afspraak' : 'afspraken'} op ${d.ritten.length} ${d.ritten.length === 1 ? 'rit' : 'ritten'}` : 'Er rijdt vandaag niemand'))),
    h('div', { class: 'held-knoppen' }, h('button', { class: 'primair', onclick: () => { tab = 'planning'; datum = dag; toon(); } }, 'Naar het planbord'), h('button', { onclick: () => { tab = 'planning'; datum = plusDag(dag, 1); toon(); } }, 'Morgen plannen')));
  const tegels = h('div', { class: 'tegels' },
    tegel('Afgerond vandaag', `${klaar} van ${stops.length}`, mislukt ? `${mislukt} niet gelukt` : stops.length ? `${Math.round(klaar / stops.length * 100)}%` : 'geen stops', mislukt > 0),
    tegel('Nu bezig', bezig, bezig ? 'onderweg of bij de klant' : 'niemand onderweg'),
    tegel('Loopt uit', laat, laat ? 'klanten met vertraging' : 'alles op schema', laat > 0),
    tegel('Wacht op een dag', d.wachtrij.length, d.wachtrij.length ? 'goedgekeurd, klant moet nog kiezen' : 'niets in de wachtrij'),
    tegel('Morgen', morgen, morgen === 1 ? 'afspraak gepland' : 'afspraken gepland'));

  // Per rit: voortgang, volgende stop en verwachte tijd.
  const ritKaart = (r, ri) => {
    const gedaan = r.stops.filter(s => ['afgerond', 'niet_gelukt'].includes(s.status)).length, volgende = r.stops.find(s => !['afgerond', 'niet_gelukt', 'geannuleerd'].includes(s.status));
    return h('a', { href: '#', class: 'ritregel', onclick: e => { e.preventDefault(); tab = 'planning'; datum = dag; toon(); } },
      h('span', { class: 'stip', style: `background:${RITKLEUR[ri % RITKLEUR.length]}` }),
      h('div', { style: 'flex:1;min-width:0' }, h('div', { class: 'rij tussen' }, h('strong', {}, r.monteur_naam, r.naam ? h('span', { class: 'zacht', style: 'font-weight:500' }, ` ${r.naam}`) : null), statusLabel(r.status)),
        h('div', { class: 'vulling', role: 'img', 'aria-label': `${gedaan} van ${r.stops.length} stops gedaan` }, h('span', { style: `width:${r.stops.length ? gedaan / r.stops.length * 100 : 0}%;background:${RITKLEUR[ri % RITKLEUR.length]}` })),
        h('div', { class: 'zacht klein' }, `${gedaan} van ${r.stops.length} gedaan`, volgende ? `, volgende: ${volgende.klant_naam}${volgende.verwacht || volgende.gepland ? ` rond ${volgende.verwacht || volgende.gepland}` : ''}` : r.stops.length ? ', rit klaar' : '')));
  };
  // De komende zeven dagen in een oogopslag.
  const dagen = w.dagen.map(x => ({ datum: x, stops: w.monteurs.reduce((n, m) => n + (m.dagen.find(y => y.datum === x)?.rit?.stops || 0), 0), ritten: w.monteurs.filter(m => m.dagen.find(y => y.datum === x)?.rit).length }));
  const top = Math.max(1, ...dagen.map(x => x.stops));
  const week = h('div', { class: 'kaart' }, h('h2', {}, 'Deze week'), h('div', { class: 'weekstrip' }, dagen.map(x => h('a', { href: '#', class: x.datum === dag ? 'nu' : '', title: `${x.stops} afspraken op ${x.ritten} ritten`, onclick: e => { e.preventDefault(); tab = 'planning'; datum = x.datum; toon(); } },
    h('div', { class: 'staaf' }, h('span', { style: `height:${Math.round(x.stops / top * 100)}%` })), h('strong', {}, x.stops), h('span', { class: 'zacht klein' }, new Date(x.datum + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }))))));

  const rechts = h('div', { class: 'kaart' }, h('h2', {}, 'Ritten van vandaag'), d.ritten.length ? d.ritten.map(ritKaart) : h('p', { class: 'zacht' }, 'Geen ritten vandaag. Zet ritten open onder Ritten, of leg een vaste week vast.'));
  const delen = [kop, punten.length ? aandachtKaart(punten) : null, tegels, h('div', { class: 'dash-raster' }, h('div', { class: 'kaart kaartkaart' }, dashKaartEl, h('div', { class: 'legenda' }, d.ritten.map((r, ri) => h('span', {}, h('span', { class: 'stip', style: `background:${RITKLEUR[ri % RITKLEUR.length]}` }), r.monteur_naam)))), h('div', {}, rechts, week))];
  requestAnimationFrame(() => {
    if (!dashKaart) { dashKaart = maakKaart(dashKaartEl, d.depot, 11); dashLaag = L.layerGroup().addTo(dashKaart); }
    dashKaart.invalidateSize(); dashLaag.clearLayers();
    const alle = [[d.depot.lat, d.depot.lon]];
    L.marker(alle[0], { icon: speld('D', 'depot'), title: d.depot.adres }).addTo(dashLaag);
    d.ritten.forEach((r, ri) => {
      const kleur = RITKLEUR[ri % RITKLEUR.length], lijn = [alle[0]];
      for (const s of r.stops.filter(x => x.lat != null).sort((a, b) => (a.volgorde ?? 99) - (b.volgorde ?? 99))) {
        lijn.push([s.lat, s.lon]); alle.push([s.lat, s.lon]);
        const af = ['afgerond', 'niet_gelukt'].includes(s.status);
        L.marker([s.lat, s.lon], { icon: L.divIcon({ className: '', html: `<div class="punt ${af ? 'af' : ''} ${s.status}" style="--k:${kleur}">${s.volgorde ?? '?'}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }), title: `${s.klant_naam}, ${s.verwacht || s.gepland || 'nog geen tijd'} (${statusTekst(s.status)})` }).addTo(dashLaag);
      }
      if (lijn.length > 1) L.polyline([...lijn, lijn[0]], { color: kleur, weight: 4, opacity: .85, lineJoin: 'round' }).addTo(dashLaag);
      if (r.positie) L.marker([r.positie.lat, r.positie.lon], { icon: L.divIcon({ className: '', html: `<div class="bus" style="--k:${kleur}"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] }), title: `${r.monteur_naam} (live)`, zIndexOffset: 1000 }).addTo(dashLaag);
    });
    if (alle.length > 1) dashKaart.fitBounds(alle, { padding: [40, 40], maxZoom: 14 });
  });
  timer = setInterval(() => { if (tab === 'vandaag' && !document.querySelector('dialog[open]')) toon(); }, 60000);
  return delen;
}

// ================= Regio's: tekenen op de kaart ================================================
let regioKaart = null, regioLaag = null, teken = null; // teken = { id (null = nieuw), naam, punten: [[lat, lon]], kleur }
const regioKaartEl = h('div', { class: 'kaartvlak groot' });
async function regioScherm() {
  const [regios, stippen, o] = await Promise.all([api('/beheer/regios'), api('/beheer/kaartpunten'), api('/beheer/instellingen')]);
  const depot = { lat: o.depot_lat, lon: o.depot_lon };
  const lijst = h('div', {});
  const hulp = h('p', { class: 'zacht klein' });
  const teken_ = () => {
    if (!regioKaart) return;
    regioLaag.clearLayers();
    for (const p of stippen) L.circleMarker([p.lat, p.lon], { radius: 3, weight: 0, fillColor: '#1F1F1F', fillOpacity: .35, interactive: false }).addTo(regioLaag);
    L.marker([depot.lat, depot.lon], { icon: speld('D', 'depot'), interactive: false }).addTo(regioLaag);
    for (const r of regios) {
      if (!r.grens || teken?.id === r.id) continue;
      L.polygon(r.grens, { color: r.kleur || '#F18C25', weight: 2, fillOpacity: .14 }).addTo(regioLaag).bindTooltip(r.naam, { sticky: true }).on('click', () => { if (!teken) begin(r); });
    }
    if (teken) {
      if (teken.punten.length > 1) L.polygon(teken.punten, { color: teken.kleur, weight: 3, dashArray: '6 6', fillOpacity: .2, interactive: false }).addTo(regioLaag);
      teken.punten.forEach((p, i) => {
        const m = L.marker(p, { draggable: true, icon: L.divIcon({ className: '', html: `<div class="hoekpunt" style="--k:${teken.kleur}"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] }), title: 'Sleep om te verplaatsen, klik om te verwijderen' }).addTo(regioLaag);
        m.on('drag', e => { teken.punten[i] = [e.latlng.lat, e.latlng.lng]; });
        m.on('dragend', teken_);
        m.on('click', () => { teken.punten.splice(i, 1); teken_(); toonLijst(); });
      });
    }
  };
  const begin = r => { teken = { id: r?.id ?? null, naam: r?.naam || '', punten: r?.grens?.[0] ? r.grens[0].map(p => [...p]) : [], kleur: r?.kleur || RITKLEUR[regios.length % RITKLEUR.length] }; teken_(); toonLijst(); };
  const stop = () => { teken = null; teken_(); toonLijst(); };
  const toonLijst = () => {
    if (teken) {
      const naam = h('input', { value: teken.naam, placeholder: 'bv. Amsterdam Noord', 'aria-label': 'Naam van de regio' });
      naam.addEventListener('input', () => { teken.naam = naam.value; });
      hulp.textContent = 'Klik op de kaart om hoekpunten te zetten. Sleep een punt om het te verplaatsen, klik erop om het te verwijderen.';
      lijst.replaceChildren(h('h2', {}, teken.id ? 'Grens aanpassen' : 'Nieuwe regio'), veld('Naam', naam), h('p', { class: 'zacht klein' }, `${teken.punten.length} ${teken.punten.length === 1 ? 'punt' : 'punten'} gezet${teken.punten.length < 3 ? ', minstens drie nodig' : ''}.`),
        h('div', { class: 'rij' },
          h('button', { class: 'primair', disabled: teken.punten.length < 3, onclick: () => { const t = teken; teken = null; doe(() => (t.id ? api(`/beheer/regios/${t.id}/grens`, { method: 'PUT', body: { grens: [t.punten] } }).then(() => api(`/beheer/regios/${t.id}`, { method: 'PUT', body: { naam: t.naam || 'Regio' } })) : api('/beheer/regios/getekend', { body: { naam: t.naam, grens: [t.punten] } })), 'Regio opgeslagen.'); } }, 'Opslaan'),
          h('button', { disabled: !teken.punten.length, onclick: () => { teken.punten.pop(); teken_(); toonLijst(); } }, 'Laatste punt terug'),
          h('button', { onclick: stop }, 'Annuleren')));
      return;
    }
    hulp.textContent = 'De stippen zijn adressen van klanten uit het laatste halfjaar. Klik op een regio op de kaart om de grens aan te passen.';
    lijst.replaceChildren(h('div', { class: 'rij tussen' }, h('h2', {}, "Regio's"), h('button', { class: 'primair', onclick: () => begin(null) }, 'Regio tekenen')),
      !regios.length ? h('p', { class: 'zacht' }, "Nog geen regio's. Teken er een op de kaart, of voeg hieronder een lijst postcodes toe.") : h('ul', { class: 'regiolijst' }, regios.map(r => {
        const pc = h('input', { value: r.postcodes || '', placeholder: 'geen postcodes', 'aria-label': `Postcodes van ${r.naam}` }), naam = h('input', { value: r.naam, 'aria-label': 'Naam' });
        return h('li', {}, h('div', { class: 'rij' }, h('span', { class: 'stip', style: `background:${r.kleur || '#9aa0a6'}` }), naam, h('span', { class: 'label' }, r.grens ? 'grens op kaart' : 'alleen postcodes')),
          h('label', { class: 'klein zacht' }, 'Postcodes (los of als reeks, bv. 1011-1019, 1102)', pc),
          h('div', { class: 'rij' }, h('button', { class: 'mini', onclick: () => doe(() => api(`/beheer/regios/${r.id}`, { method: 'PUT', body: { naam: naam.value, postcodes: pc.value } }), 'Opgeslagen.') }, 'Bewaar'),
            h('button', { class: 'mini', onclick: () => begin(r) }, r.grens ? 'Grens aanpassen' : 'Grens tekenen'),
            r.grens ? h('button', { class: 'mini', onclick: () => { if (confirm(`De grens van ${r.naam} weghalen? De postcodes blijven staan.`)) doe(() => api(`/beheer/regios/${r.id}/grens`, { method: 'PUT', body: { grens: null } }), 'Grens weggehaald.'); } }, 'Grens weghalen') : null,
            h('button', { class: 'mini gevaar', onclick: () => { if (confirm(`${r.naam} verwijderen?`)) doe(() => api(`/beheer/regios/${r.id}`, { method: 'DELETE' })); } }, 'Verwijder')));
      })),
      (() => { const n = h('input', { placeholder: 'Naam' }), p = h('input', { placeholder: '1011-1019, 1102' }); return h('div', { style: 'margin-top:1rem' }, h('h3', {}, 'Regio op postcode toevoegen'), h('div', { class: 'rij' }, n, p, h('button', { onclick: () => doe(() => api('/beheer/regios', { body: { naam: n.value, postcodes: p.value } }), 'Regio toegevoegd.') }, 'Voeg toe'))); })());
  };
  toonLijst();
  requestAnimationFrame(() => {
    if (!regioKaart) {
      regioKaart = maakKaart(regioKaartEl, depot, 10); regioLaag = L.layerGroup().addTo(regioKaart);
      regioKaart.scrollWheelZoom.enable(); regioKaart.doubleClickZoom.disable();
      regioKaart.on('click', e => { if (!teken) return; teken.punten.push([e.latlng.lat, e.latlng.lng]); teken_(); toonLijst(); });
    }
    regioKaart.invalidateSize(); teken_();
  });
  return [h('div', { class: 'dash-raster regio' }, h('div', { class: 'kaart kaartkaart' }, regioKaartEl, hulp), h('div', { class: 'kaart' }, lijst)),
    h('p', { class: 'zacht klein' }, 'Een adres hoort bij een regio als de postcode in de lijst staat of als het binnen de getekende grens ligt. Een rit rijdt alleen naar adressen in zijn regio\'s.')];
}

// ================= Instellingen in overzichtelijke delen ========================================
// De instellingen blijven één formulier met één knop Opslaan; dit verdeelt ze over tabbladen op de tussenkopjes.
const INST_GROEP = { 'Tijdvakken voor de klant': 'Boeken', 'Standaard boekregels': 'Boeken', Regels: 'Boeken', 'Op het sluitmoment': 'Boeken', 'Bij de klant': 'Klant en berichten', 'Automatisch via WhatsApp (WATI)': 'WhatsApp', Portaal: 'Portaal en kantoor', 'Meldingen aan kantoor': 'Portaal en kantoor', 'Pauze van de monteur': 'Rijden', Reistijdschatting: 'Rijden', Huisstijl: 'Bedrijf' };
let instDeel = 'Boeken';
function inDelen(kaartEl) {
  const groepen = new Map(); let nu = 'Bedrijf', staart = [];
  for (const kind of [...kaartEl.children]) {
    if (kind.tagName === 'H2') { kind.remove(); continue; }
    if (kind.tagName === 'H3') nu = INST_GROEP[kind.textContent] || 'Overig';
    if (kind.tagName === 'BUTTON' || kind.classList?.contains('opslaan')) { staart.push(kind); continue; }
    if (!groepen.has(nu)) groepen.set(nu, h('section', { class: 'inst-deel' }));
    groepen.get(nu).append(kind);
  }
  const volgorde = ['Boeken', 'Klant en berichten', 'WhatsApp', 'Rijden', 'Portaal en kantoor', 'Bedrijf', 'Overig'].filter(g => groepen.has(g));
  if (!volgorde.includes(instDeel)) instDeel = volgorde[0];
  const tabs = h('div', { class: 'subtabs', role: 'tablist' }, volgorde.map(g => h('button', { role: 'tab', 'aria-selected': String(g === instDeel), onclick: e => { instDeel = g; tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b === e.currentTarget))); for (const [naam, el] of groepen) el.hidden = naam !== g; } }, g)));
  for (const [naam, el] of groepen) { el.hidden = naam !== instDeel; el.querySelector('h3')?.style.removeProperty('margin-top'); }
  kaartEl.replaceChildren(h('div', { class: 'rij tussen', style: 'align-items:flex-start' }, h('h2', {}, 'Instellingen'), h('div', { class: 'opslaanbalk' }, staart)), tabs, ...groepen.values());
  return kaartEl;
}

toon();
