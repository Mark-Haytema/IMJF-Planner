// Klantaccount: het overzicht, de lijst met reparaties, een reparatie in detail (status, fietsen, afspraak, foto's,
// annuleren, garantie) en het formulier voor garantie.
import { h, statuslijn, leeg, toast, bevestig, bestandskiezer, euro, icoon } from '/gedeeld.js';
import { t, huidigeTaal, statusTekst, faseTekst, soortTekst, datum, datumKort, datumTijd, minTekst, dagTekst } from './taal.js';
import { staat, vraag, ga, link, ico, schermkop, terugLink, invoer, verzend, formMelding } from './basis.js';

const enc = encodeURIComponent;
const LABEL = { afgerond: 'goed', afgewezen: 'fout', geannuleerd: '', onderweg: 'live', aan_het_werk: 'live', afspraak_plannen: 'let-op', klaar_voor_ophalen: 'goed' };
const statusLabel = code => h('span', { class: `label ${LABEL[code] ?? ''}` }, statusTekst(code));
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || f.type || t('fiets');

/** De werkorder met een afspraak die het eerst komt (of die nu loopt), en of er een moment gekozen moet worden. */
function afspraakVan(r) {
  const wos = (r.werkorders || []).filter(w => w.status !== 'afgerond');
  const live = wos.find(w => ['onderweg', 'aangekomen'].includes(w.status));
  const gepland = wos.filter(w => w.datum && ['dag_gekozen', 'ingepland'].includes(w.status)).sort((a, b) => a.datum.localeCompare(b.datum))[0];
  const kiezen = wos.find(w => ['planbaar', 'adres_onbekend'].includes(w.status) && w.plan_url);
  return { live, gepland, kiezen };
}
const venster = w => (w.van != null && w.tot != null ? t('tussen', { van: minTekst(w.van), tot: minTekst(w.tot) }) : '');

// ---- Overzicht ----
export async function overzicht() {
  const [lijst] = await Promise.all([vraag('/account/aanvragen')]);
  const ik = staat.ik;
  const uur = Number(new Intl.DateTimeFormat('nl-NL', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' }).format(new Date()));
  const groet = uur < 12 ? t('goedemorgen') : uur < 18 ? t('goedemiddag') : t('goedenavond');
  const voornaam = (ik.naam || '').split(' ')[0];
  const delen = [schermkop(groet, voornaam ? t('hoi', { naam: voornaam }) : t('tab_overzicht'))];

  // Wat er nu te doen of te zien is: monteur onderweg, een moment kiezen, of de eerstvolgende afspraak.
  const metAfspraak = lijst.lopend.map(r => ({ r, ...afspraakVan(r) }));
  const live = metAfspraak.find(x => x.live);
  const kiezen = metAfspraak.find(x => x.kiezen);
  const volgende = metAfspraak.filter(x => x.gepland).sort((a, b) => a.gepland.datum.localeCompare(b.gepland.datum))[0];
  if (live) {
    delen.push(h('section', { class: 'acc-uitgelicht' },
      h('p', { class: 'acc-uitgelicht-oogje' }, live.r.nummer),
      h('h2', {}, statusTekst('onderweg')),
      live.live.datum_tekst ? h('p', {}, live.live.datum_tekst, ' ', venster(live.live)) : null,
      live.live.volg_url ? h('a', { class: 'knop acc-wit', href: live.live.volg_url }, t('volg_monteur'), ico('pijl')) : null));
  } else if (kiezen) {
    delen.push(h('section', { class: 'acc-uitgelicht' },
      h('p', { class: 'acc-uitgelicht-oogje' }, kiezen.r.nummer),
      h('h2', {}, t('kies_moment')),
      h('p', {}, t('kies_moment_tekst', { nummer: kiezen.r.nummer })),
      h('a', { class: 'knop acc-wit', href: kiezen.kiezen.plan_url }, t('kies_moment'), ico('pijl'))));
  }
  if (volgende && volgende !== live) {
    const w = volgende.gepland;
    delen.push(h('section', { class: 'kaart acc-afspraak' },
      h('div', { class: 'acc-afspraak-icoon' }, ico('kalender')),
      h('div', { class: 'acc-afspraak-tekst' },
        h('p', { class: 'acc-klein-kop' }, t('eerstvolgende')),
        h('p', { class: 'acc-afspraak-dag' }, w.datum_tekst || dagTekst(w.datum)),
        venster(w) ? h('p', { class: 'zacht' }, venster(w)) : null,
        h('p', { class: 'acc-afspraak-links' },
          w.plan_url ? h('a', { href: w.plan_url }, t('afspraak_bekijken')) : null,
          link(`/account/reparaties/${enc(volgende.r.nummer)}`, {}, volgende.r.nummer)))));
  }

  delen.push(link('/', { class: 'knop primair groot acc-nieuw', 'data-extern': '1' }, ico('plus'), t('nieuwe_reparatie')));

  delen.push(h('h2', { class: 'acc-sectiekop' }, t('lopende')));
  if (!lijst.lopend.length) delen.push(leeg({ icoon: 'vink', titel: t('geen_lopende'), tekst: t('geen_lopende_tekst') }));
  lijst.lopend.forEach((r, n) => {
    const kopje = link(`/account/reparaties/${enc(r.nummer)}`, { class: 'acc-status-kop' },
      h('span', {}, h('strong', {}, r.nummer), r.fiets_namen?.length ? ` · ${r.fiets_namen.join(', ')}` : ''), h('span', { class: 'acc-status-bekijk' }, t('bekijk'), ico('rechts')));
    if (n === 0) delen.push(h('div', { class: 'acc-status-blok' }, kopje, statuslijn(r.klant_status)));
    else delen.push(reparatieKaart(r));
  });
  if (lijst.geschiedenis.length) delen.push(link('/account/reparaties', { class: 'acc-meer' }, t('alle_reparaties'), ico('rechts')));

  // Het abonnement (alleen tonen; wijzigen loopt via kantoor).
  const abo = ik.abonnementen?.find(a => a.status === 'actief');
  if (abo) {
    delen.push(link('/account/gegevens#abonnement', { class: 'acc-abo' },
      h('div', {}, h('p', { class: 'acc-klein-kop' }, t('abonnement')), h('p', { class: 'acc-abo-plan' }, abo.plan), abo.sinds ? h('p', { class: 'zacht klein' }, t('sinds', { datum: datum(abo.sinds) })) : null),
      h('span', { class: 'label goed' }, t('ab_actief')), icoon('schild', { klasse: 'acc-abo-icoon' })));
  }
  return { titel: t('tab_overzicht'), tab: 'overzicht', inhoud: delen };
}

function reparatieKaart(r) {
  const code = r.klant_status?.code;
  return link(`/account/reparaties/${enc(r.nummer)}`, { class: 'kaart acc-rij' },
    h('div', { class: 'acc-rij-tekst' },
      h('p', { class: 'acc-rij-kop' }, h('strong', {}, r.nummer), statusLabel(code)),
      h('p', { class: 'acc-rij-fiets' }, r.fiets_namen?.length ? r.fiets_namen.join(', ') : soortTekst(r.soort)),
      h('p', { class: 'zacht klein' }, soortTekst(r.soort), ' · ', datumKort(r.aangemaakt_op))),
    ico('rechts', 'acc-rij-pijl'));
}

// ---- Lijst ----
export async function lijst() {
  const l = await vraag('/account/aanvragen');
  const delen = [schermkop(t('mijn'), t('reparaties'), { rechts: link('/', { class: 'acc-rond', 'aria-label': t('nieuwe_reparatie'), title: t('nieuwe_reparatie') }, ico('plus')) })];
  if (!l.lopend.length && !l.geschiedenis.length) {
    delen.push(leeg({ icoon: 'werkplaats', titel: t('geen_reparaties'), tekst: t('geen_reparaties_tekst'), knop: h('a', { class: 'knop primair', href: '/' }, t('nieuwe_reparatie')) }));
  } else {
    if (l.lopend.length) delen.push(h('h2', { class: 'acc-sectiekop' }, t('lopend')), h('div', { class: 'acc-lijst' }, l.lopend.map(reparatieKaart)));
    if (l.geschiedenis.length) delen.push(h('h2', { class: 'acc-sectiekop' }, t('geschiedenis')), h('div', { class: 'acc-lijst' }, l.geschiedenis.map(reparatieKaart)));
  }
  return { titel: t('reparaties'), tab: 'reparaties', inhoud: delen };
}

// ---- Detail ----
export async function detail(nummer) {
  let r;
  try { r = await vraag(`/account/aanvragen/${enc(nummer)}`); }
  catch (e) {
    if (e.status !== 404) throw e;
    return { titel: t('niet_gevonden'), tab: 'reparaties', inhoud: [terugLink('/account/reparaties', t('reparaties')), leeg({ icoon: 'info', titel: t('niet_gevonden'), tekst: t('reparatie_niet_gevonden') })] };
  }
  const delen = [
    terugLink('/account/reparaties', t('reparaties')),
    schermkop(t('reparatie'), r.nummer, { sub: t('aangevraagd_op', { datum: datum(r.aangemaakt_op) }) }),
    statuslijn(r.klant_status),
  ];
  if (r.reden) delen.push(h('section', { class: 'kaart' }, h('h2', {}, t('reden_afgewezen')), h('p', {}, r.reden)));

  // Afspraak: plannen, bekijken of de monteur volgen (de links komen van de planner).
  const { live, gepland, kiezen } = afspraakVan(r);
  if (live || gepland || kiezen) {
    const w = live || gepland || kiezen;
    delen.push(h('section', { class: 'kaart acc-afspraak' },
      h('div', { class: 'acc-afspraak-icoon' }, ico('kalender')),
      h('div', { class: 'acc-afspraak-tekst' },
        h('p', { class: 'acc-klein-kop' }, t('afspraak')),
        w.datum ? h('p', { class: 'acc-afspraak-dag' }, w.datum_tekst || dagTekst(w.datum)) : h('p', { class: 'acc-afspraak-dag' }, t('kies_moment')),
        venster(w) ? h('p', { class: 'zacht' }, venster(w)) : null,
        h('p', { class: 'acc-afspraak-links' },
          live?.volg_url ? h('a', { class: 'knop primair', href: live.volg_url }, t('volg_monteur')) : null,
          !live && kiezen ? h('a', { class: 'knop primair', href: kiezen.plan_url }, t('kies_moment')) : null,
          !live && !kiezen && gepland?.plan_url ? h('a', { href: gepland.plan_url }, t('afspraak_bekijken')) : null))));
  }

  // Fietsen met fase.
  delen.push(h('section', { class: 'kaart' }, h('h2', {}, t('fietsen_in_reparatie')),
    h('ul', { class: 'acc-fietsen-in' }, r.fietsen.map(f => h('li', {},
      h('div', { class: 'acc-fiets-in-kop' }, icoon('fiets'), h('strong', {}, fietsNaam(f)), f.fase ? h('span', { class: 'label' + (f.fase === 'klaar' ? ' goed' : '') }, faseTekst(f.fase)) : null),
      f.klacht ? h('p', { class: 'zacht' }, f.klacht) : null)))));

  // Gegevens.
  const rijen = [[t('soort'), soortTekst(r.soort)]];
  if (r.soort !== 'werkplaats' && r.postcode) rijen.push([t('adres'), [`${r.straat || ''} ${r.huisnummer || ''}`.trim(), `${(r.postcode || '').replace(/^(\d{4})([A-Z]{2})$/, '$1 $2')} ${r.plaats || ''}`.trim()].filter(Boolean).join(', ')]);
  if (r.klant_opmerking) rijen.push([t('opmerking'), r.klant_opmerking]);
  // Onder garantie betaalt de klant niets (zo staat het ook in de mail); dan geen bedrag laten zien.
  if (r.garantie && !['afgewezen', 'geannuleerd'].includes(r.status)) rijen.push([t('prijsindicatie'), t('onder_garantie')]);
  else if (r.prijsindicatie_cent > 0 && !['afgewezen', 'geannuleerd'].includes(r.status)) rijen.push([t('prijsindicatie'), h('span', {}, euro(r.prijsindicatie_cent), r.kortingscode && r.korting_cent > 0 ? h('span', { class: 'zacht klein' }, ` · ${t('met_korting', { code: r.kortingscode, bedrag: euro(r.korting_cent) })}`) : null, h('span', { class: 'zacht klein' }, ` · ${t('prijs_uitleg')}`))]);
  if (r.fast_lane) rijen.push([t('fast_lane'), t('ja')]);
  delen.push(h('section', { class: 'kaart' }, h('h2', {}, t('details')), h('dl', { class: 'acc-gegevens' }, rijen.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))));

  // Foto's die de klant zelf stuurde.
  if (r.bijlagen.length) {
    delen.push(h('section', { class: 'kaart' }, h('h2', {}, t('jouw_fotos')), bijlagenRaster(r.bijlagen, b => `/api/account/aanvragen/${enc(r.nummer)}/bijlagen/${b.id}`)));
  }

  // Garantie.
  if (r.garantieaanvragen.length || r.mag_garantie) {
    delen.push(h('section', { class: 'kaart', id: 'garantie' }, h('h2', {}, t('garantie')),
      r.garantieaanvragen.map(g => garantieBlok(g)),
      r.mag_garantie ? [h('p', { class: 'zacht' }, t('garantie_uitleg')), link(`/account/reparaties/${enc(r.nummer)}/garantie`, { class: 'knop primair' }, icoon('schild'), t('garantie_aanvragen'))] : null));
  }

  // Wat er gebeurde. De regels in het logboek zijn alleen in het Nederlands (de kern schrijft ze zo); in het Engels
  // laten we ze weg, de statuslijn zegt daar hetzelfde.
  if (r.logboek.length && huidigeTaal() !== 'en') {
    delen.push(h('section', { class: 'kaart' }, h('h2', {}, t('wat_gebeurde')),
      h('ol', { class: 'acc-logboek' }, [...r.logboek].reverse().map(l => h('li', {}, h('span', { class: 'zacht klein' }, datumTijd(l.op)), h('span', {}, l.tekst))))));
  }

  if (r.mag_annuleren) {
    delen.push(h('div', { class: 'acc-gevaarzone' }, h('button', { type: 'button', class: 'gevaar', onclick: async e => {
      const k = e.currentTarget;
      if (!(await bevestig({ titel: t('annuleer_titel', { nummer: r.nummer }), tekst: t('annuleer_tekst'), ja: t('annuleer_ja'), nee: t('annuleer_nee'), gevaarlijk: true }))) return;
      await verzend(k, async () => {
        await vraag(`/account/aanvragen/${enc(r.nummer)}/annuleren`, { body: {} });
        toast(t('geannuleerd'));
        ga(location.pathname, { vervang: true });
      });
    } }, t('annuleer_knop'))));
  }
  return { titel: r.nummer, tab: 'reparaties', inhoud: delen };
}

function bijlagenRaster(bijlagen, url) {
  return h('ul', { class: 'acc-fotos' }, bijlagen.map(b => h('li', {},
    h('a', { href: url(b), target: '_blank', rel: 'noopener', class: 'acc-foto' },
      b.soort === 'foto' && b.mime !== 'image/heic' ? h('img', { src: url(b), alt: b.naam || t('bestand'), loading: 'lazy' }) : h('span', { class: 'acc-foto-icoon' }, icoon(b.soort === 'video' ? 'video' : b.soort === 'foto' ? 'foto' : 'document'), h('span', {}, b.naam || t('bestand')))))));
}

const G_LABEL = { nieuw: '', in_behandeling: 'let-op', goedgekeurd: 'goed', afgewezen: 'fout' };
function garantieBlok(g) {
  return h('div', { class: 'acc-garantie' },
    h('p', { class: 'acc-rij-kop' }, h('span', { class: 'zacht klein' }, t('garantie_op', { datum: datum(g.aangemaakt_op) })), h('span', { class: `label ${G_LABEL[g.status]}` }, t(`g_${g.status}`))),
    h('p', {}, g.omschrijving),
    g.besluit ? h('p', { class: 'acc-besluit' }, h('strong', {}, `${t('besluit')}: `), g.besluit) : null,
    g.nieuwe_nummer ? h('p', {}, link(`/account/reparaties/${enc(g.nieuwe_nummer)}`, {}, t('garantie_reparatie', { nummer: g.nieuwe_nummer }))) : null,
    g.bijlagen?.length ? bijlagenRaster(g.bijlagen, b => `/api/account/garantie/${g.id}/bijlagen/${b.id}`) : null);
}

// ---- Garantie aanvragen ----
export async function garantie(nummer) {
  let r;
  try { r = await vraag(`/account/aanvragen/${enc(nummer)}`); }
  catch (e) { if (e.status === 404) return detail(nummer); throw e; }
  const terug = `/account/reparaties/${enc(r.nummer)}`;
  if (!r.mag_garantie) return ga(terug, { vervang: true });
  const omschrijving = invoer({ label: t('garantie_omschrijving'), naam: 'omschrijving', type: 'textarea', hulp: t('garantie_omschrijving_hulp'), verplicht: true, maxlength: 2000, rows: 5 });
  const fiets = r.fietsen.length > 1 ? invoer({ label: t('garantie_welke_fiets'), naam: 'fiets', type: 'select', verplicht: true, waarde: '',
    opties: [{ waarde: '', tekst: t('kies') }, ...r.fietsen.map(f => ({ waarde: f.id, tekst: fietsNaam(f) }))] }) : null;
  const melding = formMelding();
  const vlak = h('div', { id: 'acc-garantie-vlak' });
  const form = h('form', { class: 'kaart acc-form', novalidate: true, onsubmit: e => {
    e.preventDefault();
    const k = form.querySelector('button[type=submit]');
    const tekst = omschrijving.invoer.value.trim();
    omschrijving.zetFout(tekst.length < 10 ? t('garantie_te_kort') : null);
    fiets?.zetFout(fiets.invoer.value ? null : t('garantie_welke_fiets'));
    if (tekst.length < 10) return omschrijving.invoer.focus();
    if (fiets && !fiets.invoer.value) return fiets.invoer.focus();
    return verzend(k, async () => {
      const g = await vraag(`/account/aanvragen/${enc(r.nummer)}/garantie`, { body: { omschrijving: tekst, aanvraag_fiets_id: fiets ? Number(fiets.invoer.value) : undefined } });
      toast(t('garantie_verstuurd'));
      // Stap 2: foto's erbij (kan zolang kantoor er nog niet mee bezig is).
      const kiezer = bestandskiezer({ uploadUrl: `/api/account/garantie/${g.id}/bijlagen`, tekst: t('fotos_toevoegen'),
        opVerwijder: b => vraag(`/account/garantie/${g.id}/bijlagen/${b.id}`, { method: 'DELETE' }) });
      vlak.replaceChildren(h('section', { class: 'kaart' },
        h('p', { class: 'melding' }, t('garantie_verstuurd')),
        h('h2', { tabindex: '-1' }, t('garantie_fotos')), h('p', { class: 'zacht' }, t('garantie_fotos_tekst')), kiezer,
        link(terug, { class: 'knop primair groot' }, t('klaar'))));
      vlak.querySelector('h2').focus();
    }, { opFout: e => melding.zet(e.message) });
  } }, melding, fiets, omschrijving, h('button', { type: 'submit', class: 'primair groot' }, t('garantie_versturen')));
  vlak.append(form);
  return {
    titel: t('garantie_aanvragen'), tab: 'reparaties',
    inhoud: [terugLink(terug, r.nummer), schermkop(r.nummer, t('garantie_aanvragen'), { sub: r.afgerond_op ? t('afgerond_op', { datum: datum(r.afgerond_op) }) : null }), h('p', {}, t('garantie_uitleg')), vlak],
  };
}
