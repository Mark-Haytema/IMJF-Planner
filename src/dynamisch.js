// Dynamisch openzetten (0.22): de planner zet zelf een rit open voor de regio's waar genoeg werkorders wachten.
//
// Tot 0.21 bepaalde de vaste weekindeling welke monteur op welke weekdag in welke regio reed. Mark wil daarvan af:
// het rooster zegt alleen nog wie op welke dag werkt (een regel met `dynamisch`), en de planner kiest de regio's aan
// de hand van de vraag. Een rit gaat pas open als er minstens `dynamisch_min_per_rit` werkorders voor wachten.
//
// Zo werkt een ronde (draaiRonde):
//   1. bouwToestand   telt de vraag (werkorders die nog geen dag hebben, en aanvragen die nog beoordeeld worden), legt
//                     die naast de vrije plekken in ritten die al open staan, en zoekt de vrije werkdagen in het rooster.
//   2. neemTerug      een lege rit die de planner zelf opende vervalt als er niemand meer voor wacht.
//   3. het voorstel   komt van Claude (src/integraties/claude.js) als die koppeling aan staat, anders van de ingebouwde
//                     regels (regelsVoorstel). Claude krijgt alleen aantallen per regio, datums en nummers van monteurs:
//                     geen namen, adressen of telefoonnummers.
//   4. voerUit        keurt elk voorgesteld rit hard na (bestaat de dag, is de monteur vrij, wachten er genoeg
//                     werkorders die op die rit passen) en zet hem dan open. Wat niet klopt wordt afgekeurd, met de reden.
//   5. de ronde wordt bewaard (dynamiek_rondes), zodat kantoor ziet wat de planner deed en waarom.
// Daarna geeft meldWachtlijst (src/automaat.js) de wachtende klanten een seintje dat ze kunnen kiezen.
//
// Wat de planner nooit zelf doet: een rit sluiten of van regio wisselen waar al een klant op staat.
import crypto from 'node:crypto';
import { q, organisatie } from './db.js';
import { nu, nuMoment, lokaal, datumPlus, weekdag, feestdag, momentTekst } from './tijd.js';
import { regelsVoor, pastOpRit } from './regels.js';
import { ritGeschikt, postcodeInRegio, inGrens, ACTIEF, beschikbareOpties } from './planning.js';
import { afstandKm } from './reistijd.js';
import { Fout } from './auth.js';
import { weeknummer, meldWachtlijst } from './automaat.js';

const WEEKDAG = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const KORT_DAG = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const KORT_MAAND = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
/** 'do 10 dec' */
export const dagKort = datum => { const d = new Date(datum + 'T00:00:00Z'); return `${KORT_DAG[d.getUTCDay()]} ${d.getUTCDate()} ${KORT_MAAND[d.getUTCMonth()]}`; };

const heel = (waarde, standaard, min, max) => { const n = Math.round(Number(waarde)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : standaard; };
/** De instellingen van het dynamisch openzetten, binnen veilige grenzen. */
export function dynamiekVan(inst) {
  return {
    aan: Number(inst.dynamisch_aan) === 1,
    zelf: Number(inst.dynamisch_zelf) !== 0,
    min_per_rit: heel(inst.dynamisch_min_per_rit, 5, 1, 30),
    dagen_vooraf: heel(inst.dynamisch_dagen_vooraf, 2, 0, 14),
    dagen_vooruit: heel(inst.dynamisch_dagen_vooruit, 14, 1, 60),
    max_wacht_dagen: heel(inst.dynamisch_max_wacht_dagen, 7, 1, 60),
    combineer_km: Math.min(50, Math.max(0, Number(inst.dynamisch_combineer_km) || 0)),
    reis_min: heel(inst.dynamisch_reis_min, 12, 0, 60),
    tel_nieuw: Number(inst.dynamisch_tel_nieuw) === 1,
  };
}

// De koppeling met Claude wordt pas geladen als hij nodig is (en is in tests te vervangen).
let claude = null;
export const zetClaude = nep => { claude = nep; };
async function claudeKoppeling() {
  if (claude) return claude;
  try {
    const m = await import('./integraties/claude.js');
    return { staatAan: m.claudeStaatAan, vraag: m.vraagRitvoorstel };
  } catch { return { staatAan: () => false, vraag: null }; }
}

/** Zet de planner op dit moment zelf ritten open? Dat is zo als het aan staat én er werkdagen in het rooster staan waarop hij mag kiezen. */
export async function dynamischActief(orgId = 1) {
  if (!dynamiekVan((await organisatie(orgId)).instellingen).aan) return false;
  const [r] = await q('SELECT count(*)::int AS n FROM weekindeling w JOIN monteurs m ON m.id=w.monteur_id WHERE w.organisatie_id=$1 AND w.dynamisch AND m.actief', [orgId]);
  return r.n > 0;
}

/** Hoeveel stops er op een werkdag passen: een schatting, alleen om vraag en aanbod naast elkaar te leggen. */
export function capaciteit(rit, inst, reisMin) {
  const netto = rit.eind_min - rit.start_min - (Number(rit.pauze_min) || 0) - (Number(inst.laad_start_min) || 0) - (Number(inst.laad_eind_min) || 0);
  const perStop = (Number(inst.standaard_duur_min) || 45) + (Number(inst.parkeer_min) || 0) + reisMin;
  return Math.max(1, Math.floor(netto / Math.max(10, perStop)));
}

const midden = punten => (punten.length ? { lat: punten.reduce((s, p) => s + p.lat, 0) / punten.length, lon: punten.reduce((s, p) => s + p.lon, 0) / punten.length } : null);
const pastBij = (k, item) => pastOpRit(k.werk, item.soort) && (!k.alleen_zakelijk || item.klanttype === 'zakelijk') && item.vaardigheden.every(v => (k.monteur_vaardigheden || []).includes(v));
const volgordeVraag = (a, b) => (b.haast - a.haast) || (a.sinds - b.sinds);

/**
 * De stand van vraag en aanbod op dit moment. Alles wat verderop gebeurt (het voorstel, de controle, het scherm) werkt
 * hierop. `items` zijn de wachtenden; `item.rit_id` is de open rit waar hij (naar schatting) nog in past.
 */
export async function bouwToestand(orgId = 1) {
  const o = await organisatie(orgId), inst = o.instellingen, d = dynamiekVan(inst), n = nu();
  const regels = regelsVoor(inst);
  const boekVan = regels.eersteDag(n), boekTot = regels.laatsteDag(n);
  const eerste = [boekVan, datumPlus(n.datum, d.dagen_vooraf)].sort().pop();
  const laatste = [boekTot, datumPlus(n.datum, d.dagen_vooruit)].sort()[0];
  const regios = await q('SELECT id, naam, postcodes, grens, kleur FROM regios WHERE organisatie_id=$1 ORDER BY id', [orgId]);
  const regioVan = punt => regios.find(r => postcodeInRegio(punt.postcode, r.postcodes) || inGrens(punt, r.grens))?.id ?? null;
  const wachtDagen = sinds => Math.max(0, Math.round((Date.parse(n.datum) - Date.parse(lokaal(sinds).datum)) / 86_400_000));

  // ---- De vraag
  const items = [];
  for (const w of await q(
    `SELECT w.id, w.postcode, w.lat, w.lon, w.duur_min, w.klanttype, w.vaardigheden, w.prioriteit, w.wachtlijst_sinds, w.wachtlijst_gemeld_op, COALESCE(s.soort, 'stop') AS soort,
            COALESCE(a.aangemaakt_op, w.aangemaakt_op) AS sinds, COALESCE(a.fast_lane, false) AS fast_lane
       FROM werkorders w LEFT JOIN werksoorten s ON s.id = w.werksoort_id LEFT JOIN aanvragen a ON a.id = w.aanvraag_id
      WHERE w.organisatie_id=$1 AND w.status='planbaar' AND w.lat IS NOT NULL ORDER BY w.id`, [orgId])) {
    items.push({ sleutel: `w${w.id}`, werkorder_id: w.id, aanvraag_id: null, postcode: w.postcode, lat: w.lat, lon: w.lon, duur_min: w.duur_min, klanttype: w.klanttype, vaardigheden: w.vaardigheden || [],
      soort: w.soort, haast: w.fast_lane || w.prioriteit > 0 ? 1 : 0, sinds: new Date(w.sinds).getTime(), wacht_dagen: wachtDagen(w.sinds), op_wachtlijst: !!w.wachtlijst_sinds, wacht_op_plek: !!w.wachtlijst_sinds && !w.wachtlijst_gemeld_op, in_beoordeling: false });
  }
  // Aanvragen die kantoor nog beoordeelt: altijd zichtbaar als "komt eraan"; voor het minimum tellen ze alleen mee als dat is ingesteld.
  const komend = [];
  {
    for (const a of await q(
      `SELECT id, postcode, lat, lon, duur_min, zakelijk, fast_lane, soort, aangemaakt_op FROM aanvragen
        WHERE organisatie_id=$1 AND status='nieuw' AND soort IN ('op_locatie', 'ophalen_brengen') ORDER BY id`, [orgId])) {
      (d.tel_nieuw ? items : komend).push({ sleutel: `a${a.id}`, werkorder_id: null, aanvraag_id: a.id, postcode: a.postcode, lat: a.lat, lon: a.lon, duur_min: a.duur_min || Number(inst.standaard_duur_min) || 45, klanttype: a.zakelijk ? 'zakelijk' : 'particulier',
        vaardigheden: [], soort: a.soort === 'ophalen_brengen' ? 'ophalen' : 'stop', haast: a.fast_lane ? 1 : 0, sinds: new Date(a.aangemaakt_op).getTime(), wacht_dagen: wachtDagen(a.aangemaakt_op), op_wachtlijst: false, in_beoordeling: true });
    }
  }
  for (const it of [...items, ...komend]) { it.regio_id = regioVan(it); it.rit_id = null; }
  items.sort(volgordeVraag);

  // ---- Wat er al open staat: elke rit die een klant nu nog kan kiezen
  const ritten = (await q(
    `SELECT r.id, r.datum, r.monteur_id, r.regio_id, r.extra_regio_ids, r.start_min, r.eind_min, r.pauze_min, r.werk, r.alleen_zakelijk, r.dynamisch, r.opengezet_door, r.reden, m.naam AS monteur_naam,
            m.vaardigheden AS monteur_vaardigheden,
            (SELECT string_agg(x.postcodes, ',') FROM regios x WHERE x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AS postcodes,
            (SELECT jsonb_agg(x.grens) FROM regios x WHERE (x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AND x.grens IS NOT NULL) AS grenzen,
            (SELECT count(*)::int FROM werkorders w WHERE w.rit_id = r.id AND w.status = ANY($4)) AS stops
       FROM ritten r JOIN monteurs m ON m.id = r.monteur_id
      WHERE r.organisatie_id=$1 AND r.status='open' AND m.actief AND r.datum BETWEEN $2 AND $3
        AND NOT EXISTS (SELECT 1 FROM geblokkeerd b WHERE b.organisatie_id = r.organisatie_id AND b.datum = r.datum)
      ORDER BY r.datum, r.id`, [orgId, boekVan, boekTot, ACTIEF])).map(r => {
    const regio_ids = [r.regio_id, ...(r.extra_regio_ids || [])].filter(Boolean);
    const cap = capaciteit(r, inst, d.reis_min);
    return { ...r, regio_ids, capaciteit: cap, vrij: Math.max(0, cap - r.stops) };
  });
  for (const it of items) {
    // Wie op de wachtlijst staat en nog geen seintje kreeg, kan echt niets kiezen (meldWachtlijst keek dat net na):
    // die telt als tekort, ook als er naar schatting nog een plek vrij is.
    if (it.wacht_op_plek) continue;
    const rit = ritten.find(r => r.vrij > 0 && ritGeschikt(r, it));
    if (rit) { it.rit_id = rit.id; rit.vrij--; }
  }

  // ---- De vrije werkdagen: regels in het rooster zonder vaste regio, op dagen dat de monteur nog geen rit heeft
  const dagen = [];
  const rooster = await q(
    `SELECT w.*, m.naam AS monteur_naam, m.vaardigheden AS monteur_vaardigheden FROM weekindeling w JOIN monteurs m ON m.id = w.monteur_id
      WHERE w.organisatie_id=$1 AND m.actief AND w.dynamisch ORDER BY m.id`, [orgId]);
  if (eerste <= laatste && rooster.length) {
    const bezet = new Set((await q('SELECT datum, monteur_id FROM ritten WHERE organisatie_id=$1 AND datum BETWEEN $2 AND $3', [orgId, eerste, laatste])).map(r => `${r.datum}|${r.monteur_id}`));
    const dicht = new Set((await q('SELECT datum FROM geblokkeerd WHERE organisatie_id=$1 AND datum BETWEEN $2 AND $3', [orgId, eerste, laatste])).map(x => x.datum));
    const weg = await q('SELECT monteur_id, van, tot FROM afwezigheid WHERE organisatie_id=$1 AND tot >= $2 AND van <= $3', [orgId, eerste, laatste]);
    for (let dag = eerste; dag <= laatste; dag = datumPlus(dag, 1)) {
      if (feestdag(dag) || dicht.has(dag)) continue;
      for (const r of rooster) {
        if (r.weekdag !== weekdag(dag) || !(r.weken === 'alle' || (r.weken === 'even') === (weeknummer(dag) % 2 === 0))) continue;
        if (bezet.has(`${dag}|${r.monteur_id}`) || weg.some(a => a.monteur_id === r.monteur_id && a.van <= dag && a.tot >= dag)) continue;
        dagen.push({ datum: dag, weekdag: WEEKDAG[weekdag(dag)], monteur_id: r.monteur_id, monteur_naam: r.monteur_naam, monteur_vaardigheden: r.monteur_vaardigheden || [], start_min: r.start_min, eind_min: r.eind_min,
          pauze_min: r.pauze_min, werk: r.werk, alleen_zakelijk: r.alleen_zakelijk, voertuig_id: r.voertuig_id, naam: r.naam, capaciteit: capaciteit(r, inst, d.reis_min) });
      }
    }
  }

  // ---- Per regio: de tellingen, en welke regio's dicht bij elkaar liggen (alleen de afstand tussen de middens)
  const centra = new Map();
  for (const r of regios) {
    const hoeken = Array.isArray(r.grens) ? r.grens.flat().filter(p => Array.isArray(p) && p.length === 2).map(([lat, lon]) => ({ lat: Number(lat), lon: Number(lon) })) : [];
    centra.set(r.id, midden(hoeken) || midden(items.filter(it => it.regio_id === r.id && it.lat != null).map(it => ({ lat: Number(it.lat), lon: Number(it.lon) }))));
  }
  const perRegio = regios.map(r => {
    const eigen = items.filter(it => it.regio_id === r.id), tekort = eigen.filter(it => !it.rit_id);
    const buren = regios.filter(x => x.id !== r.id && centra.get(r.id) && centra.get(x.id))
      .map(x => ({ id: x.id, km: Math.round(afstandKm(centra.get(r.id), centra.get(x.id)) * 10) / 10 })).sort((a, b) => a.km - b.km).slice(0, 5);
    return { id: r.id, naam: r.naam, kleur: r.kleur || null, wachtend: eigen.length, waarvan_in_beoordeling: eigen.filter(it => it.in_beoordeling).length,
      in_beoordeling: eigen.filter(it => it.in_beoordeling).length + komend.filter(it => it.regio_id === r.id).length, fast_lane: eigen.filter(it => it.haast).length,
      oudste_wacht_dagen: eigen.reduce((m, it) => Math.max(m, it.wacht_dagen), 0), werk_min: eigen.reduce((s, it) => s + it.duur_min, 0), gedekt: eigen.length - tekort.length, tekort: tekort.length, buren };
  });
  return { orgId, inst, d, vandaag: n.datum, eerste, laatste, rooster_dagen: rooster.length, regios: perRegio, items, komend, ritten, dagen, buiten_regio: items.filter(it => it.regio_id == null).length };
}

/** Wat er naar Claude gaat: alleen aantallen, datums en nummers. Geen namen, adressen, postcodes of telefoonnummers. */
export function invoerVan(t) {
  return {
    vandaag: t.vandaag,
    regels: { min_per_rit: t.d.min_per_rit, max_wacht_dagen: t.d.max_wacht_dagen, combineer_km: t.d.combineer_km, eerste_dag: t.eerste, laatste_dag: t.laatste },
    regios: t.regios.filter(r => r.wachtend > 0).map(r => ({ id: r.id, naam: r.naam, wachtend: r.wachtend, waarvan_in_beoordeling: r.waarvan_in_beoordeling, fast_lane: r.fast_lane, oudste_wacht_dagen: r.oudste_wacht_dagen,
      werk_min: r.werk_min, vrije_plekken: r.gedekt, tekort: r.tekort, buren: r.buren })),
    dagen: t.dagen.map(k => ({ datum: k.datum, weekdag: k.weekdag, monteur_id: k.monteur_id, capaciteit: k.capaciteit, werk: k.werk })),
    open_ritten: t.ritten.map(r => ({ datum: r.datum, monteur_id: r.monteur_id, regio_ids: r.regio_ids, stops: r.stops, capaciteit: r.capaciteit, dynamisch: r.dynamisch })),
  };
}
const kenmerkVan = invoer => crypto.createHash('sha256').update(JSON.stringify(invoer)).digest('hex').slice(0, 32);

// ---- Eén voorgestelde rit beoordelen ----------------------------------------------------------------------------
const nieuweStaat = () => ({ gebruikt: new Set(), geclaimd: new Set() });
const namenVan = (t, ids) => ids.map(id => t.regios.find(r => r.id === id)?.naam).filter(Boolean).join(' en ');

/** Klopt dit voorstel met de werkelijkheid? Geeft de werkdag en de werkorders waar de rit voor is, of waarom het niet kan. */
function beoordeel(t, staat, r) {
  const datum = String(r?.datum || ''), monteurId = Number(r?.monteur_id);
  const regioIds = [...new Set((Array.isArray(r?.regio_ids) ? r.regio_ids : []).map(Number))];
  const k = t.dagen.find(x => x.datum === datum && x.monteur_id === monteurId);
  if (!k) return { waarom: 'die monteur heeft op die dag geen vrije werkdag in het rooster' };
  if (staat.gebruikt.has(`${datum}|${monteurId}`)) return { waarom: 'die werkdag is in dezelfde ronde al gebruikt' };
  if (!regioIds.length || regioIds.length > 4 || regioIds.some(id => !t.regios.some(x => x.id === id))) return { waarom: 'onbekende of te veel regio\'s' };
  const voor = t.items.filter(it => !it.rit_id && !staat.geclaimd.has(it.sleutel) && regioIds.includes(it.regio_id) && pastBij(k, it));
  if (voor.length < t.d.min_per_rit) return { waarom: `er wachten ${voor.length === 1 ? 'maar 1 werkorder' : `maar ${voor.length} werkorders`} voor, minimaal ${t.d.min_per_rit}` };
  // De regio met de meeste wachtenden eerst: dat wordt de hoofdregio van de rit.
  const telling = id => voor.filter(it => it.regio_id === id).length;
  const gebruikteRegios = regioIds.filter(id => telling(id) > 0).sort((a, b) => telling(b) - telling(a));
  return { k, regioIds: gebruikteRegios, items: voor.slice(0, k.capaciteit), alle: voor.length };
}

/** De vaste zin bij een rit, als het voorstel er zelf geen gaf (de ingebouwde regels). */
function redenVoor(t, regioIds, items, alle) {
  const oudste = items.reduce((m, it) => Math.max(m, it.wacht_dagen), 0), haast = items.filter(it => it.haast).length;
  return `${alle} wachtenden in ${namenVan(t, regioIds)}${oudste > 0 ? `, de oudste wacht ${oudste} ${oudste === 1 ? 'dag' : 'dagen'}` : ''}${haast ? `, ${haast} met voorrang` : ''}.`;
}

/**
 * Keurt de voorgestelde ritten na en zet ze open (of, met zelf=false, laat ze als voorstel staan).
 * Geeft per rit { datum, monteur_id, regio_ids, reden, uitkomst: 'opengezet' | 'voorstel' | 'afgekeurd', waarom?, rit_id?, wachtenden? }.
 */
async function voerUit(t, voorstel, { bron, zelf, door = null }) {
  const staat = nieuweStaat(), uit = [];
  for (const r of (voorstel.ritten || []).slice(0, 40)) {
    const basis = { datum: String(r?.datum || '').slice(0, 10), monteur_id: Number(r?.monteur_id) || null, regio_ids: (Array.isArray(r?.regio_ids) ? r.regio_ids : []).map(Number).filter(Number.isFinite).slice(0, 10),
      reden: String(r?.reden || '').trim().slice(0, 300) };
    const b = beoordeel(t, staat, r);
    if (b.waarom) { uit.push({ ...basis, uitkomst: 'afgekeurd', waarom: b.waarom }); continue; }
    const reden = basis.reden || redenVoor(t, b.regioIds, b.items, b.alle);
    const regel = { ...basis, regio_ids: b.regioIds, reden, wachtenden: b.alle };
    if (!zelf) { uit.push({ ...regel, uitkomst: 'voorstel' }); staat.gebruikt.add(`${b.k.datum}|${b.k.monteur_id}`); b.items.forEach(it => staat.geclaimd.add(it.sleutel)); continue; }
    const nieuw = await q(
      `INSERT INTO ritten (organisatie_id, datum, monteur_id, regio_id, start_min, eind_min, alleen_zakelijk, pauze_min, werk, extra_regio_ids, voertuig_id, naam, dynamisch, opengezet_door, reden)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,$13,$14) ON CONFLICT (datum, monteur_id) DO NOTHING RETURNING id`,
      [t.orgId, b.k.datum, b.k.monteur_id, b.regioIds[0], b.k.start_min, b.k.eind_min, b.k.alleen_zakelijk, b.k.pauze_min, b.k.werk, b.regioIds.slice(1), b.k.voertuig_id, b.k.naam, door || bron, reden]);
    if (!nieuw.length) { uit.push({ ...regel, uitkomst: 'afgekeurd', waarom: 'er staat intussen al een rit van die monteur op die dag' }); continue; }
    staat.gebruikt.add(`${b.k.datum}|${b.k.monteur_id}`);
    b.items.forEach(it => staat.geclaimd.add(it.sleutel));
    uit.push({ ...regel, uitkomst: 'opengezet', rit_id: nieuw[0].id });
  }
  return uit;
}

// ---- De ingebouwde regels: het vangnet als Claude uit staat of geen bruikbaar antwoord geeft ---------------------
/**
 * Dezelfde afweging in eenvoudige regels: de regio waar het langst gewacht wordt eerst; haalt hij het minimum niet, dan
 * komen de dichtstbijzijnde regio's erbij (binnen `combineer_km`); de vroegste vrije werkdag waar genoeg werkorders op passen.
 */
export function regelsVoorstel(t) {
  const staat = nieuweStaat(), ritten = [];
  const open = () => t.items.filter(it => !it.rit_id && !staat.geclaimd.has(it.sleutel) && it.regio_id != null);
  const overgeslagen = new Set();
  for (let ronde = 0; ronde < 40; ronde++) {
    const rest = open();
    const telling = id => rest.filter(it => it.regio_id === id);
    const zaden = t.regios.filter(r => telling(r.id).length && !overgeslagen.has(r.id))
      .map(r => { const eigen = telling(r.id); return { r, haast: eigen.some(it => it.haast) ? 1 : 0, wacht: eigen.reduce((m, it) => Math.max(m, it.wacht_dagen), 0), n: eigen.length }; })
      .sort((a, b) => (b.haast - a.haast) || (b.wacht - a.wacht) || (b.n - a.n) || (a.r.id - b.r.id));
    if (!zaden.length) break;
    let gelukt = false;
    for (const zaad of zaden) {
      // De groep: het zaad, en zolang het minimum niet gehaald is de dichtstbijzijnde regio's met wachtenden erbij.
      const groep = [zaad.r.id];
      let aantal = zaad.n;
      for (const buur of zaad.r.buren) {
        if (aantal >= t.d.min_per_rit || groep.length >= 4) break;
        if (buur.km > t.d.combineer_km || !telling(buur.id).length) continue;
        groep.push(buur.id); aantal += telling(buur.id).length;
      }
      if (aantal < t.d.min_per_rit) { overgeslagen.add(zaad.r.id); continue; }
      const dag = t.dagen.find(k => !staat.gebruikt.has(`${k.datum}|${k.monteur_id}`) && !beoordeel(t, staat, { datum: k.datum, monteur_id: k.monteur_id, regio_ids: groep }).waarom);
      if (!dag) { overgeslagen.add(zaad.r.id); continue; }
      const b = beoordeel(t, staat, { datum: dag.datum, monteur_id: dag.monteur_id, regio_ids: groep });
      ritten.push({ datum: dag.datum, monteur_id: dag.monteur_id, regio_ids: b.regioIds, reden: redenVoor(t, b.regioIds, b.items, b.alle) });
      staat.gebruikt.add(`${dag.datum}|${dag.monteur_id}`);
      b.items.forEach(it => staat.geclaimd.add(it.sleutel));
      gelukt = true;
      break;
    }
    if (!gelukt) break;
  }
  return { ritten, toelichting: uitleg(t, staat) };
}

/** In gewone woorden wat er nog wacht en waarom daar (nog) geen rit voor is. */
function uitleg(t, staat = nieuweStaat()) {
  const rest = t.items.filter(it => !it.rit_id && !staat.geclaimd.has(it.sleutel));
  if (!rest.length) return staat.geclaimd.size ? 'Met deze ritten heeft iedereen die wacht een plek.' : t.items.length ? 'Iedereen die wacht past in een rit die al open staat.' : 'Er wacht niemand op een rit.';
  if (!t.dagen.length) return 'Er wachten werkorders, maar in het rooster staat geen vrije werkdag waarop de planner een rit mag openzetten.';
  const delen = t.regios.map(r => ({ r, n: rest.filter(it => it.regio_id === r.id).length })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 6)
    .map(({ r, n }) => (n < t.d.min_per_rit ? `${r.naam}: ${n} wachtend${n === 1 ? '' : 'en'}, ${t.d.min_per_rit - n} te weinig` : `${r.naam}: ${n} wachtenden, maar geen vrije werkdag die past`));
  const buiten = rest.filter(it => it.regio_id == null).length;
  if (buiten) delen.push(`${buiten} buiten een regio`);
  return `${delen.join('. ')}.`;
}

// ---- Bijhouden rond een ronde ---------------------------------------------------------------------------------------
/** Een lege rit die de planner zelf opende vervalt als er niemand meer wacht die erop past. */
async function neemTerug(t) {
  const weg = [];
  for (const r of t.ritten.filter(x => x.dynamisch && x.stops === 0)) {
    if (t.items.some(it => ritGeschikt(r, it))) continue;
    const verwijderd = await q(
      `DELETE FROM ritten r WHERE r.id=$1 AND r.status='open' AND r.dynamisch
          AND NOT EXISTS (SELECT 1 FROM werkorders w WHERE w.rit_id = r.id AND w.status <> 'geannuleerd') RETURNING r.id`, [r.id]);
    if (verwijderd.length) weg.push({ datum: r.datum, monteur_id: r.monteur_id, regio_ids: r.regio_ids });
  }
  return weg;
}

// Werkorders waarvoor op dit moment een planlink wordt verstuurd (planlinkOfWacht): die krijgen hun eigen bericht.
const bezigMet = new Set();

/** Wie nu niets kan kiezen, komt stil op de wachtlijst en krijgt vanzelf bericht zodra er een rit bij komt. */
async function zetOpWachtlijst(t) {
  const ids = t.items.filter(it => it.werkorder_id && !it.rit_id && !it.op_wachtlijst && !bezigMet.has(it.werkorder_id)).map(it => it.werkorder_id);
  if (!ids.length) return 0;
  let gezet = 0;
  for (const wo of await q(`SELECT * FROM werkorders WHERE id = ANY($1) AND status='planbaar' AND wachtlijst_sinds IS NULL ORDER BY id`, [ids])) {
    if ((await beschikbareOpties(wo)).length) continue; // de schatting was te somber: hij kan gewoon kiezen
    await q(`UPDATE werkorders SET wachtlijst_sinds=$2, wachtlijst_gemeld_op=NULL WHERE id=$1 AND status='planbaar' AND wachtlijst_sinds IS NULL`, [wo.id, nuMoment()]);
    gezet++;
  }
  return gezet;
}

let rij = Promise.resolve();
let klaarstaand = null; // een ronde na een wijziging die nog moet beginnen: die neemt latere wijzigingen vanzelf mee
let laatsteKlus = Promise.resolve();
/** Wacht tot alles wat de planner op de achtergrond doet klaar is (voor tests en voor het netjes afsluiten). */
export const rustig = async () => { await rij.catch(() => {}); await laatsteKlus.catch(() => {}); await rij.catch(() => {}); };

/**
 * Eén ronde: kijken, zo nodig een voorstel vragen, controleren en openzetten. Rondes lopen na elkaar, nooit door elkaar.
 * aanleiding: 'uur' (de uurronde), 'wijziging' (er kwam een aanvraag of werkdag bij) of 'hand' (kantoor drukte op de knop).
 * Geeft { overgeslagen } of { ronde_id, bron, opengezet, voorstellen, afgekeurd, teruggenomen, fout }.
 */
export function draaiRonde(orgId = 1, opties = {}) {
  if (opties.aanleiding === 'wijziging' && klaarstaand) return klaarstaand;
  const uit = rij.catch(() => {}).then(() => { if (klaarstaand === uit) klaarstaand = null; return ronde(orgId, opties); });
  if (opties.aanleiding === 'wijziging') klaarstaand = uit;
  rij = uit;
  return uit;
}

/**
 * Na een wijziging (een aanvraag goedgekeurd, een werkdag erbij): opnieuw kijken, en wie daarna kan kiezen een bericht sturen.
 * Beslist Claude, dan loopt dit op de achtergrond (een antwoord kan een halve minuut duren) en komt er { achtergrond: true }
 * terug; met de ingebouwde regels is het meteen klaar.
 */
export async function naWijziging(orgId = 1) {
  const klus = draaiRonde(orgId, { aanleiding: 'wijziging' }).then(async uit => { if (uit.opengezet) uit.seintjes = await meldWachtlijst(orgId); return uit; });
  laatsteKlus = klus;
  if ((await claudeKoppeling()).staatAan()) {
    klus.catch(e => console.error('Dynamisch openzetten mislukt:', e.message));
    return { achtergrond: true };
  }
  return klus;
}

/**
 * Welk bericht krijgt de klant als zijn werkorder planbaar wordt? 'planlink' als hij nu een dag kan kiezen. Kan dat niet en
 * zet de planner zelf ritten open, dan 'wacht': hij komt op de wachtlijst en krijgt bericht zodra er bij hem in de buurt een
 * rit open gaat. null = hij kreeg dat bericht intussen al.
 */
export async function planlinkOfWacht(wo) {
  const orgId = wo.organisatie_id ?? 1;
  if (wo.status !== 'planbaar' || wo.lat == null || !(await dynamischActief(orgId)) || (await beschikbareOpties(wo)).length) return 'planlink';
  bezigMet.add(wo.id);
  try {
    const uit = await naWijziging(orgId);
    const [na] = await q('SELECT * FROM werkorders WHERE id=$1', [wo.id]);
    if (!na || na.status !== 'planbaar') return 'planlink';
    if (na.wachtlijst_sinds && na.wachtlijst_gemeld_op && !wo.wachtlijst_gemeld_op) return null;
    if (!uit.achtergrond && (await beschikbareOpties(na)).length) return 'planlink';
    await q('UPDATE werkorders SET wachtlijst_sinds=COALESCE(wachtlijst_sinds, $2), wachtlijst_gemeld_op=NULL WHERE id=$1', [wo.id, nuMoment()]);
    return 'wacht';
  } finally { bezigMet.delete(wo.id); }
}

async function ronde(orgId, { aanleiding = 'uur', door = 'systeem' } = {}) {
  const begin = Date.now();
  let t = await bouwToestand(orgId);
  if (!t.d.aan) return { overgeslagen: 'uit' };
  // Zonder werkdagen in het rooster waarop de planner mag kiezen verandert er niets aan hoe de planner altijd werkte.
  if (!t.rooster_dagen) return { overgeslagen: 'geen rooster' };
  const teruggenomen = await neemTerug(t);
  if (teruggenomen.length) t = await bouwToestand(orgId);
  const c = await claudeKoppeling(), invoer = invoerVan(t);
  // Het kenmerk van de stand: verandert er niets (ook niet wie beslist of of hij zelf mag openzetten), dan is er niets te doen.
  const kenmerk = kenmerkVan({ invoer, zelf: t.d.zelf, claude: !!c.staatAan() });
  const [vorige] = await q('SELECT id, kenmerk FROM dynamiek_rondes WHERE organisatie_id=$1 ORDER BY id DESC LIMIT 1', [orgId]);
  // Dezelfde stand als de vorige keer: er is niets nieuws te beslissen (en Claude hoeft niet opnieuw gevraagd te worden).
  if (aanleiding !== 'hand' && !teruggenomen.length && vorige?.kenmerk === kenmerk) return { overgeslagen: 'ongewijzigd' };
  await zetOpWachtlijst(t);

  const teBeslissen = t.dagen.length > 0 && t.items.filter(it => !it.rit_id).length >= t.d.min_per_rit;
  let bron = 'geen', voorstel = { ritten: [], toelichting: uitleg(t) }, fout = null, model = null, tokens = null;
  if (teBeslissen) {
    if (c.staatAan()) {
      try {
        const antwoord = await c.vraag(invoer);
        voorstel = { ritten: antwoord.ritten || [], toelichting: String(antwoord.toelichting || '').slice(0, 600) };
        bron = 'claude'; model = antwoord.model || null; tokens = antwoord.tokens || null;
      } catch (e) {
        fout = String(e?.message || 'Claude gaf geen bruikbaar antwoord.').slice(0, 300);
      }
    }
    if (bron !== 'claude') { bron = 'regels'; voorstel = regelsVoorstel(t); }
  }
  const ritten = await voerUit(t, voorstel, { bron, zelf: t.d.zelf });
  const [rij_] = await q(
    `INSERT INTO dynamiek_rondes (organisatie_id, op, aanleiding, bron, model, kenmerk, invoer, ritten, teruggenomen, toelichting, fout, tokens, duur_ms, door)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [orgId, nuMoment(), ['uur', 'wijziging', 'hand'].includes(aanleiding) ? aanleiding : 'uur', bron, model, kenmerk, JSON.stringify(invoer), JSON.stringify(ritten), JSON.stringify(teruggenomen),
      voorstel.toelichting || null, fout, tokens ? JSON.stringify(tokens) : null, Date.now() - begin, door]);
  await q(`DELETE FROM dynamiek_rondes WHERE organisatie_id=$1 AND id < $2 - 500`, [orgId, rij_.id]);
  const tel = u => ritten.filter(r => r.uitkomst === u).length;
  return { ronde_id: rij_.id, bron, opengezet: tel('opengezet'), voorstellen: tel('voorstel'), afgekeurd: tel('afgekeurd'), teruggenomen: teruggenomen.length, fout };
}

/**
 * Kantoor keurt één voorstel uit de laatste ronde goed (als de planner niet zelf mag openzetten). Het voorstel wordt
 * opnieuw gecontroleerd tegen de stand van dit moment.
 */
export function keurVoorstelGoed(orgId, rondeId, index, door = 'kantoor') {
  const uit = rij.catch(() => {}).then(async () => {
    const [laatste] = await q('SELECT * FROM dynamiek_rondes WHERE organisatie_id=$1 ORDER BY id DESC LIMIT 1', [orgId]);
    if (!laatste || laatste.id !== Number(rondeId)) throw new Fout(409, 'Dit voorstel is verlopen: de planner heeft intussen opnieuw gekeken. Ververs het scherm.');
    const regel = laatste.ritten[Number(index)];
    if (!regel || regel.uitkomst !== 'voorstel') throw new Fout(409, 'Dit voorstel is al verwerkt.');
    const t = await bouwToestand(orgId);
    const [nieuw] = await voerUit(t, { ritten: [regel] }, { bron: laatste.bron === 'claude' ? 'claude' : 'regels', zelf: true, door });
    const bewaard = nieuw.uitkomst === 'opengezet' ? { ...regel, ...nieuw, goedgekeurd_door: door } : { ...regel, uitkomst: 'vervallen', waarom: nieuw.waarom };
    const ritten = laatste.ritten.map((r, i) => (i === Number(index) ? bewaard : r));
    await q('UPDATE dynamiek_rondes SET ritten=$2 WHERE id=$1', [laatste.id, JSON.stringify(ritten)]);
    if (nieuw.uitkomst !== 'opengezet') throw new Fout(409, `Dit voorstel kan niet meer: ${nieuw.waarom}.`);
    return bewaard;
  });
  rij = uit;
  return uit;
}

// ---- Voor het scherm en de aandachtslijst ----------------------------------------------------------------------
function standVan(t, r) {
  const eigen = t.items.filter(it => it.regio_id === r.id);
  if (!eigen.length) return { stand: 'rustig', stand_tekst: 'niemand wacht' };
  if (!r.tekort) {
    const rit = t.ritten.find(x => eigen.some(it => it.rit_id === x.id));
    return rit?.dynamisch ? { stand: 'rit', stand_tekst: `rit opengezet ${dagKort(rit.datum)}` } : { stand: 'past', stand_tekst: `past in de rit van ${dagKort(rit.datum)}` };
  }
  if (r.tekort >= t.d.min_per_rit) return { stand: 'genoeg', stand_tekst: t.dagen.length ? 'genoeg voor een rit' : 'genoeg voor een rit, maar geen vrije werkdag' };
  const nodig = t.d.min_per_rit - r.tekort;
  return r.oudste_wacht_dagen >= t.d.max_wacht_dagen ? { stand: 'te_lang', stand_tekst: `wacht te lang, nog ${nodig} nodig` } : { stand: 'tekort', stand_tekst: `nog ${nodig} nodig` };
}

/** Alles voor het scherm Dynamisch plannen (kantoor): de stand per regio, de vrije werkdagen, de open ritten en wat de planner deed. */
export async function overzichtDynamisch(orgId = 1) {
  const t = await bouwToestand(orgId), c = await claudeKoppeling();
  const monteurs = new Map((await q('SELECT id, naam FROM monteurs WHERE organisatie_id=$1', [orgId])).map(m => [m.id, m.naam]));
  const rondes = await q('SELECT id, op, aanleiding, bron, model, ritten, teruggenomen, toelichting, fout, door FROM dynamiek_rondes WHERE organisatie_id=$1 ORDER BY id DESC LIMIT 20', [orgId]);
  const [week] = await q(`SELECT count(*)::int AS n FROM ritten WHERE organisatie_id=$1 AND dynamisch AND datum BETWEEN $2 AND $3`, [orgId, t.vandaag, datumPlus(t.vandaag, 7)]);
  const aangekleed = r => ({ ...r, monteur_naam: monteurs.get(r.monteur_id) || `monteur ${r.monteur_id}`, regio_namen: namenVan(t, r.regio_ids || []), dag_tekst: r.datum ? dagKort(r.datum) : '' });
  const laatste = rondes[0];
  return {
    aan: t.d.aan, zelf: t.d.zelf, beslisser: c.staatAan() ? 'claude' : 'regels',
    regels: { min_per_rit: t.d.min_per_rit, dagen_vooraf: t.d.dagen_vooraf, dagen_vooruit: t.d.dagen_vooruit, max_wacht_dagen: t.d.max_wacht_dagen, combineer_km: t.d.combineer_km, reis_min: t.d.reis_min, tel_nieuw: t.d.tel_nieuw },
    venster: { eerste: t.eerste, laatste: t.laatste },
    rooster_dagen: t.rooster_dagen,
    tellers: { wachtend: t.items.length, in_beoordeling: t.items.filter(it => it.in_beoordeling).length + t.komend.length, tekort: t.items.filter(it => !it.rit_id).length, opengezet_week: week.n,
      // De oudste die nog niets kan kiezen; wie in een open rit past wacht alleen nog op zijn eigen keuze.
      oudste_wacht_dagen: t.items.filter(it => !it.rit_id).reduce((m, it) => Math.max(m, it.wacht_dagen), 0), buiten_regio: t.buiten_regio },
    regios: t.regios.map(r => ({ id: r.id, naam: r.naam, kleur: r.kleur, wachtend: r.wachtend, waarvan_in_beoordeling: r.waarvan_in_beoordeling, in_beoordeling: r.in_beoordeling, fast_lane: r.fast_lane, oudste_wacht_dagen: r.oudste_wacht_dagen,
      gedekt: r.gedekt, tekort: r.tekort, ...standVan(t, r) })),
    dagen: t.dagen.map(k => ({ datum: k.datum, dag_tekst: dagKort(k.datum), weekdag: k.weekdag, monteur_id: k.monteur_id, monteur_naam: k.monteur_naam, capaciteit: k.capaciteit, werk: k.werk })),
    ritten: t.ritten.map(r => ({ id: r.id, datum: r.datum, dag_tekst: dagKort(r.datum), monteur_id: r.monteur_id, monteur_naam: r.monteur_naam, regio_ids: r.regio_ids, regio_namen: namenVan(t, r.regio_ids) || 'alle regio\'s',
      stops: r.stops, capaciteit: r.capaciteit, dynamisch: r.dynamisch, opengezet_door: r.opengezet_door, reden: r.reden })),
    rondes: rondes.map(r => ({ id: r.id, op: r.op, op_tekst: momentTekst(r.op), aanleiding: r.aanleiding, bron: r.bron, model: r.model, toelichting: r.toelichting, fout: r.fout, door: r.door,
      ritten: (r.ritten || []).map(aangekleed), teruggenomen: (r.teruggenomen || []).map(aangekleed) })),
    voorstellen: laatste ? (laatste.ritten || []).map((r, index) => ({ ...aangekleed(r), ronde_id: laatste.id, index })).filter(r => r.uitkomst === 'voorstel') : [],
  };
}

/** Punten voor de aandachtslijst (src/operatie.js). Lege lijst als het dynamisch openzetten uit staat of er niets speelt. */
export async function aandachtDynamisch(orgId = 1) {
  const t = await bouwToestand(orgId);
  if (!t.d.aan || !t.rooster_dagen) return [];
  const punten = [], naar = { tab: 'dynamisch' };
  const tekort = t.items.filter(it => !it.rit_id).length;
  if (tekort >= t.d.min_per_rit && !t.dagen.length) punten.push({ ernst: 'gewoon', soort: 'dynamisch_dagen', tekst: `Er wachten ${tekort} werkorders op een rit, maar tot en met ${dagKort(t.laatste)} is er geen vrije werkdag meer in het rooster.`, naar });
  for (const r of t.regios) {
    if (r.tekort > 0 && r.tekort < t.d.min_per_rit && r.oudste_wacht_dagen >= t.d.max_wacht_dagen) {
      punten.push({ ernst: 'gewoon', soort: 'dynamisch_wacht', tekst: `In ${r.naam} ${r.tekort === 1 ? 'wacht 1 klant' : `wachten ${r.tekort} klanten`} al ${r.oudste_wacht_dagen} dagen; dat is te weinig voor een rit (minimaal ${t.d.min_per_rit}). Zet zelf een rit open of combineer met een andere regio.`, naar });
    }
  }
  if (t.buiten_regio) punten.push({ ernst: 'laag', soort: 'dynamisch_buiten', tekst: `${t.buiten_regio === 1 ? '1 wachtende valt' : `${t.buiten_regio} wachtenden vallen`} buiten alle regio's; daar zet de planner geen rit voor open.`, naar });
  // Een rit die de planner opende en die vlak voor het sluiten nog onder het minimum zit: kantoor beslist of hij doorgaat.
  const morgen = datumPlus(t.vandaag, 1);
  for (const r of t.ritten.filter(x => x.dynamisch && x.datum <= morgen && x.stops < t.d.min_per_rit)) {
    punten.push({ ernst: 'laag', soort: 'dynamisch_mager', tekst: `De rit van ${dagKort(r.datum)} (${namenVan(t, r.regio_ids)}) heeft ${r.stops === 1 ? '1 stop' : `${r.stops} stops`}, minder dan het minimum van ${t.d.min_per_rit}.`, naar: { tab: 'planning', datum: r.datum } });
  }
  const [laatste] = await q('SELECT fout, op FROM dynamiek_rondes WHERE organisatie_id=$1 ORDER BY id DESC LIMIT 1', [orgId]);
  if (laatste?.fout) punten.push({ ernst: 'laag', soort: 'dynamisch_claude', tekst: `Claude gaf ${momentTekst(laatste.op)} geen voorstel (${laatste.fout}); de planner besliste zelf met de ingebouwde regels.`, naar });
  return punten;
}
