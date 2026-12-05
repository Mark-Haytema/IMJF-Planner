// Koppelingen met diensten buiten de planner (WATI, Moneybird, Aircall, Wilmar): de gegevens die kantoor bij
// Instellingen > Koppelingen invult, veilig bewaard, en de verbindingstest. De beschrijving per dienst (velden, welke
// geheim zijn, hoe je test) staat in src/integraties/beschrijvingen.js.
//
//   laadKoppelingen()                   bij het starten (src/server.js) en na elke wijziging: de geheugenkopie bijwerken
//   standUitScherm(dienst)              de stand die in het scherm is gekozen, of null (dan beslist de omgeving)
//   waardenVan(dienst)                  -> { waarden: { veld: waarde }, bron: { veld: 'scherm'|'omgeving'|'standaard'|null }, modus }
//   overzicht(dienst?)                  wat het scherm te zien krijgt: NOOIT een geheim, alleen "ingesteld" en de laatste 4 tekens
//   bewaarKoppeling(dienst, invoer, door)  invoer = { stand?, velden?: { naam: waarde }, geheimen?: { naam: waarde } }
//   verwijderGeheimen(dienst, door)
//   testKoppeling(dienst, door)         -> { ok, melding, ... } alleen leesverzoeken, tijdslimiet 10 seconden
//   controleerAdres(url)                https, geen adres in het eigen netwerk (gooit een Fout met een melding)
//   wisGeheimen(tekst, dienst)          haalt bekende geheime waarden en wat erop lijkt uit een tekst (voor logs en meldingen)
//
// Waar een waarde vandaan komt: wat in het scherm is ingevuld gaat vóór de omgeving van de server (WATI_API_URL enz.).
// Per dienst wordt niet gemengd voor wat geheim is: staat er in het scherm een (leesbaar) geheim, dan gelden de geheimen en
// het adres uit het scherm ("modus scherm"); anders alleen die uit de omgeving ("modus omgeving"). Zo kan niemand via het
// scherm een adres invullen waar dan een sleutel uit de omgeving naartoe gaat. Gewone velden (administratie, kanaal) mogen
// altijd uit het scherm komen.
//
// Eén proces: de geheugenkopie wordt bij het starten geladen en na elke wijziging via deze module bijgewerkt. Draaien er
// ooit meer processen, laad dan ook periodiek opnieuw (laadKoppelingen is goedkoop).
import dns from 'node:dns/promises';
import net from 'node:net';
import { q, tx } from './db.js';
import { Fout } from './auth.js';
import { versleutel, ontsleutel } from './geheimen.js';
import { BESCHRIJVINGEN, KOPPELBARE_DIENSTEN, TestFout } from './integraties/beschrijvingen.js';
import { STANDEN, zonderGeheimen, logAanroep, zetStandBron } from './integraties/gedeeld.js';
import { nuMoment } from './tijd.js';

const geheugen = new Map(); // dienst -> { stand, velden, geheimen: { veld: waarde }, onleesbaar: [veld], geheim_gewijzigd, bijgewerkt_op, bijgewerkt_door, laatste_test }
const context = (dienst, veld) => `koppeling:${dienst}:${veld}`;
const TIJDSLIMIET_MS = 10_000;

export const beschrijving = dienst => (Object.hasOwn(BESCHRIJVINGEN, dienst) ? BESCHRIJVINGEN[dienst] : null);

/** Of adressen op het eigen netwerk (en http) mogen: alleen voor tests met een nepdienst, nooit in productie. */
export const testAdressen = () => process.env.NODE_ENV !== 'production' && (process.env.NODE_ENV === 'test' || process.env.KOPPELINGEN_TESTADRESSEN === '1');

// ---- Laden ----------------------------------------------------------------------------------------------------
function rijNaarGeheugen(r) {
  const geheimen = {}, onleesbaar = [];
  for (const [veld, opgeslagen] of Object.entries(r.geheimen || {})) {
    const w = ontsleutel(opgeslagen, context(r.dienst, veld));
    if (w == null) onleesbaar.push(veld); else geheimen[veld] = w;
  }
  return { stand: r.stand || null, velden: r.velden || {}, geheimen, onleesbaar, geheim_gewijzigd: r.geheim_gewijzigd || {}, bijgewerkt_op: r.bijgewerkt_op, bijgewerkt_door: r.bijgewerkt_door, laatste_test: r.laatste_test || null };
}

export async function laadKoppelingen(dienst = null) {
  const rijen = await q(`SELECT * FROM koppelingen ${dienst ? 'WHERE dienst=$1' : ''}`, dienst ? [dienst] : []);
  if (dienst) geheugen.delete(dienst); else geheugen.clear();
  for (const r of rijen) geheugen.set(r.dienst, rijNaarGeheugen(r));
  const kapot = [...geheugen].filter(([, g]) => g.onleesbaar.length).map(([d]) => d);
  // Alleen de namen van de diensten, nooit een waarde.
  if (kapot.length && !dienst) console.warn(`Koppelingen: bewaarde sleutels van ${kapot.join(', ')} zijn niet te lezen (andere GEHEIMEN_SLEUTEL?). Vul ze opnieuw in bij Instellingen > Koppelingen.`);
  return geheugen.size;
}

export const standUitScherm = dienst => geheugen.get(dienst)?.stand || null;
zetStandBron(standUitScherm);

const omgeving = naam => (naam ? String(process.env[naam] ?? '').trim() || null : null);

/** De waarden waarmee de koppeling werkt, en waar elke waarde vandaan komt. Zie de uitleg bovenaan. */
export function waardenVan(dienst) {
  const b = beschrijving(dienst);
  if (!b) return { waarden: {}, bron: {}, modus: 'omgeving' };
  const g = geheugen.get(dienst);
  const modus = g && Object.keys(g.geheimen).length ? 'scherm' : 'omgeving';
  const waarden = {}, bron = {};
  for (const v of b.velden) {
    let w = null, van = null;
    if (v.geheim) {
      if (modus === 'scherm') { w = g.geheimen[v.naam] ?? null; van = w != null ? 'scherm' : null; }
      else { w = omgeving(v.omgeving); van = w != null ? 'omgeving' : null; }
    } else if (v.soort === 'adres') {
      const scherm = modus === 'scherm' && (!v.vast || testAdressen()) ? g?.velden?.[v.naam] : null;
      if (scherm) { w = scherm; van = 'scherm'; } else if (omgeving(v.omgeving)) { w = omgeving(v.omgeving); van = 'omgeving'; } else if (v.standaard) { w = v.standaard; van = 'standaard'; }
    } else {
      const scherm = g?.velden?.[v.naam];
      if (scherm != null && scherm !== '') { w = scherm; van = 'scherm'; } else if (omgeving(v.omgeving)) { w = omgeving(v.omgeving); van = 'omgeving'; }
    }
    waarden[v.naam] = w; bron[v.naam] = van;
  }
  return { waarden, bron, modus };
}

/** Haalt de geheime waarden van een dienst (en wat op een sleutel lijkt) uit een tekst. */
export function wisGeheimen(tekst, dienst, { extra = [], patronen = true } = {}) {
  let t = String(tekst ?? '');
  const b = beschrijving(dienst);
  const bekend = [...extra];
  if (b) {
    const { waarden } = waardenVan(dienst);
    for (const v of b.velden) if (v.geheim && waarden[v.naam]) bekend.push(waarden[v.naam]);
    if (b.velden.some(v => v.naam === 'api_id')) bekend.push(Buffer.from(`${waarden.api_id}:${waarden.api_token}`).toString('base64'));
  }
  for (const w of bekend.filter(w => w && String(w).length >= 4).sort((x, y) => y.length - x.length)) t = t.split(String(w)).join('[weg]');
  // patronen: ook wat op een sleutel, e-mailadres of nummer lijkt (voor tekst van buiten). Onze eigen meldingen niet,
  // want daar zou "Sleutel geweigerd" door onherkenbaar worden.
  return patronen ? zonderGeheimen(t) : t;
}

// ---- Adressen controleren ------------------------------------------------------------------------------------
const intern = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) intern.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32]]) intern.addSubnet(a, n, 'ipv6');

/** Of een IP-adres in het eigen netwerk ligt (localhost, privé, link-local, ...). */
export function isInternIp(ip) {
  const s = String(ip).replace(/^\[|\]$/g, '').toLowerCase();
  const gemapt = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (gemapt) return intern.check(gemapt[1], 'ipv4');
  const soort = net.isIP(s);
  if (soort === 4) return intern.check(s, 'ipv4');
  if (soort === 6) return intern.check(s, 'ipv6') || /^::ffff:/.test(s);
  return false;
}
const interneNaam = host => host === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa|intranet)$/.test(host) || (!net.isIP(host) && !host.includes('.'));

/** Controleert een adres dat kantoor invult. Geeft het adres netjes terug (zonder / aan het eind); gooit een Fout. */
export function controleerAdres(waarde) {
  const test = testAdressen();
  let u;
  try { u = new URL(String(waarde || '').trim()); } catch { throw Object.assign(new Fout(400, 'Vul een volledig adres in, dat begint met https://.'), { veld: 'adres' }); }
  const fout = m => Object.assign(new Fout(400, m), { veld: 'adres' });
  if (u.protocol !== 'https:' && !(test && u.protocol === 'http:')) throw fout('Alleen een beveiligd adres (https://) is toegestaan.');
  if (u.username || u.password) throw fout('Zet geen gebruikersnaam of wachtwoord in het adres; daar zijn de velden hieronder voor.');
  if (u.search || u.hash) throw fout('Het adres mag geen ? of # bevatten.');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!test) {
    if (interneNaam(host) || isInternIp(host)) throw fout('Dit adres hoort bij een eigen of intern netwerk. Vul het adres van de dienst op internet in.');
    if (u.port && u.port !== '443') throw fout('Gebruik het gewone https-adres, zonder ander poortnummer.');
  }
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

/** Vlak voor een verzoek: wijst de naam (nu) naar een intern adres? Dan niet. Gooit een TestFout. */
export async function controleerBestemming(url) {
  if (testAdressen()) return;
  const u = new URL(url);
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (u.protocol !== 'https:' || interneNaam(host) || isInternIp(host)) throw new TestFout('Dit adres is niet toegestaan (alleen https, niet in het eigen netwerk).');
  if (net.isIP(host)) return;
  let adressen;
  try { adressen = await dns.lookup(host, { all: true, verbatim: true }); } catch { throw new TestFout('Dienst niet bereikbaar: de naam van het adres bestaat niet.'); }
  if (!adressen.length || adressen.some(a => isInternIp(a.address))) throw new TestFout('Dit adres wijst naar een eigen of intern netwerk en is daarom niet toegestaan.');
}

// ---- Het overzicht voor het scherm -----------------------------------------------------------------------------
const laatsteVier = w => (w && String(w).length >= 12 ? String(w).slice(-4) : null);
const nodigVoorTest = v => v.verplicht && !v.na_test;

function toestand(dienst) {
  const b = beschrijving(dienst), g = geheugen.get(dienst), { waarden } = waardenVan(dienst);
  const mist = b.velden.filter(v => v.verplicht && !waarden[v.naam]);
  const t = g?.laatste_test;
  if (mist.length) return { toestand: 'niet_ingesteld', tekst: 'Niet ingesteld', mist: mist.map(v => v.label) };
  if (!t) return { toestand: 'niet_getest', tekst: 'Ingesteld, niet getest' };
  if (t.ok) return { toestand: 'werkt', tekst: 'Werkt', op: t.op };
  if (t.code === 'geweigerd') return { toestand: 'geweigerd', tekst: 'Sleutel geweigerd', op: t.op };
  return { toestand: 'fout', tekst: 'Test mislukt', op: t.op };
}

function standVan(dienst) {
  const s = standUitScherm(dienst);
  if (s) return { stand: s, bron: 'scherm' };
  if (dienst === 'wati') return { stand: 'echt', bron: 'standaard' }; // WATI stond altijd aan zodra er gegevens zijn
  const env = String(process.env[`INTEGRATIE_${dienst.toUpperCase()}`] || '').trim().toLowerCase();
  return STANDEN.includes(env) ? { stand: env, bron: 'omgeving' } : { stand: 'uit', bron: 'standaard' };
}

export async function overzicht() {
  const wijzigingen = await q(`SELECT dienst, op, wat, velden, door FROM koppeling_wijzigingen WHERE id IN (
                                 SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY dienst ORDER BY id DESC) AS n FROM koppeling_wijzigingen) x WHERE n <= 5)
                               ORDER BY id DESC`);
  return KOPPELBARE_DIENSTEN.map(dienst => {
    const b = BESCHRIJVINGEN[dienst], g = geheugen.get(dienst), { waarden, bron, modus } = waardenVan(dienst);
    const velden = b.velden.map(v => {
      const uit = { naam: v.naam, label: v.label, soort: v.geheim ? 'geheim' : v.soort || 'tekst', geheim: !!v.geheim, verplicht: !!v.verplicht, na_test: !!v.na_test, vast: !!v.vast && !testAdressen(),
        voorbeeld: v.voorbeeld || v.standaard || null, hulp: v.hulp || null, bron: bron[v.naam], omgeving: v.omgeving || null };
      if (v.geheim) {
        // Nooit de waarde: alleen of hij er is, de laatste vier tekens (bij een lange waarde) en wie hem wanneer wijzigde.
        Object.assign(uit, { ingesteld: !!waarden[v.naam], laatste4: laatsteVier(waarden[v.naam]), onleesbaar: !!g?.onleesbaar.includes(v.naam),
          in_scherm: !!g?.geheimen[v.naam], gewijzigd: g?.geheim_gewijzigd?.[v.naam] || null });
      } else {
        uit.waarde = waarden[v.naam];
        uit.in_scherm = g?.velden?.[v.naam] ?? null; // wat in het scherm staat, ook als het (nog) niet geldt
      }
      return uit;
    });
    const s = standVan(dienst);
    return {
      dienst, naam: b.naam, wat: b.wat, nu_al: b.nu_al, test_uitleg: b.test_uitleg, echt_gebouwd: !!b.echt_gebouwd,
      standen: b.echt_gebouwd ? STANDEN : STANDEN.filter(x => x !== 'echt'),
      stand: s.stand, stand_bron: s.bron, modus, velden, ...toestand(dienst),
      onleesbaar: !!g?.onleesbaar.length,
      laatste_test: g?.laatste_test || null, bijgewerkt_op: g?.bijgewerkt_op || null, bijgewerkt_door: g?.bijgewerkt_door || null,
      wijzigingen: wijzigingen.filter(w => w.dienst === dienst).map(({ dienst: _d, ...w }) => w),
    };
  });
}

// ---- Opslaan ---------------------------------------------------------------------------------------------------
const veldFout = (veld, m) => Object.assign(new Fout(400, m), { veld });

function schoonVeld(v, ruw) {
  const w = String(ruw ?? '').trim();
  if (w === '') return null;
  if (w.length > 300) throw veldFout(v.naam, 'Dit is te lang (hooguit 300 tekens).');
  if (v.soort === 'adres') {
    if (v.vast && !testAdressen()) throw veldFout(v.naam, 'Dit adres staat vast en kan niet worden gewijzigd.');
    return controleerAdres(w);
  }
  if (v.soort === 'getal') { if (!/^\d{1,12}$/.test(w)) throw veldFout(v.naam, 'Vul alleen cijfers in.'); return w; }
  if (v.soort === 'telefoon') { const c = w.replace(/[\s()+-]/g, ''); if (!/^\d{8,15}$/.test(c)) throw veldFout(v.naam, 'Vul het nummer in met landcode, alleen cijfers (bijvoorbeeld 31201234567).'); return c; }
  if (v.soort === 'keuze') { if (!/^[A-Za-z0-9_-]{1,40}$/.test(w)) throw veldFout(v.naam, 'Kies een waarde uit de lijst.'); return w; }
  if (/[\u0000-\u001f\u007f<>]/.test(w)) throw veldFout(v.naam, 'Hier staan tekens in die niet zijn toegestaan.');
  return w;
}

function schoonGeheim(dienst, v, ruw) {
  let w = String(ruw ?? '').trim();
  if (dienst === 'wati' && v.naam === 'token') w = w.replace(/^Bearer\s+/i, '');
  if (w.length < 4) throw veldFout(v.naam, 'Dit is te kort voor een sleutel.');
  if (w.length > 4000) throw veldFout(v.naam, 'Dit is te lang voor een sleutel.');
  if (/[\s\u0000-\u001f\u007f]/.test(w)) throw veldFout(v.naam, 'Een sleutel bevat geen spaties of regeleinden. Plak alleen de sleutel zelf.');
  return w;
}

async function logWijziging(vraag, dienst, wat, velden, door) {
  await vraag('INSERT INTO koppeling_wijzigingen (op, dienst, wat, velden, door) VALUES ($1,$2,$3,$4,$5)', [nuMoment(), dienst, wat, velden, door]);
}

function eisDienst(dienst) {
  const b = beschrijving(dienst);
  if (!b) throw new Fout(404, 'Onbekende koppeling');
  return b;
}

export async function bewaarKoppeling(dienst, invoer = {}, door = 'onbekend') {
  const b = eisDienst(dienst);
  const nieuweStand = invoer.stand === undefined ? undefined : invoer.stand === null || invoer.stand === '' ? null : String(invoer.stand);
  if (nieuweStand && !STANDEN.includes(nieuweStand)) throw veldFout('stand', 'Kies uit, nagebootst of echt.');
  if (nieuweStand === 'echt' && !b.echt_gebouwd) throw veldFout('stand', `De echte uitwisseling met ${b.naam} is nog niet gebouwd. Kies uit of nagebootst; de sleutel bewaren en testen werkt wel.`);
  const velden = {}, geheimen = {};
  for (const [naam, ruw] of Object.entries(invoer.velden || {})) {
    const v = b.velden.find(x => x.naam === naam && !x.geheim);
    if (!v) throw new Fout(400, `Onbekend veld: ${String(naam).slice(0, 40)}`);
    velden[naam] = schoonVeld(v, ruw);
  }
  for (const [naam, ruw] of Object.entries(invoer.geheimen || {})) {
    const v = b.velden.find(x => x.naam === naam && x.geheim);
    if (!v) throw new Fout(400, `Onbekend veld: ${String(naam).slice(0, 40)}`);
    if (ruw == null || String(ruw).trim() === '') continue; // leeg = ongewijzigd laten
    geheimen[naam] = schoonGeheim(dienst, v, ruw);
  }
  const op = nuMoment();
  await tx(async vraag => {
    await vraag('INSERT INTO koppelingen (dienst) VALUES ($1) ON CONFLICT (dienst) DO NOTHING', [dienst]);
    const [rij] = await vraag('SELECT * FROM koppelingen WHERE dienst=$1 FOR UPDATE', [dienst]);
    const gewijzigd = [];
    const nieuwVelden = { ...(rij.velden || {}) };
    for (const [k, w] of Object.entries(velden)) {
      if ((nieuwVelden[k] ?? null) === w) continue;
      if (w == null) delete nieuwVelden[k]; else nieuwVelden[k] = w;
      gewijzigd.push(k);
    }
    const nieuwGeheimen = { ...(rij.geheimen || {}) }, nieuwGewijzigd = { ...(rij.geheim_gewijzigd || {}) };
    const oud = geheugen.get(dienst)?.geheimen || {};
    for (const [k, w] of Object.entries(geheimen)) {
      if (oud[k] === w) continue; // dezelfde sleutel nog eens geplakt: niets te doen
      nieuwGeheimen[k] = versleutel(w, context(dienst, k));
      nieuwGewijzigd[k] = { op: op.toISOString(), door };
      gewijzigd.push(k);
    }
    const standAnders = nieuweStand !== undefined && (rij.stand || null) !== nieuweStand;
    if (standAnders) gewijzigd.push('stand');
    if (!gewijzigd.length) return;
    // Een andere sleutel of een ander adres: de vorige test zegt daar niets meer over.
    const opnieuwTesten = gewijzigd.some(k => k === 'adres' || Object.hasOwn(geheimen, k));
    await vraag(`UPDATE koppelingen SET velden=$2, geheimen=$3, geheim_gewijzigd=$4, stand=$5, bijgewerkt_op=$6, bijgewerkt_door=$7 ${opnieuwTesten ? ', laatste_test=NULL' : ''} WHERE dienst=$1`,
      [dienst, nieuwVelden, nieuwGeheimen, nieuwGewijzigd, standAnders ? nieuweStand : rij.stand, op, door]);
    await logWijziging(vraag, dienst, 'opgeslagen', gewijzigd, door);
  });
  await laadKoppelingen(dienst);
}

export async function verwijderGeheimen(dienst, door = 'onbekend') {
  const b = eisDienst(dienst);
  const [rij] = await q('SELECT geheimen FROM koppelingen WHERE dienst=$1', [dienst]);
  const velden = Object.keys(rij?.geheimen || {});
  if (!velden.length) throw new Fout(409, `Er is in het scherm geen sleutel van ${b.naam} bewaard.`);
  await tx(async vraag => {
    await vraag(`UPDATE koppelingen SET geheimen='{}'::jsonb, geheim_gewijzigd='{}'::jsonb, laatste_test=NULL, bijgewerkt_op=$2, bijgewerkt_door=$3 WHERE dienst=$1`, [dienst, nuMoment(), door]);
    await logWijziging(vraag, dienst, 'sleutel verwijderd', velden, door);
  });
  await laadKoppelingen(dienst);
}

// ---- Testen ----------------------------------------------------------------------------------------------------
const UITLEG_STATUS = s => (s === 401 || s === 403 ? `Sleutel geweigerd (${s})` : s === 404 ? 'Adres niet gevonden bij de dienst (404). Controleer het API-adres.'
  : s === 429 ? 'De dienst vraagt om even te wachten (429). Probeer het over een minuut opnieuw.' : s >= 500 ? `Storing bij de dienst (${s}). Probeer het later opnieuw.` : `Onverwacht antwoord van de dienst (${s}).`);

/** Een verzoek naar de dienst: adres gecontroleerd, geen doorsturen, één tijdslimiet voor de hele test. */
function maakHaal(signaal) {
  return async (url, { method = 'GET', headers = {}, body, mag404 = false, mag403 = false } = {}) => {
    await controleerBestemming(url);
    let r;
    try {
      r = await fetch(url, { method, headers, body, redirect: 'manual', signal: signaal });
    } catch (e) {
      if (signaal.aborted || e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new TestFout('Dienst antwoordt niet binnen 10 seconden.', 'onbereikbaar');
      throw new TestFout('Dienst niet bereikbaar.', 'onbereikbaar');
    }
    if (r.status >= 300 && r.status < 400) throw new TestFout(`De dienst stuurt door naar een ander adres (${r.status}). Controleer het API-adres.`);
    if ((r.status === 404 && mag404) || (r.status === 403 && mag403)) return { status: r.status, json: null };
    if (!r.ok) throw new TestFout(UITLEG_STATUS(r.status), r.status === 401 || r.status === 403 ? 'geweigerd' : 'fout');
    const tekst = await r.text();
    let json = null;
    if (tekst.trim()) { try { json = JSON.parse(tekst); } catch { throw new TestFout('Onverwacht antwoord van de dienst (geen JSON). Controleer het API-adres.'); } }
    return { status: r.status, json };
  };
}

export async function testKoppeling(dienst, door = 'onbekend') {
  const b = eisDienst(dienst);
  const { waarden } = waardenVan(dienst);
  const mist = b.velden.filter(v => nodigVoorTest(v) && !waarden[v.naam]);
  if (mist.length) throw new Fout(409, `Vul eerst in: ${mist.map(v => v.label.toLowerCase()).join(', ')}.`);
  const begin = performance.now();
  const signaal = AbortSignal.timeout(TIJDSLIMIET_MS);
  let uit;
  try {
    uit = await b.test({ waarden: { ...waarden }, haal: maakHaal(signaal) });
  } catch (e) {
    uit = e instanceof TestFout ? { ok: false, melding: e.message, code: e.code }
      : signaal.aborted ? { ok: false, melding: 'Dienst antwoordt niet binnen 10 seconden.', code: 'onbereikbaar' }
        : { ok: false, melding: `Testen is niet gelukt: ${wisGeheimen(e?.message, dienst)}`.slice(0, 200), code: 'fout' };
  }
  // Wat bewaard en getoond wordt komt uit onze eigen teksten; voor de zekerheid toch langs de wisser.
  const t = { op: nuMoment().toISOString(), ok: !!uit.ok, melding: wisGeheimen(uit.melding, dienst, { patronen: false }).slice(0, 300), code: uit.ok ? null : uit.code || 'fout', door, extra: uit.extra || null };
  await q(`INSERT INTO koppelingen (dienst, laatste_test) VALUES ($1, $2) ON CONFLICT (dienst) DO UPDATE SET laatste_test=$2`, [dienst, t]);
  await logAanroep({ dienst, wat: 'verbindingstest', stand: 'echt', uitkomst: t.ok ? 'gelukt' : 'mislukt', duur_ms: Math.round(performance.now() - begin), fout: t.ok ? null : t.code });
  await laadKoppelingen(dienst);
  return t;
}
