// Klantaccount: mijn fietsen. Lijst, toevoegen, wijzigen, verwijderen (niet zolang er een reparatie aan loopt) en per
// fiets de geschiedenis en "Reparatie aanvragen" (naar het formulier op /, met de fiets erbij).
import { h, leeg, toast, bevestig, icoon } from '/gedeeld.js';
import { t, typeTekst, statusTekst, datum, datumKort, FIETSTYPES, huidigeTaal } from './taal.js';
import { vraag, ga, link, ico, schermkop, terugLink, invoer, verzend, formMelding } from './basis.js';

const naam = f => [f.merk, f.model].filter(Boolean).join(' ') || typeTekst(f.type) || t('fiets');

export async function lijst() {
  const fietsen = await vraag('/account/fietsen');
  const delen = [schermkop(t('mijn'), t('fietsen'), { rechts: link('/account/fietsen/nieuw', { class: 'acc-rond', 'aria-label': t('fiets_toevoegen'), title: t('fiets_toevoegen') }, ico('plus')) })];
  delen.push(h('div', { class: 'acc-fietslijst' },
    fietsen.map(f => link(`/account/fietsen/${f.id}`, { class: 'kaart acc-fiets' },
      h('div', { class: 'acc-fiets-tekst' },
        h('p', { class: 'acc-fiets-merk' }, f.merk || typeTekst(f.type) || t('fiets')),
        h('p', { class: 'acc-fiets-model' }, f.model || (f.merk ? typeTekst(f.type) : '') || ''),
        f.framenummer ? h('span', { class: 'acc-chip' }, f.framenummer) : (f.kleur ? h('span', { class: 'acc-chip' }, f.kleur) : null),
        f.lopend ? h('p', { class: 'acc-fiets-stand' }, h('span', { class: 'label live' }, t('reparatie_loopt')))
          : h('p', { class: 'acc-fiets-stand zacht klein' }, f.laatste_reparatie ? [t('laatste_reparatie'), h('br'), h('strong', { class: 'acc-inkt' }, datum(f.laatste_reparatie))] : t('nog_geen_reparatie'))),
      h('div', { class: 'acc-fiets-beeld' }, icoon('fiets')),
      ico('rechts', 'acc-fiets-pijl'))),
    link('/account/fietsen/nieuw', { class: 'acc-fiets-nieuw' },
      h('span', { class: 'acc-fiets-plus' }, ico('plus')),
      h('span', {}, h('strong', {}, t('fiets_toevoegen')), h('span', { class: 'zacht klein' }, t('fiets_toevoegen_tekst'))))));
  if (!fietsen.length) delen.splice(1, 0, leeg({ icoon: 'fiets', titel: t('geen_fietsen'), tekst: t('fiets_toevoegen_tekst') }));
  return { titel: t('mijn_fietsen'), tab: 'fietsen', inhoud: delen };
}

export async function detail(id) {
  const fietsen = await vraag('/account/fietsen');
  const f = fietsen.find(x => String(x.id) === String(id));
  if (!f) return { titel: t('niet_gevonden'), tab: 'fietsen', inhoud: [terugLink('/account/fietsen', t('fietsen')), leeg({ icoon: 'fiets', titel: t('niet_gevonden'), tekst: t('fiets_niet_gevonden') })] };
  const rijen = [[t('type'), typeTekst(f.type)], [t('kleur'), f.kleur], [t('framenummer'), f.framenummer], [t('notitie'), f.notitie]].filter(([, w]) => w);
  const weg = h('button', { type: 'button', class: 'gevaar', 'aria-describedby': f.lopend ? 'acc-weg-uitleg' : null, onclick: async e => {
    const k = e.currentTarget;
    if (f.lopend) return toast(t('fiets_weg_kan_niet'), { soort: 'let-op', ms: 6000 });
    if (!(await bevestig({ titel: t('fiets_weg_titel', { naam: naam(f) }), tekst: t('fiets_weg_tekst'), ja: t('fiets_weg_ja'), nee: t('annuleren'), gevaarlijk: true }))) return;
    await verzend(k, async () => {
      await vraag(`/account/fietsen/${f.id}`, { method: 'DELETE' });
      toast(t('fiets_verwijderd'));
      ga('/account/fietsen', { vervang: true });
    });
  } }, ico('prullenbak'), t('verwijderen'));
  return {
    titel: naam(f), tab: 'fietsen',
    inhoud: [
      terugLink('/account/fietsen', t('fietsen')),
      schermkop(f.merk ? f.merk : t('fiets'), f.model || naam(f), { rechts: h('div', { class: 'acc-fiets-beeld klein' }, icoon('fiets')) }),
      h('div', { class: 'acc-knoppen' },
        h('a', { class: 'knop primair groot', href: `/?fiets=${f.id}` }, icoon('werkplaats'), t('reparatie_aanvragen'))),
      rijen.length ? h('section', { class: 'kaart' }, h('dl', { class: 'acc-gegevens' }, rijen.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))) : null,
      h('section', { class: 'kaart' }, h('h2', {}, t('geschiedenis')),
        f.geschiedenis.length
          ? h('ul', { class: 'acc-geschiedenis' }, f.geschiedenis.map(g => h('li', {}, link(`/account/reparaties/${encodeURIComponent(g.nummer)}`, {},
            h('span', { class: 'acc-rij-kop' }, h('strong', {}, g.nummer), h('span', { class: 'label' }, statusTekst(g.klant_status?.code || g.status))),
            h('span', { class: 'zacht klein' }, datumKort(g.aangemaakt_op), g.klacht ? ` · ${g.klacht}` : '')))))
          : h('p', { class: 'zacht' }, t('fiets_geschiedenis_leeg'))),
      h('div', { class: 'acc-knoppen acc-knoppen-rij' },
        link(`/account/fietsen/${f.id}/wijzigen`, { class: 'knop' }, ico('potlood'), t('wijzigen')), weg),
      f.lopend ? h('p', { class: 'zacht klein', id: 'acc-weg-uitleg' }, t('fiets_weg_kan_niet')) : null,
    ],
  };
}

export async function formulier(id = null) {
  let f = {};
  if (id) {
    const fietsen = await vraag('/account/fietsen');
    f = fietsen.find(x => String(x.id) === String(id));
    if (!f) return detail(id);
  }
  const en = huidigeTaal() === 'en';
  const typeOpties = [{ waarde: '', tekst: t('kies') }, ...FIETSTYPES.map(([nl, eng]) => ({ waarde: nl, tekst: en ? eng : nl[0].toUpperCase() + nl.slice(1) }))];
  if (f.type && !FIETSTYPES.some(([nl]) => nl === f.type)) typeOpties.push({ waarde: f.type, tekst: f.type });
  const velden = {
    merk: invoer({ label: t('merk'), naam: 'merk', waarde: f.merk || '', maxlength: 80, autocomplete: 'off', placeholder: 'Gazelle' }),
    model: invoer({ label: t('model'), naam: 'model', waarde: f.model || '', maxlength: 80, autocomplete: 'off' }),
    type: invoer({ label: t('type'), naam: 'type', type: 'select', waarde: f.type || '', opties: typeOpties }),
    kleur: invoer({ label: t('kleur'), naam: 'kleur', waarde: f.kleur || '', maxlength: 80, autocomplete: 'off' }),
    framenummer: invoer({ label: t('framenummer'), naam: 'framenummer', waarde: f.framenummer || '', hulp: t('framenummer_hulp'), maxlength: 80, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' }),
    notitie: invoer({ label: t('notitie'), naam: 'notitie', type: 'textarea', waarde: f.notitie || '', hulp: t('notitie_hulp'), maxlength: 2000, rows: 3 }),
  };
  const melding = formMelding();
  const terug = id ? `/account/fietsen/${id}` : '/account/fietsen';
  const form = h('form', { class: 'kaart acc-form', novalidate: true, onsubmit: e => {
    e.preventDefault();
    melding.zet(null);
    const waarden = Object.fromEntries(Object.entries(velden).map(([k, v]) => [k, v.invoer.value.trim()]));
    const leegje = !waarden.merk && !waarden.model && !waarden.type;
    velden.merk.zetFout(leegje ? t('fiets_minstens') : null);
    if (leegje) return velden.merk.invoer.focus();
    return verzend(form.querySelector('button[type=submit]'), async () => {
      if (id) await vraag(`/account/fietsen/${id}`, { method: 'PATCH', body: waarden });
      else await vraag('/account/fietsen', { body: waarden });
      toast(id ? t('fiets_opgeslagen') : t('fiets_toegevoegd'));
      ga(id ? `/account/fietsen/${id}` : '/account/fietsen', { vervang: true });
    }, { opFout: e => melding.zet(e.message) });
  } }, melding, velden.merk, velden.model, velden.type, velden.kleur, velden.framenummer, velden.notitie,
  h('div', { class: 'acc-knoppen' }, h('button', { type: 'submit', class: 'primair groot' }, t('opslaan')), link(terug, { class: 'knop groot' }, t('annuleren'))));
  return {
    titel: id ? t('fiets_wijzigen') : t('fiets_nieuw'), tab: 'fietsen',
    inhoud: [terugLink(terug, id ? naam(f) : t('fietsen')), schermkop(t('fietsen'), id ? t('fiets_wijzigen') : t('fiets_nieuw')), form],
  };
}
