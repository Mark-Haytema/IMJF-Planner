// De bron van tickets voor "Nieuw binnen" (0.16): werkorders die in het portaal zijn aangemaakt en die kantoor
// nog moet beoordelen. Dit bestand is de enige naad tussen de planner en het portaal voor dat onderdeel: het scherm en
// de API (src/routes/beheer5.js) kennen alleen de functies hieronder, niet waar de tickets vandaan komen.
//
//   nieuweTickets(door)          -> lijst van tickets die beoordeeld moeten worden
//   ticket(id, door)             -> één ticket (ook als het al is beoordeeld), of null
//   keurGoed(id, besluit, door)  -> legt de goedkeuring vast bij de bron
//   wijsAf(id, reden, door)      -> legt de afwijzing vast bij de bron
//   foto(id, nr, door)           -> één foto van een ticket ({ type, data }), of null; alleen de bron 'portaal' heeft dit nodig
//
// `door` is wie er in de planner handelt: { naam, email } van de ingelogde kantoorgebruiker (een losse naam mag ook).
//
// Welke uitvoering erachter zit bepaalt de omgevingsvariabele PORTAAL_BRON:
//   eigen       (standaard sinds v2, als PORTAAL_BRON niet of leeg is gezet) de eigen aanvragen van Portaal v2 (tabel
//               `aanvragen`, src/aanvragen.js) met status 'nieuw'; besluiten lopen via src/aanvragen.js (zie verderop)
//   uit         het onderdeel bestaat niet: geen blok op het startscherm, tellers op 0
//   nagebootst  een eigen tabel `proeftickets`, gevuld met verzonnen tickets door `npm run proeftickets`
//   portaal     het echte (oude) portaal, via de API onder <PORTAAL_API_URL>/api/planner (zie verderop)
// docker-compose.yml en docker-compose.lokaal.yml zetten PORTAAL_BRON op `eigen` zolang daar niets anders is ingesteld.
//
// Een ticket heeft deze vorm; dit is de afspraak tussen de twee programma's:
//   { id, nummer, binnen: ISO-tijd, bron: 'klant'|'partner'|'kantoor', partner: tekst|null,
//     soort: 'op_locatie'|'ophalen'|'afleveren'|'werkplaats',
//     klant: { naam, email, telefoon, zakelijk: bool }, adres: { straat, huisnummer, postcode, plaats },
//     fietsen: [ { merk, model, type, klacht } ], fotos: [ url ], instructies: tekst|null (intern, voor de monteur),
//     duur_min: getal|null, prijsindicatie_cent: getal|null, abonnement: tekst|null, fast_lane: bool,
//     whatsapp_toestemming: bool, taal: 'nl'|'en' }
// Daarbij geeft de bron de stand mee: status 'nieuw' | 'goedgekeurd' | 'afwachting' | 'afgewezen'.
// `id` is voor de planner een ondoorzichtige sleutel (tekst of getal); `nummer` is het werkordernummer dat mensen zien
// en wordt de referentie van de werkorder in de planner. `adres` mag ook `lat` en `lon` bevatten; dan zoekt de planner
// het adres niet zelf op.
//
// Het besluit dat keurGoed meekrijgt:
//   { wijze: 'inplannen'|'klant_kiest'|'afwachting'|'zonder_planning',
//     datum?, tijdvak?, tijdvak_van?, tijdvak_tot?,   bij inplannen: wat kantoor koos (tijden als 'UU:MM')
//     werksoort?, duur_min?,                          bij inplannen en klant_kiest
//     reden?, toelichting?,                           bij afwachting: een code uit AFWACHTING_REDENEN en vrije tekst
//     werkorder?: { id, extern_ref, plan_url } }      de werkorder die de planner ervoor heeft aangemaakt
//
// DE UITVOERING 'portaal'
// Dezelfde functies, via de API van het portaal. Instellingen:
//   PORTAAL_API_URL       het adres van het portaal, bijvoorbeeld https://portal.ikmaakjefiets.nl
//   PORTAAL_API_SLEUTEL   de gedeelde sleutel (in het portaal: PLANNER_API_KEY); blijft op de server
//   PORTAAL_GEBRUIKER     e-mailadres waarmee gehandeld wordt als de ingelogde gebruiker er geen heeft (wie met het
//                         gedeelde ADMIN_PASSWORD inlogt), en voor wat zonder gebruiker gebeurt (de teller in het menu)
// Elke aanroep stuurt de sleutel mee en, in de kop X-Planner-Gebruiker, het e-mailadres van wie handelt. Het portaal
// laat alleen een actieve beheerder of moderator toe en schrijft het besluit op diens naam in zijn logboek.
//   nieuweTickets  GET   /api/planner/tickets
//   ticket         GET   /api/planner/tickets/:id
//   foto           GET   /api/planner/tickets/:id/fotos/:nr
//   keurGoed       POST  /api/planner/tickets/:id/goedkeuren   met het besluit
//   wijsAf         POST  /api/planner/tickets/:id/afwijzen     met { reden }
// De beslissing wordt door het portaal UITGEVOERD, zoals altijd: Wilmar, de e-mail over de reparatie en het logboek van
// het portaal blijven daar. De planner regelt alleen de afspraak (werkorder, rit, berichten over de afspraak).
// Het portaal weigert een ticket dat al is beoordeeld (409) en meldt bij goedkeuren NIET zelf nog een werkorder bij de
// planner aan: die staat er dan al (besluit.werkorder). De status van de afspraak gaat terug via meldPortaal
// (src/berichten.js) naar <portaal>/api/planner/status.
import { q, organisatie } from './db.js';
import { Fout } from './auth.js';
import { nuMoment, datumTekst } from './tijd.js';
import { AFWACHTING_REDENEN, haalAanvraag, zetStatus, schrijfLog } from './aanvragen.js';
import { haalBijlage } from './opslag.js';

/** De redenen voor "In afwachting": een vaste lijst, met vrije toelichting erbij (staat sinds v2 in src/aanvragen.js). */
export { AFWACHTING_REDENEN };

const SOORTEN = ['op_locatie', 'ophalen', 'afleveren', 'werkplaats'];
const tekst = (v, max = 500) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const getal = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));

/** Welke bron staat aan? Alles wat geen bekende waarde is telt als 'uit'. */
export function bronNaam() {
  const b = String(process.env.PORTAAL_BRON ?? '').trim().toLowerCase();
  if (!b) return 'eigen';
  return ['eigen', 'nagebootst', 'portaal'].includes(b) ? b : 'uit';
}

/** Brengt een ticket van welke bron ook in de afgesproken vorm, zodat de rest van de planner op de velden kan rekenen. */
export function normaliseer(t, id = t.id, status = t.status) {
  const klant = t.klant || {}, adres = t.adres || {};
  return {
    id, nummer: String(t.nummer ?? id), status: ['nieuw', 'goedgekeurd', 'afwachting', 'afgewezen'].includes(status) ? status : 'nieuw',
    binnen: t.binnen ? new Date(t.binnen).toISOString() : null,
    bron: ['klant', 'partner', 'kantoor'].includes(t.bron) ? t.bron : 'klant', partner: tekst(t.partner, 120),
    soort: SOORTEN.includes(t.soort) ? t.soort : 'op_locatie',
    klant: { naam: tekst(klant.naam, 200) || '', email: tekst(klant.email, 200), telefoon: tekst(klant.telefoon, 40), zakelijk: !!klant.zakelijk },
    adres: {
      straat: tekst(adres.straat, 200), huisnummer: tekst(adres.huisnummer, 20), postcode: tekst(adres.postcode, 10), plaats: tekst(adres.plaats, 120),
      ...(adres.lat != null && adres.lon != null ? { lat: Number(adres.lat), lon: Number(adres.lon) } : {}),
    },
    fietsen: (Array.isArray(t.fietsen) ? t.fietsen : []).slice(0, 20).map(f => ({ merk: tekst(f?.merk, 80), model: tekst(f?.model, 80), type: tekst(f?.type, 80), klacht: tekst(f?.klacht, 2000) })),
    fotos: (Array.isArray(t.fotos) ? t.fotos : []).slice(0, 30).map(String),
    instructies: tekst(t.instructies, 2000), duur_min: getal(t.duur_min), prijsindicatie_cent: getal(t.prijsindicatie_cent),
    abonnement: tekst(t.abonnement, 120), fast_lane: !!t.fast_lane, whatsapp_toestemming: t.whatsapp_toestemming !== false,
    taal: t.taal === 'en' ? 'en' : 'nl',
  };
}

// ---- Uitvoering: nagebootst -------------------------------------------------------------------------
const alsId = id => (/^\d{1,9}$/.test(String(id)) ? Number(id) : null);
const uitRij = rij => normaliseer(rij.gegevens, rij.id, rij.status);

const naamVan = door => String((door && typeof door === 'object' ? door.naam : door) || 'kantoor').slice(0, 80);

async function beslis(id, status, besluit, door) {
  const nr = alsId(id);
  const [rij] = nr ? await q(
    `UPDATE proeftickets SET status=$2, besluit=$3, beslist_op=$4, beslist_door=$5, werkorder_id=$6 WHERE id=$1 AND status='nieuw' RETURNING id`,
    [nr, status, JSON.stringify(besluit), nuMoment(), naamVan(door), besluit.werkorder?.id ?? null]) : [];
  if (rij) return { ok: true };
  const [bestaat] = nr ? await q('SELECT status FROM proeftickets WHERE id=$1', [nr]) : [];
  if (!bestaat) throw new Fout(404, 'Ticket niet gevonden');
  throw new Fout(409, 'Dit ticket is al beoordeeld.');
}

const nagebootst = {
  async nieuweTickets() { return (await q(`SELECT * FROM proeftickets WHERE status='nieuw' ORDER BY id`)).map(uitRij); },
  async ticket(id) {
    const [rij] = alsId(id) ? await q('SELECT * FROM proeftickets WHERE id=$1', [alsId(id)]) : [];
    return rij ? uitRij(rij) : null;
  },
  keurGoed: (id, besluit, door) => beslis(id, besluit.wijze === 'afwachting' ? 'afwachting' : 'goedgekeurd', besluit, door),
  wijsAf: (id, reden, door) => beslis(id, 'afgewezen', { wijze: 'afgewezen', reden }, door),
  foto: async () => null, // de nagebootste tickets wijzen naar plaatjes op de eigen site
};

// ---- Uitvoering: portaal ----------------------------------------------------------------------------
const LEES_MS = 8000, BESLUIT_MS = 20000, FOTO_MAX = 15 * 1024 * 1024;
// De status waarmee een probleem bij het portaal naar het scherm gaat. Bewust geen 5xx: dan vervangt de planner de
// melding door "Er ging iets mis" en schrijft hij een eigen fout weg, terwijl kantoor juist moet lezen wat er aan de hand is.
export const BUITEN = 424;

/** Adres en sleutel van het portaal; ontbreekt er een, dan een duidelijke melding (ook in de lijst op het scherm). */
function instelling() {
  const basis = String(process.env.PORTAAL_API_URL || '').trim().replace(/\/+$/, '');
  const sleutel = String(process.env.PORTAAL_API_SLEUTEL || '').trim();
  if (!/^https?:\/\//i.test(basis) || !sleutel) throw new Fout(BUITEN, 'De koppeling met het portaal is niet ingesteld (PORTAAL_API_URL en PORTAAL_API_SLEUTEL).');
  return { basis, sleutel };
}

/** Het e-mailadres waaronder in het portaal gehandeld wordt: dat van de ingelogde gebruiker, anders PORTAAL_GEBRUIKER. */
function emailVan(door) {
  const eigen = door && typeof door === 'object' ? String(door.email || '').trim() : '';
  const email = eigen || String(process.env.PORTAAL_GEBRUIKER || '').trim();
  if (!email) throw new Fout(BUITEN, 'Er is geen gebruiker voor het portaal: log in met een eigen account, of stel PORTAAL_GEBRUIKER in.');
  return email;
}

/** Een fout waarbij niet vaststaat of het portaal de aanroep heeft verwerkt (geen antwoord gekregen). */
function onbereikbaar(e) {
  const tijd = e?.name === 'TimeoutError' || e?.name === 'AbortError';
  const fout = new Fout(BUITEN, tijd ? 'Het portaal antwoordde niet op tijd. Probeer het zo opnieuw.' : 'Het portaal is niet bereikbaar. Probeer het zo opnieuw.');
  fout.onzeker = true;
  return fout;
}

/**
 * Eén aanroep naar het portaal. Geeft { status, data } terug bij een antwoord dat de aanroeper zelf afhandelt (2xx en
 * wat in `zelf` staat); al het andere wordt een melding die kantoor kan lezen. Een 401 van het portaal gaat nooit als
 * 401 naar het scherm: dat zou eruitzien alsof de gebruiker in de planner is uitgelogd.
 */
async function roepPortaal(pad, { door, body, ms = LEES_MS, zelf = [], ruw = false } = {}) {
  const { basis, sleutel } = instelling();
  const email = emailVan(door);
  let res;
  try {
    res = await fetch(`${basis}/api/planner${pad}`, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(ms),
      headers: { Authorization: `Bearer ${sleutel}`, 'X-Planner-Gebruiker': email, Accept: ruw ? 'image/*' : 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) { throw onbereikbaar(e); }
  if (ruw && res.ok) return { status: res.status, res };
  const soort = String(res.headers.get('content-type') || '');
  // Staat de koppeling in het portaal uit, dan bestaat het adres daar niet en komt er een gewone webpagina terug.
  if (!soort.includes('json')) {
    if (zelf.includes(res.status)) return { status: res.status, data: null };
    throw new Fout(BUITEN, 'Het portaal kent de koppeling met de planner niet. Staat PLANNER_KOPPELING daar aan?');
  }
  let data = null;
  try { data = await res.json(); } catch (e) { throw onbereikbaar(e); }
  if (res.ok || zelf.includes(res.status)) return { status: res.status, data };
  const melding = String(data?.message || data?.error || '').slice(0, 300);
  if (res.status === 401) throw new Fout(BUITEN, 'Het portaal weigert de sleutel van de planner. Controleer PORTAAL_API_SLEUTEL (in het portaal: PLANNER_API_KEY).');
  if (res.status === 403) throw new Fout(403, `${email} mag in het portaal geen werkorders beoordelen. Daar is een actieve beheerder of moderator met dit e-mailadres nodig.`);
  if (res.status === 404) throw new Fout(404, 'Ticket niet gevonden');
  if (res.status === 409) throw new Fout(409, data?.code === 'in_progress' ? 'Dit ticket wordt op dit moment al beoordeeld.' : 'Dit ticket is al beoordeeld.');
  if (res.status === 400) throw new Fout(400, melding ? `Het portaal weigert dit besluit: ${melding}` : 'Het portaal weigert dit besluit.');
  throw new Fout(BUITEN, melding ? `Het portaal meldt: ${melding}` : `Het portaal gaf een fout (${res.status}).`);
}

/** De foto's van een ticket lopen via de planner zelf (zie beheer5.js), zodat de sleutel de server niet verlaat. */
const uitPortaal = t => normaliseer({ ...t, fotos: (Array.isArray(t.fotos) ? t.fotos : []).map((_f, i) => `/api/beheer/nieuw/${encodeURIComponent(t.id)}/foto/${i}`) });
const pad = id => `/tickets/${encodeURIComponent(String(id))}`;

/**
 * Een besluit versturen. Komt er geen antwoord (tijdslimiet, verbinding weg), dan is niet bekend of het portaal het heeft
 * verwerkt. Daarom wordt het ticket nog eens opgevraagd: staat het er als beslist, dan is het besluit aangekomen; staat het
 * er nog als nieuw, dan niet. Lukt ook dat niet, dan blijft de fout `onzeker` en beslist de aanroeper wat er gebeurt.
 */
async function besluit(id, deel, body, door, beslist) {
  try {
    await roepPortaal(`${pad(id)}/${deel}`, { door, body, ms: BESLUIT_MS });
    return { ok: true };
  } catch (e) {
    if (!e.onzeker) throw e;
    let stand = null;
    try { stand = (await portaal.ticket(id, door))?.status ?? null; } catch { throw e; }
    if (beslist.includes(stand)) return { ok: true };
    if (stand === 'nieuw') throw new Fout(BUITEN, 'Het portaal antwoordde niet en het besluit is niet vastgelegd. Probeer het opnieuw.');
    throw e;
  }
}

const portaal = {
  async nieuweTickets(door) {
    const { data } = await roepPortaal('/tickets', { door });
    return (Array.isArray(data?.tickets) ? data.tickets : []).map(uitPortaal);
  },
  async ticket(id, door) {
    const { status, data } = await roepPortaal(pad(id), { door, zelf: [404] });
    return status === 404 || !data ? null : uitPortaal(data);
  },
  keurGoed: (id, b, door) => besluit(id, 'goedkeuren', b, door, b.wijze === 'afwachting' ? ['afwachting'] : ['goedgekeurd']),
  wijsAf: (id, reden, door) => besluit(id, 'afwijzen', { reden }, door, ['afgewezen']),
  async foto(id, nr, door) {
    if (!/^\d{1,2}$/.test(String(nr))) return null;
    const { status, res } = await roepPortaal(`${pad(id)}/fotos/${nr}`, { door, zelf: [404], ruw: true });
    const type = String(res?.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    // Alleen wat een browser veilig als plaatje toont; geen svg (kan script bevatten).
    if (status !== 200 || !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'].includes(type)) return null;
    if (Number(res.headers.get('content-length')) > FOTO_MAX) return null;
    const data = Buffer.from(await res.arrayBuffer());
    return data.length > FOTO_MAX ? null : { type, data };
  },
};

// ---- Uitvoering: eigen (v2) -------------------------------------------------------------------------
// De aanvragen van Portaal v2 zelf. Een ticket is een aanvraag met status 'nieuw'; `id` is het id van de aanvraag,
// `nummer` het aanvraagnummer (A-10001), dat ook de referentie van de werkorder in de planner wordt.
//
// Ophalen en brengen: Nieuw binnen maakt de EERSTE werkorder (ophalen; het ticket heeft soort 'ophalen'). De tweede
// (afleveren, referentie <nummer>-T) ontstaat vanzelf zodra alle fietsen van de aanvraag in de werkplaats op 'klaar'
// staan (zetFase -> naFase in src/aanvragen.js); de klant krijgt dan de link om een moment voor het terugbrengen te
// kiezen. Zo hoeft kantoor bij het beoordelen nog niet te weten wanneer de fiets klaar is.
const TICKETSOORT = { op_locatie: 'op_locatie', ophalen_brengen: 'ophalen', werkplaats: 'werkplaats' };
const TICKETSTATUS = { nieuw: 'nieuw', afwachting: 'afwachting', goedgekeurd: 'goedgekeurd', afgerond: 'goedgekeurd', afgewezen: 'afgewezen', geannuleerd: 'afgewezen' };
const FOTO_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];

async function alsTicket(a) {
  const [fietsen, fotos, [partner], [abo]] = await Promise.all([
    q('SELECT merk, model, type, klacht FROM aanvraag_fietsen WHERE aanvraag_id=$1 ORDER BY volgorde, id', [a.id]),
    q(`SELECT id FROM bijlagen WHERE aanvraag_id=$1 AND soort='foto' ORDER BY id`, [a.id]),
    a.partner_id ? q('SELECT naam FROM partners WHERE id=$1', [a.partner_id]) : [],
    a.klant_id ? q(`SELECT plan FROM abonnementen WHERE klant_id=$1 AND status='actief' ORDER BY id DESC LIMIT 1`, [a.klant_id]) : [],
  ]);
  return normaliseer({
    nummer: a.nummer, binnen: a.aangemaakt_op, bron: a.bron, partner: partner?.naam ?? null, soort: TICKETSOORT[a.soort],
    klant: { naam: a.naam, email: a.email, telefoon: a.telefoon, zakelijk: a.zakelijk },
    adres: { straat: a.straat, huisnummer: a.huisnummer, postcode: a.postcode, plaats: a.plaats, lat: a.lat, lon: a.lon },
    fietsen, fotos: fotos.map((_f, i) => `/api/beheer/nieuw/${a.id}/foto/${i}`), instructies: a.instructies, duur_min: a.duur_min,
    prijsindicatie_cent: a.prijsindicatie_cent, abonnement: abo?.plan ?? null, fast_lane: a.fast_lane,
    whatsapp_toestemming: a.whatsapp_toestemming, taal: a.taal,
  }, a.id, TICKETSTATUS[a.status]);
}

async function nogNieuw(id) {
  const a = await haalAanvraag(id);
  if (!a) throw new Fout(404, 'Ticket niet gevonden');
  if (a.status !== 'nieuw') throw new Fout(409, 'Dit ticket is al beoordeeld.');
  return a;
}

const eigen = {
  async nieuweTickets() {
    const rijen = await q(`SELECT * FROM aanvragen WHERE organisatie_id=1 AND status='nieuw' ORDER BY id`);
    return Promise.all(rijen.map(alsTicket));
  },
  async ticket(id) {
    const a = await haalAanvraag(id);
    return a ? alsTicket(a) : null;
  },
  async keurGoed(id, besluit, door) {
    const a = await nogNieuw(id);
    const wie = naamVan(door);
    if (besluit.wijze === 'afwachting') {
      await zetStatus(a.id, 'afwachting', { door: wie, rol: 'kantoor', afwachting_reden: besluit.reden, reden: besluit.toelichting });
      return { ok: true };
    }
    // Eerst de werkorder aan de aanvraag hangen, dan de status: gaat dat laatste mis, dan haalt Nieuw binnen de werkorder weer weg.
    if (besluit.werkorder?.id) await q('UPDATE werkorders SET aanvraag_id=$2 WHERE id=$1', [besluit.werkorder.id, a.id]);
    await zetStatus(a.id, 'goedgekeurd', { door: wie, rol: 'kantoor' });
    // Leesbaar in het logboek: "maandag 7 december, 09:00 - 14:00" in plaats van de datum en de code van het tijdvak.
    const tv = besluit.wijze === 'inplannen' ? (await organisatie(1)).instellingen.tijdvakken?.find(t => t.code === besluit.tijdvak) : null;
    const hoe = { inplannen: `ingepland op ${besluit.datum ? datumTekst(besluit.datum) : ''}${tv?.label ? `, ${tv.label}` : besluit.tijdvak ? ` (${besluit.tijdvak})` : ''}`, klant_kiest: 'de klant kiest zelf een moment', zonder_planning: 'zonder planning (werkplaats)' }[besluit.wijze];
    await schrijfLog(a.id, `Goedgekeurd in Nieuw binnen: ${hoe}${besluit.werkorder ? `, werkorder ${besluit.werkorder.extern_ref}` : ''}`, { door: wie, rol: 'kantoor', soort: 'werkorder' });
    return { ok: true };
  },
  async wijsAf(id, reden, door) {
    const a = await nogNieuw(id);
    await zetStatus(a.id, 'afgewezen', { door: naamVan(door), rol: 'kantoor', reden });
    return { ok: true };
  },
  async foto(id, nr) {
    if (!/^\d{1,9}$/.test(String(id)) || !/^\d{1,2}$/.test(String(nr))) return null;
    const [b] = await q(`SELECT id FROM bijlagen WHERE aanvraag_id=$1 AND soort='foto' ORDER BY id OFFSET $2 LIMIT 1`, [Number(id), Number(nr)]);
    const f = b ? await haalBijlage(b.id) : null;
    return f && FOTO_MIME.includes(f.mime) ? { type: f.mime, data: f.data } : null;
  },
};

// ---- Uitvoering: uit --------------------------------------------------------------------------------
const bestaatNiet = async () => { throw new Fout(404, 'Nieuw binnen staat uit.'); };
const uit = { nieuweTickets: async () => [], ticket: async () => null, keurGoed: bestaatNiet, wijsAf: bestaatNiet, foto: async () => null };

const bron = () => ({ uit, eigen, nagebootst, portaal })[bronNaam()];

// De teller in het menu wordt elke halve minuut per open scherm opgevraagd. Bij het echte portaal is dat telkens een
// aanroep over het netwerk; daarom wordt het aantal kort onthouden (ook als het portaal niet antwoordt, zodat het menu
// dan niet telkens op de tijdslimiet wacht). Een besluit of een verse lijst werkt het direct bij.
const TELLER_MS = 25_000;
let teller = null; // { tot: tijdstip (performance.now), aantal }
const onthoud = aantal => { teller = { tot: performance.now() + TELLER_MS, aantal }; };
const vergeet = () => { teller = null; };

export async function nieuweTickets(door) {
  if (bronNaam() !== 'portaal') { vergeet(); return bron().nieuweTickets(door); }
  try {
    const lijst = await portaal.nieuweTickets(door);
    onthoud(lijst.length);
    return lijst;
  } catch (e) { onthoud(0); throw e; }
}
export const ticket = (id, door) => bron().ticket(id, door);
export async function keurGoed(id, besluit, door) { vergeet(); try { return await bron().keurGoed(id, besluit, door); } finally { vergeet(); } }
export async function wijsAf(id, reden, door) { vergeet(); try { return await bron().wijsAf(id, reden, door); } finally { vergeet(); } }
export const foto = (id, nr, door) => bron().foto(id, nr, door);

/** Het aantal tickets dat op beoordeling wacht, voor de teller in het menu. Een bron die niet antwoordt telt als 0. */
export async function aantalNieuw(door) {
  const naam = bronNaam();
  if (naam === 'uit') return 0;
  if (naam === 'portaal' && teller && teller.tot > performance.now()) return teller.aantal;
  try { return (await nieuweTickets(door)).length; } catch { return 0; }
}
