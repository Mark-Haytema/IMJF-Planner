// Partnerportaal: de lijst met werkorders (filters, zoeken, bladeren, CSV) en één werkorder (status, fietsen, afspraak,
// bijlagen, logboek, bericht aan kantoor, annuleren).
import { h, icoon, veld, toast, leeg, bevestig, statuslijn, bestandskiezer } from '/gedeeld.js';
import { vraag, ga, link, statusLabel, fietsKort, adresRegel, datum, datumTijd, kortMoment, metKnop, titel, vandaag, SOORTEN } from './hulp.js';

const GROEPEN = [
  ['', 'Alle werkorders'], ['open', 'Alles wat loopt'], ['nieuw', 'Nieuw'], ['behandeling', 'In behandeling'], ['afwachting', 'In afwachting'],
  ['ingepland', 'Ingepland'], ['werkplaats', 'In de werkplaats'], ['afgerond', 'Afgerond'], ['afgewezen', 'Afgewezen'], ['geannuleerd', 'Geannuleerd'],
];
const PERIODES = [['', 'Altijd'], ['vandaag', 'Vandaag'], ['30', 'Laatste 30 dagen'], ['maand', 'Deze maand'], ['vorige', 'Vorige maand'], ['jaar', 'Dit jaar'], ['zelf', 'Zelf kiezen']];

/** Van en tot (JJJJ-MM-DD) bij een periode; 'zelf' gebruikt de ingevulde datums. */
function periodeNaarDatums(p) {
  const d = vandaag(), [j, m] = d.split('-').map(Number);
  const iso = x => x.toISOString().slice(0, 10);
  if (p === 'vandaag') return [d, d];
  if (p === '30') { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - 29); return [iso(x), d]; }
  if (p === 'maand') return [`${d.slice(0, 8)}01`, d];
  if (p === 'vorige') { const van = new Date(Date.UTC(j, m - 2, 1)), tot = new Date(Date.UTC(j, m - 1, 0)); return [iso(van), iso(tot)]; }
  if (p === 'jaar') return [`${j}-01-01`, d];
  return [null, null];
}

/** De tabel met werkorders (ook op het overzicht, met kort: true). Op een telefoon worden de rijen kaarten. */
export function tabel(rijen, { kort = false } = {}) {
  return h('div', { class: 'prt-tabel-wrap' }, h('table', { class: 'prt-tabel' + (kort ? ' kort' : '') },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Werkorder'), h('th', { scope: 'col' }, 'Ingediend'), h('th', { scope: 'col' }, 'Klant'),
      h('th', { scope: 'col' }, 'Fiets'), kort ? null : h('th', { scope: 'col' }, 'Soort'), h('th', { scope: 'col' }, 'Status'), h('th', { scope: 'col' }, 'Afspraak of fase'))),
    h('tbody', {}, rijen.map(r => {
      const pad = `/partner/werkorders/${r.id}`;
      // De werkplaatsfase alleen bij een goedgekeurde werkorder; bij meer fietsen hoeveel er klaar zijn.
      const metFase = ['goedgekeurd', 'afgerond'].includes(r.status) ? r.fietsen.filter(f => f.fase) : [];
      const klaar = metFase.filter(f => ['klaar', 'opgehaald'].includes(f.fase)).length;
      const fase = !metFase.length ? null : klaar && klaar < metFase.length ? `${klaar} van ${metFase.length} klaar` : metFase[0].fase_tekst;
      const afspraak = r.afspraak ? `${datum(r.afspraak.datum)}${r.afspraak.van ? ` ${r.afspraak.van}–${r.afspraak.tot}` : ''}` : null;
      return h('tr', { onclick: e => { if (!e.target.closest('a') && !getSelection().toString()) ga(pad); } },
        h('td', { class: 'prt-k-nummer', 'data-kop': 'Werkorder' }, link(pad, { class: 'prt-nummer' }, r.nummer), r.kenmerk ? h('span', { class: 'prt-kenmerk' }, r.kenmerk) : null,
          r.fast_lane ? h('span', { class: 'prt-fast', title: 'Fast Lane' }, icoon('bliksem'), h('span', { class: 'alleen-lezer' }, 'Fast Lane')) : null),
        h('td', { 'data-kop': 'Ingediend', class: 'prt-k-datum' }, datumTijd(r.aangemaakt_op)),
        h('td', { 'data-kop': 'Klant', class: 'prt-k-klant' }, h('span', {}, r.naam), r.plaats ? h('span', { class: 'zacht klein' }, r.plaats) : null),
        h('td', { 'data-kop': 'Fiets', class: 'prt-k-fiets' }, fietsKort(r.fietsen)),
        kort ? null : h('td', { 'data-kop': 'Soort', class: 'prt-k-soort' }, SOORTEN[r.soort]?.tekst || r.soort),
        h('td', { 'data-kop': 'Status', class: 'prt-k-status' }, statusLabel(r.status_partner)),
        h('td', { 'data-kop': 'Afspraak', class: 'prt-k-afspraak' + (afspraak || fase ? '' : ' leeg') }, afspraak || fase || h('span', { class: 'zacht' }, '–')));
    }))));
}

// ---- De lijst ----
export async function lijst() {
  titel('Werkorders');
  const p = new URLSearchParams(location.search);
  const staat = { groep: p.get('groep') || '', periode: p.get('periode') || (p.get('van') || p.get('tot') ? 'zelf' : ''), van: p.get('van') || '', tot: p.get('tot') || '',
    soort: p.get('soort') || '', zoek: p.get('zoek') || '', pagina: Math.max(1, Number(p.get('pagina')) || 1) };

  const groep = h('select', { id: 'prt-f-groep', onchange: () => { staat.groep = groep.value; staat.pagina = 1; laad(); } }, GROEPEN.map(([w, t]) => h('option', { value: w, selected: w === staat.groep }, t)));
  const periode = h('select', { id: 'prt-f-periode', onchange: () => { staat.periode = periode.value; zelf.hidden = staat.periode !== 'zelf'; staat.pagina = 1; if (staat.periode !== 'zelf') laad(); } },
    PERIODES.map(([w, t]) => h('option', { value: w, selected: w === staat.periode }, t)));
  const van = h('input', { type: 'date', id: 'prt-f-van', value: staat.van, onchange: () => { staat.van = van.value; staat.pagina = 1; laad(); } });
  const tot = h('input', { type: 'date', id: 'prt-f-tot', value: staat.tot, onchange: () => { staat.tot = tot.value; staat.pagina = 1; laad(); } });
  const zelf = h('div', { class: 'prt-f-zelf', hidden: staat.periode !== 'zelf' }, h('label', { for: 'prt-f-van' }, 'Van', van), h('label', { for: 'prt-f-tot' }, 'Tot en met', tot));
  const soort = h('select', { id: 'prt-f-soort', onchange: () => { staat.soort = soort.value; staat.pagina = 1; laad(); } },
    h('option', { value: '' }, 'Alle soorten'), Object.entries(SOORTEN).map(([w, s]) => h('option', { value: w, selected: w === staat.soort }, s.tekst)));
  let wachten = null;
  const zoek = h('input', { type: 'search', id: 'prt-f-zoek', value: staat.zoek, placeholder: 'Nummer, kenmerk, naam of postcode', autocomplete: 'off', enterkeyhint: 'search',
    oninput: () => { clearTimeout(wachten); wachten = setTimeout(() => { staat.zoek = zoek.value.trim(); staat.pagina = 1; laad(); }, 300); } });
  const csv = h('a', { class: 'knop', download: '' }, icoon('document'), 'Exporteer CSV');
  const uitkomst = h('div', { class: 'prt-uitkomst', 'aria-live': 'polite' });
  const telling = h('p', { class: 'prt-telling zacht', role: 'status' });

  function query(metPagina = true) {
    const [pv, pt] = staat.periode === 'zelf' ? [staat.van, staat.tot] : periodeNaarDatums(staat.periode);
    const q = new URLSearchParams();
    if (staat.groep) q.set('groep', staat.groep);
    if (pv) q.set('van', pv);
    if (pt) q.set('tot', pt);
    if (staat.soort) q.set('soort', staat.soort);
    if (staat.zoek) q.set('zoek', staat.zoek);
    if (metPagina && staat.pagina > 1) q.set('pagina', staat.pagina);
    return q;
  }
  let nr = 0;
  async function laad() {
    const mijn = ++nr;
    const q = query();
    // Het adres volgt de filters, zodat een link of de terugknop dezelfde lijst geeft.
    const zicht = new URLSearchParams(q); if (staat.periode && staat.periode !== 'zelf') { zicht.delete('van'); zicht.delete('tot'); zicht.set('periode', staat.periode); }
    history.replaceState({}, '', `/partner/werkorders${zicht.toString() ? `?${zicht}` : ''}`);
    csv.href = `/api/partner/werkorders.csv${query(false).toString() ? `?${query(false)}` : ''}`;
    uitkomst.setAttribute('aria-busy', 'true'); uitkomst.classList.add('laden');
    try {
      const d = await vraag(`/werkorders?${q}`);
      if (mijn !== nr) return;
      const totaalPaginas = Math.max(1, Math.ceil(d.totaal / d.per));
      telling.textContent = d.totaal === 1 ? '1 werkorder' : `${d.totaal} werkorders`;
      const filters = staat.groep || staat.periode || staat.soort || staat.zoek;
      uitkomst.replaceChildren(...[d.werkorders.length ? tabel(d.werkorders)
        : leeg({ icoon: filters ? 'info' : 'fiets', titel: filters ? 'Geen werkorders gevonden' : 'Nog geen werkorders',
          tekst: filters ? 'Probeer een ander filter of een andere zoekterm.' : 'Maak je eerste werkorder aan; hij verschijnt dan hier.',
          knop: filters ? h('button', { type: 'button', onclick: wis }, 'Filters wissen') : link('/partner/nieuw', { class: 'knop primair' }, 'Nieuwe werkorder') }),
      totaalPaginas > 1 ? h('nav', { class: 'prt-bladeren', 'aria-label': 'Bladeren' },
        h('button', { type: 'button', disabled: staat.pagina <= 1, onclick: () => { staat.pagina--; laad(); } }, '‹ Vorige'),
        h('span', {}, `Pagina ${staat.pagina} van ${totaalPaginas}`),
        h('button', { type: 'button', disabled: staat.pagina >= totaalPaginas, onclick: () => { staat.pagina++; laad(); } }, 'Volgende ›')) : null].filter(Boolean));
      csv.classList.toggle('uit', !d.totaal);
    } catch (e) {
      if (mijn !== nr) return;
      if (e.status === 401) return ga('/partner/inloggen');
      uitkomst.replaceChildren(h('div', { class: 'melding fout', role: 'alert' }, e.message, ' ', h('button', { type: 'button', class: 'mini', onclick: laad }, 'Opnieuw')));
    } finally { if (mijn === nr) { uitkomst.removeAttribute('aria-busy'); uitkomst.classList.remove('laden'); } }
  }
  function wis() {
    Object.assign(staat, { groep: '', periode: '', van: '', tot: '', soort: '', zoek: '', pagina: 1 });
    groep.value = ''; periode.value = ''; soort.value = ''; zoek.value = ''; van.value = ''; tot.value = ''; zelf.hidden = true;
    laad();
  }

  const scherm = h('div', { class: 'prt-scherm' },
    h('div', { class: 'prt-paginakop' }, h('div', {}, h('h1', {}, 'Werkorders'), telling),
      h('div', { class: 'rij' }, csv, link('/partner/nieuw', { class: 'knop primair' }, h('span', { 'aria-hidden': 'true' }, '+'), 'Nieuwe werkorder'))),
    h('div', { class: 'kaart prt-blok' },
      h('form', { class: 'prt-filters', role: 'search', onsubmit: e => { e.preventDefault(); clearTimeout(wachten); staat.zoek = zoek.value.trim(); staat.pagina = 1; laad(); } },
        h('label', { for: 'prt-f-zoek', class: 'prt-f-zoekveld' }, 'Zoeken', zoek),
        h('label', { for: 'prt-f-groep' }, 'Status', groep),
        h('label', { for: 'prt-f-periode' }, 'Periode', periode),
        h('label', { for: 'prt-f-soort' }, 'Soort', soort),
        zelf),
      uitkomst));
  await laad();
  return scherm;
}

// ---- Eén werkorder ----
export async function detail(id) {
  const a = await vraag(`/werkorders/${id}`);
  titel(a.nummer);
  const scherm = h('div', { class: 'prt-scherm prt-detail' });
  const herlaad = async () => { const nieuw = await detail(id); scherm.replaceWith(nieuw); };

  // Kop
  const annuleren = a.mag_annuleren ? h('button', { type: 'button', class: 'gevaar', onclick: async e => {
    const knop = e.currentTarget;
    if (!(await bevestig({ titel: `${a.nummer} annuleren?`, tekst: 'De werkorder wordt ingetrokken. Kantoor ziet dat jullie hem hebben geannuleerd. Dit kun je niet ongedaan maken.', ja: 'Annuleren', nee: 'Terug', gevaarlijk: true }))) return;
    await metKnop(knop, async () => {
      try { await vraag(`/werkorders/${a.id}/annuleren`, { body: { reden: 'Geannuleerd door de partner' } }); toast(`${a.nummer} is geannuleerd`); await herlaad(); }
      catch (err) { toast(err.message, { soort: 'fout' }); }
    });
  } }, icoon('kruis'), 'Annuleren') : null;
  const kop = h('div', { class: 'prt-paginakop' },
    h('div', {}, link('/partner/werkorders', { class: 'prt-terug' }, '‹ Alle werkorders'),
      h('h1', {}, a.nummer, ' ', statusLabel(a.status_partner)),
      h('p', { class: 'zacht prt-kop-regel' }, [a.kenmerk ? `Kenmerk ${a.kenmerk}` : null, SOORTEN[a.soort]?.tekst, `ingediend ${datumTijd(a.aangemaakt_op)}${a.ingediend_door ? ` door ${a.ingediend_door}` : ''}`, a.fast_lane ? 'Fast Lane' : null].filter(Boolean).join(' · '))),
    h('div', { class: 'rij' }, annuleren));

  // Melding bij in afwachting of afgewezen
  const melding = a.status === 'afwachting' ? h('div', { class: 'melding let-op prt-reden' }, h('strong', {}, a.wacht_reden || 'In afwachting'), a.reden ? h('p', {}, a.reden) : null,
    h('p', { class: 'klein' }, 'Kun je helpen? Stuur hieronder een bericht of voeg een foto toe.'))
    : a.status === 'afgewezen' ? h('div', { class: 'melding fout prt-reden' }, h('strong', {}, 'Afgewezen'), h('p', {}, a.reden || 'Er is geen reden opgegeven.'))
    : a.status === 'geannuleerd' ? h('div', { class: 'melding prt-reden prt-grijs' }, h('strong', {}, 'Geannuleerd'), a.reden ? h('p', {}, a.reden) : null) : null;

  // Afspraak en werkorders van de planner
  const wo = (a.werkorders || []).filter(w => w.status !== 'geannuleerd');
  const plannen = wo.find(w => ['planbaar', 'adres_onbekend'].includes(w.status) && w.plan_url);
  const volgen = wo.find(w => ['onderweg', 'aangekomen'].includes(w.status) && w.volg_url);
  const afspraak = h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-afspraak-kop' }, h('h2', { id: 'prt-afspraak-kop' }, 'Afspraak'),
    a.klant_status?.afspraak ? h('p', { class: 'prt-afspraak' }, icoon('locatie'), h('span', {}, h('strong', {}, a.klant_status.afspraak.datum_tekst), a.klant_status.afspraak.van ? ` tussen ${a.klant_status.afspraak.van} en ${a.klant_status.afspraak.tot}` : ''))
      : h('p', { class: 'zacht' }, a.soort === 'werkplaats' ? 'Jullie brengen de fietsen naar onze werkplaats. Er is geen afspraak nodig.' : ['nieuw', 'afwachting'].includes(a.status) ? 'Zodra kantoor de werkorder heeft goedgekeurd, wordt er een afspraak gepland.' : 'Er staat nog geen afspraak.'),
    plannen ? h('p', {}, h('a', { class: 'knop primair', href: plannen.plan_url, target: '_blank', rel: 'noopener' }, 'Moment kiezen voor de klant'), h('span', { class: 'zacht klein prt-na-knop' }, 'De klant heeft hier ook een link voor gekregen, als we een e-mailadres of telefoonnummer hebben.')) : null,
    volgen ? h('p', {}, h('a', { class: 'knop', href: volgen.volg_url, target: '_blank', rel: 'noopener' }, 'Monteur volgen')) : null,
    wo.length ? h('ul', { class: 'prt-wo-lijst' }, wo.map(w => h('li', {}, h('span', {}, { stop: 'Bezoek op locatie', ophalen: 'Ophalen', afleveren: 'Terugbrengen' }[w.soort] || 'Bezoek'),
      h('span', { class: 'zacht' }, w.datum_tekst ? `${w.datum_tekst}` : { planbaar: 'nog te plannen', adres_onbekend: 'adres wordt gecontroleerd', afgerond: 'afgerond' }[w.status] || w.status)))) : null);

  // Fietsen
  const fietsen = h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-fietsen-kop' }, h('h2', { id: 'prt-fietsen-kop' }, a.fietsen.length === 1 ? 'Fiets' : `Fietsen (${a.fietsen.length})`),
    h('ol', { class: 'prt-fietsen' }, a.fietsen.map(f => h('li', {}, icoon('fiets', { klasse: 'prt-fiets-icoon' }),
      h('div', {}, h('strong', {}, [f.merk, f.model].filter(Boolean).join(' ') || 'Fiets', f.type ? h('span', { class: 'zacht' }, ` · ${f.type}`) : null),
        f.klacht ? h('p', {}, f.klacht) : null),
      f.fase_tekst ? h('span', { class: `label ${f.werkplaats_fase === 'klaar' || f.werkplaats_fase === 'opgehaald' ? 'goed' : f.werkplaats_fase === 'wacht_op_onderdelen' ? 'let-op' : 'prt-bezig'}` }, f.fase_tekst) : null))));

  // Eindklant
  const klant = h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-klant-kop' }, h('h2', { id: 'prt-klant-kop' }, 'Klant'),
    h('dl', { class: 'prt-gegevens' },
      h('dt', {}, 'Naam'), h('dd', {}, a.naam || '–'),
      a.telefoon ? [h('dt', {}, 'Telefoon'), h('dd', {}, h('a', { href: `tel:${a.telefoon.replace(/[^\d+]/g, '')}` }, a.telefoon))] : null,
      a.email ? [h('dt', {}, 'E-mail'), h('dd', {}, h('a', { href: `mailto:${a.email}` }, a.email))] : null,
      a.soort !== 'werkplaats' ? [h('dt', {}, 'Adres'), h('dd', {}, adresRegel(a) || '–')] : null),
    h('div', { class: 'prt-statuslink' }, h('p', { class: 'klein zacht' }, 'De klant kan de voortgang zonder account volgen via de statuspagina.'),
      h('div', { class: 'rij' }, h('button', { type: 'button', class: 'mini', onclick: async () => {
        try { await navigator.clipboard.writeText(a.status_url); toast('Link naar de statuspagina gekopieerd'); } catch { prompt('Kopieer de link:', a.status_url); }
      } }, 'Link kopiëren'), h('a', { class: 'knop mini', href: a.status_url, target: '_blank', rel: 'noopener' }, 'Bekijk statuspagina'))));

  // Bijlagen
  const bijlagenLijst = h('ul', { class: 'prt-bijlagen' });
  const tekenBijlagen = lijst => bijlagenLijst.replaceChildren(...lijst.map(b => {
    const url = `/api/partner/werkorders/${a.id}/bijlagen/${b.id}`;
    const beeld = b.soort === 'foto' && b.mime !== 'image/heic' ? h('img', { src: url, alt: b.naam || 'Foto', loading: 'lazy' }) : icoon(b.soort === 'video' ? 'video' : b.soort === 'foto' ? 'foto' : 'document');
    return h('li', {}, h('a', { href: url, target: '_blank', rel: 'noopener', title: b.naam || b.soort }, h('span', { class: 'prt-bijlage-beeld' }, beeld), h('span', { class: 'prt-bijlage-naam' }, b.naam || b.soort)));
  }));
  tekenBijlagen(a.bijlagen);
  const bijlagen = h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-bijlagen-kop' }, h('h2', { id: 'prt-bijlagen-kop' }, `Foto's en bestanden${a.bijlagen.length ? ` (${a.bijlagen.length})` : ''}`),
    a.bijlagen.length ? bijlagenLijst : h('p', { class: 'zacht' }, 'Nog geen bestanden.'),
    a.mag_aanvullen ? bestandskiezer({ uploadUrl: `/api/partner/werkorders/${a.id}/bijlagen`, tekst: 'Foto of bestand toevoegen', opGeupload: () => toast('Bestand toegevoegd') }) : null);

  // Bericht aan kantoor en logboek
  const logboek = h('ol', { class: 'prt-logboek' }, [...a.logboek].reverse().map(r => h('li', { class: r.rol === 'partner' ? 'van-partner' : '' },
    h('span', { class: 'prt-log-tijd' }, kortMoment(r.op)), h('span', { class: 'prt-log-tekst' }, r.tekst, r.rol === 'partner' && r.door ? h('span', { class: 'zacht' }, ` · ${r.door}`) : null))));
  let bericht = null;
  if (a.mag_aanvullen) {
    const tekst = veld({ label: 'Bericht aan kantoor', naam: 'bericht', type: 'textarea', rows: 3, maxlength: 1000, hulp: 'Bijvoorbeeld een aanvulling op de klacht of een andere contactpersoon. De klant ziet dit niet.' });
    tekst.querySelector('.v2-optioneel')?.remove();
    const knop = h('button', { type: 'submit', class: 'primair' }, 'Versturen');
    bericht = h('form', { class: 'prt-bericht', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      if (!tekst.invoer.value.trim()) { tekst.zetFout('Schrijf eerst een bericht.'); return tekst.invoer.focus(); }
      tekst.zetFout(null);
      await metKnop(knop, async () => {
        try {
          const r = await vraag(`/werkorders/${a.id}/bericht`, { body: { tekst: tekst.invoer.value.trim() } });
          tekst.invoer.value = '';
          logboek.prepend(h('li', { class: 'van-partner nieuw' }, h('span', { class: 'prt-log-tijd' }, kortMoment(r.op)), h('span', { class: 'prt-log-tekst' }, r.tekst, h('span', { class: 'zacht' }, ` · ${r.door}`))));
          toast('Bericht verstuurd naar kantoor');
        } catch (err) { tekst.zetFout(err.message); }
      }, 'Versturen...');
    } }, tekst, h('div', { class: 'rij' }, knop));
  }
  const log = h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-log-kop' }, h('h2', { id: 'prt-log-kop' }, 'Berichten en verloop'), bericht, logboek);

  const status = h('div', { class: 'prt-statusblok' }, statuslijn(a.klant_status));
  scherm.append(...[kop, melding].filter(Boolean),
    h('div', { class: 'prt-detail-raster' },
      h('div', { class: 'prt-kolom' }, status, fietsen, afspraak),
      h('div', { class: 'prt-kolom' }, klant, bijlagen, log)));
  return scherm;
}
