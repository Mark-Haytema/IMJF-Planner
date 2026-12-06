# Testplan IMJF planner

Hiermee loop je de hele keten door op je eigen computer: van werkorder tot afgemeld bezoek. Reken op ongeveer een uur.

## 0. Starten

Nodig: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Mac met Apple- of Intel-chip werkt allebei).

```
docker compose -f docker-compose.lokaal.yml up -d --build
docker compose -f docker-compose.lokaal.yml exec planner node scripts/demo.js
```

De eerste keer duurt het starten een paar minuten (images downloaden). Daarna:

| Wat | Adres | Inloggen |
| --- | --- | --- |
| Planbord en beheer | http://localhost:3000/beheer | wachtwoord `test` |
| Monteur-pagina | http://localhost:3000/monteur | Demo Monteur A `1234`, Demo Monteur B `5678` |
| Testmailbox | http://localhost:8025 | geen |

Alle e-mails aan klanten komen in de testmailbox terecht; er gaat niets echt de deur uit.

Controle: onder **Instellingen** staat bovenaan "VROOM op http://vroom:3000 is bereikbaar".

## 1. Inrichting bekijken en aanpassen

- [ ] **Instellingen**: depot staat op Lemelerbergweg 48; tijdvakken 09:00 - 14:00 en 12:00 - 18:00. Wijzig de huiskleur en kijk op een planlink wat er verandert; zet hem daarna terug op `#EF8A25`.
- [ ] **Regio's**: voeg een eigen regio toe met echte postcodes.
- [ ] **Monteurs**: voeg een monteur toe met pincode.
- [ ] **Werksoorten**: pas de duur van "Reparatie op locatie" aan.
- [ ] **Ritten**: zet voor je eigen monteur ritten open, twee weken, alleen di en do, met je eigen regio. Open er een met **Bewerk** en wijzig de pauze.

## 2. Werkorder aanleveren zoals het portaal dat doet

- [ ] Stuur de eerste aanroep uit `deploy/api-voorbeelden.http` (of de curl-regel daarin). Je krijgt een `plan_url` terug.
- [ ] In de testmailbox staat de mail "Plan uw afspraak".
- [ ] Stuur een werkorder met postcode `0000 XX`: status wordt `adres_onbekend`. Op het planbord staat hij onder "Nog in te plannen" met de knop **Adres corrigeren**. Corrigeer naar een echte postcode; de klant krijgt alsnog een planlink.
- [ ] Onder **Berichten** staat bij elke statuswijziging een regel "Status naar portaal": dat is wat het portaal straks binnenkrijgt.
- [ ] Stuur een activiteit in Bumbal-vorm (zie `deploy/portaal-koppeling/LEESMIJ.md`) naar `/api/bumbal/activity/set` met de kop `ApiKey: test-sleutel`; er komt een werkorder met planlink terug.

## 3. Klant plant zijn afspraak

- [ ] Open een planlink (uit de mail of uit de uitvoer van het demo-script) op je telefoonformaat.
- [ ] Je ziet alleen dagen waarop een rit in de regio van die klant openstaat.
- [ ] Kies een dag en tijdvak; de bevestigingsmail komt binnen, opgemaakt in de huisstijl. Klik **Zet in agenda** en open het bestand.
- [ ] Zet je telefoon of computer op de donkere weergave: de pagina volgt mee.
- [ ] Verzet de afspraak naar een andere dag.
- [ ] Klik **Afspraak afzeggen**: de afspraak vervalt, er komt een mail, en je kunt opnieuw kiezen.
- [ ] Plan zo vijf tot acht klanten op dezelfde dag, verdeeld over ochtend en middag.
- [ ] Vul een ochtend met lange klussen (zet de duur via **Bewerk** op 90 minuten): het ochtendtijdvak verdwijnt voor de volgende klant zodra het vol is.

## 4. Kantoor maakt de route

- [ ] **Planning**, kies de dag. Klik **Optimaliseer**: de melding noemt VROOM, de rijtijd en het tijdstip van terugkomst. Onder **Dagverloop** staat de dag als tijdlijn.
- [ ] Elke stop valt binnen het gekozen tijdvak; "Klant ziet" toont het uur dat de klant straks krijgt; de pauze staat in de kop van de rit.
- [ ] Sleep een regel naar een andere plek. Maak je de route onhaalbaar, dan zie je "te laat".
- [ ] Staan er twee ritten op de dag: klik **Verdeel over monteurs**, en sleep daarna één werkorder naar de andere monteur.
- [ ] Zet een wachtende werkorder handmatig op de rit ("Zet op rit") en optimaliseer opnieuw.
- [ ] Klik **Zet vast**: elke klant krijgt de mail met zijn tijdvak van een uur en de volglink.
- [ ] Open een planlink van een vastgezette klant: verzetten kan niet meer.
- [ ] Klik **Heropen**, wijzig iets, zet opnieuw vast.
- [ ] Klik **Afdrukken** bij een rit: de routelijst opent in een nieuw tabblad en is als pdf te bewaren.
- [ ] **Ritten**: zet ritten open over 25 en 26 december; de melding noemt de overgeslagen feestdagen.

## 5. De dag zelf: monteur en track & trace

Een rit kan alleen gereden worden op de dag zelf. Daarom is er een kant-en-klare testdag voor vandaag:

```
docker compose -f docker-compose.lokaal.yml exec planner node scripts/testdag.js
```

Dit maakt een monteur "Testmonteur" (pincode `1111`) met vijf stops die nu beginnen, en toont de volglinks.

**Zelf rijden**

- [ ] Open twee volglinks in aparte tabbladen (stop 1 en stop 2).
- [ ] Log in op de monteur-pagina als Testmonteur en klik **Start dienst**. Sta locatie toe als de browser erom vraagt.
- [ ] Klik bij stop 1 op **Ik ga erheen**: de klant van stop 1 ziet "onderweg" met een tijdstip en de kaart; de klant van stop 2 ziet nog geen kaart.
- [ ] **Aangekomen**, maak een **foto**, daarna **Klaar** met een notitie. Notitie en foto staan op het planbord.
- [ ] Wacht na **Start dienst** ruim een kwartier langer dan het gemelde uur van een klant zonder af te melden: die klant krijgt één vertragingsmail, en op het planbord telt de tegel "Loopt uit" mee.
- [ ] Meld een stop af als **Niet gelukt** met een reden.
- [ ] Zet in de ontwikkelhulpmiddelen van de browser het netwerk op "offline" en meld een stop af: er verschijnt "1 afmelding wacht op verbinding". Zet het netwerk weer aan; de afmelding wordt verstuurd.
- [ ] Meld alles af en klik **Dienst beëindigen**.
- [ ] Open de volglink van een afgeronde stop en geef een beoordeling met sterren en een opmerking.

**Of laten rijden** (opnieuw `testdag.js` draaien, dan):

```
docker compose -f docker-compose.lokaal.yml exec planner node scripts/simuleer.js
```

- [ ] Houd een volglink en het planbord open: je ziet de monteur over de kaart bewegen en de stops een voor een afgemeld worden. De derde stop wordt "niet gelukt".

## 6. Automatisch sluiten

- [ ] **Instellingen**: zet "Dag sluit de dag ervoor om (uur)" op het huidige uur en vink "automatisch vastzetten" aan.
- [ ] Zorg dat er op de dag van morgen een open rit met werkorders staat.
- [ ] Binnen een minuut is die rit geoptimaliseerd en vastgezet en zijn de mails verstuurd. Zet de instelling daarna terug.

## 7. Rapportage

- [ ] **Rapportage**: de testdag staat erin met afgerond, niet gelukt, de beoordeling van de klant en het aandeel binnen het gemelde tijdvak. (Na een gesimuleerde rit wijkt de aankomst sterk af van de planning; dat hoort zo.)
- [ ] **Download CSV** opent in Excel met één regel per bezoek.

## 8. Als VROOM uitvalt

```
docker compose -f docker-compose.lokaal.yml stop vroom
```

- [ ] Instellingen meldt dat VROOM niet reageert; optimaliseren en boeken werken door op de ingebouwde rekenmotor (de melding noemt dat).
- [ ] `docker compose -f docker-compose.lokaal.yml start vroom` en alles rekent weer met VROOM.

## 9. Nieuw in 0.7

1. **Accounts.** Log in met het algemene wachtwoord (e-mailveld leeg), maak onder Gebruikers een planner aan, log uit en log in met dat account. Instellingen en Gebruikers zijn dan verborgen.
2. **Vaste week.** Ritten > Werkrooster (tot 0.21: Vaste weekindeling): kies een monteur en twee dagen, kies "Vaste regio's" en klik Vastleggen. In Komende ritten staan ze vier weken vooruit. Verwijder er één: hij komt niet terug.
3. **Afwezigheid.** Meld dezelfde monteur een week afwezig; de lege ritten verdwijnen. Trek het in: ze komen terug.
4. **Wachtlijst.** Sluit alle ritten, open een planlink, klik "Geef me een seintje". Zet een rit weer open; binnen een uur (of na herstart van de planner) staat de mail in Mailpit.
5. **Engels en opmerking.** Klik rechtsboven op een planlink op English, kies een dag, laat een opmerking achter. De bevestiging in Mailpit is Engels; de monteur ziet de opmerking.
6. **Spoed.** Zet een rit vast en kies bij een wachtende werkorder op het planbord "Spoed bij ...".
7. **Opnieuw plannen.** Meld als monteur een stop als niet gelukt, klik op kantoor op de klant en kies Opnieuw plannen.

## 10. Nieuw in 0.8

1. **Aandachtslijst.** Voeg een werkorder toe met postcode `0000XX`: bovenaan het planbord verschijnt "Vraagt nu aandacht".
2. **Andere monteur.** Zet twee ritten op dezelfde dag vast en klik bij één rit op "Andere monteur" > "Verdeel de stops". In Mailpit krijgen alleen klanten met een ander uur het bericht "Nieuw tijdvak".
3. **Opnieuw vastzetten.** Heropen een vastgezette rit en zet hem meteen weer vast: er komt geen nieuwe e-mail.
4. **Meldingen.** Klik op de monteur-pagina onderaan op "Iets melden aan kantoor"; de melding staat op kantoor onder Meldingen.
5. **Systeem.** Vul bij Instellingen een e-mailadres voor kantoor in en stuur op de Systeem-pagina een testbericht.
6. **Back-up.** `COMPOSE_FILE=docker-compose.lokaal.yml sh deploy/backup.sh` en daarna `sh deploy/herstel.sh backups/<bestand>`.

## 11. Nieuw in 0.9

Zet eerst de inrichting klaar: `docker compose -f docker-compose.lokaal.yml exec planner npm run inrichting`.

1. **Soorten werk.** Onder Soorten werk staan reparatie, ophalen en afleveren. Open "Eigen boekregels" bij ophalen.
2. **Ritten.** Zet onder Ritten een rit open met soort werk "Ophalen en afleveren" en vink een tweede zone aan.
3. **Klant.** Voeg een werkorder toe met werksoort ophalen en open de planlink: de pagina vraagt wanneer de fiets opgehaald mag worden en toont alleen het blok van 10:00 tot 18:00.
4. **Akkoordverklaring.** Meld als monteur een reparatie af: het venster vraagt de klant om naam en akkoord. Op kantoor staat het in het venster van de werkorder; in Mailpit staat de bedankmail.
5. **WhatsApp.** Vul onder Instellingen een WhatsApp-nummer in: op de klantpagina verschijnt de knop. In het venster van een werkorder met telefoonnummer staat "WhatsApp de klant".
6. **Geblokkeerde dag.** Voeg onder Ritten een geblokkeerde dag toe; de dag verdwijnt uit de keuzes van de klant.

## 12. Portaal v2 (sinds 0.18): van aanvraag tot afgehaalde fiets

Starten gaat het makkelijkst met `start-lokaal.command` (dubbelklikken op de Mac); dat vult ook de voorbeeldgegevens van v2. Met de hand: na het starten van Docker `docker compose -f docker-compose.lokaal.yml exec planner node scripts/demo-v2.js`.

| Wat | Adres | Inloggen |
| --- | --- | --- |
| Aanvraagformulier | http://localhost:3000/ | geen |
| Mijn account (klant) | http://localhost:3000/account | `sanne@example.com` / `demo-klant-1`; Engels: `emily@example.com` / `demo-klant-2` |
| Kantoor | http://localhost:3000/beheer | `karin@example.com` / `demo-kantoor-1` (of alleen het wachtwoord `test`) |
| Kantoor met tweede stap | http://localhost:3000/beheer | `tom@example.com` / `demo-kantoor-2`; de code komt uit een app waarin je de sleutel `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` zet |
| Werkplaatsbord | http://localhost:3000/werkplaats | `wim@example.com` / `demo-werkplaats` |
| Partnerportaal | http://localhost:3000/partner | `petra@example.com` / `demo-partner-1` |

Alle mails staan in de testmailbox (http://localhost:8025).

1. **Aanvragen als klant.** Open het formulier op je telefoonformaat (of maak het venster smal). Kies "op locatie", vul een adres in Amsterdam in, voeg een foto toe en verstuur. Je komt op de statuspagina; in de testmailbox staat de bevestiging met dezelfde link.
2. **Beoordelen.** Log in als Karin. De aanvraag staat bij **Aanvragen** en op het startscherm onder **Nieuw binnen**. Zet hem in afwachting met een reden (mail, en de statuspagina toont het). Open hem daarna bij Aanvragen en kies **Verder: beoordelen en inplannen**: hij staat weer onder Nieuw binnen, waar je hem goedkeurt en inplant. De werkorder staat op het planbord; de klant krijgt de planlink.
3. **Een account voor de klant.** Open de klant bij **Klanten** en stuur een link om een wachtwoord te kiezen. Volg de link uit de testmailbox, kies een wachtwoord: je bent ingelogd en ziet de aanvraag.
4. **Werkplaats.** Doe als Sanne een aanvraag "in de werkplaats". Keur hem goed als Karin (mail "je kunt je fiets brengen"). Log in als Wim op het werkplaatsbord en sleep de fiets door de kolommen tot **klaar** (mail "je fiets staat klaar") en **opgehaald**.
5. **Partner.** Log in als Petra, maak een werkorder. Wijs hem als Karin af met een reden; Petra ziet de reden in het portaal.
6. **Tweede stap.** Log in als Tom: na het wachtwoord vraagt het scherm om de code.
7. **Wat niet mag.** Wim komt het kantoor niet in. Een verkeerd wachtwoord tien keer achter elkaar geeft "te veel pogingen". Een bestand dat geen foto, video of pdf is wordt geweigerd.

## Wat je lokaal niet kunt testen

- **De koppelingen naar buiten.** Bij Instellingen > Koppelingen (log in met alleen het wachtwoord `test`, zonder e-mailadres) kun je de schermen bekijken en een sleutel invullen; de test werkt alleen met een echte sleutel van de dienst. Lokaal staat er niets ingevuld. Pay.nl, Plug&Pay en GA4 zijn alleen een geraamte.

- **De monteur-pagina op een echte iPhone.** Een telefoon deelt zijn locatie alleen via HTTPS. Dat werkt pas op de server met een domein (zie README, "Hosten met Docker").
- **De iPhone-app** uit `app/`, voor locatie delen met het scherm uit. Die bouw je op een Mac met Xcode zodra de server draait; zie `app/LEESMIJ.md`.
- **Echte rijtijden.** Lokaal rekent de planner met de reistijdschatting; OSRM zet je op de server aan.
- **De koppeling vanuit het oude portaal.** Die werkt in een aparte testopstelling (versie 0.17); met Portaal v2 is hij op termijn niet meer nodig.

## Opruimen of opnieuw beginnen

```
docker compose -f docker-compose.lokaal.yml down        # stoppen, gegevens blijven
docker compose -f docker-compose.lokaal.yml down -v     # stoppen en alles wissen
```

## Dynamisch plannen (0.22)

Met de voorbeeldgegevens (`npm run demo2`; `start-lokaal.command` doet dat vanzelf) staan er twee monteurs met een werkrooster zonder vaste regio en wachten er werkorders in vier buurten buiten Amsterdam. De stappen 1 tot en met 5 zijn op 06-12-2026 zo in een browser doorlopen (Chromium, 1440 breed; het scherm is ook donker en 390 breed bekeken), zonder maildienst: welke berichten er gingen is in de database nagekeken, niet in Mailpit.

1. **Het scherm.** Kantoor > Dynamisch plannen. Je ziet "Ingebouwde regels" (er is geen sleutel van Claude), de vraag per regio met een streep op het minimum van 5, en bij "Wat de planner deed" de rit die voor Amstelveen is opengezet, met de reden.
2. **Het minimum.** Diemen en Duivendrecht heeft 3 wachtenden: "nog 2 nodig". Voeg twee werkorders toe bij Werkorders > "Werkorder handmatig toevoegen", met een adres dat echt bestaat in postcode 1110-1115 (het adres wordt opgezocht bij PDOK; bijvoorbeeld het gemeentehuis: D.J. den Hartoglaan 1, 1111 ZB Diemen). Na de eerste zegt het scherm "Er rijdt nog geen rit in de buurt: de klant hoort van ons zodra er plek is" en krijgt die klant "Je aanvraag is goedgekeurd". Bij de tweede gaat er een rit open: de vier die wachtten krijgen "Er is plek vrijgekomen" en de laatste de gewone planlink.
3. **Je hoort van ons.** Voeg een werkorder toe in Hoofddorp (bijvoorbeeld Raadhuisplein 1, 2132 TZ). De klant krijgt "Je aanvraag is goedgekeurd" met de uitleg dat we per buurt plannen; de planpagina (de link staat bij de werkorder) zegt hetzelfde en biedt nog geen dag aan.
4. **Nu bekijken.** De knop laat de planner opnieuw kijken; er komt een regel bij in "Wat de planner deed", ook als er niets open gaat (met de uitleg waarom).
5. **Voorstel in plaats van zelf openzetten.** Zet in de instellingen onderaan het scherm "Zelf openzetten" uit, maak het minimum 3 en klik Opslaan. De planner kijkt meteen opnieuw: bovenaan verschijnt "Voorstellen om goed te keuren" met voor Hoofddorp een knop Openzetten. Na het klikken staat de rit open, staat bij de rit wie hem goedkeurde en krijgen de wachtenden bericht. Zet de instellingen daarna terug.
6. **Claude.** Vul bij Instellingen > Koppelingen > Claude een API-sleutel van Anthropic in en klik Test. Daarna staat in het scherm "Claude beslist" en bij elke ronde welk model antwoordde. Dit is in de bouwomgeving nooit tegen de echte dienst geprobeerd.
