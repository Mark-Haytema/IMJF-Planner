// v2 kantoor: Garantie. Links de garantieaanvragen op stand, rechts de gekozen aanvraag: wat de klant schrijft, de
// foto's, de oorspronkelijke reparatie, en het besluit. Toekennen maakt via de kern een nieuwe aanvraag (met garantie),
// afwijzen vraagt om uitleg; de klant krijgt van beide een mail.
// Routes: src/routes/kantoor-instellingen.js. Contract met beheer.js: zie public/beheer/klanten.js.
import { h, veld, leeg, toast, icoon } from '/gedeeld.js';
import { vraag, datum, datumTijd, pil, meervoud, statusPil, SOORT_TEKST, schermKop, kaart, laden, foutBlok, vink, mailStatus, adresRegel } from './klanten.js';

const STAND = { nieuw: ['Nieuw', 'let-op'], in_behandeling: ['In behandeling', 'live'], goedgekeurd: ['Toegekend', 'goed'], afgewezen: ['Afgewezen', 'fout'] };
const standPil = s => pil(STAND[s]?.[0] || s, STAND[s]?.[1] || '');
const TABS = [['nieuw,in_behandeling', 'Open'], ['goedgekeurd', 'Toegekend'], ['afgewezen', 'Afgewezen'], ['', 'Alle']];
const st = { tab: 'nieuw,in_behandeling', open: null };

export async function scherm(ctx) {
  const wortel = h('div', { class: 'kant-rel' }, laden());
  const teken = async () => {
    try { wortel.replaceChildren(...(await opbouw(ctx, teken)).flat().filter(x => x != null)); }
    catch (e) { wortel.replaceChildren(foutBlok(e, teken)); }
  };
  await teken();
  return [wortel];
}

async function opbouw(ctx, teken) {
  const d = await vraag(`/beheer/garantie${st.tab ? `?status=${st.tab}` : ''}`);
  if (!d.garantie.some(g => g.id === st.open)) st.open = d.garantie[0]?.id ?? null;
  const t = d.tellers;
  const open = t.nieuw + t.in_behandeling;
  const detailEl = h('section', { class: 'kaart kant-rel-detail', 'aria-live': 'polite', 'aria-label': 'Gekozen garantieaanvraag' });
  const lijstEl = h('div', { class: 'kant-rel-gar-lijst', role: 'listbox', 'aria-label': 'Garantieaanvragen' });
  const kies = id => { st.open = id; for (const el of lijstEl.children) el.setAttribute('aria-selected', String(Number(el.dataset.id) === id)); return toonDetail(ctx, teken, detailEl, id); };
  lijstEl.replaceChildren(...d.garantie.map(g => h('div', { role: 'option', tabindex: '0', 'data-id': g.id, class: 'kant-rel-gar-kaartje', 'aria-selected': String(g.id === st.open),
    onclick: () => kies(g.id), onkeydown: e => {
      const i = d.garantie.findIndex(x => x.id === g.id);
      const naar = { ArrowDown: i + 1, ArrowUp: i - 1 }[e.key];
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); kies(g.id).then(() => (detailEl.querySelector('input[type=radio]') || detailEl.querySelector('button, textarea'))?.focus()); }
      else if (naar != null && d.garantie[naar]) { e.preventDefault(); kies(d.garantie[naar].id); lijstEl.children[naar].focus(); }
    } },
    h('strong', {}, g.klant_naam || 'Klant'),
    h('span', { class: 'kant-rel-gar-regel' }, g.omschrijving),
    h('span', { class: 'kant-rel-pillen' }, standPil(g.status), g.aanvraag_nummer ? pil(g.aanvraag_nummer) : null, g.aantal_bijlagen ? pil(meervoud(g.aantal_bijlagen, 'foto', 'bestanden')) : null),
    h('span', { class: 'zacht klein' }, `ingediend ${datum(g.aangemaakt_op)}`))));
  const tabs = h('div', { class: 'kant-rel-filters', role: 'group', 'aria-label': 'Stand' }, TABS.map(([w, tekst]) => h('button', { type: 'button', class: 'kant-rel-filter', 'aria-pressed': String(st.tab === w),
    onclick: () => { st.tab = w; st.open = null; teken(); } }, tekst, w === 'nieuw,in_behandeling' ? [' ', h('span', { class: 'kant-rel-aantal' }, String(open))] : null)));
  if (st.open) toonDetail(ctx, teken, detailEl, st.open); else detailEl.replaceChildren(leeg({ icoon: 'schild', titel: st.tab.startsWith('nieuw') ? 'Geen open garantieaanvragen' : 'Niets in deze lijst', tekst: st.tab.startsWith('nieuw') ? 'Alles is beoordeeld.' : null }));
  return [
    schermKop({ titel: 'Garantie', sub: open ? `${meervoud(open, 'garantieaanvraag wacht', 'garantieaanvragen wachten')} op een besluit` : 'Geen open garantieaanvragen' }),
    h('div', { class: 'kant-rel-zoekrij los' }, tabs),
    d.garantie.length ? h('div', { class: 'kant-rel-gar' }, lijstEl, detailEl) : detailEl,
  ];
}

let detailNr = 0;
async function toonDetail(ctx, teken, el, id) {
  const nr = ++detailNr;
  el.replaceChildren(laden());
  let d;
  try { d = await vraag(`/beheer/garantie/${id}`); } catch (e) { if (nr === detailNr) el.replaceChildren(foutBlok(e, () => toonDetail(ctx, teken, el, id))); return; }
  if (nr !== detailNr) return;
  const g = d.garantie, o = d.oorspronkelijk, k = d.klant;
  const open = ['nieuw', 'in_behandeling'].includes(g.status);
  const fiets = d.fiets ? [d.fiets.merk, d.fiets.model].filter(Boolean).join(' ') || d.fiets.type : o?.fietsen?.[0] ? [o.fietsen[0].merk, o.fietsen[0].model].filter(Boolean).join(' ') : null;

  const foto = b => {
    const url = `/api/beheer/garantie/${g.id}/bijlagen/${b.id}`;
    return h('a', { class: 'kant-rel-foto', href: url, target: '_blank', rel: 'noopener', title: b.naam || b.soort },
      b.soort === 'foto' && !/heic/.test(b.mime) ? h('img', { src: url, alt: `Foto van de klant${b.naam ? `: ${b.naam}` : ''}`, loading: 'lazy' }) : h('span', { class: 'kant-rel-foto-icoon' }, icoon(b.soort === 'video' ? 'video' : b.soort === 'foto' ? 'foto' : 'document'), h('span', { class: 'klein' }, b.naam || b.soort)));
  };

  const kop = h('div', { class: 'kant-rel-detailkop' },
    h('p', { class: 'oogje' }, `Garantieaanvraag ${g.id}`),
    h('h2', { class: 'kant-rel-detailtitel' }, k?.naam || 'Klant'),
    h('div', { class: 'kant-rel-pillen' }, standPil(g.status), fiets ? pil(fiets) : null),
    h('p', { class: 'klein zacht' }, `Ingediend ${datumTijd(g.aangemaakt_op)}`, k ? [' · ', h('button', { type: 'button', class: 'kant-rel-link', onclick: () => ctx.openKlant?.(k.id) }, 'klantkaart openen')] : null));

  const omschrijving = h('div', { class: 'kant-rel-blok' }, h('p', { class: 'oogje' }, 'Wat de klant schrijft'), h('blockquote', { class: 'kant-rel-citaat' }, g.omschrijving),
    d.bijlagen.length ? h('div', { class: 'kant-rel-fotos' }, d.bijlagen.map(foto)) : h('p', { class: 'zacht klein' }, 'Geen foto\'s meegestuurd.'));

  const orig = o ? h('div', { class: 'kant-rel-blok' }, h('p', { class: 'oogje' }, 'Oorspronkelijke reparatie'),
    h('button', { type: 'button', class: 'kant-rel-aanvraag', onclick: () => ctx.openAanvraag?.(o.id) },
      h('span', { class: 'kant-rel-nummer' }, o.nummer),
      h('span', { class: 'kant-rel-aanvraag-mid' }, h('strong', {}, SOORT_TEKST[o.soort] || o.soort),
        h('span', { class: 'zacht' }, o.afgerond_op ? `afgerond ${datum(o.afgerond_op)} (${o.dagen_sinds_afronden} dagen geleden)` : `ingediend ${datum(o.aangemaakt_op)}`)),
      h('span', { class: 'kant-rel-aanvraag-eind' }, statusPil(o.status))),
    o.fietsen.length ? h('ul', { class: 'kant-rel-klachten' }, o.fietsen.map(f => h('li', {}, h('strong', {}, [f.merk, f.model].filter(Boolean).join(' ') || 'Fiets'), f.klacht ? `: ${f.klacht}` : ''))) : null,
    o.werkorders.filter(w => w.monteur).map(w => h('p', { class: 'klein zacht' }, `${w.datum ? datum(w.datum) : ''} bij ${w.monteur}`)))
    : h('div', { class: 'kant-rel-blok' }, h('p', { class: 'oogje' }, 'Oorspronkelijke reparatie'), h('p', { class: 'zacht' }, 'De klant heeft geen eerdere aanvraag gekozen.'));

  let besluit;
  if (open) {
    let keus = null;
    const uitleg = veld({ label: 'Uitleg aan de klant', naam: 'uitleg', type: 'textarea', maxlength: 2000, rows: 3, hulp: 'Bij afwijzen verplicht. Komt in de mail aan de klant.' });
    const soort = veld({ label: 'Nieuwe aanvraag', naam: 'soort', type: 'select', waarde: o?.soort || 'werkplaats', verplicht: true, opties: Object.entries(SOORT_TEKST).map(([w, t]) => ({ waarde: w, tekst: t })),
      hulp: `De aanvraag komt binnen als "nieuw" met garantie, ${o?.postcode || k?.postcode ? `op ${adresRegel(o?.postcode ? o : k)}` : 'zonder adres'}.` });
    const mail = vink('Mail de klant over het besluit', true);
    const fout = h('p', { class: 'kant-rel-formfout', role: 'alert' });
    const ok = h('button', { type: 'button', class: 'primair', disabled: true }, 'Kies eerst een besluit');
    const keuzes = h('div', { class: 'kant-rel-segment groot', role: 'radiogroup', 'aria-label': 'Besluit' }, [['toekennen', 'Toekennen'], ['afwijzen', 'Afwijzen']].map(([w, t]) =>
      h('label', { class: w }, h('input', { type: 'radio', name: `kant-rel-besluit-${g.id}`, value: w, onchange: () => { keus = w; soort.hidden = w !== 'toekennen'; uitleg.querySelector('label').firstChild.textContent = w === 'afwijzen' ? 'Waarom niet? (de klant leest dit)' : 'Uitleg aan de klant'; ok.disabled = false; ok.textContent = w === 'toekennen' ? 'Toekennen en aanvraag maken' : 'Afwijzen'; ok.className = w === 'afwijzen' ? 'primair gevaar-vol' : 'primair'; } }), h('span', {}, t))));
    soort.hidden = true;
    ok.addEventListener('click', async () => {
      uitleg.zetFout(null); fout.textContent = '';
      if (keus === 'afwijzen' && !uitleg.invoer.value.trim()) { uitleg.zetFout('Leg uit waarom: de klant krijgt dit te lezen.'); uitleg.invoer.focus(); return; }
      ok.disabled = true; ok.setAttribute('aria-busy', 'true');
      try {
        const u = await vraag(`/beheer/garantie/${g.id}/besluit`, { body: { besluit: keus, uitleg: uitleg.invoer.value, soort: soort.invoer.value, mail_klant: mail.invoer.checked } });
        toast(keus === 'toekennen' ? `Garantie toegekend${u.nieuwe_aanvraag ? `: aanvraag ${u.nieuwe_aanvraag.nummer} staat in Nieuw binnen` : ''}.` : 'Garantie afgewezen.', { ms: 6000 });
        if (u.mail) { const [t, s] = mailStatus(u.mail); if (s !== 'goed') toast(t, { soort: s, ms: 7000 }); }
        // De aanvraag verdwijnt uit "Open" en de knop dus ook: zet de focus op de volgende aanvraag in de lijst
        // (of op het actieve tabje als de lijst leeg is), anders valt toetsenbord en schermlezer terug naar het begin van de pagina.
        await teken();
        (document.querySelector('.kant-rel-gar-kaartje[aria-selected="true"]') || document.querySelector('.kant-rel-filter[aria-pressed="true"]'))?.focus();
      } catch (e) { if (e.data?.veld === 'uitleg') uitleg.zetFout(e.message); else fout.textContent = e.message; ok.disabled = false; }
      finally { ok.removeAttribute('aria-busy'); }
    });
    const oppakken = g.status === 'nieuw' ? h('button', { type: 'button', class: 'mini', onclick: async e => {
      e.currentTarget.disabled = true;
      try { await vraag(`/beheer/garantie/${g.id}/in-behandeling`, { body: {} }); toast('Opgepakt: staat nu in behandeling.'); teken(); } catch (x) { toast(x.message, { soort: 'fout' }); }
    } }, 'Oppakken') : null;
    besluit = h('div', { class: 'kant-rel-blok kant-rel-besluit' }, h('div', { class: 'rij tussen' }, h('p', { class: 'oogje' }, 'Besluit'), oppakken), keuzes, soort, uitleg, mail, fout, h('div', { class: 'rij' }, ok));
  } else {
    besluit = h('div', { class: 'kant-rel-blok kant-rel-besluit klaar' }, h('p', { class: 'oogje' }, 'Besluit'),
      h('p', {}, h('strong', {}, g.status === 'goedgekeurd' ? 'Toegekend' : 'Afgewezen'), ` door ${g.beslist_door || 'kantoor'} op ${datumTijd(g.beslist_op)}`),
      g.besluit ? h('blockquote', { class: 'kant-rel-citaat' }, g.besluit) : null,
      d.nieuwe_aanvraag ? h('button', { type: 'button', class: 'kant-rel-aanvraag', onclick: () => ctx.openAanvraag?.(d.nieuwe_aanvraag.id) },
        h('span', { class: 'kant-rel-nummer' }, d.nieuwe_aanvraag.nummer), h('span', { class: 'kant-rel-aanvraag-mid' }, h('strong', {}, 'Reparatie onder garantie'), h('span', { class: 'zacht' }, SOORT_TEKST[d.nieuwe_aanvraag.soort])),
        h('span', { class: 'kant-rel-aanvraag-eind' }, statusPil(d.nieuwe_aanvraag.status))) : null);
  }
  el.replaceChildren(kop, omschrijving, orig, besluit);
}
