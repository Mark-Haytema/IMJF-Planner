// v2 kantoor: Kortingscodes. Lijst met gebruik en geldigheid; aanmaken, wijzigen en uitzetten (beheerder). Een code die
// is gebruikt wordt nooit verwijderd (aanvragen bewaren hem); alleen een ongebruikte code kan weg.
// Routes: src/routes/kantoor-instellingen.js. Contract met beheer.js: zie public/beheer/klanten.js.
import { h, veld, leeg, toast, bevestig, euro } from '/gedeeld.js';
import { vraag, datum, pil, meervoud, schermKop, kaart, laden, foutBlok, formulierVenster, vink, leesEuro, euroInvoer } from './klanten.js';

const STAND = { geldig: ['Geldig', 'goed'], nog_niet: ['Nog niet geldig', 'live'], verlopen: ['Verlopen', ''], op: ['Op', 'let-op'], uit: ['Uit', 'fout'] };
const st = { filter: 'bruikbaar' };
const FILTERS = [['bruikbaar', 'Te gebruiken'], ['niet', 'Verlopen, op of uit'], ['', 'Alle']];
const korting = k => (k.soort === 'procent' ? `${k.waarde}%` : euro(k.waarde));
const geldigheid = k => (k.geldig_van && k.geldig_tot ? `${datum(k.geldig_van)} t/m ${datum(k.geldig_tot)}` : k.geldig_van ? `vanaf ${datum(k.geldig_van)}` : k.geldig_tot ? `t/m ${datum(k.geldig_tot)}` : 'Altijd');

export async function scherm(ctx) {
  const wortel = h('div', { class: 'kant-rel' }, laden());
  const teken = async () => {
    try { wortel.replaceChildren(...(await lijst(ctx, teken)).flat().filter(x => x != null)); }
    catch (e) { wortel.replaceChildren(foutBlok(e, teken)); }
  };
  await teken();
  return [wortel];
}

async function lijst(ctx, teken) {
  const beheerder = ctx.ik?.rol === 'beheerder';
  const d = await vraag('/beheer/kortingscodes');
  const tonen = d.kortingscodes.filter(k => !st.filter || (st.filter === 'bruikbaar' ? ['geldig', 'nog_niet'].includes(k.stand) : !['geldig', 'nog_niet'].includes(k.stand)));
  const filters = h('div', { class: 'kant-rel-filters', role: 'group', 'aria-label': 'Toon' }, FILTERS.map(([w, t]) =>
    h('button', { type: 'button', class: 'kant-rel-filter', 'aria-pressed': String(st.filter === w), onclick: () => { st.filter = w; teken(); } }, t)));
  const alleenBeheer = beheerder ? null : 'Alleen een beheerder kan kortingscodes wijzigen';

  const rijen = tonen.map(k => {
    const vol = k.maximum ? Math.min(100, Math.round((k.gebruikt / k.maximum) * 100)) : null;
    return h('tr', { class: ['geldig', 'nog_niet'].includes(k.stand) ? '' : 'kant-rel-gedimd', 'data-code': k.code },
      h('td', {}, h('code', { class: 'kant-rel-code' }, k.code), k.omschrijving ? h('div', { class: 'zacht klein' }, k.omschrijving) : null),
      h('td', { class: 'kant-rel-getal' }, h('strong', {}, korting(k))),
      h('td', {}, geldigheid(k)),
      h('td', {}, h('div', {}, k.maximum ? `${k.gebruikt} van ${k.maximum}` : `${k.gebruikt}×`, h('span', { class: 'zacht' }, k.maximum ? '' : ' (onbeperkt)')),
        vol != null ? h('div', { class: 'kant-rel-balk', role: 'img', 'aria-label': `${vol}% gebruikt` }, h('span', { style: `width:${vol}%`, class: vol >= 90 ? 'bijna' : '' })) : null),
      h('td', {}, pil(STAND[k.stand][0], STAND[k.stand][1])),
      h('td', { class: 'kant-rel-acties' }, h('div', { class: 'rij' },
        h('button', { type: 'button', class: 'mini', disabled: !beheerder, title: alleenBeheer, onclick: () => codeVenster(teken, k) }, 'Wijzig'),
        h('button', { type: 'button', class: 'mini', disabled: !beheerder, title: alleenBeheer, onclick: () => zetActief(teken, k, !k.actief) }, k.actief ? 'Uitzetten' : 'Aanzetten'),
        k.gebruikt === 0 && k.aanvragen === 0 ? h('button', { type: 'button', class: 'mini gevaar', disabled: !beheerder, title: alleenBeheer, onclick: () => verwijder(teken, k) }, 'Verwijder') : null)));
  });
  const geldig = d.kortingscodes.filter(k => k.stand === 'geldig').length;
  return [
    schermKop({ titel: 'Kortingscodes', sub: `${meervoud(geldig, 'code is nu geldig', 'codes zijn nu geldig')} · ${meervoud(d.kortingscodes.length, 'code', 'codes')} in totaal`,
      knoppen: [h('button', { type: 'button', class: 'primair', disabled: !beheerder, title: alleenBeheer, onclick: () => codeVenster(teken, null) }, '+ Nieuwe code')] }),
    h('div', { class: 'kant-rel-zoekrij los' }, filters),
    kaart(null, tonen.length ? h('div', { class: 'tabel-wrap' }, h('table', { class: 'kant-rel-tabel' },
      h('thead', {}, h('tr', {}, ['Code', 'Korting', 'Geldig', 'Gebruikt', 'Stand', ''].map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, rijen)))
      : leeg({ icoon: 'info', titel: st.filter === 'bruikbaar' ? 'Geen geldige kortingscodes' : 'Geen kortingscodes', tekst: beheerder ? 'Maak er een met "Nieuwe code".' : null })),
    h('p', { class: 'klein zacht kant-rel-voet' }, 'De korting gaat van de prijsindicatie af die de klant in het aanvraagformulier ziet (voorrijkosten, ophalen en brengen, Fast Lane). Een gebruikte code blijft bewaard; zet hem uit als hij niet meer mag.'),
  ];
}

async function codeVenster(teken, k) {
  let soort = k?.soort || 'procent';
  const code = veld({ label: 'Code', naam: 'code', waarde: k?.code || '', verplicht: true, autocomplete: 'off', spellcheck: 'false', maxlength: 40, style: 'text-transform:uppercase',
    hulp: k?.gebruikt ? 'Deze code is al gebruikt; de naam ligt vast.' : 'Letters, cijfers, - of _. Klanten typen hem zo in.', disabled: k?.gebruikt > 0 });
  const omschrijving = veld({ label: 'Omschrijving (intern)', naam: 'omschrijving', waarde: k?.omschrijving || '', maxlength: 300 });
  const waarde = veld({ label: soort === 'procent' ? 'Percentage' : 'Bedrag in euro', naam: 'waarde', waarde: k ? (k.soort === 'procent' ? String(k.waarde) : euroInvoer(k.waarde)) : '', verplicht: true, inputmode: 'decimal', autocomplete: 'off', maxlength: 9 });
  const soortKeus = h('div', { class: 'kant-rel-segment', role: 'radiogroup', 'aria-label': 'Soort korting' }, [['procent', 'Procent'], ['bedrag', 'Vast bedrag']].map(([w, t]) =>
    h('label', {}, h('input', { type: 'radio', name: 'kant-rel-soort', value: w, checked: soort === w, onchange: () => { soort = w; waarde.querySelector('label').firstChild.textContent = w === 'procent' ? 'Percentage' : 'Bedrag in euro'; } }), h('span', {}, t))));
  const van = veld({ label: 'Geldig vanaf', naam: 'geldig_van', type: 'date', waarde: k?.geldig_van || '' });
  const tot = veld({ label: 'Geldig tot en met', naam: 'geldig_tot', type: 'date', waarde: k?.geldig_tot || '' });
  const maximum = veld({ label: 'Hoe vaak te gebruiken', naam: 'maximum', type: 'number', waarde: k?.maximum ?? '', inputmode: 'numeric', min: 1, step: 1, hulp: 'Leeg = onbeperkt.' });
  const actief = k ? vink('Code staat aan', k.actief) : null;
  const velden = { code, omschrijving, waarde, geldig_van: van, geldig_tot: tot, maximum };
  const uit = await formulierVenster({ titel: k ? `Kortingscode ${k.code}` : 'Nieuwe kortingscode', knop: k ? 'Opslaan' : 'Code aanmaken', velden,
    inhoud: [h('div', { class: 'kant-rel-form2' }, code, omschrijving), h('fieldset', { class: 'kant-rel-groep' }, h('legend', {}, 'Korting'), soortKeus, waarde),
      h('div', { class: 'kant-rel-form2' }, van, tot), maximum, k ? h('p', { class: 'klein zacht' }, `Tot nu toe ${k.gebruikt} keer gebruikt.`) : null, actief],
    opslaan: () => {
      const w = soort === 'procent' ? Number(String(waarde.invoer.value).replace(',', '.')) : leesEuro(waarde.invoer.value);
      if (!Number.isFinite(w) || w <= 0 || (soort === 'procent' && !Number.isInteger(w))) { const e = new Error(soort === 'procent' ? 'Vul een heel percentage in, bijvoorbeeld 10.' : 'Vul een bedrag in, bijvoorbeeld 5 of 7,50.'); e.data = { veld: 'waarde' }; throw e; }
      const body = { omschrijving: omschrijving.invoer.value, soort, waarde: w, geldig_van: van.invoer.value || null, geldig_tot: tot.invoer.value || null, maximum: maximum.invoer.value === '' ? null : Number(maximum.invoer.value) };
      if (!k?.gebruikt) body.code = code.invoer.value;
      if (actief) body.actief = actief.invoer.checked;
      return vraag(k ? `/beheer/kortingscodes/${k.id}` : '/beheer/kortingscodes', { method: k ? 'PUT' : 'POST', body });
    } });
  if (uit) {
    toast(k ? 'Kortingscode opgeslagen.' : `Kortingscode ${uit.code} aangemaakt.`);
    // Na het opnieuw tekenen de focus op de rij van deze code (anders valt hij op de pagina terug, en moet je met het
    // toetsenbord van boven af opnieuw zoeken).
    await teken();
    const code = uit.code || k?.code;
    (document.querySelector(`tr[data-code="${CSS.escape(code || '')}"] button`) || document.querySelector('.kant-rel button.primair'))?.focus();
  }
}

async function zetActief(teken, k, aan) {
  if (!aan && !await bevestig({ titel: `${k.code} uitzetten?`, tekst: 'Klanten kunnen de code dan niet meer gebruiken. Aanvragen die hem al hebben, houden hun korting.', ja: 'Uitzetten' })) return;
  try { await vraag(`/beheer/kortingscodes/${k.id}`, { method: 'PUT', body: { actief: aan } }); toast(aan ? 'Code staat weer aan.' : 'Code staat uit.'); teken(); }
  catch (e) { toast(e.message, { soort: 'fout' }); }
}
async function verwijder(teken, k) {
  if (!await bevestig({ titel: `${k.code} verwijderen?`, tekst: 'Deze code is nooit gebruikt en verdwijnt helemaal.', ja: 'Verwijderen', gevaarlijk: true })) return;
  try { await vraag(`/beheer/kortingscodes/${k.id}`, { method: 'DELETE' }); toast('Code verwijderd.'); teken(); }
  catch (e) { toast(e.message, { soort: 'fout' }); }
}
