# IMJF planner en Portaal v2

Eigen software van IkMaakJeFiets (fietsreparatie op locatie, ophalen/brengen en in de werkplaats, regio Amsterdam). Begonnen als routeplanner die Bumbal vervangt; sinds versie 0.18 één programma voor het hele werk (Portaal v2: aanvragen, kantoor, klantaccount, partnerportaal, werkplaatsbord). Eigenaar: Mark Haytema. Het oude portaal (portal.ikmaakjefiets.nl, aparte repository `IkMaakJeFiets-Portal`, draait op Replit) draait nog en wordt niet verder verbouwd.

Lees eerst `docs/besluiten-en-uitgangspunten.md`: besluiten, wat er in Bumbal en het portaal is gezien, de stand per versie, wat nog nooit is getest en de open vragen. Werk dat bestand bij als er iets wordt besloten of opgeleverd.

## Afspraken met Mark

- Alles in het Nederlands: gesprek, schermteksten, code-commentaar, commit-berichten. Klantteksten in de je-vorm.
- Doorwerken zolang er werk ligt waar om is gevraagd; een tussenstand melden mag. Bij een gewone hobbel eerst zelf een andere weg zoeken.
- Voor alles wat niet terug te draaien is eerst toestemming vragen.
- Geen persoonsgegevens naar externe diensten zonder akkoord.
- In Bumbal en in het portaal alleen kijken: geen tickets goedkeuren, afwijzen of verwijderen, geen instellingen opslaan, geen API-sleutels lezen.
- Eerlijk melden wat niet is getest.

## Opbouw

Node.js 20+ (ESM, gewoon JavaScript), Express 4, PostgreSQL (`pg`), nodemailer. Schermen in gewone HTML en JavaScript, zonder bouwstap.

| Map | Inhoud |
|---|---|
| `src/server.js` | start, minuut- en uurlus (ritten sluiten, herinneringen, dagoverzicht) |
| `src/schema.sql`, `src/db.js` | database (alleen aanvullende `ALTER TABLE ... IF NOT EXISTS`), standaardinstellingen |
| `src/planning.js`, `src/regels.js` | beschikbaarheid, boekregels per werksoort, vastzetten, regio's (postcode of getekende grens) |
| `src/rekenmotor.js`, `src/optimizer.js`, `src/reistijd.js` | VROOM (`VROOM_URL`) met de ingebouwde rekenmotor als vangnet; OSRM optioneel |
| `src/operatie.js`, `src/automaat.js` | aandachtslijst, overdragen, uitval, vaste regels in het rooster, wachtlijst |
| `src/dynamisch.js`, `src/integraties/claude.js`, `src/routes/kantoor-dynamisch.js` | dynamisch openzetten (0.22): de planner zet zelf een rit open voor regio's waar minstens 5 werkorders wachten, op voorstel van Claude (sleutel bij Instellingen > Koppelingen; anders ingebouwde regels) en na een harde controle in code. Rooster = `weekindeling` met `dynamisch`; rondes in `dynamiek_rondes`; scherm `public/beheer/dynamisch.js`. Naar Claude gaan alleen aantallen, datums en nummers, nooit gegevens van klanten of monteurs. Lees het stuk hierover in `docs/v2-bouwstenen.md` |
| `src/berichten.js`, `src/wati.js` | e-mail, WhatsApp (WATI of webhook), meldingen naar het portaal |
| `src/portaalbron.js`, `src/routes/beheer5.js` | "Nieuw binnen": werkorders uit het portaal beoordelen en inplannen. `PORTAAL_BRON` = `uit` (standaard), `nagebootst` (proef, tabel `proeftickets`, `npm run proeftickets`) of `portaal` (de echte koppeling via `PORTAAL_API_URL` en `PORTAAL_API_SLEUTEL`; de portaalkant staat in de portaal-repository achter `PLANNER_KOPPELING`) |
| `src/routes/` | `portaal.js` (`/api/v1`, Bearer-sleutel), `klant.js`, `monteur.js`, `beheer*.js` (`beheer4.js`: gesprekken met monteurs, tellers, zoeken) |
| **Portaal v2, kern** | `src/aanvragen.js` (aanvraag boven werkorder: aanmaken, status, fases, logboek), `klanten.js`, `accounts.js` (klant- en partneraccounts, eenmalige codes, sessies), `totp.js` (tweede stap kantoor), `opslag.js` (bijlagen op schijf in `UPLOAD_MAP`, uploadpoort, `stuurBestand`), `prijs.js` (servicegebied, prijsindicatie, kortingscodes), `aanvraagberichten.js` (mails rond een aanvraag), `integraties/` (geraamte; `beschrijvingen.js` beschrijft per dienst de velden en de verbindingstest), `koppelingen.js` en `geheimen.js` (sleutels van WATI, Moneybird, Aircall en Wilmar uit Instellingen > Koppelingen: versleuteld bewaard, nooit terug naar de browser), `achtergronden.js` (welke achtergrond achter welk scherm, eigen achtergronden; beheer in Instellingen > Bedrijf en huisstijl, sinds 0.21) |
| **Portaal v2, routes** | `src/routes/aanvraag.js` (`/api/aanvraag`: formulier en statuspagina, openbaar), `account.js` (`/api/account`, cookie `klant`), `partner.js` (`/api/partner`, cookie `partner`), `werkplaats.js` (`/api/werkplaats`), `kantoor-aanvragen.js`, `kantoor-klanten.js`, `kantoor-partners.js`, `kantoor-instellingen.js`, `kantoor-koppelingen.js`, `kantoor-achtergronden.js` (allemaal onder `/api/beheer`; het laatste levert ook de eigen achtergronden uit op `/api/achtergrond`, openbaar) |
| `public/` | `/beheer` (kantoor; `beheer.js` met modules in `public/beheer/`), `/plan/<token>` en `/volg/<token>` (klant), `/monteur` (`monteur.html` is alleen de schil; de app staat in `public/monteur/`). **v2:** `/` (aanvraagformulier, `public/aanvraag/`; altijd donker, met de meelopende werkbon uit `werkbon.js` en een achtergrondvideo van een eigen foto; geen 3D, geen foto's en geen keuze voor de soort fiets: alleen e-bikes en bakfietsen, zie versie 0.20), `/status/<token>`, `/account` (`public/account/`), `/partner` (`public/partner/`), `/werkplaats` (`public/werkplaats/`); bouwstenen voor schermen in `public/gedeeld.js`; de achtergrond (eigen foto met een rustige lus) achter het formulier en de inlogschermen in `public/achtergrond.js`, de meegeleverde bestanden in `public/achtergrond/`; welke waar staat kiest kantoor in Instellingen (`public/beheer/achtergronden.js`) |
| `deploy/` | server, cloud, Cloudflare, back-up en herstel, WhatsApp-sjablonen, portaalkoppeling |
| `app/` | iPhone-app voor monteurs (Capacitor 7, iOS-project in `app/ios`, adres van de planner instelbaar); bouwklaar, niet gebouwd of getest. Zie `app/LEESMIJ.md` |

Vaste keuzes: tijd in Europe/Amsterdam, datums als tekst `JJJJ-MM-DD`, tijden als minuten na middernacht. `zetKlok()` zet in tests een nepklok; `now()` in de database blijft de echte tijd, dus gebruik in logica die getest wordt de klok uit `src/tijd.js` en niet `now()`. Schermen gebruiken de hulpfunctie `h()` uit `public/gedeeld.js`; kaarten zijn Leaflet met OpenStreetMap. Huisstijl (van ikmaakjefiets.nl, sinds 0.13): oranje `#F18C25` met witte tekst, zwarte `.held`-blokken met koppen in kapitalen (Archivo), pilknoppen, lopende tekst in Plus Jakarta Sans; alles in `public/stijl.css` (per versie en per schermgroep een eigen deel), de ontwerpen in `docs/ontwerp-0.13/`. Op de monteur-pagina staat donkere tekst op oranje, voor het contrast buiten. Het aanvraagformulier en de statuspagina zijn altijd donker (`body.aanv`, wens van Mark: speels maar deels zakelijk, geen 3D, geen foto's).

## Draaien en testen

```
npm ci
DATABASE_URL=postgresql://<gebruiker>:<wachtwoord>@127.0.0.1:5432/planner_test npm test
```

De testdatabase wordt leeggemaakt; gebruik nooit een database met echte gegevens. Zonder `DATABASE_URL` worden de meeste tests overgeslagen. Met `VROOM_URL` (bijvoorbeeld `docker run -d -p 3999:3000 ghcr.io/vroom-project/vroom-docker:v1.14.0` en `VROOM_URL=http://127.0.0.1:3999`) draait ook de VROOM-test; zonder is er één overgeslagen. Stand: 302 tests. De reeks draait één bestand tegelijk; draai nooit twee testbestanden tegelijk op dezelfde database. Bijlagen uit tests komen in `UPLOAD_MAP` (zet die op een tijdelijke map).

Lokaal bekijken: `start-lokaal.command` of `docker compose -f docker-compose.lokaal.yml up --build` (planner op poort 3000, wachtwoord `test`, Mailpit op 8025). Zie `TESTEN.md`. Voorbeeldgegevens voor v2: `npm run demo2` (logins in `docs/v2-bouwstenen.md`).

## Werkwijze in deze repository

- `.github/workflows/ios.yml` bouwt de iPhone-app naar TestFlight; start alleen met de hand of bij een tag `app-v*`.
- Elke wijziging op `main` start op GitHub de tests (met en zonder VROOM) en daarna het uitrollen. Uitrollen wordt overgeslagen zolang de secrets `SERVER_HOST`, `SERVER_USER`, `SERVER_SSH_KEY` en `SERVER_HOST_KEY` ontbreken. Draai de tests lokaal voordat je naar `main` stuurt.
- Bij een oplevering: versie in `package.json` en bovenaan `README.md` ophogen, een stuk "Nieuw in versie ..." in `README.md`, en `docs/besluiten-en-uitgangspunten.md` bijwerken.
- Geheimen staan alleen in `.env` op de server (staat in `.gitignore`); nooit in de repository. Sleutels van koppelingen vult kantoor in het scherm in; die staan versleuteld in de database, met `GEHEIMEN_SLEUTEL` uit `.env` (zie `deploy/KOPPELINGEN.md`). Lees in `docs/v2-bouwstenen.md` het stuk over koppelingen voordat je er een dienst bij zet of een verzoek naar buiten toevoegt (`veiligVerzoek`, `wisGeheimen`).
- De repository is openbaar: geen foto's met herkenbare personen of klantgegevens erin zonder toestemming.
- Wijzigingen aan de database alleen aanvullend, zodat een bestaande installatie bij het starten vanzelf meekomt.
- Portaal v2: elke route heeft een toegangscontrole of `openbaar('reden')` (`test/routes-toegang.test.js` bewaakt dat), en een rem als hij schrijft of zoekt. Lees in `docs/v2-bouwstenen.md` het stuk over de veiligheidscontrole voordat je een openbaar formulier, een mail of een upload toevoegt; `test/v2-veiligheid.test.js` legt de punten vast.
- Schrijf geen details van nog open zwakke plekken van het oude portaal in deze repository; meld die aan Mark.

## Waar het project staat

- De code is af tot en met versie 0.22; er draait nog niets in productie.
- **Dynamisch plannen (besloten 06-12-2026, versie 0.22):** Mark wil van de vaste weekindeling af; het rooster zegt wie wanneer werkt en de planner zet zelf ritten open (minstens 5 werkorders per rit). Gebouwd en getest tegen een nagebootste Claude-dienst; de echte dienst is nog nooit aangeroepen (Mark vult zelf een API-sleutel in). Open keuzes staan in `docs/besluiten-en-uitgangspunten.md` onder "Keuzes in 0.22".
- Hosting: Mark wil Cloudflare gebruiken. De planner kan niet óp Cloudflare draaien (zie `deploy/CLOUDFLARE.md`); voorbereid is Cloudflare Tunnel vóór een gewone server. Nog te kiezen: de server, en welk domein in Cloudflare komt.
- **Portaal v2 (besloten 02-12-2026):** het oude portaal wordt niet verder verbouwd; deze repository groeit uit tot één programma voor het hele werk (aanvragen, beoordelen en inplannen, klantaccount, partnerportaal, werkplaatsbord, kantoor). Stand (versie 0.21): het fundament en alle schermen staan, het aanvraagformulier en de statuspagina hebben een eigen donker ontwerp (ontwerpen in `docs/ontwerp-v2/`), de veiligheidscontroles zijn verwerkt, kantoor kan de sleutels van WATI, Moneybird, Aircall en Wilmar invullen en testen; nog te doen: de uitwisseling zelf met Wilmar, Moneybird en Aircall (alleen WATI werkt echt), het overzetten van de gegevens uit het oude portaal en de overstap. Lees `docs/v2-ontwerp.md` (bouwtekening) en `docs/v2-bouwstenen.md` (handleiding voor wie eraan bouwt) vóór je iets aan v2 doet. `docs/plan-een-pakket.md` is het eerdere plan (twee programma's achter één login); de inventaris van het oude portaal daarin blijft bruikbaar, de stappen zijn vervangen door de bouwvolgorde van v2. De portaalcode staat in `Mark-Haytema/IkMaakJeFiets-Portal` (TypeScript, React, Drizzle; draait op Replit met echte klanten en geldstromen: daar niets wijzigen zonder afspraak).
- Portaalkoppeling: de keten aanvraag in het portaal, beoordelen en inplannen in de planner, besluit en afspraak terug naar het portaal werkt in een testopstelling (versie 0.17); in productie staat hij nog niet aan. De patch in `deploy/portaal-koppeling/portaal/` is verouderd en wordt niet meer gebruikt. Het portaal draait buiten Replit in een testopstelling; zie in de portaal-repository `docs/testopstelling.md` en `docs/planner-koppeling.md`.
- Daarna: maildienst, WATI-sjablonen laten goedkeuren, proef volgens `PILOT.md` en `LIVEGANG.md`.
