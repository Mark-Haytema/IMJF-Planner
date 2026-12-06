// v2: het klantaccount (/account en alles eronder). De server geeft voor elk pad dezelfde pagina; deze module leest
// location.pathname en tekent het scherm. Navigeren gaat met de history API (terugknop werkt, links zijn deelbaar).
//
//   /account                         overzicht (lopende reparaties, eerstvolgende afspraak, nieuwe reparatie)
//   /account/reparaties[/<nummer>[/garantie]]   lijst, detail, garantie aanvragen
//   /account/fietsen[/nieuw | /<id>[/wijzigen]]  fietsen
//   /account/gegevens                gegevens, taal, abonnement, e-mail, wachtwoord, uitloggen, account verwijderen
//   /account/inloggen, /registreren, /wachtwoord-vergeten, /inloglink      vóór het inloggen
//   /account/bevestigen, /wachtwoord-kiezen, /nieuw-wachtwoord, /inloggen-link, /email-bevestigen   links uit de mail (?code=...)
import { h, merk } from '/gedeeld.js';
import { beginTaal, zetTaal, t } from './taal.js';
import { staat, vraag, zetTekenaar, kop, tabbladen, laadVlak, foutVlak, ga } from './basis.js';
import * as toegang from './toegang.js';
import * as reparaties from './reparaties.js';
import * as fietsen from './fietsen.js';
import * as gegevens from './gegevens.js';
import { zetAchtergrond, wisAchtergrond } from '/achtergrond.js';

const app = document.getElementById('app');
const OPENBAAR = ['inloggen', 'registreren', 'wachtwoord-vergeten', 'inloglink', 'bevestigen', 'wachtwoord-kiezen', 'nieuw-wachtwoord', 'inloggen-link', 'email-bevestigen'];

// De code uit een link in de mail: één keer uit de adresbalk lezen en daar weghalen (hij is geheim). Bij herladen
// blijft hij in deze tab bewaard tot hij is gebruikt.
const codes = {};
(function leesCodeUitAdres() {
  const p = new URLSearchParams(location.search);
  const pad = location.pathname.replace(/\/+$/, '');
  if (p.get('code')) {
    // nieuw=1: de link van kantoor voor een klant die nog geen wachtwoord had (zelfde code, andere uitleg op het scherm).
    codes[pad] = { code: p.get('code'), t: p.get('t'), nieuw: p.get('nieuw') === '1' };
    // taal: de taal van de mail; het scherm opent in dezelfde taal (beginTaal leest deze keuze).
    if (['nl', 'en'].includes(p.get('taal'))) { try { localStorage.setItem('acc-taal', p.get('taal')); } catch { /* geen opslag */ } }
    try { sessionStorage.setItem(`acc-code:${pad}`, JSON.stringify(codes[pad])); } catch { /* geen opslag */ }
    history.replaceState(null, '', pad);
  }
})();
function codeVoor(pad) {
  if (codes[pad]) return codes[pad];
  try { return JSON.parse(sessionStorage.getItem(`acc-code:${pad}`) || 'null') || {}; } catch { return {}; }
}

let teller = 0;
async function teken() {
  const mijn = ++teller;
  const pad = location.pathname.replace(/\/+$/, '') || '/account';
  const delen = pad.split('/').filter(Boolean).slice(1).map(decodeURIComponent); // na 'account'
  const [eerste = '', tweede, derde] = delen;
  const openbaar = OPENBAAR.includes(eerste);

  // Wie is er ingelogd? (één keer per bezoek; daarna uit de toestand)
  if (staat.ik === null && !openbaar) {
    try {
      // Eerst zonder foutmelding vragen óf er een sessie is (een 401 zou in de console van de browser staan).
      const s = await vraag('/account/sessie');
      staat.ik = s.ingelogd ? await vraag('/account/ik') : false;
      if (staat.ik) zetTaal(staat.ik.taal);
    } catch (e) {
      if (e.status === 401) { staat.ik = false; }
      else return toon({ titel: t('fout_algemeen'), inhoud: [foutVlak(e, () => { staat.ik = null; teken(); })] });
    }
  }
  if (!staat.ik && !openbaar) {
    staat.terugNa = pad === '/account' ? null : pad;
    return ga('/account/inloggen', { vervang: true });
  }
  if (staat.ik && ['inloggen', 'registreren'].includes(eerste)) return ga('/account', { vervang: true });

  const ingelogd = !!staat.ik;
  if (ingelogd) toon({ tab: tabVan(eerste), inhoud: [laadVlak()] }, { stil: true });
  let scherm;
  try {
    const c = codeVoor(pad);
    scherm = await ({
      '': () => reparaties.overzicht(),
      reparaties: () => (derde === 'garantie' ? reparaties.garantie(tweede) : tweede ? reparaties.detail(tweede) : reparaties.lijst()),
      fietsen: () => (tweede === 'nieuw' ? fietsen.formulier() : derde === 'wijzigen' ? fietsen.formulier(tweede) : tweede ? fietsen.detail(tweede) : fietsen.lijst()),
      gegevens: () => gegevens.scherm(),
      inloggen: () => toegang.inloggen(),
      registreren: () => toegang.registreren(),
      'wachtwoord-vergeten': () => toegang.vergeten(),
      inloglink: () => toegang.linkAanvragen(),
      bevestigen: () => toegang.bevestigen(c.code),
      'wachtwoord-kiezen': () => toegang.wachtwoordKiezen(c.code, 'nieuw'),
      'nieuw-wachtwoord': () => toegang.wachtwoordKiezen(c.code, 'vergeten', !!c.nieuw),
      'inloggen-link': () => toegang.linkGebruiken(c.code),
      'email-bevestigen': () => toegang.emailBevestigen(c.code, c.t),
    }[eerste] || (() => ({ titel: t('niet_gevonden'), inhoud: [foutVlak(new Error(t('niet_gevonden')))] })))();
  } catch (e) {
    if (e.status === 401 && ingelogd) { staat.ik = false; staat.terugNa = pad; return ga('/account/inloggen', { vervang: true }); }
    scherm = { tab: tabVan(eerste), titel: t('fout_algemeen'), inhoud: [foutVlak(e, teken)] };
  }
  if (mijn !== teller || !scherm) return; // intussen ergens anders heen genavigeerd
  toon(scherm);
}

const tabVan = eerste => ({ '': 'overzicht', reparaties: 'reparaties', fietsen: 'fietsen', gegevens: 'account' }[eerste] || null);

function toon(scherm, { stil = false } = {}) {
  const ingelogd = !!staat.ik;
  document.body.classList.toggle('acc-ingelogd', ingelogd);
  // Vóór het inloggen: de foto met de lus erachter en een donkere pagina (zoals het aanvraagformulier); daarna weer gewoon.
  if (ingelogd) wisAchtergrond(); else zetAchtergrond('monteur', { inlog: true });
  document.title = `${scherm.titel ? `${scherm.titel} · ` : ''}${t('menu')}`;
  const inhoud = h('div', { id: 'acc-inhoud', class: 'acc-inhoud' }, scherm.inhoud);
  app.replaceChildren(...[kop({ opTaal: scherm.taalknop ? teken : null }), ingelogd ? tabbladen(scherm.tab) : null, inhoud].filter(Boolean));
  if (stil) return;
  // Na het navigeren de focus op de kop (voor schermlezers), of naar een anker in het adres.
  const anker = location.hash ? document.getElementById(location.hash.slice(1)) : null;
  if (anker) anker.scrollIntoView();
  else app.querySelector('h1')?.focus({ preventScroll: true });
}

zetTekenaar(teken);
window.addEventListener('popstate', () => teken());
beginTaal();
merk().then(m => { staat.merk = m; }).finally(() => teken());
