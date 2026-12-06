// 0.22 kantoor: Dynamisch plannen. Wat de planner zelf openzet, waarom, en wat er nog wacht.
// Ontwerp: docs/ontwerp-v2/dynamisch-plannen.png. Gegevens: GET /api/beheer/dynamisch (overzichtDynamisch in src/dynamisch.js).
// Routes: src/routes/kantoor-dynamisch.js. Contract met beheer.js: export scherm(ctx) -> DOM-knopen (zie deelB in public/beheer.js).
// Alles wordt met h() gebouwd: namen van regio's en monteurs, redenen en toelichtingen van Claude zijn tekst, nooit HTML.
import { api, h, leeg, toast, icoon } from '/gedeeld.js';

const KORT_DAG = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'], KORT_MAAND = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const dagKort = d => { if (!d) return ''; const x = new Date(`${d}T00:00:00Z`); return `${KORT_DAG[x.getUTCDay()]} ${x.getUTCDate()} ${KORT_MAAND[x.getUTCMonth()]}`; };
const meer = (n, een, veel) => `${n} ${n === 1 ? een : veel}`;
const pil = (tekst, soort = '') => h('span', { class: `label ${soort}`.trim() }, tekst);

const STAND = { rustig: '', rit: 'goed', past: 'goed', genoeg: 'live', tekort: 'let-op', te_lang: 'fout' };
const UITKOMST = { opengezet: ['Opengezet', 'goed'], voorstel: ['Voorstel', 'live'], afgekeurd: ['Afgekeurd', 'fout'], vervallen: ['Vervallen', ''] };
const BRON = { claude: 'Claude', regels: 'Ingebouwde regels', geen: 'Niets te beslissen' };
const AANLEIDING = { uur: 'Uurronde', wijziging: 'Na een wijziging', hand: 'Met de hand' };

// Blijft staan tussen verversingen van het scherm (alleen in deze browser, niet bewaard).
let bezig = false;

export async function scherm(ctx) {
  const wortel = h('div', { class: 'dyn' }, h('p', { class: 'zacht' }, 'Laden...'));
  const teken = async (data = null) => {
    try {
      const beheerder = ctx.ik?.rol === 'beheerder';
      const [d, inst] = await Promise.all([data || api('/beheer/dynamisch'), beheerder ? api('/beheer/instellingen').then(o => o.instellingen).catch(() => null) : null]);
      wortel.replaceChildren(...opbouw(ctx, d, inst, teken).flat().filter(Boolean));
    } catch (e) {
      if (e.status === 401) return ctx.uitgelogd?.();
      wortel.replaceChildren(h('div', { class: 'melding fout' }, `Dynamisch plannen kon niet worden geladen: ${e.message}`), h('button', { onclick: () => teken() }, 'Opnieuw proberen'));
    }
  };
  await teken();
  return [wortel];
}

function opbouw(ctx, d, inst, teken) {
  const beheerder = ctx.ik?.rol === 'beheerder';
  const klaar = d.aan && d.rooster_dagen > 0;
  return [
    held(ctx, d, klaar, teken),
    d.aan && !d.rooster_dagen ? geenRooster(ctx) : null,
    !d.aan ? h('div', { class: 'melding let-op dyn-uit' }, 'Dynamisch plannen staat uit. Ritten komen alleen van het werkrooster met vaste regio\'s en van wat kantoor zelf openzet.',
      beheerder ? ' Zet het aan bij de instellingen onderaan dit scherm.' : ' Een beheerder kan het aanzetten.') : null,
    tegels(d),
    d.voorstellen.length ? voorstellen(d, teken) : null,
    h('div', { class: 'dyn-raster' }, vraagPerRegio(d), tijdlijn(d)),
    werkdagen(ctx, d),
    beheerder && inst ? instellingen(d, inst, teken) : regelsAlleenLezen(d),
  ];
}

// ---- Het zwarte blok: stand, wie beslist, en de knop "Nu bekijken" ---------------------------------------------
function held(ctx, d, klaar, teken) {
  const status = h('p', { class: 'dyn-status', role: 'status', 'aria-live': 'polite' }, bezig ? 'De planner kijkt...' : '');
  const knop = h('button', { class: 'primair', 'data-fk': 'dyn-nu', disabled: bezig || !klaar, title: klaar ? 'De planner kijkt nu meteen of er een rit open kan' : 'Kan pas als dynamisch plannen aan staat en er werkdagen in het rooster staan',
    onclick: async () => {
      bezig = true; knop.disabled = true; knop.textContent = 'De planner kijkt...'; status.textContent = d.beslisser === 'claude' ? 'De planner kijkt... (met Claude kan dit tot een minuut duren)' : 'De planner kijkt...';
      let uit = null;
      try { uit = await api('/beheer/dynamisch/ronde', { method: 'POST', body: {} }); }
      catch (e) { if (e.status === 401) { bezig = false; return ctx.uitgelogd?.(); } toast(e.message, { soort: 'fout' }); }
      bezig = false;
      if (uit) toast(rondeTekst(uit.uitslag), { soort: uit.uitslag?.fout ? 'let-op' : 'goed', ms: 6000 });
      await teken(uit);
    } }, bezig ? 'De planner kijkt...' : 'Nu bekijken');
  return h('section', { class: 'held dyn-held' },
    h('div', { class: 'dyn-held-tekst' },
      h('p', { class: 'oogje' + (d.aan ? '' : ' dyn-oogje-uit') }, d.aan ? (klaar ? 'Staat aan' : 'Staat aan, wacht op het rooster') : 'Staat uit'),
      h('h1', {}, 'Dynamisch plannen'),
      h('p', {}, `De planner ${d.zelf ? 'zet zelf een rit open' : 'stelt een rit voor'} zodra er in een regio minstens ${meer(d.regels.min_per_rit, 'werkorder', 'werkorders')} wachten, op een vrije werkdag van ${dagKort(d.venster.eerste)} tot en met ${dagKort(d.venster.laatste)}.`)),
    h('div', { class: 'dyn-held-rechts' },
      h('div', { class: 'dyn-pillen' },
        h('span', { class: 'dyn-pil' + (d.beslisser === 'claude' ? ' claude' : '') }, icoon(d.beslisser === 'claude' ? 'bliksem' : 'schild'), d.beslisser === 'claude' ? 'Claude beslist' : 'Ingebouwde regels'),
        h('span', { class: 'dyn-pil' }, icoon(d.zelf ? 'vink' : 'info'), d.zelf ? 'zet zelf open' : 'doet een voorstel')),
      knop, status));
}

function rondeTekst(u) {
  if (!u) return 'Klaar.';
  if (u.overgeslagen) return u.overgeslagen === 'uit' ? 'Dynamisch plannen staat uit.' : u.overgeslagen === 'geen rooster' ? 'Er staan geen werkdagen in het rooster.' : 'Er is niets veranderd sinds de vorige keer.';
  const delen = [];
  if (u.opengezet) delen.push(`${meer(u.opengezet, 'rit', 'ritten')} opengezet`);
  if (u.voorstellen) delen.push(`${meer(u.voorstellen, 'voorstel', 'voorstellen')} om goed te keuren`);
  if (u.afgekeurd) delen.push(`${u.afgekeurd} afgekeurd`);
  if (u.teruggenomen) delen.push(`${meer(u.teruggenomen, 'lege rit', 'lege ritten')} vervallen`);
  if (u.seintjes) delen.push(`${meer(u.seintjes, 'klant kreeg', 'klanten kregen')} bericht`);
  return `${delen.length ? `${delen.join(', ')}.` : 'De planner keek: er hoeft nu niets open.'}${u.fout ? ' Claude gaf geen voorstel; de ingebouwde regels beslisten.' : ''}`;
}

function geenRooster(ctx) {
  return h('section', { class: 'kaart dyn-rooster-leeg' },
    h('h2', {}, 'Nog geen werkdagen in het rooster'),
    h('p', {}, 'Dynamisch plannen staat aan, maar de planner weet nog niet wie wanneer werkt. Zet in het werkrooster per monteur de weekdagen waarop hij werkt, met "De planner kiest de regio\'s". Daarna zet de planner op die dagen zelf een rit open voor de regio\'s waar genoeg werkorders wachten.'),
    h('p', { class: 'zacht klein' }, 'Tot die tijd werkt de planner zoals altijd: met vaste ritten en wat kantoor zelf openzet.'),
    h('button', { class: 'primair', onclick: () => ctx.naarTab?.('ritten', '.rooster') }, 'Naar het werkrooster'));
}

// ---- Vier tegels ------------------------------------------------------------------------------------------------
function tegels(d) {
  const t = d.tellers, r = d.regels;
  const tegel = (kop, waarde, sub, soort = '') => h('div', { class: `tegel dyn-tegel ${soort}`.trim() }, h('div', { class: 'zacht klein' }, kop), h('div', { class: 'groot-tijd' }, waarde), h('div', { class: 'zacht klein' }, sub));
  return h('div', { class: 'tegels dyn-tegels' },
    tegel('Wachten op een rit', t.wachtend, t.wachtend ? `${t.wachtend - t.tekort} passen in een open rit` : 'niemand wacht'),
    tegel('In beoordeling', t.in_beoordeling, r.tel_nieuw ? 'aanvragen, tellen al mee' : 'aanvragen, tellen nog niet mee'),
    tegel('Nog zonder rit', t.tekort, t.buiten_regio ? `${t.buiten_regio} buiten een regio` : `minimaal ${r.min_per_rit} per rit`, t.tekort ? 'let-op' : ''),
    tegel('Deze week opengezet', t.opengezet_week, t.oudste_wacht_dagen ? `oudste zonder rit wacht ${meer(t.oudste_wacht_dagen, 'dag', 'dagen')}` : 'niemand wacht zonder rit', t.oudste_wacht_dagen >= r.max_wacht_dagen ? 'let-op' : ''));
}

// ---- Vraag per regio: een balk tot het minimum ---------------------------------------------------------------------
function vraagPerRegio(d) {
  const min = d.regels.min_per_rit;
  const kop = h('h2', {}, 'Vraag per regio');
  if (!d.regios.length) return h('section', { class: 'kaart dyn-regios' }, kop, leeg({ icoon: 'locatie', titel: "Er zijn nog geen regio's", tekst: "Maak bij Regio's de buurten aan waarin de planner ritten mag openzetten." }));
  const metVraag = d.regios.filter(r => r.wachtend > 0 || (r.in_beoordeling || 0) > 0).sort((a, b) => b.tekort - a.tekort || b.wachtend - a.wachtend || a.naam.localeCompare(b.naam));
  const zonder = d.regios.filter(r => !metVraag.includes(r));
  const schaal = Math.max(min, ...metVraag.map(r => r.wachtend), 1);
  const regel = r => {
    const extra = Math.max(0, (r.in_beoordeling || 0) - (r.waarvan_in_beoordeling || 0));
    const breed = Math.round((r.wachtend / schaal) * 100), streep = Math.round((min / schaal) * 100);
    const gehaald = r.tekort >= min || r.tekort === 0;
    return h('li', { class: 'dyn-regio' },
      h('div', { class: 'dyn-regio-kop' },
        h('span', { class: 'dyn-regio-naam' }, h('span', { class: 'dyn-stip', style: r.kleur && /^#[0-9a-f]{6}$/i.test(r.kleur) ? `background:${r.kleur}` : null }), r.naam),
        h('span', { class: 'dyn-regio-tal' }, h('strong', {}, r.wachtend), ` ${r.wachtend === 1 ? 'wachtende' : 'wachtenden'}`,
          r.waarvan_in_beoordeling ? h('span', { class: 'zacht' }, `, waarvan ${r.waarvan_in_beoordeling} in beoordeling`) : null,
          extra ? h('span', { class: 'dyn-extra' }, `+${extra} in beoordeling`) : null)),
      h('div', { class: 'dyn-balk', role: 'img', 'aria-label': `${r.wachtend} van minimaal ${min} voor een rit` },
        h('span', { class: 'dyn-vul ' + (gehaald && r.wachtend ? 'genoeg' : ''), style: `width:${breed}%` }),
        h('span', { class: 'dyn-streep', style: `left:${streep}%`, title: `minimum: ${min}` })),
      h('div', { class: 'dyn-regio-voet' }, pil(r.stand_tekst, STAND[r.stand] ?? ''),
        r.fast_lane ? h('span', { class: 'zacht klein' }, `${r.fast_lane} met voorrang`) : null,
        r.oudste_wacht_dagen ? h('span', { class: 'zacht klein' }, `oudste wacht ${meer(r.oudste_wacht_dagen, 'dag', 'dagen')}`) : null,
        r.gedekt ? h('span', { class: 'zacht klein' }, `${r.gedekt} in een open rit`) : null));
  };
  return h('section', { class: 'kaart dyn-regios' },
    h('div', { class: 'rij tussen' }, kop, h('span', { class: 'zacht klein dyn-legenda' }, h('span', { class: 'dyn-streep-los' }), `minimum ${min} per rit`)),
    metVraag.length ? h('ul', { class: 'dyn-regiolijst' }, metVraag.map(regel)) : leeg({ icoon: 'vink', titel: 'Er wacht niemand op een rit', tekst: 'Zodra er werkorders goedgekeurd zijn, zie je hier per regio hoeveel er wachten.' }),
    zonder.length ? h('details', { class: 'dyn-rustig' }, h('summary', {}, `${meer(zonder.length, 'regio', "regio's")} zonder wachtenden`),
      h('p', { class: 'zacht klein' }, zonder.map(r => r.naam).join(', '))) : null);
}

// ---- Wat de planner deed: de rondes, nieuwste boven ------------------------------------------------------------
function tijdlijn(d) {
  const kop = h('h2', {}, 'Wat de planner deed');
  if (!d.rondes.length) return h('section', { class: 'kaart dyn-tijdlijn' }, kop, leeg({ icoon: 'agenda', titel: 'De planner heeft nog niet gekeken', tekst: 'Elk uur, en na elke goedgekeurde aanvraag of nieuwe werkdag, kijkt de planner of er een rit open kan. Met "Nu bekijken" kan het meteen.' }));
  const ronde = r => h('li', { class: `dyn-ronde bron-${r.bron}` },
    h('div', { class: 'dyn-ronde-kop' },
      h('span', { class: 'dyn-tijd' }, r.op_tekst),
      h('span', { class: 'dyn-wie' }, `${AANLEIDING[r.aanleiding] || r.aanleiding}${r.aanleiding === 'hand' && r.door ? ` (${r.door})` : ''}`),
      pil(BRON[r.bron] || r.bron, r.bron === 'claude' ? 'live' : ''), r.model ? h('span', { class: 'zacht klein' }, r.model) : null),
    r.fout ? h('p', { class: 'dyn-fout' }, `Claude gaf geen voorstel (${r.fout}). De planner besliste met de ingebouwde regels.`) : null,
    r.ritten.length || r.teruggenomen.length ? h('ul', { class: 'dyn-ritten' },
      r.ritten.map(x => h('li', {}, pil(...(x.uitkomst === 'voorstel' && r.id !== d.rondes[0].id ? ['Voorstel, verlopen', ''] : UITKOMST[x.uitkomst] || [x.uitkomst, ''])), ' ',
        h('span', {}, h('strong', {}, `${x.dag_tekst}, ${x.monteur_naam}`), x.regio_namen ? `: ${x.regio_namen}` : ''),
        x.reden ? h('div', { class: 'zacht klein' }, x.reden) : null,
        x.waarom ? h('div', { class: 'dyn-waarom' }, `Waarom niet: ${x.waarom}.`) : null,
        x.goedgekeurd_door ? h('div', { class: 'zacht klein' }, `Goedgekeurd door ${x.goedgekeurd_door}`) : null)),
      r.teruggenomen.map(x => h('li', {}, pil('Vervallen'), ' ', h('span', {}, `Lege rit ${x.dag_tekst}, ${x.monteur_naam}${x.regio_namen ? ` (${x.regio_namen})` : ''}: er wachtte niemand meer.`)))) : null,
    r.toelichting ? h('p', { class: 'dyn-toelichting' }, r.toelichting) : null);
  const eerst = d.rondes.slice(0, 6), rest = d.rondes.slice(6);
  return h('section', { class: 'kaart dyn-tijdlijn' }, kop, h('ol', { class: 'dyn-rondes' }, eerst.map(ronde)),
    rest.length ? h('details', { class: 'dyn-ouder' }, h('summary', {}, `${meer(rest.length, 'oudere ronde', 'oudere rondes')}`), h('ol', { class: 'dyn-rondes' }, rest.map(ronde))) : null);
}

// ---- Voorstellen om goed te keuren (als de planner niet zelf openzet) --------------------------------------------
function voorstellen(d, teken) {
  return h('section', { class: 'kaart dyn-voorstellen' },
    h('h2', {}, 'Voorstellen om goed te keuren'),
    h('p', { class: 'zacht klein' }, d.zelf ? 'Deze voorstellen zijn van voor de planner zelf mocht openzetten.' : 'De planner zet niet zelf open: keur een voorstel goed om de rit open te zetten. Wachtende klanten krijgen dan bericht dat ze een dag kunnen kiezen.'),
    h('ul', { class: 'dyn-voorstellijst' }, d.voorstellen.map(v => {
      const knop = h('button', { class: 'primair', onclick: async () => {
        knop.disabled = true; knop.textContent = 'Bezig...';
        try {
          const uit = await api(`/beheer/dynamisch/voorstel/${encodeURIComponent(v.ronde_id)}/${encodeURIComponent(v.index)}/openzetten`, { method: 'POST', body: {} });
          toast(`Rit van ${v.dag_tekst} opengezet${uit.seintjes ? `; ${meer(uit.seintjes, 'klant kreeg', 'klanten kregen')} bericht` : ''}.`);
          await teken(uit);
        } catch (e) { toast(e.message, { soort: 'fout', ms: 7000 }); await teken(); }
      } }, 'Openzetten');
      return h('li', { class: 'dyn-voorstel' },
        h('div', {}, h('strong', {}, `${v.dag_tekst}, ${v.monteur_naam}`), h('div', {}, v.regio_namen), v.reden ? h('div', { class: 'zacht klein' }, v.reden) : null,
          v.wachtenden ? h('div', { class: 'zacht klein' }, `${meer(v.wachtenden, 'werkorder wacht', 'werkorders wachten')} op deze rit`) : null),
        knop);
    })));
}

// ---- Vrije werkdagen en open ritten --------------------------------------------------------------------------------
function werkdagen(ctx, d) {
  const perDag = new Map();
  for (const k of d.dagen) { if (!perDag.has(k.datum)) perDag.set(k.datum, []); perDag.get(k.datum).push(k); }
  const vrij = perDag.size
    ? h('ul', { class: 'dyn-dagen' }, [...perDag].map(([datum, lijst]) => h('li', {}, h('span', { class: 'dyn-dag' }, dagKort(datum)),
      h('span', { class: 'dyn-wie-lijst' }, lijst.map(k => h('span', { class: 'label' }, `${k.monteur_naam}, ~${k.capaciteit} stops${k.werk && k.werk !== 'alles' ? ` (${k.werk === 'stop' ? 'op locatie' : 'ophalen'})` : ''}`))))))
    : h('p', { class: 'zacht' }, d.rooster_dagen ? 'Geen vrije werkdagen meer in deze periode: alle werkdagen in het rooster hebben al een rit.' : 'Er staan geen dynamische werkdagen in het rooster.');
  const ritten = d.ritten.length
    ? h('ul', { class: 'dyn-openritten' }, d.ritten.map(r => {
      const deel = r.capaciteit ? Math.min(100, Math.round((r.stops / r.capaciteit) * 100)) : 0;
      return h('li', {}, h('a', { href: '#', onclick: e => { e.preventDefault(); ctx.naarPlanbord?.(r.datum); } },
        h('div', { class: 'rij tussen' }, h('span', {}, h('strong', {}, `${r.dag_tekst}, ${r.monteur_naam}`), ' ', r.dynamisch ? h('span', { class: 'label dyn-label' }, 'dynamisch') : null),
          h('span', { class: 'zacht klein' }, `${r.stops} van ~${r.capaciteit} stops`)),
        h('div', { class: 'zacht klein' }, r.regio_namen),
        h('div', { class: 'dyn-vulling', role: 'img', 'aria-label': `${deel}% gevuld` }, h('span', { style: `width:${deel}%` })),
        r.dynamisch ? h('div', { class: 'zacht klein' }, `Opengezet ${r.opengezet_door === 'claude' ? 'op voorstel van Claude' : r.opengezet_door === 'regels' || !r.opengezet_door ? 'door de planner' : `na goedkeuring door ${r.opengezet_door}`}${r.reden ? `: ${r.reden}` : ''}`) : null));
    }))
    : h('p', { class: 'zacht' }, 'Er staan geen ritten open waar klanten nog op kunnen kiezen.');
  return h('section', { class: 'kaart dyn-werkdagen' },
    h('h2', {}, 'Vrije werkdagen en open ritten'),
    h('div', { class: 'dyn-twee' },
      h('div', {}, h('h3', {}, 'Vrije werkdagen in het rooster'), vrij),
      h('div', {}, h('h3', {}, 'Open ritten'), ritten)));
}

// ---- De instellingen (alleen een beheerder) --------------------------------------------------------------------------
function instellingen(d, inst, teken) {
  const getal = (sleutel, label, hulp, min, max, stap = 1) => {
    const el = h('input', { type: 'number', min, max, step: stap, value: inst[sleutel], 'data-sleutel': sleutel, inputmode: stap < 1 ? 'decimal' : 'numeric' });
    return { sleutel, el, veld: h('label', {}, label, el, h('span', { class: 'dyn-hulp' }, hulp)) };
  };
  const vink = (sleutel, label, hulp) => {
    const el = h('input', { type: 'checkbox', checked: Number(inst[sleutel]) === 1, 'data-sleutel': sleutel });
    return { sleutel, el, vink: true, veld: h('label', { class: 'vink dyn-vink' }, el, h('span', {}, h('strong', {}, label), h('span', { class: 'dyn-hulp' }, hulp))) };
  };
  const velden = [
    vink('dynamisch_aan', 'Dynamisch plannen aan', 'De planner zet zelf ritten open op de dynamische werkdagen in het rooster.'),
    vink('dynamisch_zelf', 'Zelf openzetten', 'Uit: de planner doet een voorstel en kantoor keurt het goed.'),
    vink('dynamisch_tel_nieuw', 'Aanvragen die nog beoordeeld worden tellen al mee', 'Standaard uit: alleen goedgekeurde werkorders tellen voor het minimum.'),
    getal('dynamisch_min_per_rit', 'Minimaal per rit', 'werkorders (1 tot 30)', 1, 30),
    getal('dynamisch_dagen_vooraf', 'Op zijn vroegst', 'dagen vooruit (0 tot 14)', 0, 14),
    getal('dynamisch_dagen_vooruit', 'Op zijn laatst', 'dagen vooruit (1 tot 60)', 1, 60),
    getal('dynamisch_max_wacht_dagen', 'Hoogstens wachten', 'dagen, daarna op de aandachtslijst (1 tot 60)', 1, 60),
    getal('dynamisch_combineer_km', "Regio's combineren binnen", 'km tussen de middens (0 tot 50)', 0, 50, 0.5),
    getal('dynamisch_reis_min', 'Reistijd per stop', 'minuten, voor het aantal stops per dag (0 tot 60)', 0, 60),
  ];
  const fout = h('p', { class: 'dyn-fout', role: 'alert', hidden: true });
  const knop = h('button', { class: 'primair', onclick: async () => {
    const body = {};
    for (const v of velden) body[v.sleutel] = v.vink ? (v.el.checked ? 1 : 0) : v.el.value === '' ? '' : Number(v.el.value);
    knop.disabled = true; fout.hidden = true;
    try {
      const uit = await api('/beheer/dynamisch/instellingen', { method: 'PUT', body: { instellingen: body } });
      toast('Instellingen opgeslagen.');
      await teken(uit);
    } catch (e) { fout.textContent = e.message; fout.hidden = false; knop.disabled = false; }
  } }, 'Opslaan');
  return h('section', { class: 'kaart dyn-instellingen' },
    h('h2', {}, 'Instellingen'),
    h('p', { class: 'zacht klein' }, `Wie beslist: ${d.beslisser === 'claude' ? 'Claude (de koppeling staat aan)' : 'de ingebouwde regels'}. Claude zet je aan of uit bij Instellingen > Koppelingen; staat Claude uit of geeft hij geen bruikbaar antwoord, dan beslissen de ingebouwde regels.`),
    h('div', { class: 'dyn-vinken' }, velden.filter(v => v.vink).map(v => v.veld)),
    h('div', { class: 'kolommen dyn-getallen' }, velden.filter(v => !v.vink).map(v => v.veld)),
    fout, h('div', { class: 'rij' }, knop));
}

function regelsAlleenLezen(d) {
  const r = d.regels;
  return h('section', { class: 'kaart dyn-instellingen' }, h('h2', {}, 'De regels'),
    h('ul', { class: 'dyn-regels' },
      h('li', {}, `Een rit gaat open vanaf ${meer(r.min_per_rit, 'wachtende werkorder', 'wachtende werkorders')}.`),
      h('li', {}, `Op zijn vroegst ${meer(r.dagen_vooraf, 'dag', 'dagen')} en op zijn laatst ${meer(r.dagen_vooruit, 'dag', 'dagen')} vooruit.`),
      h('li', {}, `Wacht iemand langer dan ${meer(r.max_wacht_dagen, 'dag', 'dagen')}, dan komt het op de aandachtslijst.`),
      h('li', {}, r.combineer_km ? `Regio's binnen ${r.combineer_km} km van elkaar mogen samen in één rit.` : "Regio's worden niet gecombineerd."),
      h('li', {}, r.tel_nieuw ? 'Aanvragen die nog beoordeeld worden tellen al mee.' : 'Alleen goedgekeurde werkorders tellen mee.')),
    h('p', { class: 'zacht klein' }, 'Alleen een beheerder kan deze regels wijzigen.'));
}
