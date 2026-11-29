// Gesprekken met monteurs (versie 0.15): kantoor en een monteur schrijven elkaar korte berichten.
// Eén bouwsteen (gesprekVak) tekent een gesprek met het invoerveld eronder. Hij wordt op twee plekken gebruikt:
//  - het scherm Gesprekken: links de monteurs, rechts het gesprek (op een smal scherm eerst de lijst, dan het gesprek);
//  - het paneel aan de rechterkant, dat je vanaf Vandaag, het planbord of een werkorder opent zonder het scherm te verlaten.
// Een open gesprek haalt elke 10 seconden op wat er nieuw is. Berichten worden bijgeschreven, nooit opnieuw opgebouwd:
// wat je aan het typen bent en de plek waar je was gebleven blijven staan. Het ophalen zet de berichten van de monteur
// op gelezen; in het eerste antwoord staan ze nog als ongelezen, en die krijgen de streep "Nieuw" erboven.
import { api, h } from '/gedeeld.js';

const VERVERS_MS = 10000, MAX_TEKENS = 2000, TZ = 'Europe/Amsterdam';
const SMAL = matchMedia('(max-width: 800px)');
const concepten = new Map(); // monteur-id -> tekst die nog niet is verstuurd; blijft staan als je wisselt van monteur of van scherm

const dagVan = iso => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const uurVan = iso => new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const plusDag = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
function dagTekst(dag) {
  const nu = dagVan(new Date());
  if (dag === nu) return 'Vandaag';
  if (dag === plusDag(nu, -1)) return 'Gisteren';
  const t = new Date(dag + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
/** De eerste letters van de eerste en de laatste naam: "Demo Monteur A" wordt "DA". */
export function initialen(naam) {
  const delen = String(naam || '').trim().split(/\s+/).filter(Boolean);
  return ((delen[0]?.[0] || '?') + (delen.length > 1 ? delen[delen.length - 1][0] : '')).toUpperCase();
}
const meervoud = (n, een, meer) => `${n} ${n === 1 ? een : meer}`;

/**
 * Maakt de gesprekken. De aanroeper (beheer.js) geeft mee:
 *   icoon(naam)       - een lijn-icoon uit het menu
 *   details(id)       - opent het venster met de details van een werkorder
 *   vandaag()         - de datum van vandaag (JJJJ-MM-DD)
 *   bijGewijzigd()    - er is iets gelezen of verstuurd: de tellers in het menu kloppen niet meer
 *   uitgelogd()       - de sessie is verlopen
 */
export function maakChat({ icoon, details, vandaag, bijGewijzigd, uitgelogd }) {
  // ---- Waar is de monteur vandaag mee bezig? Eén regel onder de naam, uit de dag van vandaag (een minuut bewaard). ----
  let dagCache = null;
  async function standVandaag(monteurId) {
    const dag = vandaag();
    if (!dagCache || dagCache.datum !== dag || Date.now() - dagCache.op > 60000) dagCache = { datum: dag, op: Date.now(), ritten: (await api(`/beheer/dag/${dag}`)).ritten };
    const r = dagCache.ritten.find(x => x.monteur_id === monteurId);
    if (!r) return { tekst: 'Geen rit vandaag' };
    const n = r.stops.length, gedaan = r.stops.filter(s => ['afgerond', 'niet_gelukt'].includes(s.status)).length;
    if (r.status === 'onderweg') return { live: true, tekst: gedaan < n ? `Onderweg, stop ${gedaan + 1} van ${n}` : 'Onderweg, alle stops gedaan' };
    if (r.status === 'klaar') return { tekst: `Rit van vandaag is klaar, ${meervoud(n, 'stop', 'stops')}` };
    return { tekst: `Rit vandaag met ${meervoud(n, 'stop', 'stops')}, nog niet vertrokken` };
  }

  /**
   * Eén gesprek: kop, berichten, invoerveld. kopKnop is de knop links of rechts in de kop (terug of sluiten),
   * over is de werkorder waar het volgende bericht over gaat ({ id, klant_naam, extern_ref }), naWijziging wordt
   * aangeroepen als er iets is gelezen of verstuurd.
   */
  function gesprekVak({ monteurId, naam, actief = true, over = null, terugKnop = null, sluitKnop = null, naWijziging = () => {} }) {
    let eersteKeer = true, bezig = false, stuurt = false, gestopt = false, laatsteDag = '', nieuwOnder = 0;
    const bekend = new Map(); // bericht-id -> { meta, bericht }: wat er al staat

    const naamEl = h('strong', { class: 'gesprek-naam' }, naam), avatar = h('span', { class: 'gs-avatar', 'aria-hidden': 'true' }, initialen(naam));
    const standEl = h('span', { class: 'gesprek-stand' }, actief ? ' ' : 'Niet meer actief');
    const lijst = h('div', { class: 'gesprek-lijst', role: 'log', 'aria-label': `Berichten met ${naam}`, 'aria-busy': 'true', tabindex: '0' }, h('p', { class: 'gesprek-leeg' }, 'Berichten laden...'));
    const omlaag = h('button', { type: 'button', class: 'gesprek-omlaag', hidden: true, onclick: () => naarOnder() }, icoon('omlaag'), h('span', {}));
    const fout = h('p', { class: 'melding fout gesprek-fout', role: 'alert', hidden: true });
    const veld = h('textarea', { rows: 1, maxlength: MAX_TEKENS, enterkeyhint: 'send', placeholder: `Bericht aan ${naam}`, 'aria-label': `Bericht aan ${naam}`, 'aria-describedby': `gesprek-hint-${monteurId}`, disabled: !actief });
    const knop = h('button', { type: 'submit', class: 'primair verstuur', 'aria-label': 'Verstuur het bericht', title: 'Verstuur (Enter)', disabled: true }, icoon('verstuur'));
    const overEl = h('div', { class: 'gesprek-over', hidden: true });
    const hint = h('p', { class: 'gesprek-hint', id: `gesprek-hint-${monteurId}` }, actief ? 'Enter verstuurt, Shift+Enter is een nieuwe regel.' : `${naam} is niet meer actief en kan geen berichten lezen.`);
    const formulier = h('form', { class: 'gesprek-invoer', onsubmit: e => { e.preventDefault(); verstuur(); } }, fout, overEl, h('div', { class: 'gesprek-regel' }, veld, knop), hint);
    const el = h('section', { class: 'gesprek', 'aria-label': `Gesprek met ${naam}` },
      h('header', { class: 'gesprek-kop' }, terugKnop, avatar, h('div', { class: 'gesprek-wie' }, naamEl, standEl), sluitKnop),
      h('div', { class: 'gesprek-midden' }, lijst, omlaag), formulier);

    veld.value = concepten.get(monteurId) || '';
    const peilKnop = () => { knop.disabled = stuurt || !actief || !veld.value.trim(); };
    // Het invoerveld groeit mee met de tekst, tot een paar regels; daarna schuift het.
    const groei = () => { veld.style.height = 'auto'; veld.style.height = `${Math.min(veld.scrollHeight + 2, 150)}px`; };
    veld.addEventListener('input', () => { if (veld.value) concepten.set(monteurId, veld.value); else concepten.delete(monteurId); fout.hidden = true; peilKnop(); groei(); });
    veld.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); verstuur(); } });
    peilKnop();

    function zetOver(wo) {
      over = wo || null;
      overEl.hidden = !over;
      overEl.replaceChildren(...(over ? [icoon('werkorders'), h('span', {}, 'Over de werkorder van ', h('strong', {}, over.klant_naam || 'de klant'), over.extern_ref ? ` (${over.extern_ref})` : ''),
        h('button', { type: 'button', class: 'rond mini klein-kruis', 'aria-label': 'Het bericht niet aan deze werkorder koppelen', title: 'Niet koppelen', onclick: () => { zetOver(null); veld.focus(); } }, icoon('kruis'))] : []));
    }
    zetOver(over);

    const staatOnderaan = () => lijst.scrollHeight - lijst.scrollTop - lijst.clientHeight < 60;
    function naarOnder() { lijst.scrollTop = lijst.scrollHeight; nieuwOnder = 0; omlaag.hidden = true; }
    lijst.addEventListener('scroll', () => { if (nieuwOnder && staatOnderaan()) { nieuwOnder = 0; omlaag.hidden = true; } });

    const metaTekst = b => `${uurVan(b.tijd)} · ${b.afzender || (b.van === 'kantoor' ? 'Kantoor' : naam)}${b.van === 'kantoor' && b.gelezen ? ' · gelezen' : ''}`;
    function bel(b, nieuw) {
      const meta = h('div', { class: 'gs-meta', title: b.tijd_tekst || '' }, metaTekst(b));
      const bericht = h('div', { class: `gs-bericht ${b.van === 'kantoor' ? 'kantoor' : 'monteur'}${nieuw ? ' nieuw' : ''}` },
        h('div', { class: 'gs-bel' },
          b.werkorder ? h('button', { type: 'button', class: 'gs-wo', title: 'Details van deze werkorder', 'aria-label': `Werkorder van ${b.werkorder.klant_naam || 'de klant'} openen`, onclick: () => details(b.werkorder.id) }, icoon('werkorders'), h('span', {}, b.werkorder.klant_naam || 'Werkorder')) : null,
          h('span', { class: 'gs-tekst' }, h('span', { class: 'alleen-lezer' }, b.van === 'kantoor' ? 'Kantoor: ' : 'Monteur: '), b.tekst)),
        meta);
      bekend.set(b.id, { meta, gelezen: b.gelezen });
      return bericht;
    }

    /** Haalt het gesprek op en schrijft bij wat er nieuw is. */
    async function haal({ naarEinde = false } = {}) {
      if (bezig || gestopt) return;
      bezig = true;
      try {
        const d = await api(`/beheer/monteurberichten/${monteurId}`);
        if (gestopt) return;
        if (d.monteur?.naam && d.monteur.naam !== naamEl.textContent) { naamEl.textContent = d.monteur.naam; avatar.textContent = initialen(d.monteur.naam); }
        const onderaan = staatOnderaan(), eerst = eersteKeer;
        let erbij = 0, vanMonteur = 0, streep = null;
        if (eerst) { lijst.replaceChildren(); bekend.clear(); laatsteDag = ''; }
        for (const b of d.berichten) {
          const oud = bekend.get(b.id);
          if (oud) { if (oud.gelezen !== b.gelezen) { oud.gelezen = b.gelezen; oud.meta.textContent = metaTekst(b); } continue; }
          const ongelezen = b.van === 'monteur' && !b.gelezen;
          if (!erbij) lijst.querySelector('.gesprek-leeg')?.remove();
          const dag = dagVan(b.tijd);
          if (dag !== laatsteDag) { laatsteDag = dag; lijst.append(h('div', { class: 'gesprek-dag' }, dagTekst(dag))); }
          // De streep "Nieuw" staat boven het eerste bericht dat kantoor nog niet had gezien.
          if (eerst && ongelezen && !streep) lijst.append(streep = h('div', { class: 'gesprek-nieuw' }, h('span', {}, 'Nieuw')));
          lijst.append(bel(b, ongelezen));
          erbij++; if (ongelezen) vanMonteur++;
        }
        if (eerst && !d.berichten.length) lijst.replaceChildren(h('p', { class: 'gesprek-leeg' }, `Nog geen berichten met ${naamEl.textContent}. Schrijf hieronder het eerste bericht.`));
        if (eerst) {
          // Open het gesprek bij de streep "Nieuw" als die er is, anders onderaan.
          if (streep) lijst.scrollTop = Math.max(0, streep.offsetTop - lijst.offsetTop - 12); else naarOnder();
          lijst.setAttribute('aria-busy', 'false');
        } else if (erbij) {
          if (onderaan || naarEinde) naarOnder();
          else if (vanMonteur) { nieuwOnder += vanMonteur; omlaag.lastChild.textContent = meervoud(nieuwOnder, 'nieuw bericht', 'nieuwe berichten'); omlaag.hidden = false; }
        }
        eersteKeer = false;
        if (vanMonteur || eerst) naWijziging();
      } catch (e) {
        if (e.status === 401) return uitgelogd();
        // Bij het eerste ophalen een melding; mislukt het verversen daarna een keer, dan probeert de volgende ronde het opnieuw.
        if (eersteKeer && !gestopt) lijst.replaceChildren(h('p', { class: 'melding fout' }, `Het gesprek kon niet worden geladen: ${e.message}`));
      } finally { bezig = false; }
    }

    async function verstuur() {
      const tekst = veld.value.trim();
      if (!tekst || stuurt || !actief) return;
      stuurt = true; peilKnop(); fout.hidden = true;
      try {
        await api(`/beheer/monteurberichten/${monteurId}`, { body: { tekst, werkorder_id: over?.id } });
        veld.value = ''; concepten.delete(monteurId); groei();
        bezig = false; // een ronde die nog liep mag deze niet tegenhouden
        await haal({ naarEinde: true });
        naWijziging();
      } catch (e) {
        if (e.status === 401) return uitgelogd();
        fout.textContent = `Niet verstuurd: ${e.message}`; fout.hidden = false;
      } finally { stuurt = false; peilKnop(); if (el.isConnected) veld.focus(); }
    }

    // Verversen: elke 10 seconden, niet als de pagina verborgen is; zodra het gesprek van het scherm is, stopt het vanzelf.
    const klok = setInterval(() => { if (!el.isConnected) return stop(); if (!document.hidden) haal(); }, VERVERS_MS);
    const zicht = () => { if (!document.hidden && el.isConnected) haal(); };
    document.addEventListener('visibilitychange', zicht);
    function stop() { gestopt = true; clearInterval(klok); document.removeEventListener('visibilitychange', zicht); }

    haal();
    if (actief) standVandaag(monteurId).then(s => { if (gestopt) return; standEl.textContent = s.tekst; standEl.classList.toggle('live', !!s.live); }).catch(() => { standEl.textContent = ''; });
    requestAnimationFrame(groei);
    return { el, monteurId, stop, zetOver, focus: () => (actief ? veld : lijst).focus({ preventScroll: true }) };
  }

  // ---- Het scherm Gesprekken ----------------------------------------------------------------------
  let gekozen = null, schermVak = null;
  async function scherm() {
    // Stond het gesprek al open in het paneel, dan gaat het hier verder.
    if (paneel) { gekozen = paneel.vak.monteurId; sluitPaneel(false); }
    schermVak?.stop(); schermVak = null;
    let lijst = (await api('/beheer/monteurberichten')).gesprekken;
    if (gekozen != null && !lijst.some(g => g.monteur_id === gekozen)) gekozen = null;
    if (gekozen == null && !SMAL.matches && lijst.length) gekozen = lijst[0].monteur_id;

    const lijstEl = h('ul', { class: 'gesprek-monteurs' });
    const plek = h('div', { class: 'gesprek-plek' });
    const wrap = h('div', { class: 'gesprekken' }, h('nav', { class: 'gesprek-nav', 'aria-label': 'Gesprekken per monteur' }, lijstEl), plek);
    const kortTijd = t => String(t || '').replace(/^vandaag /, '');

    function tekenLijst() {
      const focusId = lijstEl.contains(document.activeElement) ? document.activeElement.dataset.monteur : null;
      lijstEl.replaceChildren(...(lijst.length ? lijst.map(g => {
        const open = g.monteur_id === gekozen, n = open ? 0 : g.ongelezen; // het open gesprek is gelezen zodra het in beeld staat
        return h('li', {}, h('button', { type: 'button', 'data-monteur': g.monteur_id, 'aria-current': open ? 'true' : null, 'aria-label': `${g.naam}${n ? `, ${meervoud(n, 'ongelezen bericht', 'ongelezen berichten')}` : ''}${g.laatste ? `. Laatste bericht, ${g.laatste.tijd_tekst}: ${g.laatste.tekst}` : '. Nog geen berichten'}`, onclick: () => kies(g.monteur_id, true) },
          h('span', { class: 'gs-avatar', 'aria-hidden': 'true' }, initialen(g.naam)),
          h('span', { class: 'gm-naam' }, g.naam, g.actief ? null : h('span', { class: 'zacht' }, ' (niet meer actief)')),
          h('span', { class: 'gm-tijd' }, g.laatste ? kortTijd(g.laatste.tijd_tekst) : ''),
          h('span', { class: 'gm-laatste' + (n ? ' ongelezen' : '') }, g.laatste ? `${g.laatste.van === 'kantoor' ? 'Kantoor: ' : ''}${g.laatste.tekst}` : 'Nog geen berichten'),
          n ? h('span', { class: 'telbol' }, n > 99 ? '99+' : n) : null));
      }) : [h('li', { class: 'gesprek-leeg' }, 'Nog geen monteurs. Voeg er een toe bij Monteurs.')]));
      if (focusId) lijstEl.querySelector(`[data-monteur="${focusId}"]`)?.focus({ preventScroll: true });
    }

    function kies(id, focus) {
      const g = lijst.find(x => x.monteur_id === id);
      if (!g) return;
      if (schermVak?.monteurId === id && schermVak.el.isConnected) { wrap.classList.add('open'); if (focus) schermVak.focus(); return; }
      schermVak?.stop();
      gekozen = id;
      const terug = h('button', { type: 'button', class: 'rond gesprek-terug', 'aria-label': 'Terug naar alle gesprekken', title: 'Terug naar alle gesprekken', onclick: () => {
        schermVak?.stop(); schermVak = null; gekozen = null; wrap.classList.remove('open'); plek.replaceChildren(); tekenLijst();
        lijstEl.querySelector(`[data-monteur="${id}"]`)?.focus();
      } }, icoon('vorige'));
      schermVak = gesprekVak({ monteurId: id, naam: g.naam, actief: g.actief, terugKnop: terug, naWijziging: () => { bijGewijzigd(); ververs(); } });
      plek.replaceChildren(schermVak.el);
      wrap.classList.add('open');
      tekenLijst();
      // Op een telefoon niet meteen het toetsenbord omhoog: daar gaat de focus naar de terugknop.
      if (focus) (SMAL.matches ? terug : schermVak).focus();
    }

    async function ververs() {
      try { lijst = (await api('/beheer/monteurberichten')).gesprekken; if (wrap.isConnected) tekenLijst(); } catch { /* de volgende ronde probeert het opnieuw */ }
    }
    const klok = setInterval(() => { if (!wrap.isConnected) return clearInterval(klok); if (!document.hidden) ververs(); }, VERVERS_MS);

    tekenLijst();
    if (gekozen != null) kies(gekozen, false);
    else plek.replaceChildren(h('p', { class: 'gesprek-leeg' }, lijst.length ? 'Kies een monteur om het gesprek te openen.' : ''));
    return [h('div', { class: 'gesprekken-kop' }, h('h1', {}, 'Gesprekken'), h('p', { class: 'zacht' }, 'Korte berichten tussen kantoor en de monteurs. De monteur leest en antwoordt in de monteur-app.')), wrap];
  }

  // ---- Het paneel aan de rechterkant ----------------------------------------------------------------
  let paneel = null; // { el, vak, opener, fk }
  /** Opent het gesprek met een monteur in het paneel. over: de werkorder waar het bericht over gaat. opener: de knop waar de focus na sluiten naar terug gaat. */
  function openPaneel({ monteurId, naam, over = null, opener = document.activeElement }) {
    if (paneel && paneel.vak.monteurId === monteurId) { if (over) paneel.vak.zetOver(over); paneel.vak.focus(); return; }
    const vorige = paneel;
    sluitPaneel(false);
    const sluit = h('button', { type: 'button', class: 'rond gesprek-sluit', 'aria-label': 'Gesprek sluiten', title: 'Sluiten (Esc)', onclick: () => sluitPaneel() }, icoon('kruis'));
    const vak = gesprekVak({ monteurId, naam, over, sluitKnop: sluit, naWijziging: bijGewijzigd });
    const el = h('aside', { class: 'chat-paneel', 'aria-label': `Gesprek met ${naam}` }, vak.el);
    // Wisselen van monteur terwijl het paneel open staat: de focus gaat straks terug naar de knop van het eerste gesprek.
    const inPaneel = !!vorige?.el.contains(opener);
    paneel = { el, vak, opener: inPaneel ? vorige.opener : opener, fk: inPaneel ? vorige.fk : opener?.dataset?.fk || null };
    document.body.append(el);
    document.body.classList.add('met-paneel');
    vak.focus();
  }
  function sluitPaneel(focusTerug = true) {
    if (!paneel) return;
    const p = paneel;
    paneel = null;
    p.vak.stop(); p.el.remove();
    document.body.classList.remove('met-paneel');
    // De knop kan intussen opnieuw zijn getekend (het planbord ververst zichzelf): zoek hem terug op zijn vaste sleutel.
    if (focusTerug) ((p.fk && document.querySelector(`[data-fk="${p.fk}"]`)) || (p.opener?.isConnected ? p.opener : null))?.focus({ preventScroll: true });
  }
  // Escape sluit het paneel: als de focus erin staat, of nergens in een invoerveld. Een open venster (dialog) gaat voor.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !paneel || e.defaultPrevented || document.querySelector('dialog[open]')) return;
    const a = document.activeElement;
    if (paneel.el.contains(a) || !a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { e.preventDefault(); sluitPaneel(); }
  });

  return { scherm, openPaneel, sluitPaneel, paneelOpen: () => !!paneel };
}
