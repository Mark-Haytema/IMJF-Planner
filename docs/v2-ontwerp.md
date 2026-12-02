# IkMaakJeFiets Portaal v2: ontwerp

Opgesteld: 2026-12-02. Besluit van Mark: het bestaande portaal (Replit, ±125.000 regels) wordt niet verder verbouwd. Er komt een v2 die voortbouwt op de planner in deze repository. Dit document is de bouwtekening; wie eraan bouwt houdt zich aan de namen en vormen hieronder en past dit document aan als iets anders moet.

## 1. Wat v2 is

Eén applicatie voor het hele werk van IkMaakJeFiets:

| Voor wie | Wat | Adres |
|---|---|---|
| Klant | een reparatie aanvragen | `/` (was: het formulier op het oude portaal) |
| Klant | status volgen zonder account | `/status/<token>` |
| Klant | account: reparaties, fietsen, garantie, abonnement | `/account` |
| Klant | dag en tijdvak kiezen, monteur volgen | `/plan/<token>`, `/volg/<token>` (bestaat) |
| Partner | werkorders aanmaken en volgen | `/partner` |
| Kantoor | nieuw binnen, aanvragen, planning, klanten, partners, instellingen | `/beheer` (bestaat, groeit) |
| Werkplaats | bord, innemen, fases | `/werkplaats` |
| Monteur op locatie | route van de dag | `/monteur` (bestaat) |

Wat uit het oude portaal NIET terugkomt (besluit van Mark, 29-11-2026): CycleSoftware, Stripe, Bumbal, de prijsrekenaar in beheer, externe werkplaatsen, de chat per werkorder, offertes/tijdregistratie/checklists voor monteurs (dat gebeurt in Wilmar), de Zebra-labelprinter. Wat blijft: Plug&Pay (abonnementen), Aircall, Fast Lane, kortingscodes, garantie, GA4, Wilmar (werkplaats en facturen), Moneybird, Pay.nl, WATI, e-mail.

## 2. Techniek

Dezelfde keuzes als de planner, omdat die bewezen zijn: Node.js 20+ (ESM, gewoon JavaScript), Express 4, PostgreSQL via `pg`, schermen in gewone HTML en JavaScript-modules zonder bouwstap, één `public/stijl.css` met de huisstijl, tests met `node --test`. Geen nieuwe afhankelijkheden zonder goede reden.

- Tijd in Europe/Amsterdam; datums als tekst `JJJJ-MM-DD`; tijden als minuten na middernacht; de klok uit `src/tijd.js`.
- Bedragen als hele centen (`_cent`), nooit als kommagetal.
- Database alleen aanvullend (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`).
- Alles in het Nederlands: tabellen, kolommen, functies, commentaar, schermteksten. Klantteksten in de je-vorm, met een Engelse variant waar de klant die nu ook heeft.
- Elke route heeft een toegangscontrole of staat bewust op de lijst van openbare routes. Een test bewaakt die lijst (zie 6).

## 3. Gegevensmodel

De planner heeft `werkorders` (één bezoek op locatie: stop, ophalen of afleveren) en alles voor ritten. Daar komt de **aanvraag** boven te staan: wat de klant vraagt, van binnenkomst tot afgerond. Een aanvraag kan nul, één of meer werkorders hebben (werkplaats: nul; op locatie: één; ophalen en terugbrengen: twee).

Nieuwe tabellen (namen vast; kolommen mogen groeien):

| Tabel | Inhoud |
|---|---|
| `klanten` | naam, e-mail (uniek, kleine letters), telefoon, zakelijk, bedrijfsnaam, adres, taal, `wachtwoord_hash`, `email_bevestigd_op`, `whatsapp_toestemming`, `marketing_toestemming`, `oud_id` (voor de overzetting) |
| `fietsen` | `klant_id`, merk, model, type, framenummer, kleur, notitie, `qr_token`, actief |
| `aanvragen` | `nummer` (leesbaar, uniek), `klant_id`, `bron` (klant, partner, kantoor), `partner_id`, `soort` (op_locatie, ophalen_brengen, werkplaats), `status`, adres met `lat`/`lon`, `klant_opmerking`, `instructies` (intern), `duur_min`, `prijsindicatie_cent`, `voorrijkosten_cent`, `kortingscode`, `fast_lane`, `garantie`, `whatsapp_toestemming`, `taal`, `token` (voor `/status`), `beslist_op`, `beslist_door`, `reden`, tijdstempels |
| `aanvraag_fietsen` | `aanvraag_id`, `fiets_id` (mag leeg), merk, model, type, klacht, `werkplaats_fase` |
| `bijlagen` | `aanvraag_id`, `aanvraag_fiets_id`, soort (foto, video, aankoopnota), mime, grootte, `sleutel` (waar het bestand staat), wie het toevoegde |
| `aanvraag_logboek` | `aanvraag_id`, tijd, wie, rol, soort, tekst |
| `memos` | `aanvraag_id`, door, tekst (intern, nooit zichtbaar voor de klant) |
| `partners` | naam, kvk, contact, status (aangevraagd, actief, geblokkeerd) |
| `partner_gebruikers` | `partner_id`, naam, e-mail, `wachtwoord_hash`, actief |
| `kortingscodes` | code, soort (procent, bedrag), waarde, geldig van/tot, maximum, gebruikt, actief |
| `garantieaanvragen` | `klant_id`, `aanvraag_id` (de oorspronkelijke reparatie, mag leeg), fiets, omschrijving, status, besluit |
| `abonnementen` | `klant_id`, plan, status, bron, `extern_id`, sinds, tot |
| `eenmalige_codes` | voor e-mail bevestigen, wachtwoord vergeten en inloggen per link: doel, `klant_id` of `partner_gebruiker_id`, hash van de code, geldig tot, gebruikt op |
| `integratie_log` | per aanroep naar buiten: dienst, wat, uitkomst, duur, fout (zonder geheimen of persoonsgegevens) |

Aanvullingen op bestaande tabellen: `werkorders.aanvraag_id`; `regios.voorrijkosten_cent`, `regios.fast_lane`, `regios.zichtbaar_voor_klant` (de regio's van de planner zijn ook het servicegebied: één bron); `gebruikers.totp_geheim`, `gebruikers.totp_actief`, `gebruikers.herstelcodes`; `monteurs.email`.

**Status van een aanvraag**: `nieuw` → `afwachting` (met reden) of `goedgekeurd` → `afgerond`; daarnaast `afgewezen` en `geannuleerd`. Wat de klant ziet wordt daaruit en uit de werkorders en werkplaatsfases afgeleid door één functie (`klantStatus`): Aangemeld, In behandeling, Afspraak plannen, Ingepland, Monteur onderweg, Aan het werk, Klaar voor ophalen (werkplaats), We brengen je fiets terug (ophalen en brengen, toegevoegd in stap 1), Afgerond; en bij een afgewezen of geannuleerde aanvraag Niet aangenomen of Geannuleerd.

**Ophalen en brengen** (stap 1): Nieuw binnen maakt de werkorder om op te halen (referentie = aanvraagnummer). De werkorder om terug te brengen (`<nummer>-T`) ontstaat vanzelf zodra alle fietsen in de werkplaats op `klaar` staan; de klant krijgt dan de planlink. De aanvraag is afgerond als het terugbrengen is afgerond.

**Werkplaatsfases** per fiets: `verwacht`, `ingenomen`, `diagnose`, `wacht_op_onderdelen`, `in_reparatie`, `klaar`, `opgehaald`.

## 4. Onderdelen in de code

| Bestand | Doel |
|---|---|
| `src/aanvragen.js` | de kern: aanmaken, status en overgangen, logboek, `klantStatus`, koppelen aan werkorders |
| `src/klanten.js` | klant vinden of aanmaken op e-mail, fietsen, samenvoegen |
| `src/accounts.js` | inloggen voor klant en partner (wachtwoord met scrypt zoals `gebruikers`), eenmalige codes, sessiecookies via `src/auth.js` |
| `src/totp.js` | tweede stap voor kantoor (RFC 6238, met `node:crypto`, geen pakket) en herstelcodes |
| `src/opslag.js` | bestanden bewaren en ophalen. Nu op schijf (`UPLOAD_MAP`), later S3/R2 achter dezelfde functies |
| `src/prijs.js` | voorrijkosten uit de regio, Fast Lane-toeslag, kortingscode; geeft een indicatie, geen factuur |
| `src/portaalbron.js` | uitvoering `eigen`: Nieuw binnen leest de eigen `aanvragen`. `PORTAAL_BRON=eigen` wordt de standaard van v2 |
| `src/integraties/*.js` | per dienst één bestand met een vaste set functies en drie standen: `uit`, `nagebootst`, `echt`. Zie 5 |
| `src/routes/aanvraag.js` | openbaar: formulier, postcodecontrole, uploaden, indienen, `/status/<token>` |
| `src/routes/account.js` | klantaccount |
| `src/routes/partner.js` | partnerportaal |
| `src/routes/werkplaats.js` | werkplaatsbord |
| `src/routes/kantoor-*.js` | beheer: `kantoor-aanvragen.js`, `kantoor-klanten.js`, `kantoor-partners.js`, `kantoor-instellingen.js` (kortingscodes, garantie, servicegebied) |
| `public/aanvraag.html` + `public/aanvraag/` | het formulier |
| `public/account.html` + `public/account/` | klantaccount |
| `public/partner.html` + `public/partner/` | partnerportaal |
| `public/werkplaats.html` + `public/werkplaats/` | werkplaatsbord |
| `public/beheer/` | nieuwe modules voor het kantoor |

Toegang: kantoor via het bestaande cookie `beheer` (nu met tweede stap); monteur via `monteur`; klant via een nieuw cookie `klant`; partner via `partner`. Dezelfde ondertekening als nu (`src/auth.js`). Rollen voor kantoor: `beheerder`, `planner` (bestaan), en `werkplaats` (alleen het werkplaatsbord en wat daarbij hoort).

## 5. Koppelingen naar buiten

De geldstromen zijn het risico van een nieuwbouw. Daarom:

- Elke dienst zit achter één bestand in `src/integraties/` met een kleine, vaste set functies. De rest van v2 weet niet welke stand er draait.
- Standaard staat elke koppeling `uit`. `nagebootst` doet alsof en schrijft in `integratie_log`, zodat alle schermen te testen zijn zonder één aanroep naar buiten.
- De echte uitvoering komt per dienst, in deze volgorde, elk met tests tegen een proefomgeving van die dienst en naast het oude portaal totdat de uitkomsten gelijk zijn: e-mail (bestaat) → WATI (bestaat) → Plug&Pay (alleen lezen: abonnementsstatus) → Wilmar (werkorder aanmaken, status lezen) → Pay.nl → Moneybird.
- **Tot een geldstroom in v2 is bewezen, blijft het oude portaal die uitvoeren.** v2 neemt eerst de voorkant over (aanvragen, beoordelen, plannen, klant, partner, werkplaatsbord); de boekhoudmotor verhuist als laatste.

| Dienst | Functies die v2 nodig heeft |
|---|---|
| Wilmar | werkorder aanmaken en bijwerken, status per fiets ophalen, factuur ophalen |
| Moneybird | contact vinden of aanmaken, factuur vastleggen, betaling boeken |
| Pay.nl | betaallink maken, betaalstatus ontvangen, uitbetalingen ophalen |
| Plug&Pay | abonnementsstatus van een klant ophalen, wijziging ontvangen |
| Aircall | beller herkennen (klant opzoeken op nummer), contact bijwerken |
| GA4 | gebeurtenis "aanvraag ingediend" en "aanvraag goedgekeurd" |

## 6. Kwaliteit, vanaf de eerste regel

Wat in het oude portaal misging, mag hier niet opnieuw gebeuren:

- **Toegang:** een test (`test/routes-toegang.test.js`) leest alle routes van de draaiende app en faalt bij een route zonder toegangscontrole die niet op de lijst van openbare routes staat. Nieuwe openbare routes krijgen op de route zelf `openbaar('reden')` (uit `src/auth.js`); niet toegestaan onder `/api/beheer`, `/api/werkplaats` en `/api/monteur`.
- **Geen automatische rechten:** een account krijgt alleen rechten doordat een beheerder ze geeft.
- **Uploads:** grootte, soort en aantal worden op de server gecontroleerd; een tempolimiet per bezoeker op alles wat openbaar is.
- **Gegevens van een ander:** elke route van klant en partner haalt de eigenaar uit de sessie, nooit uit het verzoek.
- **Geheimen** staan alleen in `.env`; nooit in de repository, nooit in een logregel.
- **Tests** voor elke regel in de kern (overgangen, prijs, toegang) en voor elk scherm minstens één doorloop in een browser.

## 7. Overzetten van het oude portaal

Later, als v2 de voorkant aankan: een script dat klanten, fietsen, lopende aanvragen, partners en abonnementen uit de oude database leest en in v2 zet (`oud_id` bewaart de herkomst). Het wordt geoefend op een kopie. Wachtwoorden van klanten gaan niet mee als de oude vorm niet veilig over te nemen is; klanten loggen dan de eerste keer in met een link per e-mail.

## 8. Bouwvolgorde

1. **Fundament (klaar, 02-12-2026):** gegevensmodel, de kern (`aanvragen`, `klanten`, `accounts`, `totp`, `opslag`, `prijs`), de uitvoering `eigen` van de portaalbron, het geraamte van de koppelingen, voorbeeldgegevens, de bewaker voor routes.
2. **Schermen, naast elkaar (klaar in versie 0.18, 02-12-2026):** aanvraagformulier en statuspagina; klantaccount; kantoor (aanvragen, klanten, partners, instellingen, inloggen met tweede stap); werkplaatsbord; partnerportaal. Daarna een onafhankelijke veiligheidscontrole, waarvan alle punten zijn verwerkt (`test/v2-veiligheid.test.js`).
3. **Koppelingen**, één voor één (zie 5).
4. **Overzetten** en per onderdeel overstappen.
