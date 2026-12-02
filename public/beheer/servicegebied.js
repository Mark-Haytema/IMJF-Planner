// v2 kantoor: Servicegebied en prijzen. De algemene bedragen (voorrijkosten, ophalen en brengen, Fast Lane), per regio
// eigen voorrijkosten, Fast Lane en of de klant de regio kan kiezen, en een proefveld: postcode invullen en zien wat de
// klant in het aanvraagformulier ziet (src/prijs.js). Wijzigen alleen een beheerder.
// Routes: src/routes/kantoor-instellingen.js. Contract met beheer.js: zie public/beheer/klanten.js.
import { h, veld, leeg, toast, euro } from '/gedeeld.js';
import { vraag, datumTijd, pil, schermKop, kaart, laden, foutBlok, vink, leesEuro, euroInvoer, SOORT_TEKST } from './klanten.js';

const BEDRAG = [
  ['voorrijkosten_cent', 'Voorrijkosten', 'Op locatie en bij ophalen en brengen, als de regio geen eigen bedrag heeft.'],
  ['ophalen_brengen_cent', 'Ophalen en terugbrengen', 'Bovenop de voorrijkosten.'],
  ['fast_lane_cent', 'Fast Lane', 'Toeslag om eerder aan de beurt te zijn.'],
];
const st = { postcode: '', fast: false, code: '' };

export async function scherm(ctx) {
  const wortel = h('div', { class: 'kant-rel' }, laden());
  const teken = async () => {
    try { wortel.replaceChildren(...(await opbouw(ctx, teken)).flat().filter(x => x != null)); }
    catch (e) { wortel.replaceChildren(foutBlok(e, teken)); }
  };
  await teken();
  return [wortel];
}

const geldVeld = (label, cent, extra = {}) => veld({ label, naam: extra.naam, waarde: euroInvoer(cent), inputmode: 'decimal', autocomplete: 'off', maxlength: 9, class: 'kant-rel-euro', ...extra });

async function opbouw(ctx, teken) {
  const beheerder = ctx.ik?.rol === 'beheerder';
  const d = await vraag('/beheer/servicegebied');
  const alleenLezen = beheerder ? null : h('p', { class: 'melding let-op' }, 'Je kunt dit bekijken; wijzigen kan alleen een beheerder.');
  const voorbeeld = !d.vastgesteld ? h('div', { class: 'melding let-op kant-rel-voorbeeld', role: 'note' },
    h('strong', {}, 'Voorbeeldbedragen'), h('p', {}, 'Deze bedragen zijn voorbeelden tot kantoor ze hier heeft vastgesteld. Klanten zien ze als prijsindicatie in het aanvraagformulier, dus controleer ze vóór de livegang.')) : null;

  // ---- Algemene bedragen
  const velden = Object.fromEntries(BEDRAG.map(([k, label, hulp]) => [k, geldVeld(label, d.bedragen[k], { naam: k, hulp, verplicht: true, disabled: !beheerder })]));
  const bewaar = h('button', { type: 'submit', class: 'primair', disabled: !beheerder }, 'Bedragen opslaan');
  const bedragen = kaart('Algemene bedragen', h('form', { class: 'kant-rel-bedragen', novalidate: true, onsubmit: async e => {
    e.preventDefault();
    const body = {};
    let fout = false;
    for (const [k] of BEDRAG) {
      velden[k].zetFout(null);
      const c = leesEuro(velden[k].invoer.value);
      if (c == null || Number.isNaN(c)) { velden[k].zetFout('Vul een bedrag in, bijvoorbeeld 29,95.'); fout = true; } else body[k] = c;
    }
    if (fout) return;
    bewaar.disabled = true;
    try { await vraag('/beheer/servicegebied/bedragen', { method: 'PUT', body }); toast('Bedragen opgeslagen.'); teken(); }
    catch (x) { if (velden[x.data?.veld]) velden[x.data.veld].zetFout(x.message); else toast(x.message, { soort: 'fout' }); bewaar.disabled = false; }
  } }, h('div', { class: 'kant-rel-form3' }, Object.values(velden)),
    h('div', { class: 'rij tussen' }, h('p', { class: 'klein zacht' }, d.vastgesteld ? `Vastgesteld door ${d.vastgesteld.door} op ${datumTijd(d.vastgesteld.op)}.` : `Voorbeeld: ${BEDRAG.map(([k, l]) => `${l.toLowerCase()} ${euro(d.voorbeeld[k])}`).join(', ')}.`), bewaar)),
  { extra: pil('in euro\'s, incl. btw') });

  // ---- Regio's
  const regios = kaart('Regio\'s', d.regios.length ? h('ul', { class: 'kant-rel-regios', role: 'list' }, d.regios.map(r => regioRij(r, d, beheerder)))
    : leeg({ icoon: 'locatie', titel: 'Nog geen regio\'s', tekst: 'Zonder regio\'s is er geen grens: klanten kunnen overal een aanvraag doen. Regio\'s maak je bij Instellingen > Regio\'s.' }),
  { extra: h('span', { class: 'zacht klein' }, 'het servicegebied = de regio\'s van de planner') });

  // ---- Werkplaats (adres en openingstijden in de e-mail "je kunt je fiets brengen/ophalen")
  const wp = d.werkplaats || { adres: '', open: '' };
  const wAdres = veld({ label: 'Adres van de werkplaats', naam: 'adres', waarde: wp.adres, maxlength: 300, autocomplete: 'off', disabled: !beheerder,
    hulp: wp.depot_adres ? `Leeg = het adres van het depot (${wp.depot_adres}).` : 'Waar de klant zijn fiets brengt en ophaalt.' });
  const wOpen = veld({ label: 'Openingstijden', naam: 'open', waarde: wp.open, maxlength: 300, autocomplete: 'off', disabled: !beheerder,
    placeholder: 'maandag tot en met vrijdag van 9 tot 17 uur', hulp: 'In gewone woorden; zo komt het in de e-mail aan de klant.' });
  const wKnop = h('button', { type: 'submit', class: 'mini', disabled: !beheerder }, 'Opslaan');
  const werkplaats = kaart('Werkplaats', h('form', { class: 'kant-rel-werkplaats', novalidate: true, onsubmit: async e => {
    e.preventDefault();
    wAdres.zetFout(null); wOpen.zetFout(null);
    wKnop.disabled = true;
    try { await vraag('/beheer/servicegebied/werkplaats', { method: 'PUT', body: { adres: wAdres.invoer.value, open: wOpen.invoer.value } }); toast('Werkplaats opgeslagen.'); }
    catch (x) { ({ adres: wAdres, open: wOpen }[x.data?.veld] || wAdres).zetFout(x.message); }
    finally { wKnop.disabled = !beheerder; }
  } }, h('p', { class: 'klein zacht' }, 'Komt in de e-mail aan de klant als die zijn fiets kan brengen of ophalen.'), wAdres, wOpen, h('div', { class: 'rij tussen' }, h('span'), wKnop)));

  return [
    schermKop({ titel: 'Servicegebied en prijzen', sub: 'Wat de klant betaalt voor voorrijden, ophalen en brengen en Fast Lane, en waar we komen.' }),
    voorbeeld, alleenLezen,
    h('div', { class: 'kant-rel-raster' }, h('div', { class: 'kant-rel-kolom' }, bedragen, regios), h('div', { class: 'kant-rel-kolom' }, proef(), werkplaats)),
  ];
}

function regioRij(r, d, beheerder) {
  const kosten = geldVeld('Voorrijkosten', r.voorrijkosten_cent, { naam: 'voorrijkosten_cent', placeholder: `standaard ${euroInvoer(d.bedragen.voorrijkosten_cent)}`, disabled: !beheerder, hulp: 'Leeg = het algemene bedrag.' });
  const fast = vink('Fast Lane mogelijk', r.fast_lane, { disabled: !beheerder });
  const zicht = vink('Klanten kunnen hier een aanvraag doen', r.zichtbaar_voor_klant, { disabled: !beheerder });
  const knop = h('button', { type: 'submit', class: 'mini', disabled: true }, 'Opslaan');
  const veranderd = () => { knop.disabled = !beheerder; };
  for (const el of [kosten.invoer, fast.invoer, zicht.invoer]) el.addEventListener('input', veranderd), el.addEventListener('change', veranderd);
  return h('li', {}, h('form', { class: 'kant-rel-regio', novalidate: true, onsubmit: async e => {
    e.preventDefault();
    kosten.zetFout(null);
    const c = leesEuro(kosten.invoer.value);
    if (Number.isNaN(c)) return kosten.zetFout('Vul een bedrag in, bijvoorbeeld 24,95, of laat leeg.');
    knop.disabled = true;
    try {
      const u = await vraag(`/beheer/servicegebied/regios/${r.id}`, { method: 'PUT', body: { voorrijkosten_cent: c, fast_lane: fast.invoer.checked, zichtbaar_voor_klant: zicht.invoer.checked } });
      Object.assign(r, u);
      toast(`${r.naam} opgeslagen.`);
    } catch (x) { kosten.zetFout(x.message); knop.disabled = false; }
  } },
    h('div', { class: 'kant-rel-regio-kop' }, h('strong', {}, r.naam), h('span', { class: 'zacht klein' }, [r.postcodes ? `postcodes ${r.postcodes}` : null, r.heeft_grens ? 'getekende grens' : null].filter(Boolean).join(' · ') || 'geen postcodes of grens'),
      !r.zichtbaar_voor_klant ? pil('Niet voor klanten') : null),
    h('div', { class: 'kant-rel-regio-velden' }, kosten, h('div', { class: 'kant-rel-vinken' }, fast, zicht), knop)));
}

// ---- Wat ziet de klant?
function proef() {
  const pc = veld({ label: 'Postcode', naam: 'postcode', waarde: st.postcode, autocomplete: 'off', maxlength: 7, placeholder: '1102 CT', verplicht: true });
  const code = veld({ label: 'Kortingscode', naam: 'kortingscode', waarde: st.code, autocomplete: 'off', maxlength: 40, spellcheck: 'false' });
  const fast = vink('Met Fast Lane', st.fast);
  const uit = h('div', { class: 'kant-rel-proefuit', 'aria-live': 'polite' });
  const knop = h('button', { type: 'submit', class: 'primair' }, 'Bekijk');
  async function reken() {
    pc.zetFout(null);
    st.postcode = pc.invoer.value; st.code = code.invoer.value; st.fast = fast.invoer.checked;
    knop.disabled = true;
    uit.replaceChildren(laden('Rekenen...'));
    try {
      const p = new URLSearchParams({ postcode: st.postcode, fast_lane: st.fast ? '1' : '0' });
      if (st.code.trim()) p.set('kortingscode', st.code);
      const d = await vraag(`/beheer/servicegebied/proef?${p}`);
      uit.replaceChildren(
        h('p', { class: d.in_gebied ? 'kant-rel-gebied ja' : 'kant-rel-gebied nee' }, d.in_gebied ? (d.regio ? `In het servicegebied: ${d.regio.naam}` : 'Er zijn geen regio\'s: overal mogelijk') : 'Buiten het servicegebied'),
        h('div', { class: 'kant-rel-proefkaarten' }, Object.entries(d.uitkomsten).map(([soort, u]) => h('div', { class: `kant-rel-proefkaart${u.in_gebied ? '' : ' uit'}` },
          h('p', { class: 'oogje' }, SOORT_TEKST[soort]),
          u.in_gebied ? [
            h('ul', { class: 'kant-rel-regels' }, u.regels.map(r => h('li', { class: r.bedrag_cent < 0 ? 'korting' : '' }, h('span', {}, r.omschrijving), h('span', {}, euro(r.bedrag_cent))))),
            h('p', { class: 'kant-rel-totaal' }, h('span', {}, 'Indicatie'), h('strong', {}, euro(u.totaal_cent))),
            u.kortingscode && !u.kortingscode.geldig ? h('p', { class: 'klein kant-rel-formfout' }, u.kortingscode.reden) : null,
            u.melding ? h('p', { class: 'klein zacht' }, u.melding.nl) : null,
          ] : h('p', { class: 'klein' }, u.melding?.nl)))));
    } catch (e) { if (e.data?.veld === 'postcode') { pc.zetFout(e.message); uit.replaceChildren(); } else uit.replaceChildren(h('p', { class: 'kant-rel-formfout' }, e.message)); }
    finally { knop.disabled = false; }
  }
  if (st.postcode) setTimeout(reken, 0);
  return kaart('Wat ziet de klant?', [
    h('p', { class: 'klein zacht' }, 'Vul een postcode in en zie de prijsindicatie zoals de klant die in het aanvraagformulier krijgt.'),
    h('form', { class: 'kant-rel-proef', novalidate: true, onsubmit: e => { e.preventDefault(); reken(); } }, h('div', { class: 'kant-rel-form2' }, pc, code), h('div', { class: 'rij tussen' }, fast, knop)),
    uit,
  ], { klasse: 'kant-rel-proefvak' });
}
