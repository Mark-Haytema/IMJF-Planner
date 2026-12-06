import pg from 'pg';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// DATE als tekst 'JJJJ-MM-DD' teruggeven in plaats van een Date-object (voorkomt tijdzoneverschuiving).
pg.types.setTypeParser(1082, v => v);

let pool;
export function db() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL ontbreekt');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  }
  return pool;
}

export async function q(tekst, params = []) {
  return (await db().query(tekst, params)).rows;
}

/** Voert fn uit binnen één transactie; fn krijgt een q-functie die op die transactie werkt. */
export async function tx(fn) {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    const uit = await fn(async (tekst, params = []) => (await client.query(tekst, params)).rows);
    await client.query('COMMIT');
    return uit;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export const STANDAARD_INSTELLINGEN = {
  // De twee tijdvakken waaruit de klant kiest.
  tijdvakken: [
    { code: 'ochtend', label: '09:00 - 14:00', van: 540, tot: 840 },
    { code: 'middag', label: '12:00 - 18:00', van: 720, tot: 1080 },
  ],
  regels: null,           // standaard boekregels (tijdvakken en sluittijd per weekdag); null = eenvoudig model hieronder
  laad_start_min: 0,      // laden bij vertrek van het depot
  laad_eind_min: 0,       // lossen bij terugkomst
  akkoord_verplicht: 0,   // klant tekent bij afronden een akkoordverklaring
  bedankmail: 1,          // bericht na afronden, met de vraag om een beoordeling
  portaal_url: 'https://portal.ikmaakjefiets.nl',  // waar kantoor de werkbonnen beoordeelt; link in het menu
  portaal_ticket_url: '',  // optioneel: adres van één ticket in het portaal, met {referentie} op de plek van het nummer
  whatsapp_sjablonen: {}, // WATI: naam van het sjabloon per soort bericht; leeg = dat bericht niet via WhatsApp
  whatsapp_nummer: '',    // nummer waarop klanten jullie via WhatsApp bereiken
  herinnering_dagen: 3,   // klant die nog niet plande krijgt na zoveel dagen een herinnering (0 = nooit), hooguit twee keer
  kantoor_email: '',      // hier gaan meldingen voor kantoor heen (niet gelukt bezoek, melding uit het team, dagoverzicht)
  sluit_uur: 17,          // een dag sluit de dag ervoor om dit uur
  min_dagen_vooruit: 1,
  max_dagen_vooruit: 28,
  venster_min: 60,        // breedte van het tijdvak in track & trace
  snelheid_kmh: 28,       // gemiddelde snelheid van de bus in de stad
  omrijfactor: 1.35,      // weg is langer dan hemelsbreed
  parkeer_min: 4,         // parkeren en lopen per stop
  standaard_duur_min: 45,
  pauze_min: 30,          // standaardpauze voor nieuwe ritten (0 = geen)
  pauze_van: 690,         // de pauze begint op zijn vroegst om 11:30 ...
  pauze_tot: 810,         // ... en er loopt geen klus doorheen tot na 13:30 zonder pauze ervoor
  auto_optimaliseer: 1,   // rit op het sluitmoment automatisch optimaliseren
  auto_vastzetten: 0,     // en daarna automatisch vastzetten (klanten krijgen dan direct hun tijdvak)
  weken_vooruit: 4,       // zo ver vooruit zet de vaste weekindeling ritten open (0 = uit)
  vertraging_min: 15,     // klant krijgt een bericht als de monteur zoveel minuten later komt dan het gemelde uur (0 = nooit)
  bewaar_maanden: 24,     // klantgegevens van afgehandelde werkorders worden daarna gewist (0 = nooit)
  merkkleur: '#F18C25',   // huiskleur op de klantpagina's, de monteur-pagina en in e-mails
  logo_url: '',           // https-adres van het logo; leeg = bedrijfsnaam als tekst
  review_url: '',         // https-adres waar de klant een Google-review kan schrijven; leeg = geen uitnodiging
  review_min_sterren: 4,  // de uitnodiging verschijnt vanaf zoveel sterren (1-5)
  // v2 (src/prijs.js): de prijsindicatie in het aanvraagformulier. Voorlopige bedragen; kantoor stelt ze in.
  voorrijkosten_cent: 2995,     // voorrijkosten op locatie als de regio zelf geen bedrag heeft
  ophalen_brengen_cent: 1500,   // bovenop de voorrijkosten bij ophalen en terugbrengen
  fast_lane_cent: 2500,         // toeslag voor Fast Lane (eerder aan de beurt)
  // v2 (src/routes/aanvraag.js): welke soorten het openbare aanvraagformulier aanbiedt (en bij indienen toestaat), in deze
  // volgorde. Toegestaan: 'op_locatie', 'werkplaats', 'ophalen_brengen'. Kantoor en partners houden altijd alle drie.
  aanvraag_soorten: ['op_locatie', 'werkplaats'],
  // v2 (src/aanvraagberichten.js): berichten aan de klant rond een aanvraag.
  aanvraag_berichten: 1,        // bevestiging, vraag van kantoor, afgewezen, fiets klaar, geannuleerd (0 = uit)
  werkplaats_adres: '',         // waar de klant zijn fiets brengt en ophaalt; leeg = het adres van het depot
  werkplaats_open: '',          // openingstijden in gewone woorden, bv. 'maandag tot en met vrijdag van 9 tot 17 uur'
  // 0.22 (src/dynamisch.js): de planner zet zelf ritten open voor de regio's waar genoeg werkorders wachten.
  dynamisch_aan: 1,             // 0 = uit: ritten komen alleen van vaste regels in het rooster of met de hand
  dynamisch_zelf: 1,            // 1 = de planner zet zelf open; 0 = hij doet een voorstel en kantoor keurt goed
  dynamisch_min_per_rit: 5,     // een rit gaat pas open als er minstens zoveel werkorders voor wachten
  dynamisch_dagen_vooraf: 2,    // een rit gaat op zijn vroegst zoveel dagen vooruit open (klanten moeten nog kunnen kiezen)
  dynamisch_dagen_vooruit: 14,  // en op zijn laatst zoveel dagen vooruit
  dynamisch_max_wacht_dagen: 7, // wacht iemand langer en is er te weinig voor een rit, dan komt het op de aandachtslijst
  dynamisch_combineer_km: 6,    // regio's waarvan het midden zo dicht bij elkaar ligt mogen samen in één rit
  dynamisch_reis_min: 12,       // geschatte reistijd per stop, voor het aantal stops dat op een dag past
  dynamisch_tel_nieuw: 0,       // 1 = aanvragen die nog beoordeeld worden tellen al mee voor het minimum (rit gaat eerder open, maar minder zeker)
  // Welke achtergrond (foto met een rustige lus) achter welk scherm staat; '' = geen. Kantoor kiest dit bij Instellingen >
  // Bedrijf en huisstijl (src/achtergronden.js): een meegeleverde naam of 'eigen:<id>' voor een zelf toegevoegde.
  achtergronden: { aanvraag: 'monteur', klant: 'monteur', partner: 'fietsenrij', kantoor: 'standaard', werkplaats: 'standaard', monteur: 'standaard' },
};

export async function init() {
  const schema = fs.readFileSync(fileURLToPath(new URL('./schema.sql', import.meta.url)), 'utf8');
  await db().query(schema);
  const [{ n }] = await q('SELECT count(*)::int AS n FROM organisaties');
  if (n === 0) {
    // Coördinaten van Lemelerbergweg 48 volgens PDOK (nov 2026).
    await q(
      `INSERT INTO organisaties (naam, depot_adres, depot_lat, depot_lon, instellingen) VALUES ($1,$2,$3,$4,$5)`,
      ['IkMaakJeFiets', 'Lemelerbergweg 48, 1101 AM Amsterdam', 52.30398, 4.94085, STANDAARD_INSTELLINGEN],
    );
    await q(`INSERT INTO werksoorten (organisatie_id, code, naam, duur_min) VALUES (1,'reparatie','Reparatie op locatie',45)`);
  }
}

export async function organisatie(id = 1) {
  const [o] = await q('SELECT * FROM organisaties WHERE id = $1', [id]);
  o.instellingen = { ...STANDAARD_INSTELLINGEN, ...o.instellingen };
  return o;
}

export async function sluit() {
  if (pool) { await pool.end(); pool = null; }
}
