// Zet de proef "Nieuw binnen" klaar: vult het nagebootste portaal met acht verzonnen tickets.
//   PORTAAL_BRON=nagebootst npm run proeftickets
//   (lokaal met Docker staat die instelling al goed: docker compose -f docker-compose.lokaal.yml exec planner npm run -s proeftickets)
// Draait de planner ook met PORTAAL_BRON=nagebootst, dan staan de tickets op het startscherm van /beheer.
// Opnieuw draaien zet de proef terug naar de beginstand: alle proeftickets staan weer op "nieuw" en de werkorders die
// uit de proef zijn ontstaan (referentie PROEF-...) zijn weg, met hun berichten en geschiedenis.
// De namen, e-mailadressen en telefoonnummers zijn verzonnen. De adressen bestaan echt (openbare gebouwen en gewone
// straten in Amsterdam en Haarlem), zodat regio's en reistijden iets betekenen; de planner zoekt ze op zoals bij een
// echte werkorder. De foto's zijn eigen tekeningen uit public/proef/.
// Alleen voor een test- of demodatabase. Het script doet alleen iets als PORTAAL_BRON op "nagebootst" staat: zo kan het
// niet per ongeluk draaien op een planner die uit staat voor dit onderdeel of die aan het echte portaal hangt.
import { init, q, sluit, organisatie } from '../src/db.js';
import { nu, datumPlus, weekdag } from '../src/tijd.js';
import { regelsVoor } from '../src/regels.js';

if (String(process.env.PORTAAL_BRON || '').trim().toLowerCase() !== 'nagebootst') {
  console.error('Niet uitgevoerd: proeftickets zijn alleen voor een test- of demodatabase met het nagebootste portaal. Zet PORTAAL_BRON=nagebootst (nu: "' + (process.env.PORTAAL_BRON || 'niet ingesteld') + '").');
  process.exit(1);
}

const minGeleden = m => new Date(Date.now() - m * 60_000).toISOString();
const foto = naam => `/proef/${naam}.svg`;

// Volgorde van binnenkomst: de oudste eerst. Op het scherm staat Fast Lane bovenaan, daarna wie het langst wacht.
const TICKETS = [
  { nummer: 'PROEF-4814', binnen: minGeleden(26 * 60), bron: 'kantoor', partner: null, soort: 'op_locatie',
    klant: { naam: 'Iris van Dam', email: null, telefoon: '06 00000008', zakelijk: false },
    adres: { straat: 'Jan van Galenstraat', huisnummer: '323', postcode: '1056 CH', plaats: 'Amsterdam' },
    fietsen: [{ merk: 'Babboe', model: 'City', type: 'Bakfiets', klacht: 'Voorrem pakt nauwelijks; de remkabel lijkt gerafeld. Telefonisch aangenomen.' }],
    fotos: [], instructies: 'Klant is na 13:00 thuis. Bakfiets staat in de voortuin.', duur_min: 45, prijsindicatie_cent: 6900,
    abonnement: 'Onderhoud Plus', fast_lane: false, whatsapp_toestemming: true, taal: 'nl' },
  { nummer: 'PROEF-4816', binnen: minGeleden(5 * 60 + 10), bron: 'klant', partner: null, soort: 'op_locatie',
    klant: { naam: 'Kantoor Zuidas Demo B.V.', email: 'facilitair@example.com', telefoon: '020 0000004', zakelijk: true },
    adres: { straat: 'Europaplein', huisnummer: '24', postcode: '1078 GZ', plaats: 'Amsterdam' },
    fietsen: [
      { merk: 'Cortina', model: 'U4 Transport', type: 'Stadsfiets', klacht: 'Leenfiets 1: ketting loopt aan en de verlichting achter doet het niet.' },
      { merk: 'Cortina', model: 'U4 Transport', type: 'Stadsfiets', klacht: 'Leenfiets 2: achterband loopt langzaam leeg.' },
    ],
    fotos: [foto('ketting'), foto('band')], instructies: 'Melden bij de receptie; de fietsen staan in de kelder, het pasje ligt klaar.', duur_min: 90, prijsindicatie_cent: 14900,
    abonnement: null, fast_lane: false, whatsapp_toestemming: true, taal: 'nl' },
  { nummer: 'PROEF-4817', binnen: minGeleden(3 * 60 + 5), bron: 'klant', partner: null, soort: 'werkplaats',
    klant: { naam: 'Daan Kuipers', email: 'daan.kuipers@example.com', telefoon: '06 00000003', zakelijk: false },
    adres: { straat: 'Museumplein', huisnummer: '6', postcode: '1071 DJ', plaats: 'Amsterdam' },
    fietsen: [{ merk: 'Batavus', model: 'Finez', type: 'Stadsfiets', klacht: 'Versnelling slaat over in de derde en vierde stand. Wil de fiets zelf langsbrengen.' }],
    fotos: [foto('versnelling')], instructies: null, duur_min: null, prijsindicatie_cent: 6500,
    abonnement: null, fast_lane: false, whatsapp_toestemming: true, taal: 'nl' },
  { nummer: 'PROEF-4818', binnen: minGeleden(2 * 60), bron: 'klant', partner: null, soort: 'op_locatie',
    klant: { naam: 'Ruben Hoekstra', email: 'ruben.hoekstra@example.com', telefoon: '06 00000007', zakelijk: false },
    adres: { straat: 'Grote Markt', huisnummer: '2', postcode: '2011 RD', plaats: 'Haarlem' },
    fietsen: [{ merk: 'Sparta', model: 'Pick-Up', type: 'Stadsfiets', klacht: 'Ketting loopt er steeds af bij het wegrijden.' }],
    fotos: [foto('ketting')], instructies: null, duur_min: 45, prijsindicatie_cent: 5500,
    abonnement: null, fast_lane: false, whatsapp_toestemming: true, taal: 'nl' },
  { nummer: 'PROEF-4819', binnen: minGeleden(70), bron: 'klant', partner: null, soort: 'afleveren',
    klant: { naam: 'Emily Carter', email: 'emily.carter@example.com', telefoon: '06 00000006', zakelijk: false },
    adres: { straat: 'Piet Heinkade', huisnummer: '1', postcode: '1019 BR', plaats: 'Amsterdam' },
    fietsen: [{ merk: 'Brompton', model: 'C Line', type: 'Vouwfiets', klacht: 'Repaired in the workshop (new rear hub). Please deliver and call on arrival.' }],
    fotos: [foto('fiets')], instructies: 'Engelstalige klant. Bellen bij aankomst.', duur_min: 20, prijsindicatie_cent: null,
    abonnement: null, fast_lane: false, whatsapp_toestemming: false, taal: 'en' },
  { nummer: 'PROEF-4820', binnen: minGeleden(35), bron: 'partner', partner: 'Demo Fietslease', soort: 'ophalen',
    klant: { naam: 'Jeroen Smits', email: 'jeroen.smits@example.com', telefoon: '06 00000002', zakelijk: false },
    adres: { straat: 'Oosterdokskade', huisnummer: '143', postcode: '1011 DL', plaats: 'Amsterdam' },
    fietsen: [{ merk: 'Urban Arrow', model: 'Family', type: 'Elektrische bakfiets', klacht: 'Lekke achterband en twee losse spaken; moet naar de werkplaats.' }],
    fotos: [foto('band')], instructies: 'Leasefiets: sleutel en accu meenemen.', duur_min: 20, prijsindicatie_cent: null,
    abonnement: 'Lease all-in', fast_lane: false, whatsapp_toestemming: true, taal: 'nl' },
  { nummer: 'PROEF-4821', binnen: minGeleden(12), bron: 'klant', partner: null, soort: 'op_locatie',
    klant: { naam: 'Sanne Verbeek', email: 'sanne.verbeek@example.com', telefoon: '06 00000001', zakelijk: false },
    adres: { straat: 'Javastraat', huisnummer: '20', postcode: '1094 HH', plaats: 'Amsterdam' },
    fietsen: [{ merk: 'Gazelle', model: 'Orange C8 HMB', type: 'E-bike', klacht: 'Achterrem piept en remt slecht. Fiets staat in de berging.' }],
    fotos: [foto('rem'), foto('fiets'), foto('display')], instructies: null, duur_min: 60, prijsindicatie_cent: 8900,
    abonnement: null, fast_lane: false, whatsapp_toestemming: true, taal: 'nl' },
  { nummer: 'PROEF-4822', binnen: minGeleden(5), bron: 'klant', partner: null, soort: 'op_locatie',
    klant: { naam: 'Milan de Groot', email: 'milan.degroot@example.com', telefoon: '06 00000005', zakelijk: false },
    adres: { straat: 'Anton de Komplein', huisnummer: '150', postcode: '1102 CW', plaats: 'Amsterdam' },
    fietsen: [{ merk: 'Cube', model: 'Kathmandu Hybrid', type: 'E-bike', klacht: 'Display geeft een foutcode en de ondersteuning valt uit. Heeft de fiets dagelijks nodig.' }],
    fotos: [foto('display')], instructies: null, duur_min: 60, prijsindicatie_cent: 9500,
    abonnement: null, fast_lane: true, whatsapp_toestemming: true, taal: 'nl' },
];

await init();
const o = await organisatie(1);

// Terug naar de beginstand: werkorders uit een eerdere proef weg (berichten, geschiedenis en foto's gaan mee), tickets opnieuw.
const weg = await q(`DELETE FROM werkorders WHERE organisatie_id=1 AND split_part(extern_ref, '~', 1) = ANY($1) RETURNING id`, [TICKETS.map(t => t.nummer)]);
await q('TRUNCATE proeftickets RESTART IDENTITY');
for (const t of TICKETS) await q('INSERT INTO proeftickets (gegevens) VALUES ($1)', [JSON.stringify(t)]);
console.log(`${TICKETS.length} proeftickets klaargezet${weg.length ? `; ${weg.length} werkorders uit een eerdere proef verwijderd` : ''}.`);

// Ophalen en afleveren hebben in de planner een werksoort nodig. Ontbreekt die, dan komt er een eenvoudige bij.
for (const [soort, naam] of [['ophalen', 'Fiets ophalen'], ['afleveren', 'Fiets afleveren']]) {
  const [bestaat] = await q('SELECT 1 FROM werksoorten WHERE organisatie_id=1 AND soort=$1', [soort]);
  if (bestaat) continue;
  const [nieuw] = await q(`INSERT INTO werksoorten (organisatie_id, code, naam, duur_min, soort) VALUES (1,$1,$2,20,$1) ON CONFLICT (organisatie_id, code) DO NOTHING RETURNING id`, [soort, naam]);
  if (nieuw) console.log(`Werksoort "${naam}" toegevoegd (er was er nog geen voor ${soort}).`);
}

// Zonder ritten in de komende dagen valt er niets in te plannen. Staan er geen, dan zet het script er voor de proef een paar open.
const n = nu(), eerste = regelsVoor(o.instellingen).eersteDag(n);
const [{ aantal }] = await q(`SELECT count(*)::int AS aantal FROM ritten WHERE organisatie_id=1 AND status='open' AND datum BETWEEN $1 AND $2`, [eerste, datumPlus(eerste, 9)]);
if (!aantal) {
  const monteurs = await q('SELECT id, naam FROM monteurs WHERE organisatie_id=1 AND actief ORDER BY id LIMIT 2');
  if (!monteurs.length) console.log('Let op: er zijn geen monteurs en geen ritten. Voeg een monteur toe en zet ritten open (of draai npm run demo op een lege database); anders zijn er geen mogelijkheden om in te plannen.');
  let gemaakt = 0;
  for (let i = 0; i < 10 && monteurs.length; i++) {
    const d = datumPlus(eerste, i);
    if ([0, 6].includes(weekdag(d))) continue;
    for (const m of monteurs) gemaakt += (await q('INSERT INTO ritten (organisatie_id, datum, monteur_id, pauze_min) VALUES (1,$1,$2,$3) ON CONFLICT (datum, monteur_id) DO NOTHING RETURNING id', [d, m.id, Number(o.instellingen.pauze_min) || 0])).length;
  }
  if (gemaakt) console.log(`Er stonden geen ritten open in de komende dagen: voor de proef ${gemaakt} ritten opengezet (${monteurs.map(m => m.naam).join(' en ')}, alle regio's).`);
} else console.log(`${aantal} open ritten in de komende tien dagen: daar plant de proef op in.`);

console.log('De planner toont ze onder Vandaag, in het blok Nieuw binnen (als hij ook met PORTAAL_BRON=nagebootst draait).');
await sluit();
