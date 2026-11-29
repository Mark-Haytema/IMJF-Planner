# Plan: één pakket van portaal en planner

Opgesteld: 2026-11-29. Status: richting en vijf keuzes vastgesteld door Mark op 29-11-2026 (hoofdstuk 6); de lijst "is dit nog in gebruik" is beantwoord.

Gebaseerd op het lezen van de portaalcode (`Mark-Haytema/IkMaakJeFiets-Portal`, stand 28-11-2026) en de planner (versie 0.15). Er is in het portaal niets gewijzigd en niets gedraaid. Wat alleen in Replit zelf staat (geheimen, instellingen, de grootte van database en opslag) is niet gezien; waar het plan daarop leunt, staat dat erbij.

## 1. Waar we naartoe gaan

Eén pakket voor kantoor, monteur, partner en klant: één adres, één login, één menu, één stijl, één app. Op een eigen server, zonder Replit en zonder Bumbal.

Erachter blijven het twee programma's die elk doen waar ze goed in zijn:

| | Portaal | Planner |
|---|---|---|
| Doet | klanten, werkorders, partners, werkplaats, betalingen, boekhouding | ritten, route, tijdvakken, monteur-app, track & trace |
| Omvang | ongeveer 125.000 regels, 77 tabellen | ongeveer 12.000 regels, 20 tabellen |
| Techniek | TypeScript, React, Drizzle | JavaScript zonder bouwstap |

Waarom niet alles in één programma: het portaal is ruim tien keer zo groot en draagt de geldstromen (Pay.nl, Moneybird, Wilmar). Dat herbouwen levert de gebruiker niets op en kan veel stukmaken. Eén login, één menu en één stijl geven hetzelfde gevoel van één systeem.

**Hoe een werkorder straks loopt:**

1. Een klant, partner of kantoor maakt een werkorder aan in het portaal (zoals nu).
2. Kantoor ziet hem in de planner onder **Nieuw binnen**, beoordeelt hem en plant hem in dezelfde beweging in: de klant laten kiezen, of direct op een rit zetten.
3. Het portaal voert de goedkeuring uit zoals nu (Wilmar, e-mail, logboek); de planner regelt afspraak, route en berichten over de afspraak.
4. De monteur ziet in één app zijn route en het werkplaatsbord.
5. De klant ziet in zijn account de reparatie, de afspraak en waar de monteur is.

## 2. Wat het lezen van het portaal opleverde

### Eerst dichten (staat los van het plan)

Bij het lezen zijn zes punten gevonden die los van dit plan aandacht vragen. De precieze vindplaatsen staan bewust niet in dit document zolang ze niet zijn gedicht; Mark heeft ze op 29-11-2026 in het gesprek gekregen.

| Wat | Stand |
|---|---|
| Een uitvoer van klantgegevens stond in een map die het portaal zonder inlog serveerde | **gedicht door Mark op 29-11-2026**: het bestand is weg, de map laat alleen nog een vaste lijst bestanden door (met test), en beide adressen geven "niet gevonden" (nagegaan met een kopverzoek) |
| Een tweede klantbestand staat in de repository | wordt niet geserveerd |
| Een privésleutel staat leesbaar in een instellingenbestand in de repository | uit de code |
| Enkele test- en upload-routes werken zonder inlog | uit de code, niet live geprobeerd |
| De controle op beheerrechten kijkt niet naar rol of status | uit de code |
| Bij elke start wordt een vast testaccount als beheerder aangemaakt | onschuldig zolang inloggen via Replit loopt, een gat zodra er een andere login komt |

### Wat aan Replit vastzit

| Onderdeel | Hoe het nu is | Zwaarte |
|---|---|---|
| Inloggen kantoor en monteur | uitsluitend Replit-login; zonder Replit start het portaal niet eens (`server/replitAuth.ts`) | groot |
| Bestanden | drie plekken: Replit-opslag, Google-opslag (fietsfoto's van klanten) en een lokale map `uploads/` | groot |
| Database | Neon met een eigen driver die niet tegen gewone PostgreSQL werkt; geen herhaalbaar migratiepad, het echte productieschema is de waarheid | middel |
| Bouwen en starten | Replit-plugins in de bouw; de productiebundel heeft ontwikkelpakketten nodig | klein |
| Achtergrondwerk | vijf lussen in het webproces (Wilmar, facturen naar Moneybird, Pay.nl, e-mailwachtrijen) | klein in code, hoog in risico: mag maar op één plek draaien |
| Adressen van buiten | acht partijen bellen het portaal aan (Pay.nl, Wilmar, WATI, Aircall, ...) | klein als `portal.` en `afspraak.ikmaakjefiets.nl` gelijk blijven |

Klanten en partners loggen al in met een eigen wachtwoord; dat hangt niet aan Replit.

### Wat er weg kan

Ongeveer 17.000 tot 18.000 regels (14% van het portaal) en vijf tabellen, zonder dat er iets verandert voor de gebruiker. Na de antwoorden van Mark (hoofdstuk 6) komen daar de prijsrekenaar, de externe werkplaatsen, de chat per werkorder, de ongebruikte monteurroutes en de labelprinter bij: ruwweg nog enkele duizenden regels; het precieze getal volgt als is nagegaan wat andere onderdelen er nog van gebruiken.

| Onderdeel | Stand | Oordeel |
|---|---|---|
| CycleSoftware (±7.500 regels) | staat sinds 21-09-2026 uit, op een vaste datum in `server/services/cycleSoftwarePolicy.ts`; de lus draait nog maar doet niets | weghalen met zorg: het zit midden in de goedkeurroute. Kolommen in de database laten staan |
| Stripe (±2.700 regels) | niet in de werkorderstroom; de klantschermen voor abonnementen bieden nog wel een Stripe-betaling aan. Er zijn geen abonnees via Stripe | weghalen; de knoppen "abonnement afsluiten" gaan voorlopig weg, Plug&Pay blijft de bron |
| Bumbal / FreightLive | actief, in 36 bestanden | vervangen door de planner |
| Bessy (nog oudere planner), ongebruikte schermen en componenten, testroutes (±5.900 regels) | nergens aangeroepen | weghalen, veilig |
| Prijsrekenaar in beheer, externe werkplaatsen, chat per werkorder, monteurroutes voor offerte, tijdregistratie en checklist, labelprinter | niet in gebruik (Mark, 29-11-2026) | weghalen |
| Plug&Pay, Aircall, Fast Lane, kortingscodes, garantie, GA4 | in gebruik (Mark, 29-11-2026) | houden |
| `attached_assets` (47 MB geplakte teksten, pdf's en meer) | zeven afbeeldingen worden gebruikt | opruimen en nalopen op gevoelige inhoud |

Opgemerkt in het voorbijgaan: sinds CycleSoftware uit staat, worden de Bumbal-notities bij het wijzigen van fietsen niet meer bijgewerkt (de aanroep staat binnen de CycleSoftware-voorwaarde, `server/routes/serviceRequestEndpoints.ts:127-153`). Uit de code afgeleid, niet getest.

### Hoe een werkorder nu loopt

- Binnenkomst: klant (formulier), kantoor, partner. Telefoon (Aircall) maakt geen werkorder.
- Beoordelen: "Direct inplanbaar" of "In afwachting" (met reden); op locatie ook soort en duur. Prijs en betaling zitten niet in het goedkeuren.
- Goedkeuren roept op de achtergrond Wilmar, e-mail en Bumbal aan. Mislukt een stap, dan staat er alleen een logregel; er is geen herkansing.
- Afwijzen en verwijderen halen de afspraak in Bumbal niet weg.
- Het portaal heeft geen kolom voor datum of tijdvak: "Ingepland" wordt live uit Bumbal afgeleid.
- Werkplaats: geen planning; de klant mailt voor een afspraak.
- Er zijn twee goedkeurpaden: kantoor (`server/routes.ts`) en partners (`server/services/approvalWorkflow.ts`). Beide roepen Bumbal aan.

**De koppeling uit planner 0.12.1 is verouderd.** Het portaal leunt inmiddels op een numeriek activiteit-id en een plantoken van Bumbal, op vier plekken (status bij de klant, annuleren via WhatsApp, fietsgegevens bijwerken, de link naar Wilmar), en er zijn drie nieuwe plekken bijgekomen die een activiteit aanmaken. De koppeling wordt opnieuw opgezet (stap 3).

## 3. De stappen

Elke stap levert op zichzelf iets op en kan apart worden getest en teruggedraaid. De volgorde is gekozen op risico: eerst wat lekt, dan wat geld bespaart (Bumbal eruit), en de verhuizing van het portaal pas als het portaal daar klaar voor is.

Twee sporen lopen naast elkaar: de planner in gebruik nemen en koppelen (stap 1 en 3), en het portaal opruimen en losmaken van Replit (stap 2, 4 en 6).

### Stap 0. Dichten (nu, klein)

- De uitvoer van klantgegevens weghalen en opnieuw publiceren; nagaan of hij is opgevraagd; beoordelen of het een datalek is dat gemeld moet worden.
- De test- en upload-routes achter de inlog of weg; de controle op beheerrechten laten kijken naar rol en status; het vaste testaccount niet meer aanmaken.
- De privésleutel (voor pushmeldingen) naar de geheimen van Replit. Vervangen maakt alle bestaande pushabonnementen ongeldig; dat kan wachten tot de verhuizing.
- Klantbestanden uit de repository.

Wie: het bestand weghalen en publiceren doet Mark in Replit (minuten). De rest kan als pull request op de portaal-repository zodra daar schrijfrechten voor zijn.

### Stap 1. De planner in gebruik (middel, grotendeels voorbereid)

- Server kiezen en inrichten (`deploy/CLOUD.md`), domein in Cloudflare, tunnel (`deploy/CLOUDFLARE.md`).
- Maildienst, WATI-sjablonen laten goedkeuren.
- Proef met het team volgens `PILOT.md`; de iPhone-app via TestFlight.

Dit staat los van het portaal en is nodig voor alles wat volgt: de koppeling heeft een planner op internet nodig.

**Maat van de server:** die krijgt straks portaal, planner, rekenmotor (VROOM), twee databases en de tunnel. Uitgangspunt: 4 rekenkernen en 8 GB geheugen. Of 4 GB genoeg zou zijn is niet gemeten.

### Stap 2. Vangnet voor het portaal (klein tot middel)

Voordat er in het portaal wordt gesneden:

- Automatische controle op GitHub bij elke wijziging: typecontrole en de bestaande tests (114 testbestanden, nu geen `npm test` en geen controle op GitHub).
- Eén nieuwe test die goedkeuren van begin tot eind doorloopt met nagebootste Wilmar en planner. De goedkeurroute is nu als geheel niet gedekt.
- Een vaste werkwijze tussen GitHub en Replit (zie keuze 2).

### Stap 3. Koppeling: de planner vervangt Bumbal (groot)

In het portaal:

- Eén dienst `plannerService` met dezelfde vorm als de huidige Bumbal-dienst, zodat de zeven plekken die nu een activiteit aanmaken, lezen, bijwerken of verwijderen er één voor één op over kunnen. Ook het goedkeurpad van partners.
- Een ontvanger voor statusmeldingen van de planner, met kolommen voor status, datum, tijdvak en volglink. Daarmee hoeft het portaal de planning niet meer live op te vragen.
- Afwijzen, verwijderen en annuleren trekken voortaan ook de afspraak in.
- Een proef per postcodegebied (`PLANNER_PROEF`), zodat Bumbal en de planner een tijd naast elkaar draaien.

In de planner:

- Een numeriek id en de planlink teruggeven bij aanmelden.
- Notities en fietsgegevens bijwerken na aanmelden; interne instructies voor de monteur als eigen veld.
- Tijdvakken opvragen en boeken zonder dat de klant het doet (voor "direct op een rit" bij het goedkeuren).
- WhatsApp alleen als de klant daar in het portaal toestemming voor gaf.

Erbuiten:

- Een nieuw WATI-sjabloon: het huidige heeft een knop naar bumbal.eu. Goedkeuring door WhatsApp kost dagen.
- Afspreken wie welk bericht stuurt. Voorstel: de planner alles over de afspraak (uitnodiging, bevestiging, onderweg, afgerond), het portaal alles over de reparatie en de factuur.
- De lopende afspraken in Bumbal op de dag van overstap: laten uitlopen in Bumbal of met de hand overzetten. Er is geen import.

Daarna kan Bumbal worden opgezegd (ruim 300 euro per maand).

### Stap 4. Opruimen (middel)

Na stap 2 en 3, in aparte, kleine pull requests:

1. Veilig: Bessy, ongebruikte schermen en componenten, testroutes, losse scripts.
2. CycleSoftware: de schakelaar vervangen door vast "Wilmar", daarna de acht blokken uit `server/routes.ts`. Kolommen blijven in de database; de boekhoudgegevens (facturen in Moneybird, claimtabellen) blijven.
3. Bumbal-code, zodra de proef van stap 3 overal aan staat.
4. Stripe (er zijn geen abonnees via Stripe; de knoppen "abonnement afsluiten" gaan voorlopig weg) en wat Mark verder heeft afgemeld: de prijsrekenaar in beheer, de externe werkplaatsen, de chat per werkorder, de monteurroutes voor offerte, tijdregistratie en checklist, en de labelprinter. Tabellen blijven in de database staan.
5. `attached_assets` en de map van de Replit-agent.

### Stap 5. Eén login, één menu, één stijl, en Nieuw binnen (middel tot groot)

- **Eén login:** wie in het portaal is ingelogd, komt met één klik in de planner. Het portaal geeft een ondertekend bewijs af dat één minuut geldig en één keer bruikbaar is; de planner controleert het en zet zijn eigen sessie. Rollen: admin wordt beheerder, moderator wordt planner, mechanic wordt monteur (gekoppeld op e-mailadres). De pincode blijft als noodingang.
- **Eén menu:** het portaalmenu krijgt Planning, Ritten en Monteurs (naar de planner); het plannermenu krijgt Werkorders, Klanten, Partners en Werkplaats (naar het portaal). Een ticket in het portaal krijgt een eigen adres, zodat de planner ernaar kan verwijzen.
- **Eén stijl:** het portaal krijgt de huisstijl van de planner (kleuren, letters, knoppen, logo). Het portaal gebruikt Tailwind; dit is grotendeels één thema.
- **Nieuw binnen in de planner:** de lijst met te beoordelen werkorders uit het portaal, met de kern van het ticket (klant, adres, fiets, klacht, foto's, soort, duur) en drie handelingen: goedkeuren en de klant laten kiezen, goedkeuren en direct op een rit zetten, afwijzen. De beslissing wordt door het portaal uitgevoerd, zodat Wilmar, e-mail en het logboek op één plek blijven. Voor wat niet in de kern zit (chat, memo's, samenvoegen, prijs) een knop naar het ticket in het portaal.

### Stap 6. Het portaal losmaken van Replit (groot, terwijl het nog op Replit draait)

Alles in deze stap wordt op Replit in gebruik genomen en bewezen voordat er iets verhuist:

1. **Bouwen en starten:** een Dockerfile, de Replit-plugins eruit, de poort instelbaar, een gezondheidsroute.
2. **Database:** de gewone PostgreSQL-driver in plaats van die van Neon.
3. **Kantoorlogin:** een eigen login naast die van Replit (zie keuze 4); medewerkers overzetten; daarna de Replit-login uit.
4. **Bestanden:** één opslaglaag in plaats van drie, op S3-achtige opslag (Cloudflare R2). Het kopiëren van bestaande bestanden moet vanaf Replit gebeuren, omdat de opslag daar alleen van binnenuit bereikbaar is.
5. **Instellingen:** de lijst van ongeveer 150 omgevingsvariabelen nalopen; wat bij CycleSoftware, Stripe, Bumbal, de prijsrekenaar en de labelprinter hoort vervalt met stap 4.

### Stap 7. Verhuizen (middel, hoog risico, één avond)

1. **Proefdraai:** het portaal op de nieuwe server met een kopie van de database, op een proefadres, met alle schrijfpaden naar buiten uit. Let op: de achtergrondlussen starten altijd; alleen schrijven naar Moneybird is buiten productie geblokkeerd. Dat moet voor Pay.nl, Wilmar en e-mail eerst ook zo worden.
2. **Overstap in een onderhoudsvenster:** het portaal op Replit stoppen, de database overzetten (uitvoer en invoer, rijen tellen per tabel), de laatste bestanden kopiëren, de adressen `portal.` en `afspraak.` naar de nieuwe server laten wijzen, alle binnenkomende koppelingen nalopen.
3. **Replit enkele weken ongemoeid laten** als terugvaloptie, maar uit.

Harde regel: Replit en de nieuwe server draaien nooit tegelijk met de echte sleutels. Twee schrijvers naar Moneybird geven dubbele boekingen.

Back-ups: de planner heeft `deploy/backup.sh`; dat wordt uitgebreid met de portaaldatabase en de bestanden, en het terugzetten wordt één keer geoefend voordat de overstap plaatsvindt.

### Stap 8. Eén monteur-app en één klantpagina (middel)

- **Monteur:** de app krijgt een tabblad Werkplaats dat het werkplaatsbord van het portaal opent, met dezelfde login (stap 5). Het bord is in de code geschikt voor een telefoon; dat is niet op een toestel bekeken.
- **Klant:** in het klantaccount staan bij een reparatie de afspraak, het kiezen van een tijdvak en de volgpagina van de planner. De twee volgpagina's (`/status/...` in het portaal, `/volg/...` in de planner) verwijzen naar elkaar of worden er één.
- **Pushmeldingen** voor monteurs kunnen hier, als de app toch opnieuw wordt uitgebracht.

### Stap 9. Dubbelingen (later, naar behoefte)

Eén bron kiezen voor wat nu op twee plekken staat: servicegebied-zones (portaal) en regio's (planner), soorten werk en duur, e-mail (Brevo in het portaal, een eigen maildienst in de planner), foto's, beoordelingen. Geen van deze houdt de eerdere stappen tegen.

## 4. Wat het oplevert, per stap

| Na stap | Wat is er dan anders |
|---|---|
| 0 | geen klantgegevens meer op straat, geen open achterdeuren |
| 1 | de planner draait echt; monteurs hebben de app |
| 3 | werkorders gaan naar de eigen planner; Bumbal kan weg |
| 4 | het portaal is 15 tot 20% kleiner en heeft geen dode koppelingen meer |
| 5 | kantoor werkt in één systeem: één login, één menu, beoordelen en inplannen in één scherm |
| 7 | alles op een eigen server; Replit kan weg |
| 8 | één app voor de monteur, één pagina voor de klant |

## 5. Risico's

| Risico | Hoe we het klein houden |
|---|---|
| Dubbele boekingen in Moneybird bij de overstap | nooit twee exemplaren met echte sleutels; proefdraai met schrijfpaden uit |
| Kantoor kan niet meer inloggen | de nieuwe login draait eerst weken naast de Replit-login |
| Bestanden raken zoek | sleutelnamen gelijk houden, tellen voor en na; nagaan of `uploads/` op Replit nu al bestanden verliest |
| Het productieschema wijkt af van de code | de database wordt overgezet als geheel, niet opnieuw opgebouwd uit de code |
| Snijden in de goedkeurroute breekt iets | eerst de test uit stap 2, dan kleine pull requests |
| Wijzigingen op GitHub en in Replit lopen door elkaar | één werkwijze afspreken (keuze 2) |
| Een externe partij belt nog het oude adres | adressen blijven gelijk; lijst van acht partijen nalopen op de avond van de overstap |
| WhatsApp zonder toestemming | de planner neemt de toestemming van het portaal over (stap 3) |

## 6. Keuzes en vragen voor Mark

### Keuzes van Mark (29-11-2026)

1. **Beoordelen:** nieuwe werkorders komen op het startscherm ("home") van het pakket te staan, eventueel met de planning ernaast. Eerst als proef bouwen en testen, dan pas vastleggen.
2. **Werkwijze:** wijzigingen in het portaal mogen als pull request op GitHub. GitHub is nu een kopie van wat op Replit draait: Replit is de bron. Een samengevoegde pull request moet dus in Replit worden binnengehaald en gepubliceerd voordat hij iets doet, en Replit moet zijn eigen wijzigingen eerst naar GitHub sturen, anders lopen de twee uit elkaar.
3. **Server:** de server van een vriend, waar ook de website ikmaakjefiets.nl draait; er wordt al met Cloudflare gewerkt. Nog na te vragen bij die beheerder: zie hieronder.
4. **Inloggen kantoor:** een eigen account per medewerker, met een tweede stap (2FA). Geen Replit-login meer.
5. **Berichten aan de klant:** alles wordt vanuit de backoffice geregeld: één plek waar kantoor ziet en instelt wat de klant krijgt.
6. **Eén repository:** Mark wil een algemene naam voor de repository nu het één pakket wordt. Voorstel in behandeling: de planner verhuist als map naar de bestaande repository `IkMaakJeFiets-Portal`; zie de besluitenlijst voor de uitkomst.

**Na te vragen bij de beheerder van de server:** besturingssysteem; mag er Docker met Compose op; hoeveel geheugen en rekenkracht is er vrij (uitgangspunt: 4 kernen, 8 GB voor portaal, planner, rekenmotor en databases); loopt het verkeer via een Cloudflare Tunnel of via de webserver van de website; wie maakt de adressen `portal.`, `afspraak.` en dat van de planner aan in Cloudflare; hoe krijgt de uitrol vanaf GitHub toegang (een eigen gebruiker met sleutel); waar gaan de back-ups heen. Omdat er klantgegevens en betaalgegevens op komen te staan en de beheerder daarbij kan: een verwerkersovereenkomst afspreken.

### De vijf keuzes zoals ze waren voorgelegd

1. **Waar beoordeelt kantoor nieuwe werkorders?**
   Voorstel: in de planner, als smal scherm "Nieuw binnen" (kern van het ticket, goedkeuren en inplannen, afwijzen), terwijl het portaal de beslissing uitvoert. Het alternatief is het bestaande beoordeelscherm in het portaal houden en daar een planpaneel aan toevoegen; dat is minder dubbel werk, maar het planbord met kaart en ritten staat dan niet in beeld.
2. **Hoe werken we in de portaal-repository?**
   Voorstel: wijzigingen als pull request op GitHub; Mark haalt ze binnen in Replit en publiceert. Tijdens dit project geen wijzigingen meer via de Replit-agent, of alleen na afstemming, anders lopen twee kanten door elkaar. Hiervoor zijn schrijfrechten op de portaal-repository nodig; de afspraak "in het portaal alleen kijken" blijft gelden voor het draaiende portaal en voor Bumbal.
3. **Welke server, en verhuist `ikmaakjefiets.nl` naar Cloudflare?**
   De tunnel van Cloudflare vraagt dat het domein bij Cloudflare staat; e-mail en de website hangen aan hetzelfde domein. Het alternatief is een server met open poorten en een eigen certificaat (Caddy, staat ook klaar in de planner).
4. **Hoe logt kantoor straks in?**
   Mogelijkheden: een eigen wachtwoord met een tweede stap (het portaal heeft daar al een halve aanzet voor), inloggen met Google of Microsoft als iedereen daar een zakelijk account heeft, of Cloudflare Access ervoor. Welke accounts heeft het team?
5. **Wie stuurt welke berichten aan de klant?**
   Voorstel: de planner alles over de afspraak, het portaal alles over reparatie en factuur.

### Is dit nog in gebruik? Antwoorden van Mark (29-11-2026)

| # | Vraag | Antwoord | Gevolg |
|---|---|---|---|
| 1 | Verkoop je nog abonnementen via Plug&Pay? | Ja | Plug&Pay blijft de bron voor abonnementen |
| 2 | Zijn er betalende abonnees die via Stripe zijn ingestapt? | Nee | Stripe kan weg zonder dat er abonnementen hoeven te worden overgezet |
| 3 | Mogen de knoppen "abonnement afsluiten" voorlopig weg? | Ja | de Stripe-betaling verdwijnt uit de klantschermen; het overzicht van een bestaand abonnement blijft |
| 4 | Gebruikt kantoor Aircall nog? | Ja | houden |
| 5 | Gebruikt iemand de prijsrekenaar in beheer? | Nee | weghalen; eerst nagaan wat de aanvraag van de klant er nog van gebruikt (prijsindicatie, toeslagen) |
| 6 | Staat Fast Lane aan, of wil je het houden? | Ja | houden; Fast Lane telt in de planner als voorrang |
| 7 | Besteed je werk uit via "Externe Werkplaatsen"? | Nee | weghalen; tabellen blijven in de database staan |
| 8 | Worden kortingscodes nog uitgegeven? | Ja | houden |
| 9 | Dienen klanten garantieaanvragen in via het portaal? | Ja | houden |
| 10 | Maken monteurs offertes, tijdregistratie of checklists in het portaal, of alleen in Wilmar? | Alleen in Wilmar | de routes daarvoor in het portaal (door geen scherm gebruikt) kunnen weg |
| 11 | Gebruikt kantoor de chat per werkorder nog, naast de interne memo's? | Nee | de chat kan weg; de interne memo's blijven |
| 12 | Meet GA4 nog conversies voor Google Ads? | Ja | houden |
| 13 | Is CycleSoftware opgezegd en is er een laatste export? | Ja, opgezegd | weghalen kan; of er een laatste export is gemaakt is niet gezegd |
| 14 | Wordt de Zebra-labelprinter gebruikt? | Nee | de printerroute kan weg; bij de verhuizing hoeft er niets voor te worden ingericht |

### Verder

- Moet kantoor bij goedkeuren zelf een tijdvak kunnen vastzetten, of kiest altijd de klant?
- Gaan werkplaatsafspraken (nu per mail) ook via de planner?
- Welk adres gebruiken klanten voor het formulier: `portal.` of `afspraak.`?
- Draait productie op een externe Neon-database (volgens `docs/sprint20-readiness.md` wel)? Hoe groot zijn database en bestandsopslag?

## 7. Wat niet is nagegaan

- Alles wat alleen in Replit staat: de geheimen, de ingestelde domeinen, het aantal exemplaren dat draait.
- Welke adressen bij Pay.nl, Wilmar, WATI en Aircall echt zijn ingesteld.
- Of de map `uploads/` en de fietsfoto-opslag in productie werken.
- Of het productieschema gelijk is aan de code.
- De tests van het portaal zijn niet gedraaid; het portaal is niet gebouwd of gestart.
- De portaal-repository is opgehaald met alleen de laatste stand. Of de klantbestanden en de sleutel ook in oudere versies staan is niet bekeken; bij een besloten repository is dat minder dringend, maar bij het opruimen hoort het erbij.
