// Klantaccount: alles vóór het inloggen. Inloggen, account maken (met de code of link uit de mail), wachtwoord vergeten,
// inloggen per link, een nieuw e-mailadres bevestigen. Links uit de mail worden nooit vanzelf gebruikt (een virusscanner
// die de link opent, verbruikt hem zo niet): de klant tikt zelf op de knop.
import { h, toast } from '/gedeeld.js';
import { t, zetTaal } from './taal.js';
import { staat, vraag, ga, link, invoer, wachtwoordVeld, verzend, geldigEmail, formMelding, ico } from './basis.js';

/** Na inloggen: wie ben ik, taal goedzetten, en door naar waar de klant heen wilde. */
export async function naInloggen() {
  staat.ik = await vraag('/account/ik');
  zetTaal(staat.ik.taal);
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('acc-code:')) sessionStorage.removeItem(k); } catch { /* geen opslag */ }
  const naar = staat.terugNa && staat.terugNa.startsWith('/account/') && !/\/(inloggen|registreren)/.test(staat.terugNa) ? staat.terugNa : '/account';
  staat.terugNa = null;
  return ga(naar, { vervang: true });
}

const held = (titel, tekst) => h('section', { class: 'held acc-held' }, h('p', { class: 'oogje' }, t('oogje_account')), h('h1', { tabindex: '-1' }, titel), tekst ? h('p', {}, tekst) : null);
const formulier = (opVerzend, ...kinderen) => h('form', { class: 'kaart acc-form', novalidate: true, onsubmit: e => { e.preventDefault(); opVerzend(e.submitter || e.target.querySelector('button[type=submit]')); } }, ...kinderen);
const knop = tekst => h('button', { type: 'submit', class: 'primair groot' }, tekst);
const onthoudEmail = e => { try { sessionStorage.setItem('acc-email', e); } catch { /* geen opslag */ } };
const bekendEmail = () => { try { return sessionStorage.getItem('acc-email') || ''; } catch { return ''; } };

function emailVeld(waarde = bekendEmail()) {
  return invoer({ label: t('email'), naam: 'email', type: 'email', waarde, verplicht: true, autocomplete: 'email', inputmode: 'email', autocapitalize: 'off', spellcheck: 'false', maxlength: 200 });
}
function checkEmail(v) {
  const w = v.invoer.value.trim();
  v.zetFout(!w ? t('vul_email') : !geldigEmail(w) ? t('vul_geldig_email') : null);
  return !w || !geldigEmail(w) ? null : w;
}
function checkNieuwWw(v) {
  const ok = v.invoer.value.length >= 10;
  v.zetFout(ok ? null : t('ww_kort_fout'));
  return ok;
}
/** Zet een fout van de server bij het juiste veld, of anders in de melding van het formulier. */
function toonFout(e, melding, velden = {}) {
  const tekst = e.message;
  if (velden.ww && /wachtwoord|password/i.test(tekst) && !/e-mail|email/i.test(tekst)) return velden.ww.zetFout(tekst);
  if (velden.email && /e-mail|email/i.test(tekst) && e.status === 400) return velden.email.zetFout(tekst);
  melding.zet(tekst, e.onbevestigd ? 'let-op' : 'fout');
}

// ---- Inloggen ----
export function inloggen() {
  const email = emailVeld();
  const ww = wachtwoordVeld({ label: t('wachtwoord') });
  const melding = formMelding();
  const verstuur = k => {
    melding.zet(null);
    const adres = checkEmail(email);
    ww.zetFout(ww.invoer.value ? null : t('vul_ww'));
    if (!adres) return email.invoer.focus();
    if (!ww.invoer.value) return ww.invoer.focus();
    return verzend(k, async () => {
      onthoudEmail(adres);
      try {
        await vraag('/account/inloggen', { body: { email: adres, wachtwoord: ww.invoer.value } });
      } catch (e) {
        if (e.status === 403) return melding.zet(e.message, 'let-op');
        throw e;
      }
      await naInloggen();
    }, { opFout: e => toonFout(e, melding) });
  };
  return {
    titel: t('inloggen'), taalknop: true,
    inhoud: [
      held(t('inloggen'), t('inloggen_intro')),
      formulier(verstuur, melding, email, ww, knop(t('inloggen')),
        h('p', { class: 'acc-form-links' }, link('/account/wachtwoord-vergeten', {}, t('ww_vergeten')), link('/account/inloglink', {}, t('per_link')))),
      h('div', { class: 'kaart acc-andersom' }, h('p', {}, h('strong', {}, t('geen_account'))), link('/account/registreren', { class: 'knop groot' }, t('account_maken'))),
    ],
  };
}

// ---- Account maken ----
export function registreren() {
  const naam = invoer({ label: t('naam'), naam: 'naam', verplicht: true, autocomplete: 'name', maxlength: 200 });
  const email = emailVeld('');
  const ww = wachtwoordVeld({ label: t('ww_nieuw'), nieuw: true, hulp: t('ww_hulp') });
  const melding = formMelding();
  const verstuur = k => {
    melding.zet(null);
    naam.zetFout(naam.invoer.value.trim() ? null : t('vul_naam'));
    const adres = checkEmail(email);
    const wwOk = checkNieuwWw(ww);
    const eerste = [naam, email, ww].find(v => v.classList.contains('met-fout'));
    if (eerste) return eerste.invoer.focus();
    if (!adres || !wwOk) return;
    return verzend(k, async () => {
      await vraag('/account/registreren', { body: { naam: naam.invoer.value.trim(), email: adres, wachtwoord: ww.invoer.value, taal: document.documentElement.lang } });
      onthoudEmail(adres);
      // Het wachtwoord blijft alleen in dit scherm (in het geheugen), om de code uit de mail hier te kunnen invullen.
      const app = document.getElementById('acc-inhoud');
      app.replaceChildren(...checkMail(adres, ww.invoer.value));
      app.querySelector('h1')?.focus();
    }, { opFout: e => toonFout(e, melding, { email, ww }) });
  };
  return {
    titel: t('account_maken'), taalknop: true,
    inhoud: [
      held(t('account_maken'), t('maken_intro')),
      formulier(verstuur, melding, naam, email, ww, knop(t('account_maken'))),
      h('div', { class: 'kaart acc-andersom' }, h('p', {}, h('strong', {}, t('al_account'))), link('/account/inloggen', { class: 'knop groot' }, t('inloggen'))),
    ],
  };
}

/** Na account maken: check je mail, of vul de code hier in. Werkt voor een nieuw adres en voor een klant van eerder. */
function checkMail(email, wachtwoord) {
  const code = codeVeld();
  const melding = formMelding();
  const verstuur = k => {
    const c = leesCode(code);
    if (!c) return code.invoer.focus();
    return verzend(k, async () => {
      try {
        await vraag('/account/bevestigen', { body: { code: c, email, wachtwoord } });
      } catch (e) {
        // Een klant van eerder heeft nog geen wachtwoord: met deze code kiest hij het wachtwoord dat hij net intypte.
        if (e.status !== 401) throw e;
        await vraag('/account/wachtwoord-kiezen', { body: { code: c, wachtwoord, soort: 'nieuw' } });
      }
      toast(t('welkom'));
      await naInloggen();
    }, { opFout: e => (e.status === 400 ? code.zetFout(e.message) : melding.zet(e.message)) });
  };
  return [
    h('section', { class: 'held acc-held' }, h('p', { class: 'oogje' }, t('account_maken')), h('h1', { tabindex: '-1' }, t('check_mail')),
      h('p', {}, t('check_mail_maken', { email }))),
    h('div', { class: 'acc-mailbeeld', 'aria-hidden': 'true' }, ico('post')),
    formulier(verstuur, h('h2', {}, t('code_plakken')), melding, code, knop(t('bevestigen'))),
  ];
}

function codeVeld() {
  return invoer({ label: t('code'), naam: 'code', hulp: t('code_hulp'), verplicht: true, autocomplete: 'one-time-code', autocapitalize: 'off', spellcheck: 'false', maxlength: 300 });
}
function leesCode(v) {
  // Ook een geplakte hele link is goed: dan halen we de code eruit.
  let w = v.invoer.value.trim();
  const m = w.match(/[?&]code=([A-Za-z0-9_-]+)/);
  if (m) w = m[1];
  const ok = /^[A-Za-z0-9_-]{20,64}$/.test(w);
  v.zetFout(ok ? null : t('code_fout'));
  return ok ? w : null;
}

// ---- Bevestigen (link uit de mail bij een nieuw account) ----
export function bevestigen(code) {
  if (!code) return geenCode();
  const email = emailVeld();
  const ww = wachtwoordVeld({ label: t('wachtwoord') });
  const melding = formMelding();
  const verstuur = k => {
    melding.zet(null);
    const adres = checkEmail(email);
    ww.zetFout(ww.invoer.value ? null : t('vul_ww'));
    if (!adres) return email.invoer.focus();
    if (!ww.invoer.value) return ww.invoer.focus();
    return verzend(k, async () => {
      onthoudEmail(adres);
      await vraag('/account/bevestigen', { body: { code, email: adres, wachtwoord: ww.invoer.value } });
      toast(t('welkom'));
      await naInloggen();
    }, { opFout: e => melding.zet(e.message) });
  };
  return { titel: t('bevestig_titel'), taalknop: true, inhoud: [held(t('bevestig_titel'), t('bevestig_intro')), formulier(verstuur, melding, email, ww, knop(t('bevestig_knop')))] };
}

// ---- Een wachtwoord kiezen met een code (klant van eerder, of wachtwoord vergeten) ----
export function wachtwoordKiezen(code, soort, eersteKeer = false) {
  if (!code) return geenCode();
  const ww = wachtwoordVeld({ label: t('ww_nieuw'), nieuw: true, hulp: t('ww_hulp') });
  const melding = formMelding();
  const verstuur = k => {
    melding.zet(null);
    if (!checkNieuwWw(ww)) return ww.invoer.focus();
    return verzend(k, async () => {
      await vraag('/account/wachtwoord-kiezen', { body: { code, wachtwoord: ww.invoer.value, soort } });
      toast(soort === 'vergeten' && !eersteKeer ? t('opgeslagen') : t('welkom'));
      await naInloggen();
    }, { opFout: e => toonFout(e, melding, { ww }) });
  };
  const [titel, intro] = soort === 'vergeten' && !eersteKeer ? [t('nieuw_ww_titel'), t('nieuw_ww_intro')] : [t('kiezen_titel'), t('kiezen_intro')];
  return {
    titel, taalknop: true,
    inhoud: [held(titel, intro), formulier(verstuur, melding, ww, knop(t('ww_opslaan')),
      h('p', { class: 'acc-form-links' }, link('/account/wachtwoord-vergeten', {}, t('link_werkt_niet'))))],
  };
}

// ---- Wachtwoord vergeten en inloggen per link: e-mail invullen, dan "check je mail" met een vak voor de code ----
function vraagLink({ titel, intro, pad, klaarTekst, naCode }) {
  const email = emailVeld();
  const melding = formMelding();
  const verstuur = k => {
    const adres = checkEmail(email);
    if (!adres) return email.invoer.focus();
    return verzend(k, async () => {
      await vraag(pad, { body: { email: adres, taal: document.documentElement.lang } });
      onthoudEmail(adres);
      const app = document.getElementById('acc-inhoud');
      app.replaceChildren(h('section', { class: 'held acc-held' }, h('p', { class: 'oogje' }, titel), h('h1', { tabindex: '-1' }, t('check_mail')), h('p', {}, klaarTekst(adres))),
        h('div', { class: 'acc-mailbeeld', 'aria-hidden': 'true' }, ico('post')), naCode());
      app.querySelector('h1')?.focus();
    }, { opFout: e => toonFout(e, melding, { email }) });
  };
  return {
    titel, taalknop: true,
    inhoud: [held(titel, intro), formulier(verstuur, melding, email, knop(t('stuur_link')), h('p', { class: 'acc-form-links' }, link('/account/inloggen', {}, t('naar_inloggen'))))],
  };
}

export const vergeten = () => vraagLink({
  titel: t('vergeten_titel'), intro: t('vergeten_intro'), pad: '/account/wachtwoord-vergeten', klaarTekst: adres => t('vergeten_klaar', { email: adres }),
  naCode: () => {
    const code = codeVeld();
    const ww = wachtwoordVeld({ label: t('ww_nieuw'), nieuw: true, hulp: t('ww_hulp') });
    const melding = formMelding();
    return formulier(k => {
      const c = leesCode(code);
      if (!c) return code.invoer.focus();
      if (!checkNieuwWw(ww)) return ww.invoer.focus();
      return verzend(k, async () => {
        await vraag('/account/wachtwoord-kiezen', { body: { code: c, wachtwoord: ww.invoer.value, soort: 'vergeten' } });
        toast(t('opgeslagen'));
        await naInloggen();
      }, { opFout: e => toonFout(e, melding, { ww }) });
    }, h('h2', {}, t('code_plakken')), melding, code, ww, knop(t('ww_opslaan')));
  },
});

export const linkAanvragen = () => vraagLink({
  titel: t('link_titel'), intro: t('link_intro'), pad: '/account/inloglink', klaarTekst: adres => t('link_klaar', { email: adres }),
  naCode: () => {
    const code = codeVeld();
    const melding = formMelding();
    return formulier(k => {
      const c = leesCode(code);
      if (!c) return code.invoer.focus();
      return verzend(k, async () => {
        await vraag('/account/inloglink/gebruik', { body: { code: c } });
        await naInloggen();
      }, { opFout: e => melding.zet(e.message) });
    }, h('h2', {}, t('code_plakken')), melding, code, knop(t('inloggen')));
  },
});

// ---- Inloggen met de link uit de mail ----
export function linkGebruiken(code) {
  if (!code) return geenCode();
  const melding = formMelding();
  return {
    titel: t('link_gebruik_titel'), taalknop: true,
    inhoud: [held(t('link_gebruik_titel'), t('link_gebruik_intro')),
      formulier(k => verzend(k, async () => {
        await vraag('/account/inloglink/gebruik', { body: { code } });
        await naInloggen();
      }, { opFout: e => { melding.zet(e.message); } }), melding, knop(t('inloggen')),
      h('p', { class: 'acc-form-links' }, link('/account/inloglink', {}, t('link_werkt_niet'))))],
  };
}

// ---- Een nieuw e-mailadres bevestigen ----
export function emailBevestigen(code, bewijs) {
  if (!code || !bewijs) return geenCode();
  const melding = formMelding();
  return {
    titel: t('email_bev_titel'), taalknop: !staat.ik,
    inhoud: [held(t('email_bev_titel'), t('email_bev_intro')),
      formulier(k => verzend(k, async () => {
        const r = await vraag('/account/email-bevestigen', { body: { code, t: bewijs, taal: document.documentElement.lang } });
        onthoudEmail(r.email);
        const app = document.getElementById('acc-inhoud');
        app.replaceChildren(h('section', { class: 'held acc-held' }, h('p', { class: 'oogje' }, t('oogje_account')), h('h1', { tabindex: '-1' }, t('email_bev_titel')), h('p', {}, t('email_bev_klaar', { email: r.email }))),
          link(staat.ik ? '/account/gegevens' : '/account/inloggen', { class: 'knop primair groot' }, staat.ik ? t('naar_account') : t('naar_inloggen')));
        if (staat.ik) staat.ik.email = r.email;
        app.querySelector('h1')?.focus();
      }, { opFout: e => melding.zet(e.message) }), melding, knop(t('email_bev_knop')))],
  };
}

function geenCode() {
  return {
    titel: t('niet_gevonden'), taalknop: true,
    inhoud: [held(t('niet_gevonden'), t('geen_code')), link('/account/inloggen', { class: 'knop primair groot' }, t('naar_inloggen'))],
  };
}
