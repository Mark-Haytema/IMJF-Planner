# Portaal v2: bouwstenen voor de schermbouwers

Dit is wat stap 1 (het fundament) heeft neergezet. Lees eerst `docs/v2-ontwerp.md`. Hier staat per onderdeel wat je aanroept, wat erin gaat en wat eruit komt. De kopcommentaren in de bestanden zelf zijn de volledige uitleg; dit is het overzicht.

## Spelregels

1. **Eigen bestanden.** Elke schermgroep heeft een routebestand en een map in `public/`. Raak `src/schema.sql`, `src/server.js`, `src/auth.js`, `src/db.js` en de kernmodules (`aanvragen`, `klanten`, `accounts`, `totp`, `opslag`, `prijs`, `portaalbron`, `integraties/`) niet aan. Mist er iets in de kern, vraag het dan; bouw het niet zelf in een kernbestand.

   | Schermgroep | Routebestand (al gemount) | Pagina en module | CSS-blok in `public/stijl.css` |
   |---|---|---|---|
   | Aanvraagformulier en statuspagina | `src/routes/aanvraag.js` → `/api/aanvraag` | `/` → `public/aanvraag.html` + `public/aanvraag/app.js`; `/status/:token` → `public/status.html` + `public/aanvraag/status.js` | `/* == v2 aanvraag == */` |
   | Klantaccount | `src/routes/account.js` → `/api/account` | `/account` en alles eronder → `public/account.html` + `public/account/app.js` | `/* == v2 account == */` |
   | Kantoor | `src/routes/kantoor-aanvragen.js`, `kantoor-klanten.js`, `kantoor-partners.js`, `kantoor-instellingen.js` → `/api/beheer` | `/beheer` (bestaat) + nieuwe modules in `public/beheer/` | `/* == v2 kantoor == */` |
   | Werkplaats | `src/routes/werkplaats.js` → `/api/werkplaats` | `/werkplaats` en alles eronder → `public/werkplaats.html` + `public/werkplaats/app.js` | `/* == v2 werkplaats == */` |
   | Partner | `src/routes/partner.js` → `/api/partner` | `/partner` en alles eronder → `public/partner.html` + `public/partner/app.js` | `/* == v2 partner == */` |

   Onder `/account`, `/partner` en `/werkplaats` serveert de server dezelfde pagina voor elk pad zonder punt; je module leest `location.pathname`. Bestanden met een punt (`/account/app.js`) komen gewoon uit `public/`.
2. **Eigen CSS-blok.** Zet je regels alleen onder je eigen kop, met het Edit-gereedschap, en begin klassen met je onderdeel (`.aanv-`, `.acc-`, `.kant-`, `.wp-`, `.prt-`). Gebruik de kleuren uit `:root` (`var(--merk)` enzovoort), niet zelf hexcodes.
3. **Eigenaar uit de sessie.** Klant: `req.klant.id`. Partner: `req.partner.partner_id`. Kantoor: `req.gebruiker`. Nooit een id van een klant of partner uit `req.body`, `req.query` of `req.params` als eigenaar gebruiken. Een aanvraag of fiets die niet van de sessie is: 404 (niet 403, dan verraad je dat hij bestaat).
4. **Bedragen in centen**, als heel getal (`_cent`). Op het scherm: `euro(cent)` uit `/gedeeld.js`.
5. **Tijd** uit `src/tijd.js` (`nuMoment()`, `nu()`), niet `now()` in SQL en niet `new Date()` voor logica die getest wordt.
6. **Elke route een toegangscontrole**, of `openbaar('reden')` op de route. `test/routes-toegang.test.js` faalt anders. Openbare routes die iets schrijven of zoeken krijgen ook een rem: `beperk(max, vensterMs)` uit `src/auth.js`.
7. **Geen geheimen of persoonsgegevens in logregels** (`console.log`, `integratie_log`, foutmeldingen).
8. Teksten in het Nederlands, klantteksten in de je-vorm, met een Engelse variant op klantschermen (`taal` van de klant of aanvraag).
9. Tests: per scherm minstens één doorloop in de browser (Playwright, `.cjs`), en een `node --test`-bestand voor je routes (zie `test/v2-kern.test.js` voor de opzet).

## Toegang (middleware)

| Wat | Uit | Zet op `req` | Gebruik |
|---|---|---|---|
| `eisKantoor` | `src/auth.js` | `req.gebruiker = { id, naam, rol }` (+ `email`) | elke kantoorgebruiker, ook rol `werkplaats`; alleen samen met `eisRol` |
| `eisBeheer` | `src/auth.js` | idem | kantoor met rol `beheerder` of `planner` (de rol `werkplaats` krijgt 403). Staat al op alle `kantoor-*.js` |
| `eisRol('beheerder', 'planner', 'werkplaats')` | `src/auth.js` | – | na `eisKantoor`/`eisBeheer`; staat al op `werkplaats.js` |
| `eisBeheerder` | `src/auth.js` | – | voor wijzigen van instellingen, gebruikers, kortingscodes |
| `eisKlant` | `src/accounts.js` | `req.klant = { id, naam, email, taal }` | staat al op `account.js` (onder de openbare routes) |
| `eisPartner` | `src/accounts.js` | `req.partner = { gebruiker_id, naam, email, partner_id, partner_naam }` | staat al op `partner.js`; een partner die niet `actief` is krijgt 403 |
| `openbaar('reden')` | `src/auth.js` | – | voor routes die voor iedereen zijn (formulier, inloggen) |
| `beperk(max, ms)` | `src/auth.js` | – | rem per adres (`ipSleutel`: IPv4-adres of IPv6-netwerk /64); maak per route een eigen exemplaar |
| `maakTeller(max, ms)` | `src/auth.js` | – | dezelfde teller voor een eigen sleutel (`.tel(sleutel)`, `.vol(sleutel)`, `.wis(sleutel)`), bv. per account of per ontvanger |
| `eigenHerkomst` | `src/auth.js` | – | staat in `server.js` op heel `/api`: een wijzigend verzoek uit een browser moet van de eigen pagina's komen (kop `Origin` of `Sec-Fetch-Site`); een programma zonder die koppen wordt niet geraakt |

```js
// src/routes/account.js: openbaar staat BOVEN account.use(eisKlant)
import { veilig, Fout, openbaar } from '../auth.js';
import { controleerWachtwoord, logIn, beperkInloggen } from '../accounts.js';
account.post('/inloggen', openbaar('klant logt in'), beperkInloggen(), veilig(async (req, res) => {
  const wie = await controleerWachtwoord('klant', req.body.email, req.body.wachtwoord);
  if (!wie) throw new Fout(401, 'E-mailadres of wachtwoord klopt niet');
  await logIn(req, res, 'klant', wie.id);
  res.json({ ok: true });
}));
// ... daaronder: account.use(eisKlant); en dan
account.get('/aanvragen', veilig(async (req, res) => res.json(await lijstAanvragen({ klant_id: req.klant.id }))));
```

Fouten: `throw new Fout(status, 'tekst voor de gebruiker')` in een handler binnen `veilig(...)`. Een 5xx wordt "Er ging iets mis" op het scherm en komt in de tabel `fouten`.

### Wat de veiligheidscontrole van 02-12-2026 heeft opgeleverd (houd je eraan)

- **Een naam van buiten is geen tekst die je vertrouwt.** Op een formulier dat iedereen kan invullen weiger je een webadres in een naam (`bevatLink` uit `src/klanten.js`; voor een bedrijfsnaam met `{ domeinMag: true }`). In een mail wordt alleen een link naar `basisUrl()` de knop (`alsHtml`).
- **Een e-mailadres invullen bewijst niet wie je bent.** Koppel aan een bestaande klant alleen wat geen kwaad kan (de aanvraag zelf); neem niets van die klant over (fietsen, adres, telefoon) en vul zijn kaart niet aan, tenzij hij is ingelogd of kantoor het doet.
- **Mails naar een adres dat een ander invult** krijgen een rem per ontvanger: `magMailNaar('soort', email)` uit `src/accounts.js` (vijf per uur), en het antwoord aan de invuller blijft hetzelfde.
- **Antwoordtijd verraadt niets:** bij "wachtwoord vergeten" en dergelijke gaat de mail op de achtergrond en duurt het antwoord altijd even lang.
- **Coördinaten komen van de server**, nooit uit het verzoek (anders is het servicegebied te omzeilen).
- **Opzoeken in een eigen lijst** op een waarde van buiten: `Object.hasOwn(LIJST, waarde)`, niet `LIJST[waarde]`.
- **Bestanden** stuur je met `stuurBestand` en de naam lees je met `bestandsnaamUit` (zie `src/opslag.js` hieronder).

## De kern

### `src/aanvragen.js`

| Functie | In | Uit |
|---|---|---|
| `maakAanvraag(invoer, opties)` | zie hieronder | details (zoals `aanvraagDetails(id, { voor: 'kantoor' })`) |
| `lijstAanvragen(filters)` | `{ status, soort, bron, partner_id, klant_id, fast_lane, fase, zoek, van, tot, sorteer: 'nieuwste'\|'oudste'\|'wachtend', limiet, vanaf }` (lijsten als array of `'a,b'`) | `{ totaal, aanvragen: [{ id, nummer, status, soort, naam, ..., aantal_fietsen, aantal_bijlagen, partner_naam, klant_status: { code, tekst } }] }` |
| `aanvraagDetails(id, { voor, taal })` | `voor`: `'kantoor'` (alles), `'klant'`/`'partner'` (zonder `instructies`, memo's en interne logregels) | `{ ...aanvraag, fietsen, bijlagen, logboek, werkorders (met plan_url, volg_url), partner, klant_status, klant (kantoor), memos (kantoor) }` of `null` |
| `aanvraagBijToken(token, taal)` | het token uit `/status/<token>` | details voor de klant, of `null` |
| `zetStatus(id, status, { door, rol, reden, afwachting_reden })` | overgangen in `OVERGANGEN`; `afwachting` eist een code uit `AFWACHTING_REDENEN` (bij `anders` ook `reden`); `afgewezen` eist `reden`; van `afwachting` terug naar `nieuw` mag alleen `rol: 'kantoor'` (403 voor anderen), zonder bericht aan de klant en met een logregel die de klant niet ziet | aanvraag-rij; 409 bij een overgang die niet mag |
| `wijzigAanvraag(id, velden, { door, rol })` | `rol: 'klant'` mag alleen `telefoon`, `klant_opmerking`, `whatsapp_toestemming`, `taal`; `'partner'` ook adres en `instructies`; beide alleen bij `nieuw`/`afwachting` | aanvraag-rij |
| `voegMemoToe(id, tekst, { door })`, `memosVan(id)` | intern | memo-rij(en) |
| `schrijfLog(id, tekst, { door, rol, soort, voor_klant })` | `voor_klant: true` = de klant en partner zien de regel | logboekregel |
| `zetFase(aanvraagFietsId, fase, { door, rol })` | `FASES`, volgorde in `FASE_OVERGANGEN` | aanvraagfiets met `fase_tekst`; alle fietsen `opgehaald` → aanvraag `afgerond`; ophalen en brengen: alle `klaar` → werkorder om terug te brengen |
| `maakWerkorderVoorAanvraag(id, { soort, werksoort, duur_min, stuur_planlink }, door)` | alleen bij `goedgekeurd` | werkorder-rij (met `aanvraag_id`) |
| `koppelWerkorder(id, werkorderId, { door })` | | `{ id, extern_ref }` |
| `klantStatus(aanvraag, { werkorders, fietsen, taal })`, `klantStatusVan(id, taal)` | | `{ code, tekst, toelichting, stappen: [{ code, tekst, klaar, huidig }], afspraak: { datum, datum_tekst, van, tot } \| null }` |

Constanten: `STATUSSEN`, `OVERGANGEN`, `AFWACHTING_REDENEN`, `FASES`, `FASE_TEKST`, `FASE_OVERGANGEN`, `KLANTSTAPPEN`, `SOORTEN`.

```js
// Het formulier dient in (src/routes/aanvraag.js)
const a = await maakAanvraag({
  soort: 'op_locatie',                                  // of 'ophalen_brengen', 'werkplaats'
  klant: { naam: 'Sanne de Vries', email: 'sanne@example.com', telefoon: '0612345678', zakelijk: false },
  adres: { straat: 'Javaplein', huisnummer: '21', postcode: '1095 CJ', plaats: 'Amsterdam' },   // lat/lon mag; anders PDOK
  fietsen: [{ merk: 'Gazelle', model: 'Orange', type: 'stadsfiets', klacht: 'Achterrem piept' }],
  klant_opmerking: 'Bel even aan', fast_lane: true, kortingscode: 'WELKOM10', whatsapp_toestemming: true,
  concept: req.body.concept,                            // bijlagen die al met dit formulier zijn geüpload
  extra: { voorkeur: 'liefst dinsdag' },                // vrije gegevens van je scherm (≤ 4 kB), kolom aanvragen.extra
}, { bron: 'klant', klantId: req.klant?.id ?? null });  // klantId ALLEEN uit de sessie
// a.nummer = 'A-10020', a.token, a.prijsindicatie_cent, a.klant_status ...
```

Partner: `maakAanvraag(invoer, { bron: 'partner', rol: 'partner', door: req.partner.naam, partner: { partner_id: req.partner.partner_id, gebruiker_id: req.partner.gebruiker_id } })`. Kantoor: `{ bron: 'kantoor', rol: 'kantoor', door: req.gebruiker.naam }` (mag buiten het servicegebied, zonder e-mail, met `instructies` en `duur_min`).

Afronden gaat vanzelf: als de monteur een werkorder van een aanvraag op klaar zet (`src/routes/monteur.js` roept `werkorderAfgerond` aan), of als alle fietsen in de werkplaats `opgehaald` zijn.

### `src/klanten.js`

`vindOfMaakKlant(gegevens)` → klant-rij met `nieuw: true/false` (bestaande velden blijven staan; een gegeven toestemming blijft gegeven). `klantBijId`, `klantBijEmail`, `wijzigKlant(id, velden)`, `fietsenVan(klantId)`, `maakFiets(klantId, { merk, model, type, framenummer, kleur, notitie })`, `wijzigFiets(klantId, fietsId, velden)` (404 als de fiets niet van die klant is), `qrTokenVoor(fietsId)`, `hangFietsAanKlant(aanvraagFietsId)`. Samenvoegen van dubbele klanten is nog niet gebouwd.

### `src/accounts.js`

`zetWachtwoord(soort, id, ww)` (≥ 10 tekens), `controleerWachtwoord(soort, email, ww)` → `{ soort, id }` of `null` (na tien mislukte pogingen op één account in een kwartier: 429), `accountBijEmail(soort, email)`, `magMailNaar(soort, email)` (rem per ontvanger), `vervalCodes(soort, id)` (na een ander e-mailadres), `heeftSessie(req, soort, id)`, `maakCode(soort, id, doel)` → code voor in een link (geldig: `email_bevestigen` 48 uur, `wachtwoord_vergeten` 60 min, `inloggen` 15 min; een nieuwe code maakt de vorige ongeldig), `gebruikCode(doel, code, { behoudWachtwoord })` → `{ soort, id }` of `null` (één keer; bij een nog niet bevestigd account vervalt het wachtwoord dat erop stond, tenzij de route dat wachtwoord zelf heeft gecontroleerd en `behoudWachtwoord: true` meegeeft; zet ook `email_bevestigd_op`), `logIn(req, res, soort, id)`, `logUit(req, res, soort)`, `stuurAccountMail({ aan, onderwerp, tekst, taal })`. `soort` is `'klant'` of `'partner'`. Een nieuw wachtwoord maakt alle oude sessies ongeldig.

```js
// Wachtwoord vergeten: altijd hetzelfde antwoord, of het adres nu bestaat of niet.
const wie = await accountBijEmail('klant', req.body.email);
if (wie) await stuurAccountMail({ aan: req.body.email, onderwerp: 'Nieuw wachtwoord kiezen',
  tekst: `Kies een nieuw wachtwoord via deze link:\n\n${basisUrl()}/account/nieuw-wachtwoord?code=${await maakCode('klant', wie.id, 'wachtwoord_vergeten')}` });
res.json({ ok: true });
```

### `src/totp.js` en de tweede stap van kantoor (al gebouwd, server)

`POST /api/beheer/login` met de tweede stap aan → `{ ok: false, tweede_stap: true, bewijs }` (geen cookie). Daarna `POST /api/beheer/login/code` met `{ bewijs, code }` of `{ bewijs, herstelcode }` → cookie. Instellen: `GET /api/beheer/tweestap`, `POST .../tweestap/start` → `{ geheim, otpauth }` (toon `otpauth` als QR-code of het geheim om over te tikken), `POST .../tweestap/bevestig { code }` → `{ herstelcodes }` (één keer tonen!), `POST .../tweestap/herstelcodes { wachtwoord }`, `POST .../tweestap/uit { wachtwoord }`, `POST /api/beheer/gebruikers/:id/tweestap-herstel` (beheerder). **Het inlogscherm in `public/beheer.js` kent de tweede stap nog niet**: dat is werk voor de kantoorbouwer. De lijst `GET /api/beheer/gebruikers` geeft nu ook `tweede_stap: true/false`, en de rol `werkplaats` is te kiezen.

### `src/opslag.js`

`bewaarBijlage(buffer, { concept | aanvraagId | garantieaanvraagId, aanvraagFietsId, naam, door, rol })` → `{ id, soort, mime, grootte, naam }` (415 verkeerde soort, 413 te groot, 409 te veel), `haalBijlage(id)` → `{ mime, grootte, naam, data }`, `verwijderBijlage(id)`, `koppelConcept(concept, aanvraagId)` (doet `maakAanvraag` al), `ontvangUpload(maxBytes)` (middleware: het ruwe bestand in `req.body`). Toegestaan: jpeg, png, webp, heic (15 MB), mp4, mov (100 MB, hooguit 2), pdf (10 MB); hooguit 12 per aanvraag. Concepten worden na een dag opgeruimd (uurronde).

```js
// src/routes/aanvraag.js
aanvraag.post('/upload', openbaar('formulier: bestand bij een aanvraag die nog niet is ingediend'), beperk(60), ontvangUpload(), veilig(async (req, res) => {
  res.status(201).json(await bewaarBijlage(req.body, { concept: String(req.query.concept || ''), naam: bestandsnaamUit(req), door: 'klant', rol: 'klant' }));
}));
// Een bijlage tonen: ALTIJD via stuurBestand (opgeslagen mime-type, nosniff, een dichte Content-Security-Policy; een pdf wordt een download).
const b = await haalBijlage(id); stuurBestand(res, b);
```

`ontvangUpload(max)` is een rijtje van twee: eerst een poort (de grootte moet vooraf in `Content-Length` staan en onder `max` blijven; niet te veel tegelijk onderweg, samen en per adres; een budget per adres per tien minuten, ruimer voor wie is ingelogd), dan het inlezen. Zet hem dus ná de toegangscontrole. `bewaarBijlage` telt en bewaart onder een slot per aanvraag en houdt voor bestanden van niet ingediende formulieren samen een plafond aan (`MAX_CONCEPT_OPSLAG_MB`, standaard 2048); bij krapte gaan concepten ouder dan twee uur weg.

Het concept-token maakt het formulier zelf (bv. `crypto.randomUUID()` in de browser, 16 tot 64 tekens `A-Za-z0-9_-`). Controleer bij het tonen van een bijlage aan een klant of partner eerst dat de aanvraag van hem is.

### `src/prijs.js`

`servicegebied({ postcode, lat, lon })` → `{ in_gebied, regio }`. `berekenIndicatie({ soort, postcode, lat, lon, fast_lane, kortingscode })` → `{ in_gebied, uitkomst: 'indicatie'|'buiten_gebied', regio, regels: [{ code, omschrijving, bedrag_cent }], subtotaal_cent, korting_cent, totaal_cent, fast_lane_mogelijk, kortingscode: { code, geldig, reden }, melding: { nl, en } }`. `controleerKortingscode(code)`, `boekKortingscode(code)` (doet `maakAanvraag`). Bedragen: `regios.voorrijkosten_cent` (leeg = instelling `voorrijkosten_cent`), instellingen `ophalen_brengen_cent`, `fast_lane_cent`. Alleen regio's met `zichtbaar_voor_klant`; geen regio's = overal.

### `src/portaalbron.js` (Nieuw binnen)

`PORTAAL_BRON` niet gezet of leeg → `eigen`: Nieuw binnen toont de aanvragen met status `nieuw`; besluiten lopen via `src/aanvragen.js`; de werkorder krijgt `aanvraag_id`. Let op: `docker-compose.yml` zet `PORTAAL_BRON` daar standaard op `uit`.

### `src/integraties/`

`import { wilmar, moneybird, paynl, plugandpay, aircall, ga4, stand } from '../integraties/index.js'`. Stand per dienst via `INTEGRATIE_WILMAR` enz.: `uit` (standaard; elke functie geeft `null`), `nagebootst` (geloofwaardig antwoord + regel in `integratie_log`), `echt` (fout "nog niet gebouwd"). Behandel `null` als "staat uit". Functies staan bovenaan elk bestand. `ga4.meldGebeurtenis` wordt al aangeroepen bij indienen en goedkeuren.

### Koppelingen in het scherm (v3: `src/koppelingen.js`, `src/geheimen.js`)

Kantoor (alleen een beheerder) vult bij **Instellingen > Koppelingen** de sleutels in van WATI, Moneybird, Aircall en Wilmar, kiest de stand en test de verbinding. Routes in `src/routes/kantoor-koppelingen.js` (`GET /api/beheer/koppelingen`, `PUT /koppelingen/:dienst`, `DELETE /koppelingen/:dienst/sleutel`, `POST /koppelingen/:dienst/test`), scherm in `public/beheer/koppelingen.js`.

- **Een dienst toevoegen** (Pay.nl, Plug&Pay, GA4): één blok in `src/integraties/beschrijvingen.js` (velden, welke geheim zijn, omgevingsvariabele als vangnet, `test({ waarden, haal })`). Verder hoeft er niets te veranderen; de kaart verschijnt vanzelf.
- **Waarden gebruiken** in een koppeling: `waardenVan('moneybird').waarden` (scherm vóór omgeving; geheimen per dienst niet gemengd). Nooit een waarde loggen; tekst van buiten eerst door `wisGeheimen(tekst, dienst)`.
- **Stand**: `stand(dienst)` uit `integraties/gedeeld.js` volgt de keuze in het scherm (anders `INTEGRATIE_<DIENST>`). `echt` is in het scherm alleen te kiezen als `echt_gebouwd` in de beschrijving staat; voor Moneybird, Aircall en Wilmar nog niet.
- **Opslag**: tabel `koppelingen` (geheimen per veld AES-256-GCM, dienst en veld als AAD), wijzigingen in `koppeling_wijzigingen` (alleen veldnamen). Sleutel uit `GEHEIMEN_SLEUTEL`, anders `SESSION_SECRET` (zie `deploy/KOPPELINGEN.md`). Geheugenkopie: `laadKoppelingen()` bij het starten en na elke wijziging (één proces).
- **Testen**: alleen leesverzoeken, tien seconden, geen doorsturen, geen adressen in het eigen netwerk (behalve met `KOPPELINGEN_TESTADRESSEN=1` buiten productie, voor een nepdienst). Zie `test/v2-koppelingen.test.js`.
- **Regels uit de veiligheidscontrole van 05-12-2026 (houd je eraan):** (1) een bewaarde sleutel gaat nooit mee naar een ander adres: `bewaarKoppeling` weigert een adreswijziging zonder dat elke bewaarde sleutel opnieuw is meegestuurd; (2) alles wat een dienst teruggeeft en wordt bewaard of getoond (`extra`) gaat langs `wisGeheimen`, en namen krijgen een vast formaat waar dat kan; (3) een uitslag wordt alleen bewaard als sleutel en adres sinds het begin van de test niet zijn gewijzigd; (4) een verzoek naar een adres uit het scherm gaat via `veiligVerzoek` (zoekt de naam zelf op en keurt het adres in dezelfde stap; geen `fetch`), na `controleerBestemming`; (5) alleen namen, geen IP-adressen, en bij IPv6 alleen gewone internetadressen (`isInternIp`).
- **Wilmar** (Api v2, `https://api.v2.wilmarinfo.nl`): `POST /api/v1/Account` met `{ apiKey, password }` geeft een toegangsbewijs (alleen in het geheugen, niet bewaard); de test vraagt `GET /api/v1/Stores/all` en laat kantoor de winkel (organisatie en filiaal) kiezen. Voor later: `Repairs/create`, `Repairs/{id}`, `Repairs/{id}/status`, `RepairStatuses`, `Customers`, `WebhookSubscriptions`, `Account/refresh`.

### Dynamisch openzetten (0.22: `src/dynamisch.js`, `src/integraties/claude.js`)

De planner zet zelf een rit open voor de regio's waar genoeg werkorders wachten. Lees de kop van `src/dynamisch.js` voor de gang van een ronde.

- **Rooster:** een regel in `weekindeling` met `dynamisch = true` is een werkdag waarop de planner de regio's kiest; zonder is het een vaste rit (`vulWeekindeling`). Het dynamisch openzetten doet pas iets als het aan staat (`dynamisch_aan`) én er zulke werkdagen zijn: `dynamischActief()`. Zonder verandert er niets aan het gedrag van 0.21.
- **Een ronde:** `draaiRonde(orgId, { aanleiding, door })` (aanleiding `uur`, `wijziging` of `hand`). Rondes lopen na elkaar. Gebruik na een wijziging `naWijziging(orgId)` of `werkPlanningBij(orgId, 'wijziging')`: met Claude loopt de ronde dan op de achtergrond. In een test wacht `rustig()` tot alles klaar is.
- **De stand:** `bouwToestand()` (vraag, aanbod, vrije werkdagen, buren). `overzichtDynamisch()` is dezelfde stand voor het scherm, `aandachtDynamisch()` voor de aandachtslijst, `invoerVan()` wat er naar Claude gaat.
- **Wat naar Claude gaat** staat alleen in `invoerVan()`. Voeg daar nooit een naam, adres, postcode, telefoonnummer, e-mailadres of coördinaat aan toe; `test/dynamisch.test.js` bewaakt dat. Een nieuw veld beschrijf je ook in `SYSTEEM` in `src/integraties/claude.js`.
- **Claude is een voorstel, de code beslist.** Elk rit gaat door `beoordeel()`; een nieuwe regel (bijvoorbeeld een maximum per week) hoort daar, niet in de opdracht aan Claude. De ingebouwde regels (`regelsVoorstel`) gaan door dezelfde controle.
- **De koppeling:** `claudeStaatAan()`, `vraagRitvoorstel(invoer)` (geeft `{ ritten, toelichting, model, tokens, duur_ms }` of gooit een `ClaudeFout` met `.code`). De sleutel komt uit Instellingen > Koppelingen (blok `claude` in `beschrijvingen.js`) of uit `ANTHROPIC_API_KEY`; de stand is `echt` zodra er een sleutel is. De SDK doet het verzoek zelf (niet `veiligVerzoek`); het adres staat vast en gaat vooraf door `controleerBestemming`. In een test vervang je de koppeling met `zetClaude({ staatAan, vraag })`; `test/dynamisch-claude.test.js` test de echte module tegen een nepdienst.
- **Berichten:** `stuurKlantbericht(wo, 'planlink')` wordt vanzelf `wacht` als er niets te kiezen valt (`planlinkOfWacht`). Roep dus gewoon `planlink` aan waar een werkorder planbaar wordt.
- **Niet doen:** een rit met klanten sluiten of van regio veranderen vanuit deze module. `neemTerug` verwijdert alleen een lege rit die de planner zelf opende en waar niemand meer voor wacht.

### Het aanvraagformulier (0.20)

- `public/aanvraag/app.js` (de vier stappen), `werkbon.js` (het kaartje dat meeloopt), `tekeningen.js` (het fietsje van de voortgang), `delen.js` (bovenbalk, taalknop, vinkvak, uploadknop), `teksten.js` (Nederlands en Engels), `status.js` (de statuspagina). Geen 3D en geen foto's meer (weggehaald in 0.20 op verzoek van Mark; zet ze niet terug zonder overleg).
- Altijd donker: `body.aanv` zet eigen kleurvariabelen (`--vlak`, `--kaart`, `--inkt`, ...) en `color-scheme: dark`; gebruik in dit deel die variabelen en geen vaste lichte kleuren. De opmaak staat onder `/* == v2 aanvraag == */` in `stijl.css`. `#app` krijgt `data-stap` (`0` tot en met `3`, `klaar`, `status`, `melding`); daarmee bepaalt de opmaak waar de werkbon staat (telefoon: alleen stap 4, bedankt en status; vanaf 1000 breed: rechts, meelopend).
- De achtergrond: `zetAchtergrond(scherm, { inlog })` uit `public/achtergrond.js` zet een vaste laag (`.achter`, achter alles) met een foto en, als het mag, dezelfde foto als lus zonder geluid. `scherm` is `aanvraag`, `klant`, `partner`, `kantoor`, `werkplaats` of `monteur`; welke achtergrond daarbij hoort kiest kantoor in Instellingen > Bedrijf en huisstijl (sinds 0.21) en komt mee met `GET /api/merk` (`achtergronden`: per scherm `{ foto, video, plek, waas }` of `null`). De browser onthoudt het laatste antwoord (`localStorage`) en toont dat meteen; bij een eerste bezoek de meegeleverde verdeling (`EERSTE` in `achtergrond.js`, gelijk aan de standaard in `src/db.js`: houd die twee gelijk). `plek` is welk deel op een staand scherm in beeld blijft (0 tot 100), `waas` 1 tot 3 de donkere laag eroverheen. De inlogschermen roepen hem aan met `{ inlog: true }`: dan krijgt de pagina `body.inlog-achter` (donkere kleuren zoals het formulier, kopvlakken doorzichtig); na het inloggen roept het scherm `wisAchtergrond()` aan (klantaccount in `toon()`, partnerportaal in `tekenBalk()`, kantoor in `toonLogin()` en `tekenBalk()`, werkplaats in `inlogscherm()` en `bordScherm()`, monteur in `zetScherm()`). Is er voor een scherm geen achtergrond gekozen, dan gebeurt er niets en houdt het scherm zijn gewone opmaak. `?achtergrond=monteur`, `fietsenrij` of `standaard` in het adres laat een meegeleverde zien, om te proberen. De video wordt pas opgehaald na het tekenen; niet bij `prefers-reduced-motion` of `saveData`. Serverkant: `src/achtergronden.js` (de schermen in `SCHERMEN`, de meegeleverde in `VASTE`, eigen achtergronden in de tabel `achtergronden` met de bestanden op de opslagplek via `schrijfLos`, `leesLos` en `wisLos` uit `opslag.js`), `src/routes/kantoor-achtergronden.js` (beheer onder `/api/beheer/achtergronden`, wijzigen alleen een beheerder; uitlevering openbaar op `/api/achtergrond/<id>/foto` en `/video`, met vaste soort, `nosniff`, een dichte CSP en Range voor Safari) en het scherm in `public/beheer/achtergronden.js` (bewaart zelf direct, los van de knop Opslaan; roept na elke wijziging `vergeetAchtergronden()` aan). Een scherm erbij: een regel in `SCHERMEN`, in de standaard in `src/db.js` en in `EERSTE`, en de aanroep in het scherm. Een meegeleverde achtergrond erbij: de twee bestanden in `public/achtergrond/`, een regel in `VASTE` (server) en in `VAST` (browser). Houd een video klein (onder ongeveer 500 kB), donker en scherp, en maak het stilstaande beeld van het eerste beeld. Een foto met een herkenbaar persoon in de repository alleen met uitdrukkelijk akkoord van Mark (de repository is openbaar; voor de foto met de monteur heeft hij dat gegeven), en controleer bij een opname van een persoon beeld voor beeld of het gezicht dat van de foto blijft en of handen en gereedschap kloppen: Runway verzint er anders een stuk bij of laat een vinger door een steel gaan.
- De werkbon: `const bon = maakWerkbon(); bon.zet({ titel, nummer, rijen, prijs, stempel, wijzig })` (zie de kop van `werkbon.js`). In `app.js` bouwt `werkBonBij()` hem op uit de stand; roep die aan na elke wijziging die op de bon hoort (`bewaar()` doet dat al). De prijs op de bon komt uit het laatste antwoord van `/api/aanvraag/prijs`, anders uit de indicatie bij het adres.
- `GET /api/aanvraag/formulier` geeft `{ soorten, vanaf, werkplaats }`; `vanaf` (in centen, uit `vanafPrijzen()` in `src/prijs.js`) vult de prijskaartjes op de keuzekaarten.
- Welke soorten een klant kan kiezen: instelling `aanvraag_soorten` (standaard `['op_locatie', 'werkplaats']`), openbaar op te vragen via `GET /api/aanvraag/formulier`. De server dwingt soort en merk af in `src/routes/aanvraag.js`, alleen voor aanvragen van klanten (bron `klant`); kantoor en partners kunnen alle soorten aanmaken. Een fout komt terug als `{ fout, veld, fiets }`.
- Merk: een naam, of `merk_onbekend: true` met een leeg merk ("Weet ik niet"). De klant kiest geen soort fiets (alleen e-bikes en bakfietsen, besluit van Mark in 0.20); de knopjes staan in `MERK_KNOPPEN` in `app.js`. Het veld `type` gaat alleen nog mee bij een eigen fiets uit het account.
- `maakAanvraag(invoer, { ..., zonderBericht: true })` slaat de mail "aanvraag ontvangen" over, voor wie zelf een passender mail stuurt (garantie toekennen).

## Bouwstenen voor schermen (`/gedeeld.js`)

Bestaand: `api(pad, { method, body })`, `h(tag, attrs, ...kinderen)`, `merk()`, `logoVan()`, `tokenUitPad()`. Nieuw (opmaak onder `/* == v2 gedeeld == */`):

| Bouwsteen | Voorbeeld |
|---|---|
| `paginaKop({ merk, wie, opUitloggen, extra, thuis })` | `paginaKop({ merk: await merk(), wie: ik.naam, opUitloggen: async () => { await api('/account/uitloggen', { body: {} }); location.href = '/account'; } })` |
| `stappenbalk(stappen, huidig)` | `stappenbalk(['Fiets', 'Adres', 'Gegevens', 'Controleren'], 1)` |
| `veld({ label, naam, type, waarde, hulp, fout, verplicht, opties, ...attrs })` | `const pc = veld({ label: 'Postcode', naam: 'postcode', hulp: 'Bijvoorbeeld 1012 AB', verplicht: true, autocomplete: 'postal-code' }); pc.invoer.value; pc.zetFout('Onbekende postcode')` |
| `keuzekaarten({ naam, opties: [{ waarde, titel, tekst, icoon, prijs, uit }], waarde, opKeuze, label })` | `keuzekaarten({ naam: 'soort', waarde, opKeuze: w => (soort = w), opties: [{ waarde: 'op_locatie', titel: 'Bij jou thuis', tekst: 'De monteur komt langs', icoon: 'locatie', prijs: euro(2495) }] })` |
| `statuslijn(klantStatus)` | `statuslijn(aanvraag.klant_status)` |
| `leeg({ icoon, titel, tekst, knop })` | `leeg({ icoon: 'fiets', titel: 'Nog geen fietsen', tekst: 'Voeg je eerste fiets toe.' })` |
| `toast(tekst, { soort, ms })` | `toast('Opgeslagen')`, `toast(e.message, { soort: 'fout' })` |
| `bevestig({ titel, tekst, ja, nee, gevaarlijk })` → Promise<boolean> | `if (await bevestig({ titel: 'Aanvraag annuleren?', ja: 'Annuleren', nee: 'Terug', gevaarlijk: true })) ...` |
| `bestandskiezer({ uploadUrl, accept, max, maxMb, tekst, opGeupload, opVerwijder })` | `const k = bestandskiezer({ uploadUrl: '/api/aanvraag/upload?concept=' + concept }); k.bijlagen()` |
| `icoon(naam)`, `ICONEN` | fiets, locatie, bus, werkplaats, foto, video, document, vink, kruis, info, persoon, uitloggen, bliksem, schild, upload, mail, telefoon |
| `euro(cent)` | `euro(2495)` → `€ 24,95` |
| `inAanbouw(titel)` | wat de lege modules nu tonen; haal het weg als je scherm er staat |

Een pagina: `<main id="app" class="v2-pagina">` (smal, voor de telefoon; `body.v2.werkplaats` en `body.v2.partner` zijn breder). Het zwarte blok bovenaan is de bestaande `.held` (`<p class="oogje">`, `<h1>`).

## Voorbeeldgegevens en inloggen in de demo

```
DATABASE_URL=postgresql://planner:lokaal@127.0.0.1:5432/planner_demo SESSION_SECRET=lokaal npm run demo2
DATABASE_URL=postgresql://planner:lokaal@127.0.0.1:5432/planner_demo BASE_URL=http://localhost:3000 ADMIN_PASSWORD=test SESSION_SECRET=lokaal PORTAL_API_KEY=test-sleutel PORTAAL_BRON=eigen node src/server.js
```

Het script draait alleen op een database met `demo` of `test` in de naam, geeft bij opnieuw draaien geen dubbelen, en moet dezelfde `SESSION_SECRET` hebben als de planner (anders werkt de tweede stap van Tom niet; opnieuw draaien met de goede herstelt dat).

| Wie | Waar | Inloggen |
|---|---|---|
| Kantoor (noodingang) | `/beheer` | alleen het wachtwoord `test` (ADMIN_PASSWORD) |
| Kantoor, planner | `/beheer` | `karin@example.com` / `demo-kantoor-1` |
| Kantoor met tweede stap | `/beheer` | `tom@example.com` / `demo-kantoor-2`, code: `node -e "import('./src/totp.js').then(t => console.log(t.code('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')))"` |
| Werkplaats | `/werkplaats` | `wim@example.com` / `demo-werkplaats` |
| Klant | `/account` | `sanne@example.com` / `demo-klant-1`; `emily@example.com` / `demo-klant-2` (Engels) |
| Partner | `/partner` | `petra@example.com` / `demo-partner-1` (De Ketting); `lars@example.com` / `demo-partner-2` (Leasefiets Noord); `bo@example.com` / `demo-partner-3` (aangemeld: 403) |
| Statuspagina | `/status/<token>` | `SELECT nummer, token FROM aanvragen WHERE oud_id LIKE 'demo2-%'` |

Inhoud: 11 klanten met 13 fietsen, 2 abonnementen, 19 aanvragen (6 nieuw, 2 in afwachting, 7 goedgekeurd waarvan 4 in de werkplaats in verschillende fases, 1 afgewezen, 1 geannuleerd, 2 afgerond), 5 bijlagen (plaatjes en een pdf), 3 partners, 4 kortingscodes (`WELKOM10` geldig, `VOORJAAR` geldig, `ZOMER2026` verlopen, `BIJNAOP` bijna op), 1 garantieaanvraag. Bestanden staan in `uploads/` (of `UPLOAD_MAP`).

## Tests

`DATABASE_URL=postgresql://planner:lokaal@127.0.0.1:5432/planner_test npm test`. Voor v2: `test/v2-kern.test.js` (kern), `test/v2-berichten.test.js` (mails rond een aanvraag), `test/v2-veiligheid.test.js` (de punten uit de veiligheidscontrole), per schermgroep `test/v2-aanvraag`, `v2-account`, `v2-kantoor-aanvragen`, `v2-kantoor-relaties`, `v2-werkplaats`, `v2-partner`, verder `test/totp.test.js` (tweede stap) en `test/routes-toegang.test.js` (de bewaker; drukt alle openbare routes met reden af). De reeks draait één bestand tegelijk (`--test-concurrency=1`): elk bestand maakt de database leeg.
