// Klantaccount: het tabblad Account. Gegevens, taal en WhatsApp, abonnement (alleen tonen), e-mailadres en wachtwoord
// wijzigen, overal uitloggen, en een verzoek om het account te verwijderen (dat bij kantoor terechtkomt).
import { h, toast, bevestig, icoon } from '/gedeeld.js';
import { t, datum, zetTaal } from './taal.js';
import { staat, vraag, ga, ico, schermkop, invoer, wachtwoordVeld, verzend, geldigEmail, formMelding, uitloggen } from './basis.js';

const kaart = (id, titel, ...kinderen) => h('section', { class: 'kaart acc-blok', id, 'aria-labelledby': `${id}-kop` }, h('h2', { id: `${id}-kop` }, titel), ...kinderen);
const opslaanKnop = tekst => h('button', { type: 'submit', class: 'primair' }, tekst || t('opslaan'));
const AB_LABEL = { actief: 'goed', gepauzeerd: 'let-op', opgezegd: '', verlopen: '' };

export async function scherm() {
  const ik = staat.ik = await vraag('/account/ik');
  return {
    titel: t('account'), tab: 'account',
    inhoud: [
      schermkop(t('account'), ik.naam || t('account'), { sub: ik.email }),
      gegevensBlok(ik), voorkeurBlok(ik), ik.abonnementen.length ? abonnementBlok(ik) : null, emailBlok(ik), wachtwoordBlok(ik), inlogBlok(ik), verwijderBlok(ik),
    ],
  };
}

function gegevensBlok(ik) {
  const v = {
    naam: invoer({ label: t('naam'), naam: 'naam', waarde: ik.naam || '', verplicht: true, autocomplete: 'name', maxlength: 200 }),
    telefoon: invoer({ label: t('telefoon'), naam: 'telefoon', type: 'tel', waarde: ik.telefoon || '', hulp: t('telefoon_hulp'), autocomplete: 'tel', inputmode: 'tel', maxlength: 40 }),
    postcode: invoer({ label: t('postcode'), naam: 'postcode', waarde: ik.postcode ? ik.postcode.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2') : '', autocomplete: 'postal-code', maxlength: 7, autocapitalize: 'characters' }),
    huisnummer: invoer({ label: t('huisnummer'), naam: 'huisnummer', waarde: ik.huisnummer || '', maxlength: 20, autocomplete: 'off' }),
    straat: invoer({ label: t('straat'), naam: 'straat', waarde: ik.straat || '', autocomplete: 'address-line1', maxlength: 200 }),
    plaats: invoer({ label: t('plaats'), naam: 'plaats', waarde: ik.plaats || '', autocomplete: 'address-level2', maxlength: 120 }),
  };
  // Het adres als geheel is niet verplicht; "(niet verplicht)" bij elk adresveld is dan alleen ruis.
  for (const k of ['postcode', 'huisnummer', 'straat', 'plaats']) v[k].querySelector('.v2-optioneel')?.remove();
  const melding = formMelding();
  const form = h('form', { class: 'acc-form', novalidate: true, onsubmit: e => {
    e.preventDefault();
    melding.zet(null);
    const w = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.invoer.value.trim()]));
    v.naam.zetFout(w.naam ? null : t('vul_naam'));
    v.telefoon.zetFout(w.telefoon && (!/^[+0-9 ()-]{6,40}$/.test(w.telefoon) || w.telefoon.replace(/\D/g, '').length < 6) ? t('telefoon_fout') : null);
    v.postcode.zetFout(w.postcode && !/^\d{4}\s?[A-Za-z]{2}$/.test(w.postcode) ? t('postcode_fout') : null);
    const fout = Object.values(v).find(x => x.classList.contains('met-fout'));
    if (fout) return fout.invoer.focus();
    return verzend(form.querySelector('button[type=submit]'), async () => {
      await vraag('/account/ik', { body: w });
      staat.ik = { ...staat.ik, ...w };
      toast(t('opgeslagen'));
    }, { opFout: e => (/postcode/i.test(e.message) ? v.postcode.zetFout(e.message) : /telefoon|phone/i.test(e.message) ? v.telefoon.zetFout(e.message) : melding.zet(e.message)) });
  } }, melding, v.naam, v.telefoon,
  h('fieldset', { class: 'acc-adres' }, h('legend', {}, t('adres'), h('span', { class: 'v2-optioneel' }, t('niet_verplicht'))), h('p', { class: 'zacht klein' }, t('adres_hulp')),
    h('div', { class: 'acc-twee' }, v.postcode, v.huisnummer), v.straat, v.plaats),
  opslaanKnop());
  return kaart('gegevens', t('mijn_gegevens'), form);
}

function voorkeurBlok(ik) {
  const naam = 'acc-taal';
  const taalKeuze = h('fieldset', { class: 'acc-keuzerij' }, h('legend', {}, t('taal')), h('p', { class: 'zacht klein' }, t('taal_uitleg')),
    h('div', { class: 'acc-segment' }, [['nl', t('nederlands')], ['en', t('engels')]].map(([w, tekst]) => h('label', { class: 'acc-segment-keuze' },
      h('input', { type: 'radio', name: naam, value: w, checked: ik.taal === w, onchange: async () => {
        try {
          await vraag('/account/ik', { body: { taal: w } });
          zetTaal(w);
          staat.ik.taal = w;
          await ga(location.pathname, { vervang: true });
          toast(t('opgeslagen'));
        } catch (e) { toast(e.message, { soort: 'fout' }); }
      } }), h('span', { lang: w }, tekst)))));
  const wa = h('input', { type: 'checkbox', role: 'switch', checked: ik.whatsapp_toestemming, onchange: async () => {
    wa.disabled = true;
    try {
      await vraag('/account/ik', { body: { whatsapp_toestemming: wa.checked } });
      staat.ik.whatsapp_toestemming = wa.checked;
      toast(wa.checked ? t('whatsapp_aan') : t('whatsapp_uit'));
    } catch (e) { wa.checked = !wa.checked; toast(e.message, { soort: 'fout' }); }
    finally { wa.disabled = false; }
  } });
  return kaart('voorkeuren', t('voorkeuren'), taalKeuze,
    h('label', { class: 'acc-schakel' }, h('span', { class: 'acc-schakel-tekst' }, h('strong', {}, t('whatsapp')), h('span', { class: 'zacht klein' }, t('whatsapp_uitleg'))), wa, h('span', { class: 'acc-schakel-baan', 'aria-hidden': 'true' })));
}

function abonnementBlok(ik) {
  return kaart('abonnement', t('abonnement_titel'),
    ik.abonnementen.map(a => h('div', { class: 'acc-abo-regel' },
      icoon('schild', { klasse: 'acc-abo-icoon klein' }),
      h('div', {}, h('p', { class: 'acc-abo-plan' }, a.plan),
        h('p', { class: 'zacht klein' }, [a.sinds ? t('sinds', { datum: datum(a.sinds) }) : null, a.tot ? t('tot', { datum: datum(a.tot) }) : null].filter(Boolean).join(' · '))),
      h('span', { class: `label ${AB_LABEL[a.status] ?? ''}` }, t(`ab_${a.status}`)))),
    h('p', { class: 'zacht klein acc-abo-uitleg' }, t('abonnement_kantoor')));
}

function emailBlok(ik) {
  const vak = h('div');
  const open = () => {
    const email = invoer({ label: t('email_nieuw'), naam: 'email', type: 'email', verplicht: true, autocomplete: 'email', inputmode: 'email', autocapitalize: 'off', spellcheck: 'false', maxlength: 200 });
    const ww = ik.heeft_wachtwoord ? wachtwoordVeld({ label: t('ww_huidig') }) : null;
    const melding = formMelding();
    const form = h('form', { class: 'acc-form', novalidate: true, onsubmit: e => {
      e.preventDefault();
      melding.zet(null);
      const adres = email.invoer.value.trim();
      email.zetFout(!adres ? t('vul_email') : !geldigEmail(adres) ? t('vul_geldig_email') : null);
      ww?.zetFout(ww.invoer.value ? null : t('vul_ww'));
      if (!adres || !geldigEmail(adres)) return email.invoer.focus();
      if (ww && !ww.invoer.value) return ww.invoer.focus();
      return verzend(form.querySelector('button[type=submit]'), async () => {
        await vraag('/account/ik/email', { body: { email: adres, wachtwoord: ww?.invoer.value } });
        vak.replaceChildren(h('p', { class: 'melding', role: 'status' }, t('email_link_gestuurd', { email: adres })));
      }, { opFout: e => (/wachtwoord|password/i.test(e.message) && ww ? ww.zetFout(e.message) : email.zetFout(e.message)) });
    } }, h('p', { class: 'zacht klein' }, t('email_wijzig_uitleg')), melding, email, ww, h('div', { class: 'acc-knoppen-rij' }, opslaanKnop(t('email_wijzigen')), h('button', { type: 'button', onclick: dicht }, t('annuleren'))));
    vak.replaceChildren(form);
    email.invoer.focus();
  };
  const dicht = () => vak.replaceChildren(h('button', { type: 'button', onclick: open }, ico('post'), t('email_wijzigen')));
  dicht();
  return kaart('email', t('email_titel'), h('p', { class: 'acc-waarde' }, ik.email), vak);
}

function wachtwoordBlok(ik) {
  const huidig = ik.heeft_wachtwoord ? wachtwoordVeld({ label: t('ww_huidig') }) : null;
  const nieuw = wachtwoordVeld({ label: t('ww_nieuw_label'), nieuw: true, naam: 'nieuw', hulp: t('ww_hulp') });
  const melding = formMelding();
  const form = h('form', { class: 'acc-form', novalidate: true, onsubmit: e => {
    e.preventDefault();
    melding.zet(null);
    huidig?.zetFout(huidig.invoer.value ? null : t('vul_ww'));
    nieuw.zetFout(nieuw.invoer.value.length >= 10 ? null : t('ww_kort_fout'));
    if (huidig && !huidig.invoer.value) return huidig.invoer.focus();
    if (nieuw.invoer.value.length < 10) return nieuw.invoer.focus();
    return verzend(form.querySelector('button[type=submit]'), async () => {
      await vraag('/account/ik/wachtwoord', { body: { huidig: huidig?.invoer.value, nieuw: nieuw.invoer.value } });
      if (huidig) huidig.invoer.value = '';
      nieuw.invoer.value = '';
      nieuw.invoer.dispatchEvent(new Event('input'));
      staat.ik.heeft_wachtwoord = true;
      melding.zet(t('ww_gewijzigd'), 'goed');
    }, { opFout: e => (huidig && /huidige|current/i.test(e.message) ? huidig.zetFout(e.message) : nieuw.zetFout(e.message)) });
  } }, ik.heeft_wachtwoord ? null : h('p', { class: 'zacht' }, t('ww_geen')),
  // Een verborgen gebruikersnaam helpt wachtwoordbeheerders het goede account te kiezen.
  h('input', { type: 'email', autocomplete: 'username', value: ik.email, class: 'verborgen', tabindex: '-1', 'aria-hidden': 'true', readonly: true }),
  melding, huidig, nieuw, opslaanKnop(ik.heeft_wachtwoord ? t('ww_wijzigen') : t('ww_kiezen_knop')));
  return kaart('wachtwoord', t('wachtwoord_titel'), form);
}

function inlogBlok(ik) {
  const vak = h('div');
  const open = () => {
    const ww = wachtwoordVeld({ label: t('wachtwoord') });
    const melding = formMelding();
    const form = h('form', { class: 'acc-form', novalidate: true, onsubmit: e => {
      e.preventDefault();
      ww.zetFout(ww.invoer.value ? null : t('vul_ww'));
      if (!ww.invoer.value) return ww.invoer.focus();
      return verzend(form.querySelector('button[type=submit]'), async () => {
        await vraag('/account/ik/overal-uitloggen', { body: { wachtwoord: ww.invoer.value } });
        staat.ik = null;
        toast(t('overal_uit_klaar'));
        ga('/account/inloggen', { vervang: true });
      }, { opFout: e => ww.zetFout(e.message) });
    } }, melding, ww, h('div', { class: 'acc-knoppen-rij' }, h('button', { type: 'submit', class: 'primair' }, t('overal_uit')), h('button', { type: 'button', onclick: dicht }, t('annuleren'))));
    vak.replaceChildren(form);
    ww.invoer.focus();
  };
  const dicht = () => vak.replaceChildren(h('div', { class: 'acc-knoppen-rij' },
    h('button', { type: 'button', onclick: uitloggen }, icoon('uitloggen'), t('uitloggen')),
    ik.heeft_wachtwoord ? h('button', { type: 'button', onclick: open }, ico('slot'), t('overal_uit')) : null));
  dicht();
  return kaart('inloggen', t('inlog_titel'), ik.heeft_wachtwoord ? h('p', { class: 'zacht klein' }, t('overal_uit_uitleg')) : null, vak);
}

function verwijderBlok(ik) {
  if (ik.verwijderverzoek_op) return kaart('verwijderen', t('verwijderen_titel'), h('p', { class: 'melding let-op' }, t('verwijderen_al', { datum: datum(ik.verwijderverzoek_op) })));
  const toelichting = invoer({ label: t('verwijderen_toelichting'), naam: 'toelichting', type: 'textarea', maxlength: 1000, rows: 3 });
  const melding = formMelding();
  const form = h('form', { class: 'acc-form', novalidate: true, onsubmit: async e => {
    e.preventDefault();
    const k = form.querySelector('button[type=submit]');
    if (!(await bevestig({ titel: t('verwijderen_bevestig'), tekst: t('verwijderen_uitleg'), ja: t('verwijderen_ja'), nee: t('annuleren'), gevaarlijk: true }))) return;
    return verzend(k, async () => {
      await vraag('/account/ik/verwijderen', { body: { toelichting: toelichting.invoer.value.trim() } });
      toast(t('verwijderen_klaar'));
      ga(location.pathname, { vervang: true });
    }, { opFout: e2 => melding.zet(e2.message) });
  } }, h('p', { class: 'zacht' }, t('verwijderen_uitleg')), melding, toelichting, h('button', { type: 'submit', class: 'gevaar' }, t('verwijderen_knop')));
  return kaart('verwijderen', t('verwijderen_titel'), form);
}
