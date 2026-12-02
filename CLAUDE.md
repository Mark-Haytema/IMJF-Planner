# IMJF planner

Eigen routeplansoftware van IkMaakJeFiets (fietsreparatie op locatie en ophalen/brengen, regio Amsterdam). Vervangt Bumbal. Eigenaar: Mark Haytema. Het bestaande portaal (portal.ikmaakjefiets.nl, aparte repository `IkMaakJeFiets-Portal`, draait op Replit) meldt werkorders aan via de API van deze planner.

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
| `src/operatie.js`, `src/automaat.js` | aandachtslijst, overdragen, uitval, vaste week, wachtlijst |
| `src/berichten.js`, `src/wati.js` | e-mail, WhatsApp (WATI of webhook), meldingen naar het portaal |
| `src/portaalbron.js`, `src/routes/beheer5.js` | "Nieuw binnen": werkorders uit het portaal beoordelen en inplannen. `PORTAAL_BRON` = `uit` (standaard), `nagebootst` (proef, tabel `proeftickets`, `npm run proeftickets`) of `portaal` (de echte koppeling via `PORTAAL_API_URL` en `PORTAAL_API_SLEUTEL`; de portaalkant staat in de portaal-repository achter `PLANNER_KOPPELING`) |
| `src/routes/` | `portaal.js` (`/api/v1`, Bearer-sleutel), `klant.js`, `monteur.js`, `beheer*.js` (`beheer4.js`: gesprekken met monteurs, tellers, zoeken) |
| `public/` | `/beheer` (kantoor; `beheer.js` met modules in `public/beheer/`), `/plan/<token>` en `/volg/<token>` (klant), `/monteur` (`monteur.html` is alleen de schil; de app staat in `public/monteur/`) |
| `deploy/` | server, cloud, Cloudflare, back-up en herstel, WhatsApp-sjablonen, portaalkoppeling |
| `app/` | iPhone-app voor monteurs (Capacitor 7, iOS-project in `app/ios`, adres van de planner instelbaar); bouwklaar, niet gebouwd of getest. Zie `app/LEESMIJ.md` |

Vaste keuzes: tijd in Europe/Amsterdam, datums als tekst `JJJJ-MM-DD`, tijden als minuten na middernacht. `zetKlok()` zet in tests een nepklok; `now()` in de database blijft de echte tijd, dus gebruik in logica die getest wordt de klok uit `src/tijd.js` en niet `now()`. Schermen gebruiken de hulpfunctie `h()` uit `public/gedeeld.js`; kaarten zijn Leaflet met OpenStreetMap. Huisstijl (van ikmaakjefiets.nl, sinds 0.13): oranje `#F18C25` met witte tekst, zwarte `.held`-blokken met koppen in kapitalen (Archivo), pilknoppen, lopende tekst in Plus Jakarta Sans; alles in `public/stijl.css` (per versie en per schermgroep een eigen deel), de ontwerpen in `docs/ontwerp-0.13/`. Op de monteur-pagina staat donkere tekst op oranje, voor het contrast buiten.

## Draaien en testen

```
npm ci
DATABASE_URL=postgresql://<gebruiker>:<wachtwoord>@127.0.0.1:5432/planner_test npm test
```

De testdatabase wordt leeggemaakt; gebruik nooit een database met echte gegevens. Zonder `DATABASE_URL` worden de meeste tests overgeslagen. Met `VROOM_URL` (bijvoorbeeld `docker run -d -p 3999:3000 ghcr.io/vroom-project/vroom-docker:v1.14.0` en `VROOM_URL=http://127.0.0.1:3999`) draait ook de VROOM-test; zonder is er één overgeslagen. Stand: 118 tests.

Lokaal bekijken: `start-lokaal.command` of `docker compose -f docker-compose.lokaal.yml up --build` (planner op poort 3000, wachtwoord `test`, Mailpit op 8025). Zie `TESTEN.md`.

## Werkwijze in deze repository

- `.github/workflows/ios.yml` bouwt de iPhone-app naar TestFlight; start alleen met de hand of bij een tag `app-v*`.
- Elke wijziging op `main` start op GitHub de tests (met en zonder VROOM) en daarna het uitrollen. Uitrollen wordt overgeslagen zolang de secrets `SERVER_HOST`, `SERVER_USER`, `SERVER_SSH_KEY` en `SERVER_HOST_KEY` ontbreken. Draai de tests lokaal voordat je naar `main` stuurt.
- Bij een oplevering: versie in `package.json` en bovenaan `README.md` ophogen, een stuk "Nieuw in versie ..." in `README.md`, en `docs/besluiten-en-uitgangspunten.md` bijwerken.
- Geheimen staan alleen in `.env` op de server (staat in `.gitignore`); nooit in de repository.
- Wijzigingen aan de database alleen aanvullend, zodat een bestaande installatie bij het starten vanzelf meekomt.

## Waar het project staat

- De code is af tot en met versie 0.17; er draait nog niets in productie.
- Hosting: Mark wil Cloudflare gebruiken. De planner kan niet óp Cloudflare draaien (zie `deploy/CLOUDFLARE.md`); voorbereid is Cloudflare Tunnel vóór een gewone server. Nog te kiezen: de server, en welk domein in Cloudflare komt.
- **Portaal v2 (besloten 02-12-2026):** het oude portaal wordt niet verder verbouwd; deze repository groeit uit tot één programma voor het hele werk (aanvragen, beoordelen en inplannen, klantaccount, partnerportaal, werkplaatsbord, kantoor). Lees `docs/v2-ontwerp.md` (bouwtekening) en `docs/v2-bouwstenen.md` (handleiding voor wie eraan bouwt) vóór je iets aan v2 doet. `docs/plan-een-pakket.md` is het eerdere plan (twee programma's achter één login); de inventaris van het oude portaal daarin blijft bruikbaar, de stappen zijn vervangen door de bouwvolgorde van v2. De portaalcode staat in `Mark-Haytema/IkMaakJeFiets-Portal` (TypeScript, React, Drizzle; draait op Replit met echte klanten en geldstromen: daar niets wijzigen zonder afspraak).
- Portaalkoppeling: de keten aanvraag in het portaal, beoordelen en inplannen in de planner, besluit en afspraak terug naar het portaal werkt in een testopstelling (versie 0.17); in productie staat hij nog niet aan. De patch in `deploy/portaal-koppeling/portaal/` is verouderd en wordt niet meer gebruikt. Het portaal draait buiten Replit in een testopstelling; zie in de portaal-repository `docs/testopstelling.md` en `docs/planner-koppeling.md`.
- Daarna: maildienst, WATI-sjablonen laten goedkeuren, proef volgens `PILOT.md` en `LIVEGANG.md`.
