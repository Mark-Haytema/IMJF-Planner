// v2: het partnerportaal (/partner en alles eronder). Bedrijven die fietsen van hun klanten of medewerkers door
// IkMaakJeFiets laten repareren, maken hier werkorders aan en volgen die. Zakelijk en snel: veel in één keer zichtbaar
// op een laptop aan de balie, en bruikbaar op een telefoon.
//
// Adressen (elk scherm is een eigen, deelbare link; de terugknop werkt):
//   /partner                      overzicht (dashboard)          /partner/nieuw            nieuwe werkorder
//   /partner/werkorders           lijst met filters               /partner/werkorders/<id>  één werkorder
//   /partner/bedrijf              bedrijf, collega's, wachtwoord
//   /partner/inloggen, /partner/aanmelden, /partner/wachtwoord-vergeten
//   /partner/nieuw-wachtwoord?code=...   (ook /partner/wachtwoord-instellen en /partner/uitnodiging: de link uit de mail)
// Modules: hulp.js (navigatie, aanroepen), nieuw.js, werkorders.js, bedrijf.js. Opmaak: "== v2 partner ==" in stijl.css.
import { h, merk, icoon, veld, toast, leeg, logoVan } from '/gedeeld.js';
import { vraag, ga, link, zetNavigatie, statusLabel, fietsKort, kortMoment, zetVeldfouten, metKnop, titel } from './hulp.js';
import { BEDRIJFSSOORTEN_OPTIES, AANTALLEN_OPTIES } from './keuzes.js';
import { zetAchtergrond, wisAchtergrond } from '/achtergrond.js';

const app = document.getElementById('app');
const balk = document.getElementById('prt-balk');
let ik = null;           // { naam, email, partner_naam } als er een actieve partner is ingelogd
let wacht = null;        // de melding van de server als het account (nog) niet actief is
let huisstijl = null;

const OPENBAAR = ['/partner/inloggen', '/partner/aanmelden', '/partner/wachtwoord-vergeten'];
const CODEPADEN = ['/partner/nieuw-wachtwoord', '/partner/wachtwoord-instellen', '/partner/uitnodiging'];

async function wieIsEr() {
  ik = null; wacht = null;
  try { ik = await vraag('/ik'); } catch (e) { if (e.status === 403) wacht = e.message; else if (e.status !== 401) throw e; }
}

// ---- De zwarte balk bovenaan ----
const MENU = [['/partner', 'Overzicht'], ['/partner/werkorders', 'Werkorders'], ['/partner/nieuw', 'Nieuwe werkorder'], ['/partner/bedrijf', 'Bedrijf']];
function tekenBalk() {
  const pad = location.pathname.replace(/\/$/, '') || '/partner';
  const actief = p => (p === '/partner' ? pad === '/partner' : pad.startsWith(p));
  balk.hidden = false;
  // Vóór het inloggen (ook aanmelden, wachtwoord vergeten en de wachtpagina): de foto met de lus erachter, donker.
  if (ik) wisAchtergrond(); else zetAchtergrond('fietsenrij', { inlog: true });
  balk.replaceChildren(h('div', { class: 'prt-balk-binnen' },
    link(ik ? '/partner' : '/partner/inloggen', { class: 'prt-balk-logo', 'aria-label': 'Partnerportaal, naar het overzicht' }, h('img', { src: logoVan(huisstijl, true), alt: huisstijl?.naam || 'IkMaakJeFiets' })),
    h('span', { class: 'prt-balk-titel' }, 'Partnerportaal'),
    ik ? h('nav', { class: 'prt-menu', 'aria-label': 'Partnerportaal' }, MENU.map(([p, t]) => link(p, { class: actief(p) ? 'actief' : '', 'aria-current': actief(p) ? 'page' : null }, t))) : h('span', { class: 'prt-ruimte' }),
    ik || wacht ? h('div', { class: 'prt-balk-wie' },
      ik ? h('span', { class: 'prt-bedrijf', title: `${ik.naam}, ${ik.partner_naam}` }, icoon('persoon'), h('span', {}, ik.partner_naam)) : null,
      h('button', { type: 'button', class: 'mini prt-uit', onclick: uitloggen }, icoon('uitloggen'), h('span', {}, 'Uitloggen'))) : null));
}

async function uitloggen() {
  try { await vraag('/uitloggen', { body: {} }); } catch { /* het cookie is hoe dan ook weg of verlopen */ }
  ik = null; wacht = null;
  ga('/partner/inloggen');
  toast('Je bent uitgelogd');
}

// ---- Router ----
let teller = 0;
async function toon() {
  const nr = ++teller;
  const pad = location.pathname.replace(/\/$/, '') || '/partner';
  const code = new URLSearchParams(location.search).get('code');
  const scherm = h('div', { class: 'prt-scherm' });
  try {
    if (code && CODEPADEN.includes(pad)) { tekenBalk(); return vervang(nr, wachtwoordInstellen(code)); }
    if (!ik && !wacht) await wieIsEr();
    if (nr !== teller) return;
    tekenBalk();
    if (pad === '/partner/aanmelden') return vervang(nr, ik ? naarOverzicht() : aanmelden());
    if (pad === '/partner/wachtwoord-vergeten') return vervang(nr, wachtwoordVergeten());
    if (wacht) return vervang(nr, wachtpagina());
    if (!ik) {
      if (pad !== '/partner/inloggen') history.replaceState({}, '', '/partner/inloggen' + (OPENBAAR.includes(pad) || pad === '/partner' ? '' : `?terug=${encodeURIComponent(pad + location.search)}`));
      tekenBalk();
      return vervang(nr, inloggen());
    }
    if (pad === '/partner/inloggen') { history.replaceState({}, '', '/partner'); tekenBalk(); return vervang(nr, await overzicht()); }
    if (pad === '/partner') return vervang(nr, await overzicht());
    if (pad === '/partner/nieuw') return vervang(nr, (await import('./nieuw.js')).nieuweWerkorder(ik));
    if (pad === '/partner/werkorders') return vervang(nr, await (await import('./werkorders.js')).lijst());
    const m = pad.match(/^\/partner\/werkorders\/(\d{1,9})$/);
    if (m) return vervang(nr, await (await import('./werkorders.js')).detail(m[1]));
    if (pad === '/partner/bedrijf') return vervang(nr, await (await import('./bedrijf.js')).bedrijf(ik));
    titel('Niet gevonden');
    scherm.append(leeg({ icoon: 'info', titel: 'Deze pagina bestaat niet', tekst: 'Misschien is de link verouderd.', knop: link('/partner', { class: 'knop primair' }, 'Naar het overzicht') }));
    vervang(nr, scherm);
  } catch (e) {
    if (e.status === 401) { ik = null; wacht = null; return ga('/partner/inloggen', { vervang: true }); }
    if (e.status === 403) { ik = null; wacht = e.message; tekenBalk(); return vervang(nr, wachtpagina()); }
    if (nr !== teller) return;
    titel('Er ging iets mis');
    vervang(nr, h('div', { class: 'prt-scherm' }, leeg({ icoon: 'info', titel: e.status === 404 ? 'Niet gevonden' : 'Dit lukte niet', tekst: e.message,
      knop: e.status === 404 ? h('a', { class: 'knop primair', href: '/partner/werkorders' }, 'Naar de werkorders')
        : h('button', { type: 'button', class: 'primair', onclick: () => toon() }, 'Opnieuw proberen') })));
  }
}
function vervang(nr, el) {
  if (nr !== teller) return;
  app.replaceChildren(el);
  // Na een paginawissel: bovenaan beginnen en de focus op de inhoud, zodat een schermlezer het nieuwe scherm hoort.
  window.scrollTo(0, 0);
  if (document.activeElement === document.body || balk.contains(document.activeElement)) app.focus({ preventScroll: true });
}
function naarOverzicht() { history.replaceState({}, '', '/partner'); setTimeout(toon); return h('div'); }

// Links binnen het portaal openen zonder de pagina te herladen (met Ctrl/Cmd of middelklik: gewoon een nieuw tabblad).
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[data-intern]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
  e.preventDefault();
  ga(a.getAttribute('href'));
});
window.addEventListener('popstate', () => toon());
zetNavigatie(toon);

// ---- Inloggen en wachtwoord ----
function kaartScherm(oogje, kop, intro, ...inhoud) {
  return h('div', { class: 'prt-scherm prt-smal' },
    h('section', { class: 'held prt-held-klein' }, h('p', { class: 'oogje' }, oogje), h('h1', {}, kop), intro ? h('p', {}, intro) : null),
    h('div', { class: 'kaart prt-kaart' }, ...inhoud));
}

function inloggen() {
  titel('Inloggen');
  const email = veld({ label: 'E-mailadres', naam: 'email', type: 'email', verplicht: true, autocomplete: 'username', inputmode: 'email', autocapitalize: 'off', spellcheck: 'false' });
  const ww = veld({ label: 'Wachtwoord', naam: 'wachtwoord', type: 'password', verplicht: true, autocomplete: 'current-password' });
  const melding = h('p', { class: 'melding fout', role: 'alert', hidden: true });
  const knop = h('button', { type: 'submit', class: 'primair groot' }, 'Inloggen');
  const form = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault();
    melding.hidden = true;
    email.zetFout(email.invoer.value.trim() ? null : 'Vul je e-mailadres in.');
    ww.zetFout(ww.invoer.value ? null : 'Vul je wachtwoord in.');
    if (!email.invoer.value.trim()) return email.invoer.focus();
    if (!ww.invoer.value) return ww.invoer.focus();
    await metKnop(knop, async () => {
      try {
        await vraag('/inloggen', { body: { email: email.invoer.value.trim(), wachtwoord: ww.invoer.value } });
        await wieIsEr();
        const terug = new URLSearchParams(location.search).get('terug');
        ga(terug && /^\/partner(\/[\w/-]*)?(\?[\w=&%.-]*)?$/.test(terug) ? terug : '/partner', { vervang: true });
      } catch (err) {
        melding.textContent = err.message; melding.hidden = false;
        ww.invoer.value = ''; ww.invoer.focus();
      }
    }, 'Bezig met inloggen...');
  } }, melding, email, ww, knop,
  h('p', { class: 'prt-onder' }, link('/partner/wachtwoord-vergeten', {}, 'Wachtwoord vergeten?')));
  setTimeout(() => email.invoer.focus());
  return h('div', { class: 'prt-scherm prt-inlog' },
    h('section', { class: 'held prt-inlog-held' }, h('p', { class: 'oogje' }, 'Voor zakelijke partners'), h('h1', {}, 'Partnerportaal'),
      h('p', {}, 'Werkorders aanmaken voor je klanten of medewerkers en zien hoe ver de reparatie is.'),
      h('ul', { class: 'prt-pluspunten' },
        h('li', {}, icoon('vink'), 'Meerdere fietsen in één werkorder'),
        h('li', {}, icoon('vink'), 'Op locatie, ophalen en brengen of in onze werkplaats'),
        h('li', {}, icoon('vink'), 'Alle werkorders en hun status op één plek, ook als CSV'))),
    h('div', { class: 'kaart prt-kaart' }, h('h2', {}, 'Inloggen'), form,
      h('div', { class: 'prt-nieuw-hier' }, h('p', {}, h('strong', {}, 'Nog geen partner?'), ' Meld je bedrijf aan; we nemen binnen twee werkdagen contact op.'),
        link('/partner/aanmelden', { class: 'knop' }, 'Aanmelden als partner'))));
}

function wachtwoordVergeten() {
  titel('Wachtwoord vergeten');
  const email = veld({ label: 'E-mailadres', naam: 'email', type: 'email', verplicht: true, autocomplete: 'username', inputmode: 'email', autocapitalize: 'off' });
  const knop = h('button', { type: 'submit', class: 'primair groot' }, 'Stuur een link');
  const doos = h('div', {});
  const form = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault();
    const w = email.invoer.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(w)) { email.zetFout('Vul een geldig e-mailadres in.'); return email.invoer.focus(); }
    email.zetFout(null);
    await metKnop(knop, async () => {
      try {
        await vraag('/wachtwoord-vergeten', { body: { email: w } });
        doos.replaceChildren(h('div', { class: 'melding', role: 'status' }, 'Als dit adres bij ons bekend is, staat er binnen een paar minuten een mail met een link in je inbox. De link is een uur geldig.'),
          link('/partner/inloggen', { class: 'knop' }, 'Terug naar inloggen'));
      } catch (err) { email.zetFout(err.message); }
    });
  } }, email, knop);
  doos.append(form, h('p', { class: 'prt-onder' }, link('/partner/inloggen', {}, 'Terug naar inloggen')));
  return kaartScherm('Partnerportaal', 'Wachtwoord vergeten', 'Vul je e-mailadres in. Je krijgt een link om een nieuw wachtwoord te kiezen.', doos);
}

function wachtwoordInstellen(code) {
  titel('Wachtwoord kiezen');
  const uitnodiging = location.pathname !== '/partner/nieuw-wachtwoord';
  const ww = veld({ label: 'Nieuw wachtwoord', naam: 'wachtwoord', type: 'password', verplicht: true, autocomplete: 'new-password', hulp: 'Minstens 10 tekens. Een zin van een paar woorden is sterk en makkelijk te onthouden.', minlength: 10 });
  const ww2 = veld({ label: 'Herhaal het wachtwoord', naam: 'wachtwoord2', type: 'password', verplicht: true, autocomplete: 'new-password' });
  const melding = h('div', { class: 'melding fout', role: 'alert', hidden: true });
  const knop = h('button', { type: 'submit', class: 'primair groot' }, 'Wachtwoord opslaan');
  const form = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault();
    melding.hidden = true;
    const a = ww.invoer.value, b = ww2.invoer.value;
    ww.zetFout(a.length < 10 ? 'Kies een wachtwoord van minstens 10 tekens.' : null);
    ww2.zetFout(a.length >= 10 && a !== b ? 'De twee wachtwoorden zijn niet gelijk.' : null);
    if (a.length < 10) return ww.invoer.focus();
    if (a !== b) return ww2.invoer.focus();
    await metKnop(knop, async () => {
      try {
        await vraag('/wachtwoord-instellen', { body: { code, wachtwoord: a } });
        ik = null; wacht = null;
        await wieIsEr();
        toast('Je wachtwoord is opgeslagen');
        ga('/partner', { vervang: true });
      } catch (err) {
        melding.replaceChildren(err.message, ' ', link('/partner/wachtwoord-vergeten', {}, 'Nieuwe link aanvragen'));
        melding.hidden = false;
      }
    });
  } }, melding, ww, ww2, knop);
  setTimeout(() => ww.invoer.focus());
  return kaartScherm('Partnerportaal', uitnodiging ? 'Welkom' : 'Nieuw wachtwoord',
    uitnodiging ? 'Kies een wachtwoord voor je account. Daarna kun je meteen werkorders aanmaken.' : 'Kies een nieuw wachtwoord. Daarna ben je ingelogd.', form);
}

function wachtpagina() {
  titel('Aanmelding in behandeling');
  const geblokkeerd = /geblokkeerd/i.test(wacht || '');
  return h('div', { class: 'prt-scherm prt-smal' },
    h('section', { class: 'held prt-held-klein' }, h('p', { class: 'oogje' }, geblokkeerd ? 'Account' : 'Bijna zover'),
      h('h1', {}, geblokkeerd ? 'Geen toegang' : 'We kijken ernaar'), h('p', {}, wacht || '')),
    h('div', { class: 'kaart prt-kaart' },
      geblokkeerd
        ? h('p', {}, 'Dit partneraccount staat op dit moment uit. Neem contact op met kantoor als je denkt dat dit niet klopt.')
        : [h('ol', { class: 'prt-wachtstappen' },
            h('li', { class: 'klaar' }, h('strong', {}, 'Aanmelding ontvangen'), h('span', {}, 'Je account is aangemaakt.')),
            h('li', { class: 'huidig' }, h('strong', {}, 'Kantoor beoordeelt je aanmelding'), h('span', {}, 'Meestal binnen twee werkdagen. We bellen of mailen als we iets willen weten.')),
            h('li', {}, h('strong', {}, 'Werkorders aanmaken'), h('span', {}, 'Na de goedkeuring krijg je een mail en kun je hier meteen aan de slag.'))),
          h('div', { class: 'rij' }, h('button', { type: 'button', class: 'primair', onclick: async e => metKnop(e.currentTarget, async () => { await wieIsEr(); if (ik) toast('Je account is goedgekeurd'); else toast('Nog niet goedgekeurd', { soort: 'let-op' }); toon(); }) }, 'Opnieuw kijken'),
            h('button', { type: 'button', onclick: uitloggen }, 'Uitloggen'))]));
}

// ---- Aanmelden als partner ----
function aanmelden() {
  titel('Aanmelden als partner');
  const v = {
    bedrijfsnaam: veld({ label: 'Bedrijfsnaam', naam: 'bedrijfsnaam', verplicht: true, autocomplete: 'organization', maxlength: 200 }),
    kvk: veld({ label: 'KvK-nummer', naam: 'kvk', verplicht: true, inputmode: 'numeric', maxlength: 10, hulp: '8 cijfers', autocomplete: 'off' }),
    soort: veld({ label: 'Soort bedrijf', naam: 'soort', type: 'select', verplicht: true, opties: [{ waarde: '', tekst: 'Kies...' }, ...BEDRIJFSSOORTEN_OPTIES] }),
    straat: veld({ label: 'Straat', naam: 'straat', verplicht: true, autocomplete: 'address-line1', maxlength: 200 }),
    huisnummer: veld({ label: 'Huisnummer', naam: 'huisnummer', verplicht: true, autocomplete: 'address-line2', maxlength: 20 }),
    postcode: veld({ label: 'Postcode', naam: 'postcode', verplicht: true, autocomplete: 'postal-code', maxlength: 7, autocapitalize: 'characters' }),
    plaats: veld({ label: 'Plaats', naam: 'plaats', verplicht: true, autocomplete: 'address-level2', maxlength: 120 }),
    naam: veld({ label: 'Naam contactpersoon', naam: 'naam', verplicht: true, autocomplete: 'name', maxlength: 200 }),
    email: veld({ label: 'E-mailadres', naam: 'email', type: 'email', verplicht: true, autocomplete: 'email', inputmode: 'email', autocapitalize: 'off', hulp: 'Hiermee log je straks in.' }),
    telefoon: veld({ label: 'Telefoonnummer', naam: 'telefoon', type: 'tel', verplicht: true, autocomplete: 'tel', inputmode: 'tel' }),
    aantallen: veld({ label: 'Hoeveel werkorders verwacht je?', naam: 'aantallen', type: 'select', verplicht: true, opties: [{ waarde: '', tekst: 'Kies...' }, ...AANTALLEN_OPTIES] }),
    wachtwoord: veld({ label: 'Kies een wachtwoord', naam: 'wachtwoord', type: 'password', verplicht: true, autocomplete: 'new-password', hulp: 'Minstens 10 tekens.', minlength: 10 }),
  };
  // Lokveld: onzichtbaar voor mensen, robots vullen het in.
  const lok = h('div', { class: 'prt-lok', 'aria-hidden': 'true' }, h('label', {}, 'Website', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })));
  const melding = h('div', { class: 'melding fout', role: 'alert', hidden: true });
  const knop = h('button', { type: 'submit', class: 'primair groot' }, 'Aanmelding versturen');
  const doos = h('div', {});
  const controleer = () => {
    const f = {}, w = k => v[k].invoer.value.trim();
    for (const k of ['bedrijfsnaam', 'straat', 'huisnummer', 'plaats', 'naam']) if (!w(k)) f[k] = 'Vul dit in.';
    if (!/^\d{8}$/.test(w('kvk').replace(/\s/g, ''))) f.kvk = 'Een KvK-nummer heeft 8 cijfers.';
    if (!w('soort')) f.soort = 'Kies wat voor bedrijf het is.';
    if (!/^\d{4}\s?[a-zA-Z]{2}$/.test(w('postcode'))) f.postcode = 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(w('email'))) f.email = 'Vul een geldig e-mailadres in.';
    if (w('telefoon').replace(/\D/g, '').length < 9) f.telefoon = 'Vul een geldig telefoonnummer in.';
    if (!w('aantallen')) f.aantallen = 'Kies een aantal.';
    if (v.wachtwoord.invoer.value.length < 10) f.wachtwoord = 'Kies een wachtwoord van minstens 10 tekens.';
    return f;
  };
  const form = h('form', { novalidate: true, class: 'prt-aanmelden', onsubmit: async e => {
    e.preventDefault();
    melding.hidden = true;
    if (zetVeldfouten(v, controleer())) return;
    await metKnop(knop, async () => {
      try {
        const body = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'wachtwoord' ? x.invoer.value : x.invoer.value.trim()]));
        body.website = lok.querySelector('input').value;
        await vraag('/aanmelden', { body });
        doos.replaceChildren(h('div', { class: 'prt-bedankt', role: 'status' }, icoon('vink', { klasse: 'prt-bedankt-icoon' }),
          h('h2', {}, 'Aanmelding verstuurd'),
          h('p', {}, `Bedankt. We bekijken de aanmelding van ${body.bedrijfsnaam} en nemen binnen twee werkdagen contact op. Je krijgt ook een bevestiging per mail.`),
          h('p', {}, 'Je kunt al inloggen met je e-mailadres en wachtwoord. Tot we je aanmelding hebben goedgekeurd, zie je dan alleen deze stand van zaken.'),
          link('/partner/inloggen', { class: 'knop primair' }, 'Naar inloggen')));
        doos.querySelector('h2')?.setAttribute('tabindex', '-1'); doos.querySelector('h2')?.focus();
      } catch (err) {
        if (!zetVeldfouten(v, err.velden)) { melding.textContent = err.message; melding.hidden = false; melding.scrollIntoView({ block: 'center' }); }
      }
    }, 'Versturen...');
  } },
  melding,
  h('fieldset', { class: 'prt-groep' }, h('legend', {}, 'Bedrijf'), v.bedrijfsnaam, h('div', { class: 'prt-twee' }, v.kvk, v.soort),
    h('div', { class: 'prt-adres' }, v.straat, v.huisnummer), h('div', { class: 'prt-twee' }, v.postcode, v.plaats)),
  h('fieldset', { class: 'prt-groep' }, h('legend', {}, 'Contactpersoon'), v.naam, h('div', { class: 'prt-twee' }, v.email, v.telefoon)),
  h('fieldset', { class: 'prt-groep' }, h('legend', {}, 'Samenwerking en account'), v.aantallen, v.wachtwoord),
  lok, knop,
  h('p', { class: 'prt-onder zacht klein' }, 'We gebruiken deze gegevens alleen om je aanmelding te beoordelen en contact met je op te nemen.'));
  doos.append(form);
  return h('div', { class: 'prt-scherm prt-middel' },
    h('section', { class: 'held prt-held-klein' }, h('p', { class: 'oogje' }, 'Partner worden'), h('h1', {}, 'Aanmelden als partner'),
      h('p', {}, 'Voor fietsenwinkels, leasemaatschappijen, bezorgdiensten en verhuurders. Na goedkeuring maak je zelf werkorders aan en volg je ze hier.'),
      h('p', {}, 'Al een account? ', link('/partner/inloggen', { class: 'prt-held-link' }, 'Inloggen'))),
    h('div', { class: 'kaart prt-kaart' }, doos));
}

// ---- Overzicht (dashboard) ----
function groet() {
  const uur = Number(new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  return uur < 6 ? 'Goedenacht' : uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond';
}

async function overzicht() {
  titel('Overzicht');
  const o = await vraag('/overzicht');
  const t = o.tellers;
  const tegel = (groep, label, n, ic, uitleg) => link(`/partner/werkorders?groep=${groep}`, { class: `prt-teller prt-teller-${groep}`, 'aria-label': `${label}: ${n}. ${uitleg}` },
    h('span', { class: 'prt-teller-kop' }, label), h('span', { class: 'prt-teller-getal' }, String(n)),
    h('span', { class: 'prt-teller-voet' }, icoon(ic, { klasse: 'prt-teller-icoon' }), h('span', {}, uitleg)));
  const voornaam = (ik.naam || '').split(' ')[0];
  return h('div', { class: 'prt-scherm' },
    h('section', { class: 'held prt-welkom' }, icoon('fiets', { klasse: 'prt-held-beeld' }),
      h('div', {}, h('p', { class: 'oogje' }, ik.partner_naam), h('h1', {}, `${groet()}${voornaam ? `, ${voornaam}` : ''}`),
        h('p', {}, o.totaal ? 'Hier zie je hoe het met jullie werkorders staat.' : 'Welkom in het partnerportaal. Maak je eerste werkorder aan; wij nemen hem binnen een werkdag in behandeling.')),
      link('/partner/nieuw', { class: 'knop primair prt-grote-knop' }, h('span', { class: 'prt-plus', 'aria-hidden': 'true' }, '+'), 'Nieuwe werkorder')),
    h('section', { class: 'prt-tellers', 'aria-label': 'Tellers' },
      tegel('nieuw', 'Nieuw', t.nieuw, 'document', 'wacht op beoordeling'),
      tegel('behandeling', 'In behandeling', t.behandeling, 'info', 'bij kantoor of in te plannen'),
      tegel('ingepland', 'Ingepland', t.ingepland, 'locatie', 'afspraak staat'),
      tegel('werkplaats', 'In de werkplaats', t.werkplaats, 'werkplaats', 'fietsen bij ons binnen'),
      tegel('afgerond', 'Klaar deze maand', t.klaar_deze_maand, 'vink', 'afgerond sinds de 1e')),
    o.aandacht.length ? h('section', { class: 'kaart prt-blok prt-aandacht', 'aria-labelledby': 'prt-aandacht-kop' },
      h('div', { class: 'prt-blok-kop' }, h('h2', { id: 'prt-aandacht-kop' }, 'Vraagt aandacht'), h('span', { class: 'prt-aantal' }, String(o.aandacht.length))),
      h('ul', { class: 'prt-aandacht-lijst' }, o.aandacht.map(a => h('li', { class: `prt-aandacht-rij ${a.status}` },
        link(`/partner/werkorders/${a.id}`, { class: 'prt-aandacht-link' },
          h('span', { class: 'prt-aandacht-boven' }, h('strong', {}, a.nummer), a.kenmerk ? h('span', { class: 'zacht' }, a.kenmerk) : null, statusLabel(a.status_partner)),
          h('span', { class: 'prt-aandacht-wie' }, `${a.naam} · ${fietsKort(a.fietsen)}`),
          h('span', { class: 'prt-aandacht-reden' }, a.status === 'afwachting' ? [h('strong', {}, `${a.wacht_reden || 'In afwachting'}`), a.reden ? `: ${a.reden}` : ''] : [h('strong', {}, 'Reden: '), a.reden || 'geen reden opgegeven']),
          h('span', { class: 'prt-aandacht-tijd zacht' }, `bijgewerkt ${kortMoment(a.bijgewerkt_op)}`)))))) : null,
    h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-lopend-kop' },
      h('div', { class: 'prt-blok-kop' }, h('h2', { id: 'prt-lopend-kop' }, 'Lopende werkorders'),
        link('/partner/werkorders', { class: 'knop mini' }, 'Alle werkorders', h('span', { 'aria-hidden': 'true' }, ' ›'))),
      o.lopend.length ? (await import('./werkorders.js')).tabel(o.lopend, { kort: true })
        : leeg({ icoon: 'fiets', titel: 'Geen lopende werkorders', tekst: 'Alles is afgerond. Nieuwe werkorders verschijnen hier.', knop: link('/partner/nieuw', { class: 'knop primair' }, 'Nieuwe werkorder') })));
}

// ---- Start ----
huisstijl = await merk();
toon();
// Na een tijd in een ander tabblad: kijken of de sessie nog geldig is als de partner terugkomt.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ik) vraag('/ik').catch(e => { if (e.status === 401 || e.status === 403) { ik = null; wacht = null; toon(); } }); });
