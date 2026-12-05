# IMJF Route: de iPhone-app voor de monteurs

Een iPhone stopt met locatie delen zodra een webpagina naar de achtergrond gaat of het scherm op slot gaat. Deze app is een dunne schil (Capacitor 7) om de bestaande monteur-pagina heen: de monteur ziet dezelfde pagina als in de browser, maar de locatie wordt door iOS zelf gedeeld en dat gaat door met het scherm uit.

Het adres van de planner zit **niet** in de app gebakken. De app vraagt er bij de eerste start om en onthoudt het. Zo kan de app al gebouwd en uitgedeeld worden voordat de server en het domein gekozen zijn, en hoeft er bij een verhuizing geen nieuwe app te komen.

**Stand (eerlijk):** alles in deze map is op Linux gemaakt, zonder Xcode. Het iOS-project is aangemaakt en staat in de repository, het startscherm is in een browser gecontroleerd, de instellingen en de bouwstraat zijn nagelopen op schrijffouten. De app is **nog nooit gebouwd, nooit op een iPhone gezet en nooit naar TestFlight gestuurd**. Zie hoofdstuk E voor de volledige lijst. Reken bij de eerste keer op wat bijstellen.

Inhoud: [A. Op je eigen iPhone](#a-de-app-op-je-eigen-iphone-zetten) · [B. Eenmalig bij Apple en GitHub](#b-eenmalig-app-store-connect-en-github) · [C. Naar TestFlight en monteurs uitnodigen](#c-een-build-naar-testflight-sturen-en-monteurs-uitnodigen) · [D. Wat de monteur doet](#d-wat-de-monteur-de-eerste-keer-doet) · [E. Wat nooit is getest](#e-wat-nog-nooit-is-getest) · [F. Aandachtspunten](#f-aandachtspunten) · [Hoe het werkt](#hoe-het-werkt) · [Wat staat waar](#wat-staat-waar)

---

## A. De app op je eigen iPhone zetten

Dit is de eerste stap, ook als je daarna met TestFlight verder wilt: je ziet meteen of de app bouwt, en Xcode meldt de app hierbij vanzelf aan bij Apple.

**Nodig**

- Een Mac met **Xcode 26 of nieuwer** (App Store) en **Node 20 of nieuwer** (`node -v`; anders van nodejs.org).
- Je Apple Developer-account, in Xcode aangemeld: Xcode > Settings > Accounts > `+`.
- Een iPhone met een kabel. Op de iPhone moet de **ontwikkelaarsmodus** aan: Instellingen > Privacy en beveiliging > Ontwikkelaarsmodus (de schakelaar verschijnt pas nadat je de iPhone één keer aan de Mac met Xcode hebt gehangen; de iPhone start daarna opnieuw op).
- Een planner om tegen te testen. Zolang er geen server is, kan dat je eigen Mac zijn: `start-lokaal.command` in de hoofdmap (zie `TESTEN.md`).

**Stappen**

1. Open Terminal en ga naar deze map:

   ```
   cd pad/naar/IMJF-Planner/app
   npm install
   npm run ios:klaarzetten
   npm run ios:open
   ```

   `ios:klaarzetten` kopieert het startscherm naar het iOS-project en zet de instellingen goed; `ios:open` opent Xcode. De eerste keer haalt Xcode zelf de onderdelen van Capacitor op (rechtsboven zie je "Resolving packages"); dat duurt een paar minuten.
2. Klik in Xcode links bovenaan op het blauwe **App**, dan onder TARGETS op **App**, tabblad **Signing & Capabilities**. Laat "Automatically manage signing" aan staan en kies bij **Team** je bedrijf. Staat er een rode melding over de bundle-id, klik dan op "Try Again"; Xcode meldt `nl.ikmaakjefiets.monteur` dan aan bij Apple.
3. Sluit de iPhone aan, ontgrendel hem en kies "Vertrouw deze computer". Kies de iPhone bovenin Xcode in de balk naast "App".
4. Klik op de afspeelknop (of Cmd+R). De eerste build duurt een paar minuten. Daarna start de app op de iPhone.
5. In de app: vul het adres van de planner in.
   - Planner op je Mac, iPhone op dezelfde wifi: het adres van je Mac met de poort, bijvoorbeeld `192.168.1.20:3000` (Systeeminstellingen > Wifi > Details toont het adres). iOS vraagt dan of de app apparaten op het lokale netwerk mag zoeken: sta dat toe.
   - Planner op internet: het domein, bijvoorbeeld `plan.ikmaakjefiets.nl`.
6. Log in als monteur, start een dienst en kies bij de vraag om locatie eerst **Sta toe bij gebruik van app**; daarna vraagt iOS (soms pas later) of het **altijd** mag: kies **Wijzig in 'Altijd'**. Komt die tweede vraag niet: Instellingen > IMJF Route > Locatie > **Altijd**.
7. De proef waar het om gaat: zet de telefoon op slot, loop of rijd tien minuten, en kijk op het planbord of de positie blijft bijwerken. Kijk ook wat er gebeurt als je de app wegveegt (dan stopt het delen, zie F).

**Zonder iPhone, in de simulator:** kies in stap 3 een simulator (bijvoorbeeld "iPhone 17") in plaats van je telefoon. In de simulator is `localhost:3000` je Mac. Een rit nabootsen: menu Features > Location > City Bicycle Ride. De simulator zegt weinig over batterij en over wat iOS op de achtergrond echt doet.

**Als het bouwen misgaat**

- *"No such module 'Capacitor'" of ontbrekende pakketten:* File > Packages > Reset Package Caches, daarna opnieuw bouwen. Controleer dat `npm install` in deze map is gedraaid; het iOS-project verwijst naar `node_modules`.
- *Bestanden `public`, `capacitor.config.json` of `config.xml` rood in Xcode:* `npm run ios:klaarzetten` is nog niet gedraaid.
- *Het project wil helemaal niet:* gooi de map `ios/` weg en maak hem opnieuw met `npm run ios:opnieuw-aanmaken` (voor het icoon en het startscherm is daarbij Playwright nodig, zie `beeld/maak-beelden.cjs`).

Na een wijziging in `www/` of `capacitor.config.json`: `npm run ios:klaarzetten` en opnieuw bouwen.

---

## B. Eenmalig: App Store Connect en GitHub

Doe eerst hoofdstuk A (minstens tot en met stap 2); dan bestaat de bundle-id bij Apple.

### 1. De app aanmaken in App Store Connect

1. Ga naar appstoreconnect.apple.com > **Apps** > `+` > **Nieuwe app**.
2. Platform **iOS**. Naam: **IMJF Route** (de naam moet uniek zijn in de hele App Store; is hij bezet, neem dan bijvoorbeeld "IMJF Route monteur"; de naam onder het icoon blijft "IMJF Route"). Taal: Nederlands. Bundel-ID: kies `nl.ikmaakjefiets.monteur`. SKU: `imjf-route`. Toegang: volledig.

### 2. De API-sleutel maken

Hiermee kan GitHub namens jou een build uploaden, zonder je Apple-wachtwoord.

1. App Store Connect > **Gebruikers en toegang** > tabblad **Integraties** > **App Store Connect API** > **Teamsleutels** > `+`.
2. Naam: `GitHub IMJF`. Toegang: **App Manager**. (Weigert de bouwstraat later het ophalen of aanmaken van het profiel, maak dan een sleutel met **Admin**; welke rol precies volstaat heb ik niet kunnen proberen.)
3. Download het bestand `AuthKey_XXXXXXXXXX.p8`. Dat kan maar **één keer**. Bewaar het op een veilige plek (wachtwoordmanager), niet in deze repository.
4. Noteer de **Sleutel-ID** (10 tekens, staat in de lijst) en de **Issuer-ID** (de lange code boven de lijst).

### 3. Het distributiecertificaat maken

Hiermee wordt de app ondertekend. Het certificaat is één jaar geldig; daarna doe je deze stap opnieuw en vervang je de twee secrets.

1. Xcode > Settings > Accounts > kies je team > **Manage Certificates** > `+` > **Apple Distribution**.
2. Open het programma **Sleutelhangertoegang** > sleutelhanger *Inlog* > tabblad **Mijn certificaten**. Zoek "Apple Distribution: …". Klik er met rechts op > **Exporteer** > structuur *Persoonlijke informatie-uitwisseling (.p12)*. Verzin een wachtwoord en onthoud het.
3. Zet het bestand om naar tekst en kopieer die naar het klembord:

   ```
   base64 -i ~/Desktop/Certificaten.p12 | pbcopy
   ```

4. Gooi het .p12-bestand daarna weg of bewaar het in je wachtwoordmanager. Niet in de repository zetten (`.gitignore` houdt `.p12` en `.p8` al tegen).

### 4. De secrets in GitHub

GitHub > de repository > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**. Zes stuks, met precies deze namen:

| Naam | Waarde |
|---|---|
| `ASC_KEY_ID` | de Sleutel-ID van stap 2 |
| `ASC_ISSUER_ID` | de Issuer-ID van stap 2 |
| `ASC_KEY_P8` | de hele inhoud van het `.p8`-bestand (open het met Teksteditor; kopieer alles, inclusief de regels `-----BEGIN PRIVATE KEY-----` en `-----END PRIVATE KEY-----`) |
| `APPLE_TEAM_ID` | je team-ID, 10 tekens: developer.apple.com > Account > Lidmaatschapsgegevens |
| `DIST_CERT_P12_BASE64` | de tekst die bij stap 3 op het klembord kwam |
| `DIST_CERT_PASSWORD` | het wachtwoord dat je bij het exporteren verzon |

Het inrichtingsprofiel (provisioning profile) hoef je niet zelf te maken; de bouwstraat haalt het met de API-sleutel op of maakt het aan.

**Waarom zo en niet anders?** Er zijn drie gangbare manieren om in GitHub te ondertekenen. (1) *Apple laat ondertekenen in de cloud* met alleen de API-sleutel: het minste werk, maar op de ontwikkelaarsfora van Apple staan veel meldingen dat dit op een schone bouwmachine onbetrouwbaar is. (2) *fastlane match*: betrouwbaar, maar vraagt een tweede, besloten repository en een extra wachtwoord; dat is voor één app te veel. (3) *Het certificaat zelf als secret*, het profiel via de API: dat is hier gekozen. Het is de manier die GitHub zelf beschrijft, er hangt niets van een derde opslag af, en het enige onderhoud is één keer per jaar een nieuw certificaat.

---

## C. Een build naar TestFlight sturen en monteurs uitnodigen

### Een build sturen

Via GitHub (als hoofdstuk B klaar is), op één van twee manieren:

- **Met de knop:** GitHub > tabblad **Actions** > links **iPhone-app naar TestFlight** > **Run workflow**. Het versienummer mag leeg blijven.
- **Met een tag:** `git tag app-v1.0.1 && git push origin app-v1.0.1`. Het deel na `app-v` wordt het versienummer.

De workflow start **niet** bij een gewone wijziging op `main`; de tests en het uitrollen van de planner staan er los van. Het bouwen duurt 10 tot 20 minuten. Daarna verwerkt Apple de build nog 5 tot 30 minuten; je krijgt een e-mail als hij in TestFlight staat. Het bouwnummer is de datum en tijd en loopt dus vanzelf op.

Gaat het mis: klik in Actions op de mislukte run. Bovenaan staat de foutmelding; onder *Artifacts* staat het volledige bouwverslag.

**Zonder GitHub, vanaf je Mac:** in Xcode bovenin "Any iOS Device (arm64)" kiezen > menu Product > **Archive** > in het venster dat opent **Distribute App** > **TestFlight Internal Only** (of App Store Connect) > Upload. Dat is een prima eerste keer: je ziet dan of Apple de app aanneemt voordat je de GitHub-kant inricht.

### Monteurs uitnodigen: intern of extern

| | Interne testers | Externe testers |
|---|---|---|
| Wie | mensen die in jullie App Store Connect-team zitten | iedereen met een e-mailadres, of via een openbare link |
| Maximum | 100 | 10.000 |
| Beoordeling door Apple | **nee**, de build is direct beschikbaar | **ja**, de eerste build van elke versie gaat langs "Beta App Review" (meestal een dag) |
| Nadeel | elke monteur krijgt een account in App Store Connect | Apple kijkt mee, ook naar de achtergrondlocatie (zie F) |

Voor een handvol eigen monteurs is **intern** het eenvoudigst:

1. App Store Connect > **Gebruikers en toegang** > `+`: voeg elke monteur toe met het e-mailadres van zijn Apple-ID. Geef de lichtste rol (**Klantenondersteuning**) en vink alleen de app IMJF Route aan. De monteur krijgt een uitnodiging per e-mail en moet die aannemen.
2. App Store Connect > Apps > IMJF Route > tabblad **TestFlight** > links bij *Interne tests* `+` > groep "Monteurs" > zet "Automatische distributie" aan > voeg de monteurs toe.
3. De monteur installeert de app **TestFlight** uit de App Store, opent de uitnodigingsmail op zijn iPhone en tikt op "View in TestFlight" > Installeer.

Een TestFlight-build werkt **90 dagen**. Stuur dus minstens elke drie maanden een nieuwe build (de knop in Actions volstaat); met automatische distributie krijgen de monteurs die vanzelf.

Wil je geen accounts voor monteurs in App Store Connect, of wordt het team groter, dan zijn er twee andere wegen: externe testers (met beoordeling), of de app als *niet-vermelde app* in de App Store (ook met beoordeling, maar dan zonder de grens van 90 dagen). Beide zijn hier niet ingericht.

---

## D. Wat de monteur de eerste keer doet

1. De app **IMJF Route** openen.
2. **Adres van de planner** invullen, zoals kantoor het heeft doorgegeven (bijvoorbeeld `plan.ikmaakjefiets.nl`; `https://` hoeft er niet voor) en op **Verbinden** tikken. De app controleert of daar een planner draait en onthoudt het adres.
3. **Inloggen** met naam en pincode, net als in de browser.
4. **Start dienst**. iOS vraagt om de locatie: kies **Sta toe bij gebruik van app**. Vraagt iOS daarna of de app je locatie ook op de achtergrond mag gebruiken, kies dan **Wijzig in 'Altijd'**. Is die vraag niet gekomen, of staat er in de app "geen toestemming": Instellingen > IMJF Route > Locatie > **Altijd**, en laat **Exacte locatie** aan.
5. Bij de eerste foto vraagt iOS om de camera: **Sta toe**.

Daarna: de telefoon mag op slot of in de zak. Zolang de dienst loopt, staat er bovenin de iPhone een blauw vlakje; dat is iOS dat laat zien dat de locatie gedeeld wordt. De app **niet wegvegen** tijdens de dienst. Bij **Dienst beëindigen** stopt het delen.

Bij een volgende start toont de app twee seconden "Verbinden met …" met de knop **Ander adres** en gaat dan vanzelf door. Is er geen bereik, dan komt het scherm **Geen verbinding** met **Opnieuw proberen** en **Ander adres**.

---

## E. Wat nog nooit is getest

Alles hieronder is gemaakt op basis van de documentatie en de broncode van Capacitor, de plug-ins en fastlane, maar **niet uitgevoerd**:

- **Bouwen in Xcode.** Het iOS-project is door Capacitor op Linux aangemaakt (met Swift Package Manager, zonder CocoaPods) en daarna door `info-plist.js` aangepast. Of het met Xcode 26 zonder meldingen bouwt, is niet geprobeerd. Capacitor 7 is gemaakt voor Xcode 16; of het met Xcode 26 goed samengaat heb ik niet kunnen nagaan. Lukt het niet, dan is de overstap naar Capacitor 8 (`npx cap migrate`) de eerste gedachte.
- **De app op een iPhone:** het startscherm in de echte app, het bewaren van het adres (plug-in Preferences), de controle van het adres (CapacitorHttp), het doorgaan naar de pagina van de server.
- **De brug op de pagina van de server.** De monteur-pagina komt van de server en roept daar de locatie-plug-in aan. Volgens de broncode van Capacitor werkt dat (zie "Hoe het werkt"), maar het is niet op een toestel gezien. Dit is het eerste om te controleren: na "Start dienst" moet er op de pagina "Locatie delen: aan, ook met het scherm uit" staan.
- **Locatie op de achtergrond:** of posities blijven binnenkomen met het scherm uit, na een uur, in een tunnel, met weinig batterij, in de energiebesparingsmodus.
- **Foto maken** vanuit de app (camera en fotobibliotheek), **bellen**, **WhatsApp** en **Navigeer** vanuit de app.
- **De statusbalk en de randen** (het eiland bovenin, de streep onderin) op echte toestellen.
- **Het icoon en het startscherm** op een toestel; hier alleen als afbeelding bekeken.
- **De bouwstraat in GitHub** (`.github/workflows/ios.yml` en `fastlane/Fastfile`): nooit gedraaid. Gecontroleerd is alleen dat de workflow geldig is (actionlint), dat fastlane de Fastfile kan inlezen en dat alle gebruikte opties bestaan. Ondertekenen, het profiel ophalen, uploaden: ongetest.
- **TestFlight:** uploaden, verwerken, uitnodigen, installeren.
- **Terug naar het startscherm vanaf de pagina van de server** (bijvoorbeeld als die pagina niet laadt: `geen-verbinding.html`): in de browser nagespeeld, niet in de app.

Wat wel is gecontroleerd, staat in "Wat staat waar" bij `controle/`.

---

## F. Aandachtspunten

- **Privacy van de monteurs.** Locatie delen met het scherm uit is ingrijpender dan in de browser: het is het volgen van medewerkers en valt onder de AVG. Leg vast waarvoor het dient (de klant en kantoor zien waar de monteur is), dat het alleen tijdens de dienst gebeurt, wie het ziet en hoe lang het bewaard wordt, en vertel het de monteurs vooraf. De planner bewaart alleen de laatste positie en wist die bij het einde van de dienst. De app deelt niets zolang er geen dienst loopt; iOS laat met het blauwe vlakje zien wanneer het wel gebeurt, en de monteur kan de toestemming altijd intrekken in Instellingen.
- **Batterij.** Doorlopend nauwkeurig locatie delen kost stroom; reken op merkbaar meer verbruik over een werkdag. Een lader in de bus is geen overbodige luxe. De pagina vraagt alleen een nieuwe positie na 30 meter verplaatsing en stuurt hooguit eens per 20 seconden.
- **De app wegvegen stopt het delen.** iOS houdt de app wakker zolang hij locatie gebruikt, maar veegt de monteur de app weg (of start de telefoon opnieuw op), dan stopt het tot hij de app weer opent. De dienst zelf loopt in de planner gewoon door.
- **De beoordeling door Apple van achtergrondlocatie.** Apple kijkt kritisch naar apps die locatie op de achtergrond gebruiken: het moet nodig zijn voor de functie en de toestemmingstekst moet uitleggen waarom. Voor **interne testers in TestFlight is er geen beoordeling**; daar speelt dit niet. Bij **externe testers** en bij de **App Store** wel: leg dan in de notities voor de beoordelaar uit dat het een app voor eigen medewerkers is, dat de locatie alleen tijdens een gestarte dienst wordt gedeeld zodat de klant de monteur kan volgen, en geef een proefaccount mee. Apple wijst ook wel apps af die "alleen een website in een jasje" zijn; de achtergrondlocatie is hier juist de reden dat het een app is.
- **De toestemmingsteksten** staan in `info-plist.js`. Pas ze daar aan (niet in Xcode) en draai `npm run ios:klaarzetten`.
- **Als het domein vaststaat:** in `capacitor.config.json` staat nu `"allowNavigation": ["*"]`, omdat het adres bij het bouwen nog niet bekend is. Daardoor mag elke pagina die in het venster van de app opent de plug-ins gebruiken. In de praktijk opent daar alleen de planner, maar het is netter om het dicht te zetten zodra het kan: vervang `"*"` door het domein (bijvoorbeeld `"plan.ikmaakjefiets.nl"`), `npm run ios:klaarzetten`, nieuwe build. Het adres blijft dan instelbaar, maar alleen dat domein werkt nog (en `localhost` niet meer, tenzij je dat erbij zet).
- **Jaarlijks:** het distributiecertificaat verloopt na een jaar (hoofdstuk B, stap 3) en het lidmaatschap van het Apple Developer Program moet lopen. **Elke 90 dagen:** een nieuwe TestFlight-build.
- **Android** is niet ingericht. De plug-in ondersteunt het wel; daar zijn extra instellingen voor nodig.

---

## Hoe het werkt

1. De app start met een eigen pagina die in de app zelf zit (`www/index.html`, in de app te bereiken als `capacitor://localhost`). In `capacitor.config.json` staat dus geen `server.url`.
2. Die pagina leest het bewaarde adres (plug-in Preferences: de instellingen van iOS, die blijven staan), vraagt de planner om `GET /gezond` (moet `{"ok":true}` geven; bij het instellen ook `GET /api/merk`) en gaat dan naar `<adres>/monteur`. De controle loopt via CapacitorHttp: iOS doet de aanvraag, niet de pagina, dus de server hoeft er geen CORS-kop voor te sturen.
3. Vanaf dat moment staat de monteur-pagina van de server in het venster van de app. Aanpassingen aan de monteur-pagina komen dus vanzelf in de app; alleen bij een wijziging in deze map is een nieuwe build nodig.
4. De monteur-pagina herkent de app aan `window.Capacitor` (en aan de toevoeging `IMJFMonteurApp` in de browserkenmerken) en gebruikt dan de plug-in `@capacitor-community/background-geolocation` in plaats van de locatie van de browser. Lukt dat niet, dan valt de pagina terug op de browser, net als zonder app. Posities gaan naar dezelfde aanroep als nu (`/api/monteur/positie`).

**Blijft de brug naar de plug-ins werken op een pagina van de server?** Dat is de kern van deze opzet, en dit is waar het op steunt (Capacitor iOS 7.6.11, `node_modules/@capacitor/ios/Capacitor/Capacitor/`):

- `JSExport.swift`: de brug (`window.Capacitor`, `native-bridge.js` en de lijst met plug-ins) wordt als `WKUserScript` aan het venster gehangen, "at document start", voor het hoofdvenster. Zo'n script hoort bij het venster, niet bij een adres: iOS voert het uit bij **elke** pagina die in het venster laadt, ook die van de server.
- `WebViewDelegationHandler.swift` (`userContentController(_:didReceive:)`): aanroepen van plug-ins worden aangenomen zonder te kijken van welk adres de pagina komt.
- `WebViewDelegationHandler.swift` (`decidePolicyFor navigationAction`) en `CAPInstanceConfiguration.swift` (`shouldAllowNavigation`): een adres dat in `allowNavigation` past, laadt in het venster van de app; al het andere gaat naar Safari of de bijbehorende app. `"*"` past op alles. Dat is nodig omdat het adres pas bij het instellen bekend is. De documentatie van Capacitor noemt `allowNavigation` "niet bedoeld voor productie"; de reden is dat dan ook andere sites bij de plug-ins kunnen. Zie hoofdstuk F voor het dichtzetten.
- Koppelingen met `target="_blank"` en koppelingen zonder hostnaam (`tel:`) opent Capacitor buiten de app (`createWebViewWith` in hetzelfde bestand).
- Laadt een pagina niet, dan toont Capacitor `www/geen-verbinding.html` (`server.errorPath`); die stuurt door naar het startscherm, dat het meteen opnieuw probeert.

Een opzet met een vast `server.url` (zoals de eerste versie van deze map) steunt op precies hetzelfde mechanisme; het enige verschil is dat de eerste pagina nu uit de app komt.

De locatie-plug-in vraagt op iOS om "altijd" als de pagina een `backgroundMessage` meegeeft (dat doet de monteur-pagina), zet `allowsBackgroundLocationUpdates` aan en laat iOS de updates niet zelf pauzeren (`ios/Plugin/Swift/Plugin.swift` van de plug-in). Daarvoor zijn de twee toestemmingsteksten en `UIBackgroundModes: location` in `Info.plist` nodig; die zet `info-plist.js`.

---

## Wat staat waar

| Bestand of map | Wat het is |
|---|---|
| `capacitor.config.json` | naam, bundle-id, zwarte achtergrond, `allowNavigation`, de pagina bij een laadfout |
| `www/` | het startscherm: `index.html`, `start.js`, `start.css`, `geen-verbinding.html`, het logo (kopie van `public/logo-donker.svg`) en de letter Archivo (vrij te gebruiken, zie `archivo-LICENTIE.txt`) |
| `ios/` | het Xcode-project. `ios/App/App/public`, `capacitor.config.json` en `config.xml` daarin staan niet in de repository; `npm run ios:klaarzetten` maakt ze |
| `info-plist.js` | zet de instellingen in het iOS-project (toestemmingsteksten, achtergrondlocatie, alleen iPhone, staand, statusbalk, versie, het gedeelde schema). Herhaalbaar |
| `beeld/` | bron van het icoon en het startscherm: `icoon.html`, `startscherm.html`, het beeldmerk (`beeldmerk.svg`, uit `public/logo.svg` gehaald) en `maak-beelden.cjs` dat er PNG's van maakt en ze in `ios/` zet |
| `fastlane/Fastfile`, `Gemfile` | bouwen, ondertekenen en uploaden naar TestFlight |
| `../.github/workflows/ios.yml` | start dat in GitHub, alleen met de hand of bij een tag `app-v…` |
| `controle/startscherm.cjs` | controle van het startscherm in Chromium op telefoonformaat tegen een draaiende planner: `npm run controle` (nodig: Playwright). Test alleen de webkant, met een nagebootste brug; niet de app zelf |

Versienummer: `version` in `package.json` (nu 1.0.0). `info-plist.js` zet het in het project; de bouwstraat neemt het over, of het nummer uit de tag.

Handige opdrachten, in deze map:

```
npm run ios:klaarzetten   # www en instellingen naar het iOS-project (na elke wijziging)
npm run ios:open          # Xcode openen
npm run beelden           # icoon en startscherm opnieuw maken
npm run controle          # startscherm controleren tegen http://localhost:3000
```
