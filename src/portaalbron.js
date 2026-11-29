// De bron van tickets voor "Nieuw binnen" (proef, 0.16): werkorders die in het portaal zijn aangemaakt en die kantoor
// nog moet beoordelen. Dit bestand is de enige naad tussen de planner en het portaal voor dat onderdeel: het scherm en
// de API (src/routes/beheer5.js) kennen alleen de vier functies hieronder, niet waar de tickets vandaan komen.
//
//   nieuweTickets()              -> lijst van tickets die beoordeeld moeten worden
//   ticket(id)                   -> één ticket (ook als het al is beoordeeld), of null
//   keurGoed(id, besluit, door)  -> legt de goedkeuring vast bij de bron
//   wijsAf(id, reden, door)      -> legt de afwijzing vast bij de bron
//
// Welke uitvoering erachter zit bepaalt de omgevingsvariabele PORTAAL_BRON:
//   uit         (standaard) het onderdeel bestaat niet: geen blok op het startscherm, tellers op 0
//   nagebootst  een eigen tabel `proeftickets`, gevuld met verzonnen tickets door `npm run proeftickets`
//   portaal     het echte portaal. NOG NIET GEBOUWD: de plek staat klaar, elke aanroep geeft een duidelijke fout.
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
//     datum?, tijdvak?, werksoort?, duur_min?,        bij inplannen en klant_kiest: wat kantoor koos
//     reden?, toelichting?,                           bij afwachting: een code uit AFWACHTING_REDENEN en vrije tekst
//     werkorder?: { id, extern_ref, plan_url } }      de werkorder die de planner ervoor heeft aangemaakt
//
// WAT DE ECHTE UITVOERING ('portaal') LATER MOET DOEN
// Dezelfde vier functies, maar via de API van het portaal (een adres en een sleutel in de omgeving, bijvoorbeeld
// PORTAAL_API_URL en PORTAAL_API_SLEUTEL):
//   nieuweTickets  GET   <portaal>/…/tickets?status=te-beoordelen    -> de lijst, in de vorm hierboven (zie normaliseer)
//   ticket         GET   <portaal>/…/tickets/:id                     -> één ticket met zijn status
//   keurGoed       POST  <portaal>/…/tickets/:id/goedkeuren          met het besluit en wie het nam
//   wijsAf         POST  <portaal>/…/tickets/:id/afwijzen            met de reden en wie het nam
// De beslissing wordt door het portaal UITGEVOERD, zoals nu: Wilmar, de e-mail over de reparatie en het logboek van
// het portaal blijven daar. De planner regelt alleen de afspraak (werkorder, rit, berichten over de afspraak).
// Het portaal moet een ticket dat al is beoordeeld weigeren (409), zodat twee mensen niet hetzelfde ticket beslissen,
// en mag bij goedkeuren NIET zelf nog een werkorder bij de planner aanmelden: die staat er dan al (besluit.werkorder).
// Foto's levert het portaal als adressen die de browser van kantoor kan openen.
import { q } from './db.js';
import { Fout } from './auth.js';
import { nuMoment } from './tijd.js';

/** De redenen voor "In afwachting": een vaste lijst, met vrije toelichting erbij. */
export const AFWACHTING_REDENEN = [
  { code: 'onderdelen', tekst: 'Wacht op onderdelen' },
  { code: 'akkoord_klant', tekst: 'Wacht op akkoord van de klant' },
  { code: 'betaling', tekst: 'Wacht op betaling' },
  { code: 'informatie', tekst: 'Wacht op informatie' },
  { code: 'anders', tekst: 'Anders' },
];

const SOORTEN = ['op_locatie', 'ophalen', 'afleveren', 'werkplaats'];
const tekst = (v, max = 500) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const getal = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));

/** Welke bron staat aan? Alles wat geen bekende waarde is telt als 'uit'. */
export function bronNaam() {
  const b = String(process.env.PORTAAL_BRON || 'uit').trim().toLowerCase();
  return ['nagebootst', 'portaal'].includes(b) ? b : 'uit';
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

async function beslis(id, status, besluit, door) {
  const nr = alsId(id);
  const [rij] = nr ? await q(
    `UPDATE proeftickets SET status=$2, besluit=$3, beslist_op=$4, beslist_door=$5, werkorder_id=$6 WHERE id=$1 AND status='nieuw' RETURNING id`,
    [nr, status, JSON.stringify(besluit), nuMoment(), String(door || 'kantoor').slice(0, 80), besluit.werkorder?.id ?? null]) : [];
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
};

// ---- Uitvoering: portaal (nog niet gebouwd) ---------------------------------------------------------
const nogNiet = async () => { throw new Fout(501, 'De koppeling met het echte portaal is nog niet gebouwd. Zet PORTAAL_BRON op "nagebootst" of "uit".'); };
const portaal = { nieuweTickets: nogNiet, ticket: nogNiet, keurGoed: nogNiet, wijsAf: nogNiet };

// ---- Uitvoering: uit --------------------------------------------------------------------------------
const bestaatNiet = async () => { throw new Fout(404, 'Nieuw binnen staat uit.'); };
const uit = { nieuweTickets: async () => [], ticket: async () => null, keurGoed: bestaatNiet, wijsAf: bestaatNiet };

const bron = () => ({ uit, nagebootst, portaal })[bronNaam()];

export const nieuweTickets = () => bron().nieuweTickets();
export const ticket = id => bron().ticket(id);
export const keurGoed = (id, besluit, door) => bron().keurGoed(id, besluit, door);
export const wijsAf = (id, reden, door) => bron().wijsAf(id, reden, door);

/** Het aantal tickets dat op beoordeling wacht, voor de teller in het menu. Een bron die niet antwoordt telt als 0. */
export async function aantalNieuw() {
  if (bronNaam() === 'uit') return 0;
  try { return (await nieuweTickets()).length; } catch { return 0; }
}
