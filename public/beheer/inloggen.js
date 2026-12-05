// v2: inloggen op /beheer met de tweede stap, en "Mijn account" (de tweede stap aan- en uitzetten).
// De server staat in src/routes/kantoor-tweestap.js:
//   POST /api/beheer/login        { email, wachtwoord } -> { ok: true } of, met de tweede stap aan, { tweede_stap: true, bewijs }
//   POST /api/beheer/login/code   { bewijs, code } of { bewijs, herstelcode } -> cookie
//   GET  /api/beheer/tweestap, POST .../tweestap/start, .../bevestig, .../herstelcodes, .../uit
// Een QR-code tekenen kan nog niet (er is geen QR-functie in de repository en geen pakket); de sleutel en de
// otpauth-link staan daarom groot en kopieerbaar in beeld. Zie het eindverslag van deel A.
import { api, h, toast, bevestig } from '/gedeeld.js';

let nr = 0;
/** Een veld met label boven het invoerveld, een hulpregel en een foutregel eronder (aria-describedby). */
function invoerVeld(label, attrs = {}, hulp = null) {
  const id = `kant-inlog-${++nr}`;
  const invoer = h('input', { id, ...attrs, 'aria-describedby': `${id}-fout${hulp ? ` ${id}-hulp` : ''}` });
  const fout = h('p', { class: 'kant-veld-fout', id: `${id}-fout`, role: 'alert' });
  const el = h('div', { class: 'kant-veld' }, h('label', { for: id }, label), hulp ? h('p', { class: 'kant-veld-hulp', id: `${id}-hulp` }, hulp) : null, invoer, fout);
  el.invoer = invoer;
  el.zetFout = t => { fout.textContent = t || ''; invoer.setAttribute('aria-invalid', t ? 'true' : 'false'); el.classList.toggle('met-fout', !!t); };
  return el;
}

/**
 * Het inlogscherm. `app` is het werkvlak, `kop` het logo, `klaar()` wordt aangeroepen zodra de sessie er is.
 * Stap 1: e-mailadres (leeg bij het gedeelde wachtwoord) en wachtwoord. Stap 2 (alleen als het account dat eist): de code
 * uit de app, of een herstelcode. Het tussenbewijs is vijf minuten geldig; daarna begin je opnieuw.
 */
export function inlogScherm({ app, kop, klaar }) {
  let email = '';
  const kader = h('div', { class: 'smal inlog kant-inlog' });
  app.replaceChildren(kader);

  function stapEen(melding = null) {
    const mail = invoerVeld('E-mailadres', { type: 'email', autocomplete: 'username', inputmode: 'email', value: email, placeholder: 'leeg bij het algemene wachtwoord', spellcheck: 'false' });
    const ww = invoerVeld('Wachtwoord', { type: 'password', autocomplete: 'current-password', required: true });
    const fout = h('div', { 'aria-live': 'polite' }, melding ? h('div', { class: 'melding fout' }, melding) : null);
    const knop = h('button', { class: 'primair', type: 'submit' }, 'Inloggen');
    const form = h('form', { class: 'kaart', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      if (knop.disabled) return;
      ww.zetFout(null); fout.replaceChildren();
      if (!ww.invoer.value) { ww.zetFout('Vul je wachtwoord in.'); return ww.invoer.focus(); }
      email = mail.invoer.value.trim();
      knop.disabled = true; knop.textContent = 'Bezig...';
      try {
        const uit = await api('/beheer/login', { body: { wachtwoord: ww.invoer.value, email: email || undefined } });
        if (uit?.tweede_stap) return stapTwee(uit.bewijs);
        klaar();
      } catch (err) {
        fout.replaceChildren(h('div', { class: 'melding fout' }, err.message));
        knop.disabled = false; knop.textContent = 'Inloggen';
        ww.invoer.select(); ww.invoer.focus();
      }
    } }, fout, mail, ww, knop);
    kader.replaceChildren(kop, h('h1', {}, 'Inloggen'), form);
    (email ? ww.invoer : mail.invoer).focus();
  }

  function stapTwee(bewijs, metHerstel = false) {
    const code = metHerstel
      ? invoerVeld('Herstelcode', { autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters', maxlength: 20, placeholder: 'XXXX-XXXX-XXXX' }, 'Een van de codes die je bij het aanzetten hebt bewaard. Elke code werkt één keer.')
      : invoerVeld('Code uit de app', { autocomplete: 'one-time-code', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 6, placeholder: '123456', class: 'kant-code' }, 'Open je app voor de tweede stap (bijvoorbeeld Google Authenticator of 1Password) en neem de zes cijfers over.');
    const fout = h('div', { 'aria-live': 'polite' });
    const knop = h('button', { class: 'primair', type: 'submit' }, 'Verder');
    const form = h('form', { class: 'kaart', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      if (knop.disabled) return;
      const waarde = code.invoer.value.replace(metHerstel ? /\s/g : /\D/g, '');
      code.zetFout(null); fout.replaceChildren();
      if (!metHerstel && waarde.length !== 6) { code.zetFout('De code bestaat uit zes cijfers.'); return code.invoer.focus(); }
      if (metHerstel && waarde.length < 6) { code.zetFout('Vul een herstelcode in.'); return code.invoer.focus(); }
      knop.disabled = true; knop.textContent = 'Bezig...';
      try {
        const uit = await api('/beheer/login/code', { body: metHerstel ? { bewijs, herstelcode: waarde } : { bewijs, code: waarde } });
        if (metHerstel) toast(uit.herstelcodes_over > 0 ? `Ingelogd met een herstelcode. Je hebt er nog ${uit.herstelcodes_over}.` : 'Ingelogd met je laatste herstelcode. Maak nieuwe aan onder Mijn account.', { soort: uit.herstelcodes_over > 2 ? 'goed' : 'let-op', ms: 8000 });
        klaar();
      } catch (err) {
        if (/verlopen/i.test(err.message)) return stapEen(err.message);
        code.zetFout(err.message);
        knop.disabled = false; knop.textContent = 'Verder';
        code.invoer.select(); code.invoer.focus();
      }
    } }, h('p', { class: 'kant-stap' }, h('strong', {}, 'Tweede stap'), email ? ` voor ${email}` : null), fout, code, knop,
      h('div', { class: 'kant-inlog-links' },
        h('button', { type: 'button', class: 'link', onclick: () => stapTwee(bewijs, !metHerstel) }, metHerstel ? 'Toch de code uit de app gebruiken' : 'Telefoon niet bij de hand? Gebruik een herstelcode'),
        h('button', { type: 'button', class: 'link', onclick: () => stapEen() }, 'Terug')));
    kader.replaceChildren(kop, h('h1', {}, 'Inloggen'), form);
    code.invoer.focus();
    // Plakken of automatisch invullen van zes cijfers: meteen verder.
    if (!metHerstel) code.invoer.addEventListener('input', () => { if (/^\d{6}$/.test(code.invoer.value.replace(/\s/g, ''))) form.requestSubmit(); });
  }

  stapEen();
}

// ---- Mijn account --------------------------------------------------------------------------------
const kopieer = async (tekst, wat) => {
  try { await navigator.clipboard.writeText(tekst); toast(`${wat} gekopieerd`); } catch { toast('Kopiëren lukte niet; selecteer de tekst en kopieer hem zelf.', { soort: 'let-op' }); }
};
const inGroepjes = geheim => geheim.replace(/(.{4})/g, '$1 ').trim();

/**
 * Een venster dat om het wachtwoord vraagt en daarmee `doe(wachtwoord)` uitvoert. Klopt het wachtwoord niet, dan blijft
 * het venster open met de melding bij het veld (je hoeft niet opnieuw te beginnen). Geeft de uitkomst van doe() of null.
 */
function vraagWachtwoord({ titel, tekst, ja, gevaarlijk = false, doe }) {
  return new Promise(klaar => {
    const ww = invoerVeld('Je wachtwoord', { type: 'password', autocomplete: 'current-password', required: true });
    let uit = null;
    const knop = h('button', { class: gevaarlijk ? 'primair gevaar-vol' : 'primair', type: 'submit' }, ja);
    const dlg = h('dialog', { class: 'v2-venster', 'aria-labelledby': 'kant-ww-titel' },
      h('form', { method: 'dialog', novalidate: true, onsubmit: async e => {
        e.preventDefault();
        if (knop.disabled) return;
        if (!ww.invoer.value) { ww.zetFout('Vul je wachtwoord in.'); return ww.invoer.focus(); }
        knop.disabled = true; ww.zetFout(null);
        try { uit = await doe(ww.invoer.value); dlg.close(); }
        catch (err) {
          knop.disabled = false;
          if (err.status === 401 && /wachtwoord/i.test(err.message)) { ww.zetFout(err.message); ww.invoer.select(); return ww.invoer.focus(); }
          uit = { fout: err }; dlg.close();
        }
      } },
      h('h2', { id: 'kant-ww-titel' }, titel), tekst ? h('p', {}, tekst) : null, ww,
      h('div', { class: 'v2-venster-knoppen' }, h('button', { type: 'button', onclick: () => dlg.close() }, 'Terug'), knop)));
    dlg.addEventListener('close', () => { dlg.remove(); klaar(uit); });
    document.body.append(dlg);
    dlg.showModal();
    ww.invoer.focus();
  });
}

/** De herstelcodes, één keer: kopiëren of afdrukken, en pas weg als je zegt dat je ze hebt bewaard. */
function toonHerstelcodes(codes, naSluiten) {
  const vink = h('input', { type: 'checkbox', id: 'kant-bewaard' });
  const sluit = h('button', { class: 'primair', type: 'button', disabled: true, onclick: () => dlg.close() }, 'Klaar');
  vink.addEventListener('change', () => { sluit.disabled = !vink.checked; });
  const dlg = h('dialog', { class: 'v2-venster kant-herstel', 'aria-labelledby': 'kant-herstel-titel' },
    h('h2', { id: 'kant-herstel-titel' }, 'Je herstelcodes'),
    h('p', {}, 'Bewaar deze codes op een veilige plek, bijvoorbeeld in je wachtwoordkluis. Ben je je telefoon kwijt, dan log je met een van deze codes in. Elke code werkt één keer. ', h('strong', {}, 'Je ziet ze maar één keer.')),
    h('ol', { class: 'kant-codes' }, codes.map(c => h('li', {}, h('code', {}, c)))),
    h('div', { class: 'rij' }, h('button', { type: 'button', onclick: () => kopieer(codes.join('\n'), 'Herstelcodes') }, 'Kopieer alle codes'),
      h('button', { type: 'button', onclick: () => { const w = window.open('', '_blank', 'noopener=no'); if (!w) return; w.document.title = 'Herstelcodes'; const pre = w.document.createElement('pre'); pre.textContent = `Herstelcodes IMJF planner\n\n${codes.join('\n')}`; w.document.body.append(pre); w.print(); } }, 'Afdrukken')),
    h('label', { class: 'kant-vink', for: 'kant-bewaard' }, vink, 'Ik heb de codes bewaard'),
    h('div', { class: 'v2-venster-knoppen' }, sluit));
  // Escape sluit dit venster niet zolang het vinkje uit staat: de codes komen niet terug.
  dlg.addEventListener('cancel', e => { if (!vink.checked) e.preventDefault(); });
  dlg.addEventListener('close', () => { dlg.remove(); naSluiten?.(); });
  document.body.append(dlg);
  dlg.showModal();
  vink.focus();
}

/** Het scherm Mijn account: wie je bent en de tweede stap. ctx zoals de andere schermen (zie beheer.js, schermCtx). */
export async function mijnAccount(ctx) {
  const st = await ctx.api('/beheer/tweestap');
  const rol = { beheerder: 'Beheerder', planner: 'Planner', werkplaats: 'Werkplaats' }[st.rol] || st.rol;
  const kop = h('section', { class: 'held kant-held' }, h('div', {}, h('p', { class: 'oogje' }, 'Mijn account'), h('h1', {}, st.naam), h('p', { class: 'kant-held-sub' }, rol)));
  const blok = h('section', { class: 'kaart kant-tweestap', 'aria-labelledby': 'kant-ts-kop', 'aria-live': 'polite' });
  // Na opnieuw tekenen de focus op de kop van het blok, niet verloren op de pagina (toetsenbord en schermlezer).
  const opnieuw = () => Promise.resolve(ctx.ververs()).then(() => document.getElementById('kant-ts-kop')?.focus());

  if (!st.eigen_account) {
    blok.append(h('h2', { id: 'kant-ts-kop', tabindex: '-1' }, 'Tweede stap bij het inloggen'),
      h('p', {}, 'Je bent ingelogd met het algemene beheerwachtwoord. Dat is de noodingang en heeft geen eigen account, dus ook geen tweede stap.'),
      h('p', { class: 'zacht' }, 'Vraag een beheerder om een eigen account (Gebruikers) en log daarmee in om de tweede stap aan te zetten.'));
    return [kop, blok];
  }

  if (st.actief) {
    blok.append(h('div', { class: 'kant-ts-stand' }, h('span', { class: 'label goed' }, 'Aan'), h('h2', { id: 'kant-ts-kop', tabindex: '-1' }, 'Tweede stap bij het inloggen')),
      h('p', {}, 'Na je wachtwoord vraagt de planner om de code uit je app. Zo komt niemand binnen met alleen je wachtwoord.'),
      h('p', { class: st.herstelcodes_over <= 2 ? 'melding let-op' : 'zacht' }, st.herstelcodes_over === 0 ? 'Je hebt geen herstelcodes meer.' : st.herstelcodes_over === 1 ? 'Je hebt nog 1 herstelcode.' : `Je hebt nog ${st.herstelcodes_over} herstelcodes.`, st.herstelcodes_over <= 2 ? ' Maak nieuwe aan zolang je nog kunt inloggen.' : ''),
      h('div', { class: 'rij' },
        h('button', { onclick: async () => {
          const u = await vraagWachtwoord({ titel: 'Nieuwe herstelcodes', tekst: 'De codes die je nu hebt vervallen.', ja: 'Maak nieuwe codes',
            doe: ww => ctx.api('/beheer/tweestap/herstelcodes', { body: { wachtwoord: ww } }) });
          if (!u) return;
          if (u.fout) { if (u.fout.status === 401) return ctx.uitgelogd(); return toast(u.fout.message, { soort: 'fout' }); }
          toonHerstelcodes(u.herstelcodes, opnieuw);
        } }, 'Nieuwe herstelcodes'),
        h('button', { class: 'gevaar', onclick: async () => {
          const u = await vraagWachtwoord({ titel: 'Tweede stap uitzetten?', tekst: 'Daarna is alleen je wachtwoord nodig om in te loggen. Je kunt hem later opnieuw aanzetten.', ja: 'Uitzetten', gevaarlijk: true,
            doe: ww => ctx.api('/beheer/tweestap/uit', { body: { wachtwoord: ww } }) });
          if (!u) return;
          if (u.fout) { if (u.fout.status === 401) return ctx.uitgelogd(); return toast(u.fout.message, { soort: 'fout' }); }
          toast('De tweede stap staat uit.'); opnieuw();
        } }, 'Tweede stap uitzetten')));
    return [kop, blok];
  }

  // Uit: eerst uitleg en een knop; na "Aanzetten" de sleutel, de link en het veld voor de eerste code.
  const start = h('button', { class: 'primair', onclick: async () => {
    start.disabled = true;
    try { toonInstellen(await ctx.api('/beheer/tweestap/start', { body: {} })); }
    catch (e) { start.disabled = false; if (e.status === 401) return ctx.uitgelogd(); toast(e.message, { soort: 'fout' }); }
  } }, 'Tweede stap aanzetten');
  blok.append(h('div', { class: 'kant-ts-stand' }, h('span', { class: 'label' }, 'Uit'), h('h2', { id: 'kant-ts-kop', tabindex: '-1' }, 'Tweede stap bij het inloggen')),
    h('p', {}, 'Met de tweede stap aan vraagt de planner na je wachtwoord ook een code uit een app op je telefoon. Dan komt niemand binnen met alleen je wachtwoord.'),
    h('p', { class: 'zacht' }, 'Je hebt een app nodig zoals Google Authenticator, Microsoft Authenticator of 1Password.'), start);

  function toonInstellen({ geheim, otpauth }) {
    const code = invoerVeld('Code uit de app', { autocomplete: 'one-time-code', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 6, placeholder: '123456', class: 'kant-code' }, 'Zes cijfers; de code verandert elke 30 seconden.');
    const knop = h('button', { class: 'primair', type: 'submit' }, 'Bevestigen en aanzetten');
    const form = h('form', { novalidate: true, onsubmit: async e => {
      e.preventDefault();
      if (knop.disabled) return;
      const waarde = code.invoer.value.replace(/\D/g, '');
      if (waarde.length !== 6) { code.zetFout('De code bestaat uit zes cijfers.'); return code.invoer.focus(); }
      code.zetFout(null); knop.disabled = true;
      try {
        const u = await ctx.api('/beheer/tweestap/bevestig', { body: { code: waarde } });
        toast('De tweede stap staat aan.');
        toonHerstelcodes(u.herstelcodes, opnieuw);
      } catch (err) {
        knop.disabled = false;
        if (err.status === 401) return ctx.uitgelogd();
        code.zetFout(err.message); code.invoer.select(); code.invoer.focus();
      }
    } }, code, h('div', { class: 'rij' }, knop, h('button', { type: 'button', onclick: opnieuw }, 'Annuleren')));
    blok.replaceChildren(h('h2', { id: 'kant-ts-kop', tabindex: '-1' }, 'Tweede stap aanzetten'),
      h('ol', { class: 'kant-stappen' },
        h('li', {}, h('strong', {}, 'Voeg een account toe in je app. '), 'Kies "sleutel invoeren" (of "handmatig") en neem de sleutel hieronder over. Op de telefoon zelf kun je ook de link openen.',
          h('div', { class: 'kant-sleutel' }, h('span', { class: 'kant-sleutel-label' }, 'Sleutel'), h('code', { class: 'kant-sleutel-waarde', tabindex: '0', 'aria-label': `Sleutel: ${geheim.split('').join(' ')}` }, inGroepjes(geheim)),
            h('button', { type: 'button', class: 'mini', onclick: () => kopieer(geheim, 'Sleutel') }, 'Kopieer')),
          h('div', { class: 'kant-sleutel' }, h('span', { class: 'kant-sleutel-label' }, 'Link'), h('a', { class: 'kant-sleutel-link', href: otpauth }, 'Openen in de app op deze telefoon'),
            h('button', { type: 'button', class: 'mini', onclick: () => kopieer(otpauth, 'Link') }, 'Kopieer link')),
          h('p', { class: 'zacht klein' }, 'Een QR-code om te scannen komt later; tot dan typ je de sleutel over of open je de link.')),
        h('li', {}, h('strong', {}, 'Vul de code uit de app in. '), 'Daarmee weten we dat het goed is gegaan.', form)));
    code.invoer.focus();
  }
  return [kop, blok];
}
