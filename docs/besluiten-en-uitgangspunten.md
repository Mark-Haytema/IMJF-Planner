# IMJF Routeplanner – besluiten en uitgangspunten

Bijgewerkt: 2026-12-02

Volledig plan: [IMJF Routeplanner – plan en architectuur](https://claude.ai/artifact/UprZVLQqSjxc8p8AryLaJw)

Code: besloten GitHub-repository `Mark-Haytema/IMJF-Planner`, tak `main`.

## Besloten door Mark

- Doel: de externe routesoftware Bumbal vervangen door eigen software in eigen beheer. (15-11-2026)
- Vorm: losse applicatie met eigen API, niet ingebouwd in het bestaande portaal.
- Schaal: 1-3 monteurs, tot circa 30 werkorders per dag.
- Scope v1: planportaal klant, automatische route-optimalisatie, monteur-app, track & trace klant.
- Rekenmotor: VROOM. Het portaal draait op Replit, maar heeft met de planner alleen te maken via het aanmaken van activiteiten over de API; de planner hoeft dus niet op Replit te draaien.
- Vormgeving: modern, meegenomen in versie 0.5.
- Daarna vrij uitbreiden en bijschaven (versie 0.7).
- Na lokaal testen (16-11-2026): toewerken naar een pilot/bèta met het team; kritisch werken in meerdere sprints tot het werkbaar is (versie 0.8).
- Bumbal nabouwen en waar mogelijk verbeteren (16/17-11-2026, versie 0.9). Ophalen en brengen zijn aparte activiteiten die het portaal aanmaakt. Geen sms: IkMaakJeFiets gebruikt WhatsApp, en dat moet erin.
- Op korte termijn in gebruik nemen (28-11-2026). WhatsApp Business-dienst is WATI.
- Grote stappen (28-11-2026, versie 0.11): een mooi en duidelijk dashboard, moderne kaart, opgeruimde instellingen, regio's gemakkelijk aanmaken (grens tekenen op de kaart), en naadloos samenwerken met portal.ikmaakjefiets.nl, waar werkbonnen binnenkomen en de validatie gebeurt.
- De planner komt in de cloud, met GitHub eraan gekoppeld (28-11-2026, versie 0.12). Mark heeft de repository aangemaakt.
- Een nieuwe versie in de huisstijl van IkMaakJeFiets, met de schermen eerst ontworpen met de beeldgenerator van ElevenLabs (29-11-2026, versie 0.13).
- Versie 0.14 (29-11-2026): Instellingen in duidelijke tabbladen, planbord verder uitwerken, monteur-pagina sterker, e-mails in de huisstijl, 0.13 nalopen, en een echte iPhone-app voor de monteurs. Mark heeft een Mac en een Apple Developer-account; het adres van de planner is in de app instelbaar.
- **Eén pakket (29-11-2026).** Portaal en planner worden één geheel voor kantoor, monteur, partner en klant: "de planner moet onder het hele portaal lopen". Werkorders komen bij de planner binnen, zodat kantoor daar kan beoordelen en direct inplannen. Het portaal verhuist van Replit naar de eigen server, en wat niet meer wordt gebruikt (CycleSoftware, Stripe) wordt opgeruimd. Het blijven twee programma's achter één login, één menu en één stijl; het portaal in de planner herbouwen is afgewezen (125.000 regels tegen 12.000, met de geldstromen erin). Uitwerking: `docs/plan-een-pakket.md`. Keuzes van Mark (29-11-2026): beoordelen van nieuwe werkorders op het startscherm met de planning ernaast (eerst als proef); wijzigingen in het portaal via pull requests op GitHub (Replit blijft de bron tot de verhuizing); de server is die van een vriend waar ook de website draait, met Cloudflare; kantoor logt in met een eigen account en 2FA; berichten aan de klant worden vanuit de backoffice geregeld. De afspraak "in het portaal alleen kijken" geldt sindsdien alleen nog voor het draaiende portaal en voor Bumbal, niet voor de code via pull requests.
- Wat in het portaal nog in gebruik is (Mark, 29-11-2026). Houden: Plug&Pay (abonnementen), Aircall, Fast Lane, kortingscodes, garantieaanvragen, GA4. Weg: Stripe (geen abonnees; de knoppen "abonnement afsluiten" mogen voorlopig weg), de prijsrekenaar in beheer, externe werkplaatsen, de chat per werkorder, offertes, tijdregistratie en checklists voor monteurs (dat gebeurt alleen in Wilmar), de Zebra-labelprinter. CycleSoftware is opgezegd.
- **Portaal v2 (02-12-2026).** Mark wil niet verder borduren op de code van het oude portaal (gebouwd met oudere modellen). Er komt een v2 die voortbouwt op de planner in deze repository en het hele werk dekt: aanvragen, beoordelen en inplannen, klantaccount, partnerportaal, werkplaatsbord, kantoor. Dit vervangt het eerdere uitgangspunt "twee programma's achter één login": het wordt één programma. De bouwtekening is `docs/v2-ontwerp.md`. Wat blijft gelden: wat niet terugkomt (CycleSoftware, Stripe, Bumbal en de rest van de lijst van 29-11), en dat het oude portaal blijft draaien tot v2 een onderdeel aantoonbaar heeft overgenomen. De geldstromen (Pay.nl, Moneybird, Wilmar-facturen) verhuizen als laatste, één voor één, elk pas na een proef naast het oude portaal.
- **Dynamisch plannen (06-12-2026, versie 0.22).** "Momenteel moeten wij zelf routes openzetten in onze plansoftware. nu zat ik te denken zouden we dit ook dynamisch maken, dus aan de hand van de aantal afspraken welke worden ingediend in een bepaalde regio dat een specifieke regio wordt opengezet in een route aan de hand van een claude model welke hierachter draait." Op vier vragen: (1) "Ik wil helemaal van de vaste indeling af dit, dynamisch is waar we naar toe willen"; (2) "op een route moeten toch zeker 5 werkorders worden gepland"; (3) het systeem mag zelf openzetten; (4) "De klant ziet niet gelijk bij het aanvragen de opties. dit is pas later als de werkorder wordt goedgekeurd en de klant een planlink ontvangt".
- Achtergronden (06-12-2026, versie 0.21): "de achtergronden moeten we makkelijk kunnen beheren in het admin portal"; ze staan in Instellingen > Bedrijf en huisstijl.
- Aanvraagformulier (05-12-2026, versie 0.20): geen 3D-model en geen foto's; bij het donkere ontwerp blijven; speels mag, maar ook deels zakelijk. De klant kiest geen soort fiets: IkMaakJeFiets doet alleen e-bikes en bakfietsen.
- Mark wil Cloudflare gebruiken (29-11-2026) en heeft zijn Cloudflare-account aan Claude gekoppeld. Nog niet gekozen: Cloudflare vóór een server elders, of een ombouw om alles op Cloudflare te draaien.

## Huidige situatie

Antwoorden van Mark (15-11-2026):

- Bumbal kost ruim 300 euro per maand.
- Werkorders (activiteiten) gaan vanuit het portaal via de Bumbal-API naar Bumbal.
- Klant kiest tijdvak 09:00-14:00 of 12:00-18:00; track & trace geeft een tijdvak van een uur dat kan verschuiven.
- Monteurs: iPhone, rijden met een bus, starten vanaf Lemelerbergweg 48.
- Het portaal is door Mark zelf gebouwd in Replit; database is SQL.

Gezien in de Bumbal-omgeving (ikmaakjefiets.bumbal.eu, 16-11-2026, alleen de kantoorkant):

- Twee soorten werk met eigen routes: "Maintenance & Repair" (stop, 45 min) en "Drop-off & Pickup" (ophalen/afleveren, 15-20 min).
- Zeven zones op postcode: Zone A (Amsterdam e.o.), B1, B2, B3, Zuid-Holland, Zeeland, Overig. Routes rijden tot ruim 80 km en hebben vaak meerdere zones.
- Reparatie: ma 10:00-14:00 en 12:00-18:00, di-vr 09:00-14:00 en 12:00-18:00; boeken tot 19:00 de dag ervoor (donderdag na 19:00 wordt maandag); 1 tot 14 dagen vooruit.
- Ophalen/afleveren: eigen regels, sluit om 22:00 (dinsdag 18:00); activiteiten hadden voorkeur 10:00-18:00.
- Herhalende routes (o.a. Zuid-Holland om de week), geblokkeerde dagen, voertuig per route, 10 min start/einde op het depot, geen pauzes ingesteld.
- Berichten in de je-vorm: uitnodiging, herinnering na 1 dag, bevestiging, ETA (dag ervoor 15:00), afgerond, geannuleerd.
- Akkoordverklaring van 5 vragen bij afronden (stop en afleveren), verplicht.

Gezien in het portaal (portal.ikmaakjefiets.nl, 28-11-2026, alleen gekeken):

- Admin Dashboard met donker menu en oranje accent. Home toont "Nieuwe tickets" met Goedkeuren / Afwijzen / Verwijderen; tickets hebben een type "Op locatie" of "Werkplaats".
- "Goedgekeurd" toont lopende werkorders met fase/status zoals "Goedgekeurd · inplanbaar" en "Goedgekeurd · voorwaarden".
- Het webadres blijft op elke pagina `/`; een ticket heeft dus geen eigen adres.
- Instellingen bevat "Servicegebied Zones": postcodegebieden (viercijferig) met voorrijkosten: primair (€ 39,50), secundair (€ 79,00) en "Fast Lane Pilot – Amsterdam & Gooi".
- Integraties in het menu: CycleSoftware, Moneybird, Aircall, Wilmar; Bumbal staat er niet tussen, die aanroep zit in de code.

Gezien in de portaalcode op 29-11-2026 (stand 28-11-2026, commit 8ccdc4a, alleen gelezen; samenvatting, de rest staat in `docs/plan-een-pakket.md`):

- Ongeveer 125.000 regels, 77 tabellen. Kantoor en monteur loggen uitsluitend in via Replit; klant en partner hebben een eigen login. Bestanden staan op drie plekken. De database is Neon.
- De koppeling uit 0.12.1 (`deploy/portaal-koppeling/`) is verouderd: het portaal leunt nu op een numeriek activiteit-id en een plantoken van Bumbal, en er zijn drie nieuwe plekken die een activiteit aanmaken, plus een eigen goedkeurpad voor partners.
- CycleSoftware staat sinds 21-09-2026 uit op een vaste datum in de code. Bumbal zit in 36 bestanden.
- Er zijn zes punten gevonden die los van het plan gedicht moeten worden, waaronder een uitvoer van klantgegevens die zonder inlog bereikbaar was. Aan Mark gemeld op 29-11-2026; de vindplaatsen staan bewust niet in de repository. Dichten kan alleen in het portaal zelf.

Gezien in de portaalcode (GitHub `Mark-Haytema/IkMaakJeFiets-Portal`, commit 7b1b976 van 1-5-2026, alleen gelezen; de versie op Replit kan nieuwer zijn):

- TypeScript, Express, Drizzle, React; `server/routes.ts` is ruim 9000 regels.
- Bumbal heet in de code FreightLive (`ikmaakjefiets.freightlive.eu/api/v2`). Alles loopt via `server/freightliveService.ts`:
  - `createFreightLiveActivity()` wordt aangeroepen bij goedkeuren (`PATCH /api/service-requests/:id/approve`, alleen bij fase "inplanbaar", niet bij "voorwaarden") en bij ophalen/brengen vanaf de klantkaart (`POST /api/customers/:id/freightlive`).
  - `updateFreightLiveActivityNotes()` als fietsgegevens wijzigen.
- Soorten: `stop`, `pickup`, `dropoff`; duur komt mee uit het portaal (standaard 45). Referentie: "Ticket {nummer} - {merk} {model}". Adres: de fietslocatie als die is ingevuld, anders het factuuradres.
- Het portaal slaat de referentie op (`bumbalActivityId`), maar krijgt geen status of datum terug van Bumbal.

GitHub (28-11-2026):

- Claude heeft toegang tot vier repositories van `Mark-Haytema`: IMJF-Planner (schrijven), IkMaakJeFiets-Portal, IMJF-APP en afspraakportaal.
- De planner staat op `main` van IMJF-Planner. De workflow "Uitrollen" draait bij elke wijziging op `main`: tests met de ingebouwde rekenmotor (69 geslaagd, 1 overgeslagen) en met VROOM (70 geslaagd), daarna uitrollen. Uitrollen wordt overgeslagen zolang de servergegevens ontbreken.
- Claude kan geen repository aanmaken en geen secrets instellen; dat doet Mark in GitHub.

Cloudflare (29-11-2026):

- Het account van Mark is leeg: geen domein, geen Workers, R2 staat niet aan. `ikmaakjefiets.nl` staat dus niet bij Cloudflare.
- De koppeling "Cloudflare Developer Platform" kan Workers bekijken en KV, R2, D1 en Hyperdrive beheren, en de documentatie doorzoeken. DNS, tunnels en Zero Trust zitten er niet in; dat gaat via het dashboard. Cloudflare meldt dat deze koppeling is verouderd.
- Volgens de documentatie van Cloudflare (29-11-2026) is de schijf van een Container tijdelijk en stopt een Container bij inactiviteit; Containers vragen het betaalde Workers-abonnement (5 dollar per maand). De database van de planner kan daar niet draaien, en Cloudflare heeft zelf geen PostgreSQL.

## Stand: versie 0.22 (06-12-2026, op de tak `claude/laughing-ride-60lgyh`, nog niet op `main`)

Gevraagd door Mark op 06-12-2026: ritten dynamisch openzetten aan de hand van het aantal aanvragen per regio, met een Claude-model erachter (zie "Besloten door Mark").

- **Rooster:** `weekindeling.dynamisch` = een werkdag waarop de planner zelf de regio's kiest. In het scherm heet de kaart nu "Werkrooster" en is dynamisch de standaard. Een regel met een vaste regio werkt nog zoals altijd (`vulWeekindeling` slaat alleen de dynamische regels over).
- **Tellen** (`bouwToestand` in `src/dynamisch.js`): de vraag is elke werkorder met status `planbaar` en een bekend adres, in de regio waar zijn postcode of punt in valt (de eerste treffer). De wachttijd loopt vanaf het indienen van de aanvraag. Het aanbod zijn de open ritten die nog te boeken zijn; het aantal plekken is een schatting: werktijd min pauze en laden, gedeeld door standaardduur plus parkeren plus 12 minuten rijden per stop. Wie op de wachtlijst staat en nog geen bericht kreeg telt altijd als "zonder plek", want voor hem is net nagegaan dat er niets te kiezen valt.
- **Beslissen:** met een sleutel bij Instellingen > Koppelingen > Claude vraagt de planner een voorstel aan Claude (`src/integraties/claude.js`: officiële SDK, `claude-opus-5-5` tenzij kantoor een ander model invult, adaptief denken, antwoord in een vast schema, de terugvaloptie van Anthropic aan, tijdslimiet 60 seconden, één herhaling). Zonder sleutel, of bij een fout, weigering of onbruikbaar antwoord, beslissen de ingebouwde regels (`regelsVoorstel`): de regio met haast of de langste wachttijd eerst, buren binnen de ingestelde afstand erbij tot het minimum is gehaald, de vroegste vrije werkdag waar genoeg werkorders op passen.
- **Controleren** (`voerUit`): per voorgesteld rit: is het een vrije werkdag van die monteur binnen het venster, bestaan de regio's, wachten er minstens zoveel werkorders zonder plek als het minimum die bij die monteur passen (soort werk, zakelijk, vaardigheden). Pas dan komt de rit erin, met `dynamisch`, `opengezet_door` en `reden`. Wat afvalt staat met de reden in de ronde.
- **Rondes:** elk uur, na elke wijziging (werkorder erbij, rooster, afwezigheid, rit met de hand) en met de knop. Eén tegelijk. Dezelfde stand als de vorige keer: overslaan, zodat Claude niet opnieuw wordt gevraagd. Met Claude loopt een ronde na een wijziging op de achtergrond, omdat een antwoord tot een minuut kan duren. Elke ronde staat in `dynamiek_rondes` (wat er naar Claude ging, het antwoord per rit, de toelichting, een fout, het aantal tokens); de laatste 500 blijven bewaard.
- **Privacy:** naar Anthropic gaan per regio de naam van de regio, aantallen, de langste wachttijd in dagen en de afstand tot buurregio's; per werkdag de datum en het nummer van de monteur. Geen gegevens van klanten of monteurs. Afstanden worden hier berekend. `test/dynamisch.test.js` controleert dat er geen naam, adres, postcode, telefoonnummer, e-mailadres of coördinaat in de invoer staat.
- **Klant:** `stuurKlantbericht(wo, 'planlink')` kijkt eerst of er iets te kiezen valt. Zo niet (en de planner zet zelf open), dan wordt het bericht `wacht` en komt de werkorder op de wachtlijst; `meldWachtlijst` stuurt later `plek`. De tekst van `plek` zegt niet meer "je vroeg om een seintje". De planpagina zegt in die tussentijd dat we per buurt plannen. Herinneringen gaan alleen naar wie kan kiezen.
- **Zonder werkdagen in het rooster waarop de planner mag kiezen verandert er niets:** vaste regels, ritten met de hand, planlink en wachtlijst werken dan als in 0.21. Een bestaande installatie merkt dus niets tot het rooster wordt omgezet.
- **Scherm en routes:** `/beheer` tab Dynamisch plannen (`public/beheer/dynamisch.js`, routes in `src/routes/kantoor-dynamisch.js`). Het ontwerp is vooraf gemaakt met de beeldgenerator van ElevenLabs (`docs/ontwerp-v2/dynamisch-plannen.png`); de koppeling met Claude en het scherm zijn door hulpagenten gebouwd, de kern en de samenvoeging door de hoofdsessie.
- **Getest:** `test/dynamisch.test.js` (de kern: het minimum van 5, twee buurten combineren, een te verre buurt niet, de controle op een voorstel van Claude met vier foute ritten, het vangnet bij een fout, de voorstelmodus, een lege rit terugnemen, de berichten `wacht`, `plek` en `planlink`, vaste regels en dynamisch uit), `test/dynamisch-claude.test.js` (de koppeling tegen een nagebootste dienst: sleutel versleuteld, weigering, afgekapt of kapot antwoord, 401, 429, 500, trage dienst, overstap naar een ander model) en `test/dynamisch-scherm.test.js` (de routes van kantoor). Stand van de reeks: 302 tests (301 geslaagd, 1 overgeslagen zonder VROOM). In een browser doorlopen op 06-12-2026 (Chromium, 1440 breed, met de voorbeeldgegevens): werkorders met de hand toevoegen tot het minimum is gehaald (de vijfde in Diemen zette de rit open; de berichten `wacht`, `plek` en `planlink` gingen naar de goede klanten, nagekeken in de database), de planpagina van een wachtende klant, Nu bekijken, de voorstelmodus met Openzetten, de foutmelding bij een ongeldige instelling en het werkrooster; het scherm is ook donker en 390 breed bekeken (geen horizontaal schuiven). Daarbij aangepast: de melding na het toevoegen van een werkorder zegt nu dat de klant nog moet wachten als er geen rit is, de zin bovenaan zegt in de voorstelmodus "stelt een rit voor", een voorstel uit een oudere ronde heet "verlopen", de tegel telt de oudste die nog zonder rit is, en `npm run demo2` werkt ook na het oudere `npm run demo`.
- **Niet getest:** de echte dienst van Anthropic (geen sleutel in de bouwomgeving): niet of de dienst de combinatie van schema, adaptief denken en de terugvaloptie accepteert, niet hoe goed de voorstellen zijn, niet wat een aanroep kost. Verder niet: een week echt gebruik, veel regio's of honderden wachtenden tegelijk, een echte iPhone of Safari, de nieuwe berichten in echte mailprogramma's, en WhatsApp (voor `wacht` bestaat nog geen sjabloon). In de browser niet gedaan: een ronde met Claude, een werkdag toevoegen of weghalen in het werkrooster met de muis (wel via de routes in de tests), en het echt verzenden van de mails (er was geen maildienst; de inhoud van de berichten staat in de tests).

### Keuzes in 0.22 waar Mark iets van moet vinden

- **Te weinig voor een rit, ook na een week:** de planner zet dan niets open (het minimum is hard) maar zet het op de aandachtslijst; kantoor beslist. Wil je dat hij na een aantal dagen toch een rit opent, ook met minder dan vijf?
- **Aanvragen die nog beoordeeld worden tellen niet mee** voor het minimum (wel zichtbaar als "in beoordeling"). Meetellen kan met een schakelaar: de rit gaat dan eerder open, met het risico dat hij onder de vijf blijft als een aanvraag wordt afgewezen.
- **Venster:** een rit gaat op zijn vroegst twee dagen vooruit open en hooguit veertien dagen vooruit.
- **Combineren:** regio's waarvan het midden binnen 6 km van elkaar ligt mogen samen in één rit, hooguit vier regio's.
- **Het minimum geldt bij het openzetten.** Klanten kiezen daarna zelf; kiest niet iedereen die dag, dan kan een rit met minder dan vijf rijden. Dat staat de dag ervoor op de aandachtslijst; de planner sluit zo'n rit niet zelf.
- **Vaste regio's blijven mogelijk** per werkdag, als uitzondering. Wil je dat helemaal weg?
- **Ophalen en brengen en de werkplaats:** werkorders voor ophalen en terugbrengen tellen mee als de monteur van die dag dat soort werk doet; aanvragen voor de werkplaats tellen niet mee.
- **Model en kosten:** standaard `claude-opus-5-5`; een goedkoper model kan bij de koppeling worden ingevuld. De terugvaloptie van Anthropic staat aan. Elke ronde bewaart het aantal tokens, zodat de kosten na te rekenen zijn.
- **De eerste keer:** zolang er geen API-sleutel is ingevuld beslissen de ingebouwde regels. Die doen hetzelfde werk, maar zonder afweging tussen regio's en dagen.

## Stand: versie 0.21 (06-12-2026)

Gevraagd door Mark op 06-12-2026: "de achtergronden moeten we makkelijk kunnen beheren in het admin portal. wil je dit toevoegen aan de instellingen."

- **Waar:** Instellingen > Bedrijf en huisstijl, twee kaarten onder Huisstijl: "Achtergrond per scherm" en "Beschikbare achtergronden". Geen ontwerp vooraf met ElevenLabs en geen subagents: het zijn twee kaarten in een bestaand scherm, in de opmaak die er al was.
- **Per scherm kiezen:** zes schermen (aanvraagformulier, en het inloggen van klantaccount, partnerportaal, kantoor, werkplaats en monteur). Per scherm een meegeleverde achtergrond, een eigen, of geen. De standaard is de verdeling van 0.20 (monteur achter formulier en klantaccount, fietsenrij achter het partnerportaal, de montagestandaard achter de rest). De keuze staat in `organisaties.instellingen.achtergronden` en wordt direct bewaard, los van de knop Opslaan van de rest van Instellingen.
- **Eigen achtergronden:** tabel `achtergronden`, bestanden op de opslagplek van de bijlagen (`UPLOAD_MAP`; ze gaan dus mee in de back-up en niet in de repository). Foto jpg, png of webp tot 3 MB (de browser verkleint tot hooguit 1920 breed voordat hij verstuurt), video mp4 tot 6 MB, hooguit 12 eigen achtergronden. Per achtergrond: naam, welk deel op een staand scherm in beeld blijft (links, midden, rechts) en de donkere waas (licht, donkerder, donkerst). Verwijderen zet de schermen die hem gebruikten op "geen achtergrond". De meegeleverde drie blijven bestanden in `public/achtergrond/` en zijn niet te verwijderen.
- **Naar de bezoeker:** `GET /api/merk` geeft per scherm de foto, de video, de plek en de waas (of niets); de browser onthoudt de laatste keuze en toont die meteen, zodat het scherm niet verspringt. Dat antwoord mag vijf minuten bewaard worden, dus een wijziging is binnen vijf minuten overal te zien. Eigen bestanden komen van `/api/achtergrond/<id>/foto` en `/video` (openbaar, met de soort die de server zelf uit de eerste bytes heeft bepaald, in stukken op te vragen omdat Safari dat voor video eist).
- **Toegang:** bekijken kantoor (beheerder of planner), wijzigen alleen een beheerder; op alle routes een rem.
- **Getest:** twaalf tests in `test/v2-achtergronden.test.js` (standaardverdeling, rechten, vreemde invoer, verkeerde bestandssoorten, te groot, opvragen in stukken, kiezen, bijstellen, verwijderen, de grens van twaalf). Totaal 271 (270 geslaagd, 1 overgeslagen zonder VROOM); `test/doorloop.test.js` vergelijkt de huisstijl nu zonder het nieuwe veld. In de browser (Chromium, telefoon en breed): toevoegen met en zonder video, kiezen, "geen achtergrond", plek en waas bijstellen, verwijderen, en dat het formulier en de vijf inlogschermen de keuze tonen en na inloggen weer gewoon zijn.
- **Niet getest:** een echte iPhone of Safari (ook niet het afspelen van een zelf toegevoegde video daar), een echte grote camerafoto of HEIC bij het verkleinen in de browser (HEIC wordt naar verwachting geweigerd met een duidelijke melding), de iPhone-app, de echte letters, schermlezers.
- **Waar Mark iets van moet vinden:** wie een achtergrond toevoegt zet een beeld op het openbare formulier; het scherm waarschuwt voor klantgegevens en herkenbare personen, maar controleert dat niet. Alleen een beheerder kan het. De grenzen (3 MB, 6 MB, twaalf stuks) zijn door mij gekozen.

## Stand: versie 0.20 (05-12-2026)

Gevraagd door Mark op 05-12-2026 na het bekijken van 0.19: de 3D-fiets eruit ("voelt als slop"), geen foto's bij de keuze op locatie of werkplaats, geen groene en wazige foto's, bij het donkere ontwerp blijven, speels maar ook deels zakelijk, en een nieuwe ontwerpronde.

- **Ontwerp:** eerst twee beelden met de beeldgenerator van ElevenLabs (model gpt-image-2), in `docs/ontwerp-v2/aanvraagformulier-donker.png` en `aanvraagformulier-donker-stap1.png`.
- **Weg:** de 3D-fiets en alle foto's (`podium.js`, `podium3d.js`, `fiets-vorm.js`, `beelden.js`, de map `beelden/`). Van de tekeningen is alleen het fietsje van de voortgang over (`tekeningen.js`).
- **Nieuw:** formulier en statuspagina zijn altijd donker (bijna zwart, oranje als enige accent). Een "werkbon" (`werkbon.js`) vult zich met de keuzes, is in stap 4 het overzicht met de vaste kosten, krijgt na het versturen het nummer en de stempel "Ontvangen" en toont op de statuspagina de stand als stempel. Keuzekaarten met lijnicoon en prijskaartje; `GET /api/aanvraag/formulier` geeft daarvoor `vanaf` (laagste voorrijkosten van de regio's die klanten zien, plus de toeslag voor ophalen en brengen).
- **Geen soort fiets meer** (Mark, 05-12-2026: "wij houden ons alleen bezig met e-bikes en bakfietsen"): de tegels zijn uit het klantformulier, de merkknopjes zijn één lijst voor e-bikes en bakfietsen, en "Accu of motor" staat altijd bij de klachten. Het veld `type` bestaat nog in de database en bij kantoor, partners en fietsen in een klantaccount; alleen het klantformulier vraagt er niet meer om.
- **Achtergrondvideo** (gevraagd door Mark, 05-12-2026). Eerste poging: een opname uit alleen een beschrijving (een draaiend achterwiel met cassette), door mij zachter en oranje gemaakt. Mark was daar niet tevreden over. Tweede poging, op zijn aanwijzing: een eigen foto uit de fotomap in Drive (J1320801: een zwarte fiets in de montagestandaard in een donkere ruimte, oranje achterlicht aan; geen mensen of merknamen in beeld), bijgesneden tot breedbeeld (nu `docs/ontwerp-v2/achtergrond-startbeeld-standaard.jpg`) en met Runway Gen-4.5 via de ElevenLabs-koppeling tot 5 seconden beweging gemaakt: de camera staat stil, het achterwiel en de cranks draaien langzaam, de lampjes gloeien. Daarvan een naadloze lus van 10 seconden (heen en terug), scherp en in de eigen kleuren, 1280 bij 720, 380 kB. Elke opname kostte ongeveer 0,61 dollar aan tegoed. De foto is daarvoor naar ElevenLabs en Runway gestuurd en staat nu ook in deze openbare repository. Derde versie, dezelfde dag, op verzoek van Mark ("hetzelfde doen met afbeelding J320808"): foto J1320808, een monteur die in het donker met een schroevendraaier bij het brandende achterlicht van een wit frame werkt. De monteur is herkenbaar en het merk VanMoof staat leesbaar op het frame; Mark heeft daar na een vraag uitdrukkelijk voor gekozen ("Hele foto, met monteur"), ook voor deze openbare repository en voor ElevenLabs en Runway. Er waren twee opnamen nodig (samen ongeveer 1,21 dollar; de tweede met akkoord van Mark). In de eerste gloeide het licht fel op en doofde het weer, en tilde de monteur zijn hoofd op, waardoor Runway een deel van zijn gezicht zelf verzon: niet gebruikt. In de tweede (opdracht: houding en licht blijven gelijk, alleen de vingers draaien de schroevendraaier) is alleen de eerste seconde trouw aan de foto; daarna maakt Runway van de rechterhand een vuist en komt de monteur overeind. Daarvan is eerst alleen de eerste seconde gebruikt (vertraagd, een lus van 4,6 seconden); Mark vond die mooi, maar "de hand maakt alleen een beweging, de schroevendraaier zie je niet draaien". Daarom een derde opname (samen nu ongeveer 1,82 dollar) met de opdracht dat de vingers de steel ronddraaien, de andere hand onder de punt blijft en houding en licht gelijk blijven. Die is goed gelukt: het licht blijft gelijk, de monteur blijft in dezelfde houding (zijn hoofd zakt een paar graden) en zijn hand pakt de steel vast en draait eraan. Gebruikt zijn de beelden 8 tot en met 81, heen en terug gezet met de keerpunten op momenten dat de hand bijna stil is: een lus van 6,1 seconden, 1280 bij 720, 410 kB. De hand houdt zijn mond de hele tijd bedekt, dus Runway vult geen stuk van zijn gezicht aan; wel is het gezicht in de video door het model opnieuw getekend onder een iets andere hoek. De laatste anderhalve seconde van de opname is niet gebruikt. Niet op de statuspagina.
- **Achtergronden, vervolg** (06-12-2026, op verzoek van Mark). (1) Mark zag in de lus van de monteur dat "de schroevendraaier door de vingers gaat"; het moet realistisch zijn. Dat klopte: in de beelden 10 tot en met 36 van de derde opname schuift de wijsvinger dwars door de steel heen. Vanaf beeld 42 ligt de steel de hele tijd tussen de wijsvinger en de andere vingers. De lus bestaat nu alleen uit de beelden 42 tot en met 99, heen en terug: 4,75 seconden, 325 kB. Geen nieuwe opname nodig. (2) Een tweede concept "op dezelfde manier" van foto J1320887: een rij e-bikes in de donkere werkplaats met labels aan het stuur en één koplamp aan; geen mensen, de labels zijn niet leesbaar. Eén opname met Runway Gen-4.5 (ongeveer 0,61 dollar; de foto is daarvoor naar ElevenLabs en Runway gestuurd en staat in deze openbare repository). In de opname wordt de koplamp in de eerste seconde feller dan op de foto, met wat nevel en een blauwe lensvlek, en de camera schuift heel langzaam opzij in plaats van stil te staan. Gebruikt zijn de beelden 24 tot en met 106, heen en terug met zachte keerpunten: 8,25 seconden, 401 kB. Het beeld is dus lichter en neveliger dan de foto; Mark houdt niet van wazig, dus dit is uitdrukkelijk een concept. (3) "Gebruik deze achtergronden ook bij de inlogschermen van de klant, partner of werknemer": de achtergrond is een gedeelde bouwsteen geworden (`public/achtergrond.js`, opmaak `.achter` in `stijl.css`, bestanden in `public/achtergrond/`). Verdeling, door mij gekozen en makkelijk te wisselen: `monteur` achter het formulier en het klantaccount, `fietsenrij` achter het partnerportaal, `standaard` (de lus van J1320801 uit de tweede poging, teruggehaald) achter kantoor, werkplaats en monteur. Zolang er niemand is ingelogd is het scherm donker zoals het formulier (`body.inlog-achter`): de zwarte kopvlakken zijn doorzichtig, de kaarten donker. Na het inloggen verdwijnt de achtergrond en heeft elk scherm weer zijn gewone opmaak. Bij het partnerportaal staat de tekst over de koplamp; daar ligt een donker vlak onder de tekst en is de waas zwaarder. De startbeelden staan in `docs/ontwerp-v2/` als `achtergrond-startbeeld-monteur.jpg`, `-fietsenrij.jpg` en `-standaard.jpg`. Met `?achtergrond=<naam>` achter het adres is elke foto op elk scherm te proberen. In de browser gecontroleerd (telefoon en breed): de vijf inlogschermen, in- en uitloggen op elk scherm, het formulier en "minder beweging". Niet getest: een echte iPhone (Safari kan automatisch afspelen weigeren bij energiebesparing; dan blijft de foto staan), de echte letters en de iPhone-app.
- **Nagelopen in de browser (Chromium):** van stap 1 tot en met het bedankscherm en de statuspagina op 390 en 1280 breed, op locatie en werkplaats; drie soorten aan; Engels; een adres buiten het gebied; 320 breed; twee fietsen met Fast Lane en een kortingscode; een ingelogde klant met eigen fietsen; "Wijzig" vanaf de werkbon. Geen fouten in de console en geen pagina die breder is dan het scherm.
- Tests: 259 (258 geslaagd, 1 overgeslagen zonder VROOM). Eén controle erbij in een bestaande test (`vanaf` in het antwoord van het formulier).
- **Niet getest:** de echte letters (Archivo en Plus Jakarta Sans waren in de testomgeving niet te laden, dus alles is beoordeeld in een vervangende letter); Safari en een echte telefoon; foto's uploaden via de browser in het nieuwe ontwerp (de serverkant is ongewijzigd en heeft tests); schermlezers; de achtergrondvideo op een iPhone (Safari speelt hem alleen automatisch af als de energiebesparing uit staat; anders blijft het stilstaande beeld staan).

### Keuzes in 0.20 waar Mark iets van moet vinden

- Formulier en statuspagina zijn altijd donker, ook voor wie zijn telefoon op licht heeft staan. De rest (account, partnerportaal, kantoor) volgt nog de instelling van het apparaat.
- Op de oranje knoppen staat witte tekst, zoals de huisstijl voorschrijft. Donkere tekst leest op oranje beter; dat is één regel als Mark het wil.
- Het prijskaartje "voorrijkosten vanaf" pakt de laagste regio. Met de voorbeeldbedragen is dat € 24,95; het klopt pas echt als kantoor de bedragen heeft vastgesteld.
- Op een telefoon staat de werkbon alleen in stap 4, op het bedankscherm en op de statuspagina (anders duwt hij het formulier naar beneden). Op een breed scherm loopt hij vanaf stap 1 mee.
- De merkknopjes zijn nu Gazelle, Batavus, Sparta, Cortina, VanMoof, Urban Arrow, Babboe en Bakfiets.nl. Dat is een inschatting; Mark weet beter welke merken het meest langskomen.
- Kantoor en partners kunnen bij een aanvraag nog wel een soort fiets kiezen (ook stadsfiets, racefiets enzovoort). Moet dat daar ook weg of terug naar e-bike en bakfiets?
- De achtergrondvideo: hoe sterk hij doorkomt is één getal in `stijl.css` (`.achter.speelt video` en de waas in `.achter::after`). Op een breed scherm staat het gezicht van de monteur grotendeels achter de kop en de kaarten en zie je het achterlicht tussen het formulier en de werkbon, met de handen eronder; op een telefoon zie je het achterlicht en de handen met de schroevendraaier (`object-position` per foto in dezelfde regels). De lus draait heen en terug: de vingers draaien de steel en gaan na ruim twee seconden dezelfde weg terug. Een nieuwe opname van deze foto is een gok: van de drie opnamen was er één bruikbaar, en ook daarvan maar een deel.
- De knipogen in de teksten zijn eruit ("Hoe meer we weten, hoe beter de monteur voorbereid is.").

## Stand: versie 0.19 (05-12-2026, op de tak `claude/laughing-ride-60lgyh`, nog niet op `main`)

Gevraagd door Mark op 05-12-2026: de API-sleutels van de eigen software in het beheerportaal kunnen invullen (Wilmar, WATI, Moneybird, Aircall), een speelser aanvraagformulier met 3D-animatie, daar alleen op locatie of werkplaats, merk verplicht, de eigen foto's gebruiken, en zelf kritisch kijken en verbeteren. Er draait niets in productie; alles is gezien in een lokale opstelling met verzonnen gegevens.

- **Koppelingen in het scherm:** Instellingen > Koppelingen, alleen voor een beheerder. Sleutels versleuteld in de database (AES-256-GCM, sleutel uit `GEHEIMEN_SLEUTEL` in `.env`, anders `SESSION_SECRET`), nooit terug naar de browser. Per dienst een verbindingstest met alleen leesverzoeken. WATI versturen gebruikt deze gegevens echt; voor Moneybird, Aircall en Wilmar is alleen bewaren en testen gebouwd, "echt" is daar niet te kiezen. Wilmar volgens de Api v2-beschrijving die Mark aanleverde (inloggen met API-sleutel en wachtwoord, daarna de winkels). Zie `deploy/KOPPELINGEN.md` en `docs/v2-bouwstenen.md`.
- **Aanvraagformulier** (het ontwerp met de 3D-fiets en de foto's is in 0.20 vervangen)**:** nieuw ontwerp met een 3D-fiets (eigen WebGL-code, geen bibliotheek erbij), voortgang als fietsje over vier haltes, merk verplicht (knoppen per soort fiets, "Ander merk..." of "Weet ik niet"), en alleen op locatie of werkplaats. Welke soorten de klant ziet is een instelling (`aanvraag_soorten`, Instellingen > Klant en berichten); ophalen en brengen staat standaard uit. De server dwingt soort en merk af voor aanvragen van klanten.
- **Foto's:** Mark zette de fotomap (69 foto's) in Google Drive; alle 69 zijn bekeken en beschreven (alleen gelezen, in Drive niets gewijzigd). Vier staan in het formulier: de bus (op locatie, ophalen en brengen), de werkplaats met de banden aan de wand, en handen met remblokken (bedankscherm). **De repository is openbaar**, dus gekozen zijn alleen foto's zonder herkenbare personen, klantgegevens of leesbare merken van anderen. In de fotomap zitten ook foto's die niet naar buiten mogen zonder bewerking: drie met een scherm waarop klantgegevens leesbaar zijn en twee met een reparatiekaart met een naam erop (de bestandsnamen zijn aan Mark gemeld).
- **Kritische ronde:** aanhef met de voornaam in alle mails; garantie toekennen stuurt één mail met de volglink; verbeteringen in account, partnerportaal, werkplaatsbord en kantoor (focus en toetsenbord in vensters, prijskaart en bord bij ophalen en brengen, garantie voor de klant).
- **Veiligheidscontrole (05-12-2026)** door een onafhankelijke controleur op alles sinds 0.18: vijf punten, alle in de koppelingen, alle verwerkt met een test in `test/v2-koppelingen.test.js`. (1) Een bewaarde sleutel ging mee naar een nieuw adres: nu vraagt een ander adres de sleutel(s) opnieuw. (2) Namen die een dienst teruggeeft werden ongezien bewaard: nu gaan ze langs de wisser en sjabloonnamen alleen in het formaat van WATI. (3) Een lopende test kon "Werkt" zetten bij een nieuwe, niet geteste sleutel: de uitslag wordt alleen bewaard als sleutel en adres niet zijn gewijzigd. (4) De naam werd twee keer opgezocht (controle en verzoek): nu één keer, en de verbinding gaat naar precies dat adres. (5) Gaten in de lijst interne IPv6-adressen: nu mogen alleen gewone internetadressen, en IP-adressen als adres worden geweigerd. Formulier en overige wijzigingen: niets gevonden.
- **Nagelopen in de browser (Chromium):** het formulier van begin tot eind op 390 en 1280 breed, licht en donker, op locatie en werkplaats; de koppelingen en de kaart Aanvraagformulier als beheerder; drie soorten aan en weer uit.
- Tests: 259 (258 geslaagd, 1 overgeslagen zonder VROOM).

### Keuzes in 0.19 waar Mark iets van moet vinden

- "Weet ik niet" telt als antwoord op het verplichte merk (de monteur ziet het ter plekke). Wil Mark een echt merk afdwingen, dan is dat één regel.
- Ophalen en brengen is voor klanten uit het formulier (één vinkje in Instellingen om het terug te zetten).
- De 3D-fiets is eigen code in plaats van een bibliotheek als three.js: klein en zonder afhankelijkheid, maar een ander model (een echte 3D-tekening van een fiets) vraagt meer werk.
- De teksten in het formulier hebben hier en daar een knipoog ("en hoe minder hij hoeft te raden"). Smaak van Mark.
- Voor Moneybird is een token met alleen leesrechten genoeg voor de test. Bij Wilmar stuurt de planner het toegangsbewijs als `Bearer`, zoals het oude portaal; de beschrijving van Wilmar noemt alleen de kopregel. Dat blijkt bij de eerste echte test.
- Bij WATI moet het token opnieuw worden ingevuld als het adres wijzigt. Dat is bewust (veiligheid) en staat bij het veld.
- De QR-code voor de tweede stap is niet gebouwd (vraagt een bibliotheek; open vraag blijft staan).

## Stand: versie 0.18 (02-12-2026)

Portaal v2, bouwstap 1 (fundament) en 2 (schermen), plus een veiligheidscontrole. Er draait niets in productie; alles hieronder is gezien in een lokale opstelling met verzonnen gegevens.

- **Wat er staat:** aanvraagformulier (`/`) en statuspagina (`/status/<token>`); klantaccount (`/account`); kantoor (`/beheer`) met Aanvragen, Klanten, Partners, Kortingscodes, Garantie, Servicegebied en inloggen met een tweede stap; werkplaatsbord (`/werkplaats`); partnerportaal (`/partner`); mails rond een aanvraag in de huisstijl (Nederlands en Engels). Bouwtekening in `docs/v2-ontwerp.md`, handleiding in `docs/v2-bouwstenen.md`, ontwerpen in `docs/ontwerp-v2/`, schermafbeeldingen in `docs/schermen-v2/`.
- **Hoe het is gebouwd:** eerst de kern en de afspraken (één bouwer), daarna zes schermgroepen naast elkaar (elk met een eigen database, poort, testbestand en deel van `public/stijl.css`), daarna een onafhankelijke veiligheidscontrole en een doorloop van begin tot eind in de browser.
- **Veiligheidscontrole (02-12-2026):** veertien punten, alle verwerkt, elk met een test in `test/v2-veiligheid.test.js`. De belangrijkste: een account dat een ander op jouw e-mailadres begon kan nooit met diens wachtwoord worden gebruikt; alleen links naar de eigen site worden een knop in een mail en een webadres als naam wordt geweigerd; uploads gaan door een poort (grootte vooraf, niet te veel tegelijk, budget per adres) en niet ingediende formulieren hebben samen een plafond; remmen tellen per adres of IPv6-netwerk, per account en per ontvanger; wijzigende verzoeken moeten van de eigen pagina's komen; het openbare formulier neemt niets over van een bestaande klant. In orde bevonden: toegang per eigenaar en rol, eenmalige codes, sessies na een nieuw wachtwoord, geen injectie in schermen, database of CSV.
- **Besluit, vastgelegd na de controle:** wie de statuslink van een aanvraag heeft, ziet daar ook de planlink en daarmee naam en adres van die aanvraag. Dat is bewust: de statuslink staat alleen in de mail aan de klant zelf en is een geheim van 24 tekens. Wil Mark dat strenger (adres pas na inloggen), dan is dat een kleine wijziging.
- **Opstelling:** `PORTAAL_BRON=eigen` is de standaard. `docker-compose` heeft een volume voor bijlagen; back-up en herstel nemen de bijlagen mee. `start-lokaal.command` vult ook de v2-voorbeeldgegevens en noemt de adressen en logins.
- **Doorloop van begin tot eind (02-12-2026, in de browser):** een aanvraag via het formulier, de mail, kantoor (in afwachting, goedkeuren, inplannen, planbord), het account via de link van kantoor, de werkplaats met de mails per fase, het partnerportaal, een aanvraag die kantoor zelf maakt, en de rechten per rol; 23 schermen ook in donker en op 390 breed. Alles sloot op elkaar aan, op één gat na: een aanvraag in afwachting kwam niet meer in Nieuw binnen en was dus niet in te plannen. Dat is gedicht (zie hieronder).
- **Na de doorloop toegevoegd:** kantoor kan een aanvraag in afwachting terugzetten naar beoordelen (knop "Verder: beoordelen en inplannen"); hij staat dan weer in Nieuw binnen. De klant krijgt daar geen bericht en geen logregel van. De mail bij "wacht op onderdelen" zegt dat de klant niets hoeft te doen. Links uit accountmails openen in de taal van de mail. In Instellingen, onder Klant en berichten, staat een schakelaar "E-mails over aanvragen versturen" (alleen een beheerder komt bij Instellingen). Zoeken in Aanvragen vindt ook op merk, model, kenmerk en een halve postcode. Deze onderdelen zijn daarna los in de browser nagelopen.
- Tests: 230 (229 geslaagd, 1 overgeslagen zonder VROOM).

### Keuzes van de bouwers waar Mark iets van moet vinden

Gemaakt om door te kunnen bouwen; elk is klein te wijzigen.

- Een aanvraag zonder inloggen met het e-mailadres van een bestaande klant komt bij die klant te staan (en dus in zijn account), maar verandert zijn klantkaart niet en neemt niets van hem over. Zo wil je het waarschijnlijk (één klant, één dossier); het betekent wel dat iemand een aanvraag in andermans dossier kan zetten.
- Annuleren: een klant mag zelf annuleren zolang de monteur niet onderweg is en er geen fiets is ingenomen (dus ook nog als er al een afspraak staat); een partner alleen bij nieuw of in afwachting. Heropenen van een afgesloten aanvraag (afgewezen, geannuleerd, afgerond) bestaat niet; kantoor maakt dan een nieuwe met dezelfde gegevens. Alleen van in afwachting kan kantoor terug naar beoordelen.
- Partners: een afgewezen aanmelding krijgt de status geblokkeerd (er is geen aparte status afgewezen). Soort bedrijf, verwachte aantallen en facturatiegegevens van een aanmelding staan in de notitie, niet in eigen velden. Een bericht van een partner aan kantoor is een regel in het logboek plus een melding aan kantoor.
- Links die kantoor stuurt (wachtwoord kiezen, uitnodiging) zijn 72 uur geldig. Klanten samenvoegen mag alleen een beheerder en is niet terug te draaien.
- Inloggen kan pas als het e-mailadres is bevestigd. Voor het overzetten van oude accounts betekent dat: iedereen kiest één keer een nieuw wachtwoord via een link.
- De bedragen zijn verzonnen: voorrijkosten 24,95 of 29,95 per regio, 15,00 erbij voor ophalen en brengen, 25,00 voor Fast Lane. De echte bedragen stelt kantoor in (Servicegebied en Instellingen).
- De tekst over Fast Lane, en de verwijzingen naar voorwaarden en privacyverklaring, zijn voorlopig; de echte adressen van die pagina's ontbreken.
- Garantie heeft geen termijn; kortingscodes zijn niet te beperken tot een klant of een soort reparatie; er zijn geen memo's per klant (wel per aanvraag); gegevens wissen op verzoek (AVG) is nog niet gebouwd.
- Ophalen en brengen: de terugrit is nog geen eigen werksoort ("afleveren") in v2.
- Het werkplaatsbord en het logboek zijn alleen Nederlands.
- Voor de tweede stap staat de sleutel als tekst en als link op het scherm; een QR-code vraagt een kleine bibliotheek erbij.
- Bij in afwachting gaat de toelichting van kantoor mee in de mail aan de klant (het scherm zegt dat erbij). Wil Mark dat de toelichting intern blijft, dan is dat één regel.
- De mail met de planlink begroet met de volledige naam ("Hoi Nina Nieuw,"), de mails van v2 met de voornaam. Gelijktrekken is klein, maar raakt de mails van de planner.

### Uit 0.17 (30-11-2026, pull request 1)

- De echte koppeling werkt in de testopstelling (portaal op poort 5000, planner op poort 3000): aanvraag via het formulier van het portaal, ticket in de planner onder Nieuw binnen, alle vier de besluiten, uitvoering door het portaal zonder Bumbal, terugmelding, en de afspraak op de reparatiepagina van de klant in het portaal.
- Portaalkant (portaal-repository, tak `claude/koppeling-planner`, bovenop de testopstelling): schakelaar `PLANNER_KOPPELING=1` plus `PLANNER_API_KEY`; een API onder `/api/planner` voor de planner; een ontvanger voor statusmeldingen met handtekening; een eigen tabel `planner_links` (geen kolommen op bestaande tabellen). De vier bestaande afhandelingen (goedkeuren en afwijzen, kantoor en partner) hebben een naam gekregen en slaan met een kenmerk van de planner alleen de Bumbal-stap over; met de schakelaar uit is het gedrag gelijk, vastgelegd in een test die vóór de ingreep is geschreven.
- Plannerkant: uitvoering `portaal` in `src/portaalbron.js`; foto's via de planner; kolom `werkorders.portaal_onzeker` voor een besluit waarvan het antwoord van het portaal uitbleef; `meldPortaal` stuurt ook tijdvak en planlink. Tests: 118 (117 geslaagd, 1 overgeslagen zonder VROOM).
- Het portaal heeft geen prijsindicatie bij een werkorder, geen taal per klant en geen fietstype; die velden zijn in een ticket uit het portaal leeg.
- Nog niet gedaan, bewust: een ticket dat "in afwachting" staat en later in het portaal inplanbaar wordt gemaakt, loopt daar nog via Bumbal; goedkeuren in het portaal zelf ook. De goedkeuringsmail van het portaal spreekt van een planlink, ook als kantoor direct heeft ingepland. De openbare statuspagina van het portaal toont de afspraak nog niet.
- Niet getest: alles op Replit zelf (Neon, de Replit-opslag voor foto's, de gebouwde versie); echte Wilmar, e-mail en WhatsApp; goedkeuren van een partnerticket van begin tot eind (het portaal eist daarvoor Wilmar); vastzetten, onderweg en afgerond tegen het echte portaal (wel tegen een nagebootste ontvanger).

### Uit 0.16 (30-11-2026)

- Proef "Nieuw binnen" op het startscherm Vandaag: werkorders uit het portaal beoordelen en direct inplannen, tegen een nagebootst portaal (`PORTAAL_BRON=nagebootst`, tabel `proeftickets`). Standaard staat het uit en is de planner ongewijzigd.
- De naad met het portaal is `src/portaalbron.js`: lijst, één ticket, goedkeuren, afwijzen. De vorm van een ticket staat daar bovenaan en is de afspraak tussen de twee programma's. Het portaal blijft de beslissing uitvoeren (Wilmar, e-mail, logboek).
- `optiesVoorKantoor()` in `src/planning.js` rekent mogelijkheden uit voor een adres zonder dat er al een werkorder is, met monteur, aantal stops en extra rijtijd. "Past in de route" is bij hooguit 15 minuten extra; die grens is een eerste keuze.
- Nieuwe kolom `werkorders.whatsapp_toestemming` (standaard waar): zonder toestemming gaat er geen WhatsApp uit.
- Interne instructies uit een ticket staan in de kantoornotitie van de werkorder; de monteur ziet ze nog niet. Foto's en prijsindicatie gaan nog niet mee naar de werkorder.
- Tests: 103 (102 geslaagd, 1 overgeslagen zonder VROOM).
- Niet bekeken: het echte portaal; VROOM (alleen de ingebouwde rekenmotor); de Docker-omgeving van `start-lokaal.command` met de proef; twee kantoorgebruikers tegelijk; Safari, Firefox en een echte telefoon. Wat er later met een ticket "in afwachting" gebeurt is niet gebouwd.
- In het portaal (aparte repository) staan twee pull requests open: de eerste dicht de gevonden gaten en voegt automatische tests toe; de tweede is een testopstelling waarmee het portaal buiten Replit start (concept). Het portaal draait daarmee in deze werkomgeving met een lege testdatabase en verzonnen gegevens.

### Uit 0.15 (29-11-2026)

- Aanleiding: Mark zag de app in de simulator (iPhone 16) en vroeg om de hele planner na te lopen op wat ontbreekt. Bouwen op zijn eigen iPhone lukte nog niet: Xcode 16.2 kent iOS 27 niet; hij werkt macOS en Xcode bij.
- Monteur-app: tabbalk (Vandaag, Kaart, Berichten, Meer), volgende stop als grote kaart, berichten met kantoor, klantgeschiedenis, handtekening bij het akkoord, komende dagen, dagoverzicht, keuze van navigatie-app, melding bij een aangepaste route. De code staat in modules onder `public/monteur/`.
- Kantoor: zoeken overal, tellers, gesprekken met monteurs (tabblad en paneel), akkoord met handtekening in de details, busspeld en rittabel op telefoon hersteld. Modules in `public/beheer/`.
- Klant: uitnodiging voor een Google-review na een goede beoordeling (`review_url`, `review_min_sterren`); bij 1 of 2 sterren een melding aan kantoor.
- Server: tabel `monteurberichten`, nieuwe aanroepen in `src/routes/monteur.js`, `klant.js` en `beheer4.js`. De handtekening zit in het JSON-veld `akkoord` en gaat niet mee in lijsten of naar het portaal. De bewaartermijn wist nu ook naam, toelichting en handtekening uit het akkoord, en oude monteurberichten. Tests: 83 (82 geslaagd, 1 overgeslagen zonder VROOM).
- Bewust niet gedaan: pushmeldingen op de iPhone (vraagt een Apple-sleutel en is hier niet te testen) en de app laten starten zonder bereik (vraagt een andere opzet van de app).
- Niet bekeken in 0.15: echte iPhone en de app-schil (veilige zones, het iOS-toetsenbord over het invoerveld, de koppelingen naar Kaarten/Google Maps/Waze, "Adres van de planner"), foto maken, een bericht dat een monteur via de app stuurt en op kantoor aankomt in één proef (beide kanten zijn los getest), Safari en Firefox. Bekend: een bericht kan dubbel aankomen als het antwoord van de server zoekraakt; het berichtenpaneel op kantoor ligt onder 1700 pixels breed over de rechterrand van het planbord.

### Uit 0.14 (29-11-2026)

- Instellingen: zes tabbladen (Bedrijf en huisstijl, Tijdvakken en boekregels, Ritten en route, Klant en berichten, WhatsApp, Portaal en kantoor), zoekveld, balk voor niet-opgeslagen wijzigingen. De inhoud van `PUT /api/beheer/instellingen` is vergeleken met die van 0.13 en is gelijk. Bij een fout van de server blijft de invoer nu staan.
- Planbord: kleur per rit, inklappen, dagverloop met stapeling en tijdvak van de klant, aanwijzen koppelt dagverloop, tabel en kaart, wachtrij met zoeken, knop per rit en slepen. Slepen uit de wachtrij doet twee aanroepen na elkaar (`toewijzen`, dan `volgorde`); mislukt de tweede, dan staat de werkorder wel op de rit maar achteraan.
- Monteur-pagina: donkere tekst op oranje (gemeten 7,5 op 1), compacte stops die openklappen, kaart met de route, bevestiging na afmelden, knop Vernieuwen. Leaflet wordt pas geladen als het nodig is en komt van unpkg; zonder bereik kan de kaartondergrond ontbreken. De klantschermen en het kantoor houden wit op oranje.
- Klantschermen nagelopen: ophalen/afleveren, wachtlijst, afzeggen, opmerking, taal, agenda, 320 breed. Een vol tijdvak is alleen in de browser nagebootst.
- E-mails in de huisstijl; het logo in de mail is `logo-donker.png` van de planner zelf (werkt pas als `BASE_URL` een adres op internet is).
- iPhone-app: geen vast adres meer in de app. Hij start met een eigen scherm, controleert `/gezond` en `/api/merk`, bewaart het adres en gaat door naar `/monteur`; bij elke start staat twee seconden de knop "Ander adres". `allowNavigation` staat op `*` omdat het domein nog niet vaststaat; vervangen door het domein zodra dat er is. Ondertekenen in GitHub gaat met een distributiecertificaat en een App Store Connect-sleutel als secrets (zes stuks, namen in `app/LEESMIJ.md`).
- Het werk is weer verdeeld over subsessies (instellingen, planbord, monteur en klant, app); de e-mails zijn los gedaan. Tests: 70 (69 geslaagd, 1 overgeslagen zonder VROOM).
- Niet bekeken in 0.14: overdragen via "Andere monteur", spoed invoegen op een vaste rit, de meeste kantoortabbladen op telefoonbreedte in lichte modus, foto maken en het schermslot op de monteur-pagina, de waarschuwing van de browser bij sluiten met niet-opgeslagen instellingen, een afwijkende merkkleur. Bekend: op Vandaag is de speld van de bus in donkere modus een leeg vierkantje; rittabellen schuiven op een telefoon opzij.

### Uit 0.13 (29-11-2026)

- Alle schermen in de huisstijl van ikmaakjefiets.nl. Uitgelezen van de website (29-11-2026): oranje `#F18C25` met witte tekst op knoppen, hover `#E67A1A`, zwarte vlakken (`#141414`-achtig) met koppen in vette kapitalen, pilknoppen, kaarten met ruime ronding, kleine groene opschriften met een stip. De letter van de website is PP Neue Corp (Pangram Pangram, licentie nodig); de planner gebruikt Archivo voor koppen en Plus Jakarta Sans voor tekst.
- De ontwerpen (ElevenLabs, model gpt-image-2, zestien beelden, ongeveer 0,50 dollar aan tegoed) staan in `docs/ontwerp-0.13/`: dashboard, planbord, klant, monteur. In de opdrachten stonden alleen verzonnen namen en adressen.
- Het logo van de website staat in `public/logo.svg` en `public/logo-donker.svg` en is de standaard zolang `logo_url` leeg is. In e-mails staat nog steeds alleen een logo als `logo_url` is ingevuld (SVG werkt in veel mailprogramma's niet).
- Wit op oranje is de keuze van de huisstijl, maar het contrast is laag (ongeveer 2,4 op 1; de richtlijn voor gewone tekst is 4,5 op 1). Daarom is tekst op oranje altijd vet en niet klein. De functie `tekstOp()` (schermen en e-mails) kiest nu wit tot een helderheid van 0,45.
- Planportaal: kiezen gaat in twee stappen (tijdvak aantikken, dan "Bevestig afspraak" onderaan); het bevestigingsvenster van de browser is weg. Verder is er geen gedrag gewijzigd.
- Planbord: de kolom "Gekozen" staat nu onder "Klant ziet" in dezelfde kolom, zodat de rittabel naast de kaart past. De tekens voor omhoog, omlaag en van de rit halen zijn ronde icoonknoppen met een omschrijving voor schermlezers.
- Het werk is verdeeld over drie subsessies (kantoor, klant, monteur) op één gedeelde basis in `public/stijl.css`; elk heeft daar een eigen deel. Schermafbeeldingen van het resultaat staan naast de ontwerpen in `docs/ontwerp-0.13/` (`resultaat-*.png`).
- Niet bekeken in 0.13: slepen en de volgorde-knoppen in een open rit met stops (de code daarvan is niet gewijzigd), een planbord met meerdere ritten naast de kaart, de meeste kantoortabbladen op telefoonbreedte en in donkere modus, ophalen/afleveren op de klantschermen, een vol tijdvak, een eigen logo of afwijkende merkkleur uit Instellingen, afdrukken op papier.
- Tests: 70 (69 geslaagd, 1 overgeslagen zonder VROOM). De schermen zelf hebben geen automatische tests; ze zijn in een browser (Chromium, 1440 en 390 breed, licht en donker) bekeken.

### Uit 0.12.2 (29-11-2026, op GitHub)

- Cloudflare vóór de planner: `docker-compose.cloudflare.yml` (Cloudflare Tunnel erbij, Caddy uit, geen open poorten), aan te zetten met `COMPOSE_FILE` en `TUNNEL_TOKEN` in `.env`; `deploy/installeer.sh` neemt `TUNNEL_TOKEN` aan; uitleg in `deploy/CLOUDFLARE.md`. Alleen het samenvoegen van de instellingen is gecontroleerd; een echte tunnel is nog niet opgezet.
- Voor een tunnel moet er een domein in het Cloudflare-account staan: `ikmaakjefiets.nl` verhuizen (nameservers; mail, website en portaal hangen eraan) of een apart domein.

### Uit 0.12.1 (28-11-2026)

- Portaalkoppeling uitgewerkt op de echte portaalcode, in `deploy/portaal-koppeling/portaal/`: `plannerService.ts` (nieuw bestand voor `server/` van het portaal), `planner-koppeling.patch` (dertien regels in `freightliveService.ts`) en `PATCH.md`.
  - `naarPlanner(postcode)` beslist per werkbon: `PLANNER_PROEF` = uit (standaard, alles naar Bumbal) | postcodes (`PLANNER_PROEF_POSTCODES`, bv. `1101-1109`) | alles. Verder `PLANNER_URL` en `PLANNER_API_KEY`.
  - stop → werksoort reparatie, pickup → ophalen, dropoff → afleveren. De referentie blijft gelijk aan die in Bumbal; afleveren krijgt de toevoeging " (afleveren)".
  - Getest: typecontrole van het portaal (zelfde zeven bestaande meldingen voor en na) en de eigen functie van het portaal tegen een lopende planner. Niet getest op Replit.
  - Op de werkkopie van Claude staat dit als lokale branch `planner-koppeling`; er is niets naar de portaal-repository gestuurd.
- Nieuw in de API: `PATCH /api/v1/werkorders/:referentie` (`omschrijving`, `aanvulling`, `duur_min`, `prioriteit`); een aanvulling komt onder de omschrijving en vervangt een eerdere aanvulling.
- 70 geautomatiseerde tests.

### Uit 0.12 (28-11-2026): cloud en GitHub

- `.github/workflows/test.yml` draait de tests met en zonder VROOM; `deploy.yml` rolt bij een wijziging op `main` uit over SSH (secrets `SERVER_HOST`, `SERVER_USER`, `SERVER_SSH_KEY`, `SERVER_HOST_KEY`, variabele `SERVER_MAP`; zonder die secrets wordt uitrollen overgeslagen).
- `deploy/werkbij.sh` op de server: back-up, nieuwe versie ophalen, bouwen, gezondheidscontrole, anders terug naar de vorige versie. `deploy/CLOUD.md` beschrijft de stappen.

### Uit 0.11 (28-11-2026)

- Startscherm "Vandaag": aandachtspunten, tegels (afgerond, nu bezig, loopt uit, wacht op een dag, morgen), ritten met voortgang en volgende stop, de week in staafjes, alle routes op één kaart.
- Kaart: OpenStreetMap-tegels, met CSS gedempt (`.kaart-modern`), genummerde stops per rit in een eigen kleur. Geen betaalde kaartdienst.
- Regio's tekenen: `regios.grens` (lijst van vlakken met [lat, lon]) en `kleur`; een adres hoort bij een regio als de postcode in de lijst staat of binnen de grens ligt (`inGrens` in `src/planning.js`). Klantadressen van het laatste halfjaar als stippen op de tekenkaart. `GET /api/beheer/regios/zoek?lat=&lon=&postcode=`.
- Instellingen in tabbladen: Boeken, Klant en berichten, WhatsApp, Rijden, Portaal en kantoor, Bedrijf; één knop Opslaan.
- Portaal: menu in de donkere stijl van het portaal met knop ernaartoe (`portaal_url`), "Open in portaal" per werkorder zodra `portaal_ticket_url` (met `{referentie}`) is ingevuld, `statusVoorPortaal()` in het koppelpakket.
- `start-lokaal.command` start alles lokaal; `docker-compose.lokaal.yml` heeft de vaste projectnaam `imjf-planner-lokaal`, zodat testgegevens tussen versies bewaard blijven.

### Uit 0.10 (28-11-2026)

- WhatsApp via WATI (`src/wati.js`): sjabloon per soort bericht in `instellingen.whatsapp_sjablonen`; env `WATI_API_URL`, `WATI_TOKEN`, `WATI_CHANNEL_NUMBER` (met kanaalnummer de v3-aanroep, zonder de v2-aanroep). Teksten voor tien sjablonen in `deploy/whatsapp-sjablonen.md`. De klant krijgt e-mail en WhatsApp allebei. Alleen tegen een nagebootste WATI getest.
- `deploy/installeer.sh <domein>` voor een verse Ubuntu-server; alleen het aanmaken van `.env` is proefgedraaid.
- `LIVEGANG.md`: dag 1 neerzetten, dag 2-4 schaduwdraaien, omschakelen via `PLANNER_PROEF`.

### Uit 0.9 (17-11-2026)

- `npm run inrichting` (`src/inrichting.js`) zet de Bumbal-inrichting klaar: 7 zones, werksoorten reparatie/ophalen/afleveren, tijdvakregister, boekregels, max 14 dagen, herinnering na 1 dag, laden/lossen 10 min, akkoord verplicht. Aannames: ophalen/afleveren ma-vr in één blok 10:00-18:00; Zone B3 bevatte in Bumbal "1780 - 1756", overgenomen als 1756-1780.
- Soorten werk (`werksoorten.soort`, eigen `regels`), ritten per soort werk met extra regio's, voertuig en naam, geblokkeerde dagen, vaste week om de week, akkoordverklaring, bedankmail, je-vorm, prioriteit, wa.me-knoppen.
- Sluitregel: eerste boekbare dag = vandaag + `voor` (voor de sluittijd) of + `na` (daarna).
- Niet gebouwd uit Bumbal: tijdvak-mail op een vast tijdstip de dag ervoor (nu: bij vastzetten), sms, capaciteiten/ladingregels, bijrijder, trailers.

### Uit 0.8 en 0.7

- 0.8: draaiboek `PILOT.md`, aandachtslijst, "Andere monteur" (overdragen of uitval), herinneringen, e-mail aan kantoor, meldingen uit het team, Systeem-pagina, `deploy/herstel.sh`, `hoortBijProef()` (`PLANNER_PROEF` = uit | postcodes | alles). Belastingproef: planpagina circa 0,6 s met VROOM bij 3 monteurs en 30 afspraken per dag.
- 0.7: eigen accounts (planner/beheerder), geschiedenis per werkorder, vaste weekindeling, afwezigheid, wachtlijst, Engels voor de klant, spoed invoegen, opnieuw plannen.

### Basis (t/m 0.6)

- Node.js + Express + PostgreSQL; schermen in gewone HTML/JavaScript: `/beheer`, `/plan/<token>`, `/volg/<token>`, `/monteur`.
- Portaal-API: `POST /api/v1/werkorders` (Bearer-sleutel) geeft planlink terug; webhook voor statusmeldingen.
- Rekenmotor: VROOM via vroom-express (`VROOM_URL`); reistijdmatrix van de planner (OSRM via `OSRM_URL`, anders schatting). Ingebouwde rekenmotor als vangnet.
- Hosting: `docker-compose.yml` met planner, PostgreSQL, VROOM (`ghcr.io/vroom-project/vroom-docker:v1.14.0`), optioneel OSRM, Caddy. Lokaal: `docker-compose.lokaal.yml`, `TESTEN.md`.
- iPhone-app-schil in `app/` (Capacitor 7); niet gebouwd of getest.
- Depot Lemelerbergweg 48 volgens PDOK: 52.30398, 4.94085.

## Nog nooit getest (komt aan bod bij de livegang)

- Versie 0.22, dynamisch plannen: de echte dienst van Anthropic (alleen een nagebootste dienst), de kwaliteit van de voorstellen, de kosten, en echt gebruik met echte aantallen.
- Versie 0.19, de koppelingen: tegen geen enkele echte dienst getest (alleen een nagebootste dienst op de eigen machine). Niet nagespeeld: een naam die naar het eigen netwerk wijst via echte DNS, en verbinden over IPv6.
- Versie 0.19, het formulier: alleen in Chromium met nagebootste WebGL; niet op een echte telefoon, niet in Safari of Firefox, niet met een echte grafische kaart, niet met een schermlezer. Foto's toevoegen is in het nieuwe formulier niet via de browser getest (wel op de server). De letters van Google Fonts waren in de bouwomgeving niet te laden; de schermafbeeldingen tonen een vervangende letter.
- Portaal v2 buiten Chromium: geen Safari, geen Firefox, geen echte iPhone of tablet. Alles is bekeken in Chromium op 390 en 1280 breed, licht en donker.
- Portaal v2 met echte e-mail: de mails zijn gezien via een nagebootste mailserver, niet in echte mailprogramma's (Gmail, Outlook, Apple Mail).
- Portaal v2 met veel gegevens: getest met enkele tientallen aanvragen, niet met duizenden.
- De Docker-image met de map voor bijlagen, en back-up en herstel van die map (Docker draait niet in de bouwomgeving).
- De uploadpoort onder echte drukte (veel grote video's tegelijk); de grenzen zijn met kleine bestanden en één groot bestand getest.
- De koppelingen van v2 naar buiten: voor WATI, Moneybird, Aircall en Wilmar kan kantoor sinds 0.19 de sleutel invullen en testen; de uitwisseling zelf bestaat alleen voor WATI. Pay.nl, Plug&Pay en GA4: alleen het geraamte, uit.
- Het overzetten van gegevens uit het oude portaal: nog niet gebouwd.
- In de doorloop niet aan bod gekomen (wel in de tests op de server, niet in de browser): Fast Lane, kortingscodes, ophalen en brengen van begin tot eind, meer dan één fiets in een aanvraag, de Engelse schermen (alleen het scherm "wachtwoord kiezen" is in het Engels bekeken), inloggen met de tweede stap, en bedienen met alleen het toetsenbord.

- Het installatiescript op een echte server; `npm ci` binnen de Docker-build; de uitrolstap van de GitHub-workflow (de tests op GitHub draaien wel).
- De monteur-pagina op een echte iPhone.
- De iPhone-app: bouwen in Xcode, ondertekenen, TestFlight, de workflow `ios.yml`, en of locatie delen met het scherm uit werkt nu de monteur-pagina van de server komt (volgens de broncode van Capacitor 7 wel). Ook niet nagegaan: of Capacitor 7 bouwt met de Xcode-versie die Apple nu eist; zo niet, dan eerst naar Capacitor 8.
- De schermen van 0.13 in Safari (iPhone en Mac) en Firefox: alleen in Chromium bekeken. De letters komen van Google Fonts; zonder internet valt de kop terug op een systeemletter.
- Een echte maildienst, een echt domein met certificaat, het echte WATI-account.
- De portaalkoppeling in het draaiende portaal op Replit.
- OSRM met de kaart van Nederland.

## Bekende beperkingen

- Locatie delen stopt als de iPhone op slot gaat (alleen de app lost dat op).
- Beschikbaarheid rekent met de reistijdschatting, ook als OSRM draait.
- Eén organisatie; één rit per monteur per dag.
- Dynamisch plannen: het aantal plekken in een rit is een schatting; of een klant echt past rekent de rekenmotor pas uit als hij kiest. Een adres dat in geen enkele regio valt krijgt geen rit van de planner (het staat op de aandachtslijst). De berichten "je hoort van ons" en "je kunt kiezen" gaan per e-mail, niet via WhatsApp.
- Kantoorscherm, monteur-pagina en WhatsApp-sjablonen alleen Nederlands.
- Geen "wachtwoord vergeten".
- Ophalen en afleveren van dezelfde fiets zijn losse werkorders zonder koppeling.
- Een getekende regio is één vlak per keer in het scherm (de opslag kan er meer aan); regio's op postcode hebben geen vorm op de kaart.
- Geen import van lopende Bumbal-activiteiten.
- Portaalkant nog niet gemaakt: status terug naar het portaal (vraagt een kolom en een ontvanger in het portaal), annuleren bij afwijzen of verwijderen, en bij goedkeuren logt `routes.ts` nog in bij Bumbal voordat de werkbon wordt aangemaakt.

## Open vragen

- Versie 0.22: de keuzes in "Keuzes in 0.22 waar Mark iets van moet vinden" hierboven. Voor de proef nodig: een API-sleutel van Anthropic (Console), in te vullen bij Instellingen > Koppelingen > Claude, en het rooster omzetten naar werkdagen zonder vaste regio.
- Versie 0.21: zijn de grenzen voor eigen achtergronden goed (foto 3 MB, video 6 MB, twaalf stuks), en mag alleen een beheerder ze wijzigen?
- Versie 0.20: de keuzes in "Keuzes in 0.20 waar Mark iets van moet vinden" hierboven.
- Versie 0.19: de keuzes in "Keuzes in 0.19 waar Mark iets van moet vinden" hierboven (de punten over de 3D-fiets en de knipogen zijn met 0.20 vervallen). Voor de proef nodig: een eigen `GEHEIMEN_SLEUTEL` op de server, en de echte sleutels (WATI, Moneybird, Aircall id en token, Wilmar API-sleutel en wachtwoord) die Mark zelf in het scherm invult.
- Portaal v2: de keuzes in "Keuzes van de bouwers waar Mark iets van moet vinden" hierboven.
- Portaal v2: de echte prijzen (voorrijkosten per regio, Fast Lane), het adres en de openingstijden van de werkplaats, en de adressen van de voorwaarden en de privacyverklaring.
- Portaal v2: mag er voor de QR-code van de tweede stap een kleine bibliotheek bij?
- De pull requests 2 en 4 op het oude portaal (testopstelling en koppeling) zijn door v2 achterhaald: mogen die dicht?

- Portaal v2: voor de echte koppelingen zijn proefomgevingen of testsleutels nodig van Wilmar, Pay.nl, Moneybird en Plug&Pay. Heeft IkMaakJeFiets die, of moeten ze worden aangevraagd?
- De pull requests 1 en 3 op het oude portaal (gaten dichten) staan op 02-12-2026 nog open; zolang het oude portaal draait blijven die nodig.
- Is er een laatste export uit CycleSoftware gemaakt en bewaard?
- Van de zes punten uit "Eerst dichten" is het klantbestand gedicht (29-11-2026, door Mark, nagegaan); de andere vijf lopen via een pull request op het portaal.
- Eén repository met een algemene naam: verhuist de planner als map naar `IkMaakJeFiets-Portal`? Wacht op bevestiging van Mark.
- Navragen bij de beheerder van de server: de lijst in `docs/plan-een-pakket.md`, hoofdstuk 6.
- iPhone-app: welke naam krijgt hij op het beginscherm (nu "IMJF Route")? Krijgt elke monteur een App Store Connect-account (nodig voor interne testers in TestFlight)?
- Huisstijl: heeft IkMaakJeFiets een licentie voor PP Neue Corp die ook voor de planner geldt? Dan kan de echte letter erin. En: wit op oranje houden (huisstijl) of donkere tekst op oranje (beter leesbaar buiten, op de monteur-pagina)?
- Cloudflare: ervoor (server elders, kan snel) of alles erop (ombouw)? Bij "ervoor": waar komt de server, en verhuist `ikmaakjefiets.nl` naar Cloudflare of komt er een apart domein?
- Welke maildienst? Daarna: server inrichten en de vier secrets in GitHub zetten (`deploy/CLOUD.md`, stap 2 en 3).
- Is de portaalcode in GitHub (1-5-2026) gelijk aan wat op Replit draait? Mag de koppeling als branch of pull request naar de portaal-repository?
- Kan een ticket in het portaal een eigen webadres krijgen?
- Kloppen de tijdvakken voor ophalen/afleveren (10:00-18:00, ma-vr)?
- Moet de klant e-mail en WhatsApp allebei krijgen, of alleen WhatsApp als hij een nummer heeft?
- Wel of niet automatisch vastzetten. Opzegtermijn van Bumbal.
- iPhones van de zaak of privé; is er een Apple Developer-account?
