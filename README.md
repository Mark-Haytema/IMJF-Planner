# IMJF planner en Portaal v2 (versie 0.22)

Eigen software voor IkMaakJeFiets. Begonnen als routeplanner (vervanging van Bumbal, met VROOM als rekenmotor); sinds versie 0.18 één programma voor het hele werk: aanvragen, beoordelen en inplannen, klantaccount, partnerportaal, werkplaatsbord en kantoor ("Portaal v2").

Sinds 0.18:

| Scherm | Adres | Voor wie | Toegang |
| --- | --- | --- | --- |
| Aanvraagformulier | `/` | klant | open; met een account ingevuld |
| Statuspagina | `/status/<token>` | klant | persoonlijke link uit de mail |
| Mijn account | `/account` | klant | e-mail en wachtwoord, of een link per mail |
| Partnerportaal | `/partner` | partners (bedrijven) | e-mail en wachtwoord; kantoor keurt een aanmelding goed |
| Werkplaatsbord | `/werkplaats` | werkplaats | kantooraccount met de rol werkplaats, planner of beheerder |
| Kantoor | `/beheer` | kantoor | eigen account, desgewenst met een tweede stap (code uit een app) |

De planner eronder:

| Scherm | Adres | Voor wie | Toegang |
| --- | --- | --- | --- |
| Planbord en beheer | `/beheer` | kantoor | wachtwoord (`ADMIN_PASSWORD`) |
| Planportaal | `/plan/<token>` | klant | persoonlijke link |
| Track & trace | `/volg/<token>` | klant | dezelfde persoonlijke link |
| Monteur-pagina | `/monteur` | monteur (iPhone) | naam + pincode |

Het bestaande portaal (op Replit) blijft waar het is. Het enige wat daar verandert: waar het nu een activiteit aanmaakt via de Bumbal-API, roept het straks `POST /api/v1/werkorders` van deze planner aan.

## Zo werkt het

1. Het portaal stuurt een gevalideerde werkorder naar de planner en krijgt een planlink terug. De klant krijgt die link ook per e-mail.
2. De klant kiest een dag en een tijdvak: **09:00 - 14:00** of **12:00 - 18:00**. Alleen momenten die echt kunnen worden getoond:
   - er staat op die dag een rit open (door de planner zelf opengezet waar genoeg werkorders wachten, of door kantoor), eventueel beperkt tot een regio (postcodes);
   - de monteur van die rit heeft de vaardigheden die de klus vraagt;
   - het sluitmoment is niet voorbij (standaard de dag ervoor om 17:00);
   - de werkorder past nog in de route: VROOM rekent de rit door inclusief de nieuwe klant en de pauze.
3. Op het sluitmoment wordt elke rit automatisch geoptimaliseerd. Kantoor kan op het planbord bijsturen (slepen, verdelen over monteurs) en klikt **Zet vast**. Elke klant krijgt dan een tijdvak van een uur.
4. De monteur start zijn dienst op `/monteur`, meldt per stop "ik ga erheen", "aangekomen" en "klaar" of "niet gelukt".
5. De klant ziet op `/volg/...` het tijdvak van een uur, dat meeschuift met de werkelijke voortgang. Zodra de monteur naar hém onderweg is, verschijnt de kaart met de live positie.

## Nieuw in versie 0.22: de planner zet zelf ritten open (dynamisch plannen)

Tot nu toe zette kantoor zelf ritten open, of deed de vaste weekindeling dat: elke dinsdag deze monteur in die regio. Mark wil daarvan af: de planner moet zelf een rit openzetten voor de regio's waar genoeg aanvragen liggen, met een Claude-model erachter.

- **Het rooster zegt alleen nog wie wanneer werkt.** Bij **Ritten > Werkrooster** leg je per monteur de werkdagen vast. Standaard kiest de planner de regio's; een vaste regio per dag kan nog steeds, als uitzondering.
- **Een rit gaat open als er genoeg voor wacht.** De planner telt per regio de goedgekeurde werkorders die nog geen dag hebben en legt die naast de plekken in ritten die al open staan. Wacht er in een regio (of in een paar regio's dicht bij elkaar) minstens **5** op een plek, dan zet hij op de eerstvolgende vrije werkdag een rit open voor die regio's. Is het minder, dan wacht hij op meer.
- **Claude doet het voorstel, de planner controleert.** Staat bij **Instellingen > Koppelingen** een API-sleutel van Anthropic, dan vraagt de planner Claude welke regio op welke dag met welke monteur een rit krijgt. Elk voorgesteld rit wordt daarna hard nagekeken (bestaat die werkdag, is de monteur vrij, wachten er echt genoeg werkorders die bij die monteur passen); wat niet klopt gaat niet open en staat met de reden in het scherm. Zonder sleutel, of als Claude geen bruikbaar antwoord geeft, beslissen ingebouwde regels (langst wachtende regio eerst, dichtstbijzijnde buren erbij, vroegste vrije dag).
- **Naar Claude gaan alleen aantallen.** Per regio het aantal wachtenden, de langste wachttijd en de afstand tot de buurregio's; per vrije werkdag de datum en het nummer van de monteur. Geen namen, adressen, postcodes, telefoonnummers of e-mailadressen, ook niet van monteurs. Een test bewaakt dat.
- **De klant.** Die kiest pas een dag nadat zijn aanvraag is goedgekeurd. Valt er dan nog niets te kiezen, dan krijgt hij in plaats van de planlink het bericht "Je aanvraag is goedgekeurd. We plannen onze ritten per buurt; je krijgt bericht zodra je een dag kunt kiezen", en komt hij vanzelf op de wachtlijst. Gaat de rit open, dan krijgt hij het bericht dat hij kan kiezen. Is hij degene die het minimum vol maakt (en beslissen de ingebouwde regels), dan krijgt hij meteen de gewone planlink.
- **Scherm "Dynamisch plannen"** (kantoor): wie er beslist, de vraag per regio met een balk tot het minimum, wat de planner deed en waarom (ook wat hij afkeurde), de vrije werkdagen en de open ritten, en de knop **Nu bekijken**. Een rit die de planner opende heeft op het planbord het label "dynamisch" met de reden erbij.
- **Instellingen** (in hetzelfde scherm, alleen een beheerder): aan of uit, zelf openzetten of eerst een voorstel dat kantoor goedkeurt, het minimum per rit (5), hoeveel dagen vooraf een rit op zijn vroegst open gaat (2) en hoe ver vooruit (14), na hoeveel dagen wachten het op de aandachtslijst komt (7), tot welke afstand regio's samen in één rit mogen (6 km), en of aanvragen die nog beoordeeld worden al meetellen (standaard niet).
- **Wat de planner nooit zelf doet:** een rit sluiten of van regio wisselen waar al een klant op staat. Een lege rit die hij zelf opende vervalt alleen als er niemand meer voor wacht.
- **Aandachtslijst:** een regio waar klanten langer dan een week wachten en het te weinig is voor een rit; genoeg wachtenden maar geen vrije werkdag meer; een dynamische rit die morgen rijdt met minder dan het minimum; Claude gaf geen voorstel.
- Onder de motorkap: `src/dynamisch.js` (tellen, voorstel, controle, rondes in de tabel `dynamiek_rondes`), `src/integraties/claude.js` (officiële SDK, model `claude-opus-5-5` of wat je bij de koppeling invult; de terugvaloptie van Anthropic staat aan, dus bij een storing of weigering kan een ander Claude-model antwoorden en dat staat dan bij de ronde), de uurronde en elke wijziging (werkorder erbij, rooster of afwezigheid gewijzigd) starten een ronde; bij een ongewijzigde stand wordt Claude niet opnieuw gevraagd.

Het ontwerp van het scherm staat in `docs/ontwerp-v2/dynamisch-plannen.png`, de schermafbeeldingen in `docs/schermen-v2/` (27 en 28).

Tests: nieuw zijn `test/dynamisch.test.js` (de kern: het minimum, combineren, de controle op een voorstel van Claude, het vangnet, de voorstelmodus, terugnemen, de berichten), `test/dynamisch-claude.test.js` (de koppeling, tegen een nagebootste dienst) en `test/dynamisch-scherm.test.js` (de routes van kantoor). Stand: 302 (301 geslaagd, 1 overgeslagen zonder VROOM). Het scherm is in een browser doorlopen met de stappen uit `TESTEN.md`; de echte dienst van Anthropic is nooit aangeroepen. Schermafbeeldingen: `docs/schermen-v2/` (27 en 28).

**Niet getest:** de echte dienst van Anthropic (er is geen sleutel in de bouwomgeving; alles is getest tegen een nagebootste dienst, dus ook niet of de dienst deze combinatie van instellingen accepteert en hoe goed de voorstellen van het model in de praktijk zijn), de kosten per aanroep, een week echt gebruik met echte aantallen, een echte iPhone of Safari, en de berichten "je hoort van ons" en "je kunt kiezen" via WhatsApp (daar is nog geen sjabloon voor; ze gaan per e-mail).

## Nieuw in versie 0.21: achtergronden beheren in Instellingen

De foto met de rustige lus achter het aanvraagformulier en de inlogschermen stond vast in de code. Mark wil ze "makkelijk kunnen beheren in het admin portal"; dat kan nu bij **Instellingen > Bedrijf en huisstijl** (onder de kaart Huisstijl).

- **Achtergrond per scherm:** voor het aanvraagformulier en voor het inloggen van klantaccount, partnerportaal, kantoor, werkplaats en monteur kies je uit een lijst welke achtergrond erachter staat, of "Geen achtergrond" (een inlogscherm ziet er dan uit zoals vroeger; het formulier is dan effen donker). Een keuze wordt meteen bewaard; bezoekers zien hem binnen vijf minuten.
- **Beschikbare achtergronden:** de drie meegeleverde (de monteur bij het achterlicht, de rij e-bikes, de fiets in de montagestandaard) en wat jullie zelf toevoegen. Bij elke achtergrond staat achter welke schermen hij nu staat.
- **Eigen achtergrond toevoegen:** een naam, een foto (jpg, png of webp; de browser verkleint hem zelf tot hooguit 1920 breed) en als je wilt een video als lus (mp4 zonder geluid, hooguit 6 MB, liever onder 1 MB). Daarna per achtergrond in te stellen: welk deel van de foto op een telefoon in beeld blijft (links, midden, rechts) en hoe donker de waas eroverheen is, zodat de tekst leesbaar blijft. Video later toevoegen, vervangen of weghalen kan ook. Hooguit twaalf eigen achtergronden.
- **Verwijderen** vraagt eerst om bevestiging; schermen die hem gebruikten krijgen "geen achtergrond". De meegeleverde drie kun je niet verwijderen, wel overal uitzetten.
- **Wie:** kijken mag iedereen van kantoor, wijzigen alleen een beheerder.
- **Let op:** een achtergrond is voor iedereen te zien. Gebruik alleen eigen beeld, zonder klantgegevens (een scherm, een reparatiekaart, een adres) en met iemand herkenbaar in beeld alleen als die persoon dat goed vindt. Het scherm zegt dat erbij.
- Onder de motorkap: de keuze staat in de instellingen (`achtergronden`), eigen bestanden op de opslagplek van de bijlagen (`UPLOAD_MAP`, dus ze gaan mee in de back-up), en de schermen krijgen hun achtergrond via `GET /api/merk`. De server kijkt naar de eerste bytes van een bestand, niet naar de naam; een eigen bestand wordt uitgeleverd met een vaste soort en zonder dat een browser het als pagina kan openen.

Tests: 271 (270 geslaagd, 1 overgeslagen zonder VROOM); twaalf nieuw in `test/v2-achtergronden.test.js`. Schermafbeelding: `docs/schermen-v2/26-instellingen-achtergronden.png`.

**Niet getest:** een echte iPhone of Safari (ook niet het afspelen van een zelf toegevoegde video daar), een echte grote camerafoto of een HEIC-foto van een iPhone bij het verkleinen (die laatste geeft naar verwachting de melding dat de foto niet kan worden gelezen: bewaar hem dan eerst als jpg), de iPhone-app, de echte letters en schermlezers.

## Nieuw in versie 0.20: het aanvraagformulier opnieuw ontworpen, donker en zonder 3D of foto's

Mark vond de 3D-fiets niet goed genoeg en de foto's (veel groen en wazig) niet mooi. Het formulier en de statuspagina zijn daarom opnieuw ontworpen: donker, speels waar het kan en zakelijk waar het moet.

- **Weg:** de 3D-fiets (`podium.js`, `podium3d.js`, `fiets-vorm.js`) en alle foto's (`public/aanvraag/beelden/`, `beelden.js`). Het formulier laadt daardoor ook sneller.
- **Altijd donker:** bijna zwart met oranje als enige accentkleur, ook als de telefoon op licht staat. Dat geldt voor het formulier (`/`) en de statuspagina (`/status/<token>`); account, partnerportaal en kantoor zijn niet veranderd.
- **De werkbon:** een kaartje met ponsgat, scheurlijn en stempel dat zich vult met wat je kiest. Op een breed scherm loopt het rechts mee; op een telefoon is het stap 4 (het overzicht, met per stap een "Wijzig"). Na het versturen krijgt het je aanvraagnummer en de stempel "Ontvangen"; op de statuspagina staat de stand als stempel ("Aangemeld", "Ingepland", ...).
- **Keuzekaarten zonder foto:** een lijnicoon, één regel uitleg en een prijskaartje ("voorrijkosten vanaf € 24,95", "geen voorrijkosten"). Het bedrag komt uit de instellingen: de laagste voorrijkosten van de regio's die klanten zien.
- **Geen soort fiets meer kiezen:** IkMaakJeFiets doet alleen e-bikes en bakfietsen, dus de negen tegels (stadsfiets, racefiets, ...) zijn weg. Stap 2 vraagt nog het merk (één rij knopjes met de bekendste merken van e-bikes en bakfietsen, "Ander merk..." of "Weet ik niet"), het model, wat er aan de hand is en eventueel foto's.
- **Achtergrondvideo:** achter het formulier speelt een rustige lus van bijna vijf seconden van een eigen foto uit de fotomap: een monteur die in het donker bij het brandende oranje achterlicht van een fiets werkt en aan zijn schroevendraaier draait; de rest van het beeld blijft stil (`public/achtergrond/monteur.mp4`, 325 kB, gemaakt met Runway Gen-4.5 vanuit de foto). Hij wordt pas opgehaald als het formulier al werkt, en niet bij "minder beweging" of databesparing (dan staat de foto stil).
- **Dezelfde achtergronden op de inlogschermen:** zolang er niemand is ingelogd, staat er achter het inlogscherm van het klantaccount, het partnerportaal, kantoor, de werkplaats en de monteur ook een foto met een lus, en is het scherm donker zoals het formulier. Er zijn drie achtergronden in `public/achtergrond/`: `monteur` (formulier en klantaccount), `fietsenrij` (concept: een rij e-bikes in het donker met één koplamp aan; partnerportaal) en `standaard` (de fiets in de montagestandaard; kantoor, werkplaats en monteur). Na het inloggen verdwijnt de achtergrond en is alles weer gewoon. Proberen hoe een andere foto staat: zet `?achtergrond=monteur`, `fietsenrij` of `standaard` achter het adres. Welke achtergrond bij welk scherm hoort stelt kantoor sinds 0.21 zelf in (Instellingen > Bedrijf en huisstijl).
- De voortgang blijft een fietsje over vier haltes, nu met een oranje spoor en "Stap 1 van 4". De teksten zijn iets zakelijker.
- Ontwerp vooraf gemaakt met de beeldgenerator van ElevenLabs: `docs/ontwerp-v2/aanvraagformulier-donker.png` en `aanvraagformulier-donker-stap1.png`.

Tests: 259 (258 geslaagd, 1 overgeslagen zonder VROOM). Schermafbeeldingen: `docs/schermen-v2/` (02, 12 tot en met 15, 18 tot en met 20).

## Nieuw in versie 0.19: koppelingen in het scherm, een speels aanvraagformulier, kritische ronde

**Instellingen > Koppelingen** (alleen een beheerder)
- De sleutels van **WhatsApp (WATI), Moneybird, Aircall en Wilmar** invullen, per dienst de verbinding testen en de stand kiezen (uit, nagebootst, echt). Een sleutel staat versleuteld in de database (de sleutel daarvoor staat in `.env` als `GEHEIMEN_SLEUTEL`, zie `deploy/KOPPELINGEN.md`) en komt na het opslaan nooit meer terug in het scherm: je ziet alleen "ingesteld" en de laatste vier tekens.
- De test doet alleen leesverzoeken zonder klantgegevens: sjablonen bij WATI, administraties bij Moneybird, ping bij Aircall, inloggen en de winkels bij Wilmar (Api v2). Na de test kies je de administratie of de winkel.
- **Eerlijk:** WATI versturen loopt echt via deze gegevens. Voor Moneybird, Aircall en Wilmar kun je nu de sleutel bewaren en testen; de uitwisseling zelf (facturen, bellers, werkorders) is nog niet gebouwd en "echt" is daar nog niet te kiezen. Alles is getest tegen een nagebootste dienst, nog tegen geen enkele echte.
- Veiligheidscontrole (05-12-2026), vijf punten verwerkt: een bewaarde sleutel gaat niet mee naar een ander adres (wie het adres wijzigt, vult de sleutel opnieuw in); namen die een dienst teruggeeft komen nooit met een sleutel in het scherm of de database; een test die nog liep toen de sleutel werd gewijzigd zet geen "Werkt" bij de nieuwe sleutel; een verzoek gaat naar precies het adres dat is gecontroleerd; alleen gewone internetadressen zijn toegestaan.

**Aanvraagformulier** (`/`)
- *(In 0.20 vervangen door het donkere ontwerp met de werkbon.)* Speelser: een fiets in 3D op een podium die per stap meedraait en bij het versturen wegrijdt (eigen WebGL-code van ongeveer 31 kB, pas geladen als de pagina staat; zonder WebGL, bij "minder beweging", databesparing of een trage telefoon een stilstaande tekening). De voortgang is een fietsje over vier haltes.
- De klant kiest alleen **op locatie** of **werkplaats**. Ophalen en brengen staat voor klanten uit; aanzetten kan bij Instellingen > Klant en berichten > Aanvraagformulier. Kantoor en partners kunnen altijd alle drie.
- **Merk verplicht**: bekende merken per soort fiets als knop, "Ander merk..." om te typen, of "Weet ik niet". De server controleert het ook.
- *(In 0.20 weggehaald.)* Eigen foto's uit de fotomap op de keuzekaarten en het bedankscherm.

**Kritische ronde over het hele portaal**
- Mails beginnen overal met de voornaam. Garantie toekennen stuurt één mail (met de link om de reparatie te volgen) in plaats van twee die elkaar tegenspraken.
- Kleinere verbeteringen in account, partnerportaal, werkplaatsbord en kantoor: focus en toetsenbord in vensters, het werkplaatsbord en de prijskaart bij ophalen en brengen, garantie voor de klant ("Toegekend").

Tests: 259 (258 geslaagd, 1 overgeslagen zonder VROOM). Schermafbeeldingen: `docs/schermen-v2/` (16 en 17; die van het formulier zijn in 0.20 vervangen).

## Nieuw in versie 0.18: Portaal v2, één programma voor het hele werk

Het oude portaal wordt niet verder verbouwd. In deze repository staat nu een nieuw portaal dat voortbouwt op de planner: wat een klant aanvraagt, komt direct bij kantoor onder Nieuw binnen en gaat zonder tussenstap het planbord of de werkplaats op. Bouwtekening: `docs/v2-ontwerp.md`; handleiding voor wie eraan bouwt: `docs/v2-bouwstenen.md`; ontwerpen (ElevenLabs): `docs/ontwerp-v2/`; schermafbeeldingen: `docs/schermen-v2/`.

**Voor de klant**
- **Aanvraagformulier** op `/` (telefoon eerst, Nederlands en Engels): op locatie, ophalen en brengen, of in de werkplaats; meer fietsen per aanvraag; foto's, video en aankoopnota erbij; adres via de postcode; servicegebied en prijsindicatie meteen zichtbaar; Fast Lane en kortingscode.
- **Statuspagina** `/status/<token>`: waar de aanvraag staat, wat kantoor heeft besloten, de afspraak of de planlink, per fiets de stand in de werkplaats; een opmerking of extra foto toevoegen.
- **Mijn account** `/account`: reparaties, fietsen, gegevens en toestemmingen, garantie aanvragen; inloggen met wachtwoord of met een link per mail; e-mailadres wijzigen met bevestiging.
- **Mails in de huisstijl** bij ontvangst, afwachting, afwijzen, annuleren, "je kunt je fiets brengen" en "je fiets staat klaar", in de taal van de klant. Uit te zetten in Instellingen.

**Voor kantoor** (`/beheer`)
- Menu in drie groepen (Werk, Relaties, Beheer). **Aanvragen**: lijst met tellers, zoeken en filters; één aanvraag met fietsen, bijlagen, afspraak en werkorders, berichten, logboek en interne memo's; beoordelen via Nieuw binnen; zelf een aanvraag aanmaken voor een klant.
- Een aanvraag **in afwachting** zet je met "Verder: beoordelen en inplannen" terug in Nieuw binnen zodra het wachten voorbij is; de klant merkt daar niets van.
- **Klanten** (zoeken, klantkaart, fietsen, samenvoegen, een link sturen om een wachtwoord te kiezen), **Partners** (aanmeldingen beoordelen, gebruikers), **Kortingscodes**, **Garantie**, **Servicegebied** (per regio voorrijkosten, Fast Lane, zichtbaar voor de klant; adres en openingstijden van de werkplaats).
- **Eigen account met een tweede stap**: code uit een app (TOTP), herstelcodes, door een beheerder uit te zetten.

**Voor de werkplaats** (`/werkplaats`): een bord met kolommen (verwacht, ingenomen, diagnose, in reparatie, klaar, opgehaald), slepen of knoppen, foto's per fiets, zoeken en een streepjescode voor het label.

**Voor partners** (`/partner`): aanmelden, werkorders aanmaken en volgen, bestanden toevoegen, een bericht aan kantoor, eigen bedrijfsgegevens en collega's, lijst als CSV.

**Onder de motorkap**
- Nieuwe kern: `src/aanvragen.js` (aanvraag boven werkorder), `klanten.js`, `accounts.js`, `totp.js`, `opslag.js` (bestanden op schijf, met controle op wat het bestand echt is), `prijs.js`, `aanvraagberichten.js`. `PORTAAL_BRON=eigen` is nu de standaard: Nieuw binnen leest de eigen aanvragen.
- Koppelingen naar buiten (Wilmar, Moneybird, Pay.nl, Plug&Pay, Aircall, GA4) hebben een geraamte in `src/integraties/` en staan **uit**; er gaat niets naar buiten.
- Een bewaker in de tests (`test/routes-toegang.test.js`) die faalt als een route geen toegangscontrole heeft.
- Na de bouw een **onafhankelijke veiligheidscontrole**; de veertien punten daaruit zijn verwerkt en hebben elk een test (`test/v2-veiligheid.test.js`): onder meer strengere remmen, bescherming tegen het overnemen van een onbevestigd account, een poort voor uploads, en een controle dat wijzigende verzoeken van de eigen pagina's komen.
- Back-up en herstel nemen de map met bijlagen mee; `docker-compose` heeft een volume `uploads`.

**Nog niet:** echte e-mail, WhatsApp en betalingen vanuit v2; de koppelingen naar buiten; het overzetten van de gegevens uit het oude portaal; de overstap zelf. Zie `docs/besluiten-en-uitgangspunten.md` voor wat niet is getest en welke keuzes nog open staan.

Tests: 230.

## Nieuw in versie 0.17: de echte koppeling met het portaal (in de testopstelling)

"Nieuw binnen" werkt nu ook tegen het echte portaal. Dit is bewezen in een testopstelling waarin portaal en planner naast elkaar draaien; in productie staat het nog nergens aan. Schermafbeeldingen in `docs/schermen-0.17/`.

- **De keten:** een klant dient in het portaal een aanvraag in; het ticket verschijnt in de planner onder Nieuw binnen; kantoor keurt goed en plant in (of laat de klant kiezen, zet in afwachting, wijst af); het portaal voert het besluit uit zonder Bumbal; de planner meldt de afspraak terug; de klant ziet in zijn account bij het portaal "Afspraak ingepland" met dag en tijdvak.
- **Instellen in de planner:** `PORTAAL_BRON=portaal`, `PORTAAL_API_URL`, `PORTAAL_API_SLEUTEL`, en voor de terugmelding `PORTAL_WEBHOOK_URL` en `PORTAL_WEBHOOK_SECRET`. Wie met het gedeelde wachtwoord is ingelogd handelt als `PORTAAL_GEBRUIKER`; wie een eigen account heeft, handelt onder zijn eigen e-mailadres, dat in het portaal een actieve beheerder moet zijn.
- **Foto's** bij een ticket haalt de planner op bij het portaal; de sleutel blijft op de server.
- **Als het portaal niet antwoordt** na een besluit, vraagt de planner na of het besluit is aangekomen. Blijft dat onduidelijk, dan houdt hij de werkorder vast zonder de klant te berichten en zoekt het later uit. Er raakt geen goedgekeurd ticket zonder afspraak zoek.
- De statusmelding naar het portaal bevat nu ook het tijdvak en de planlink, en gaat ook uit als een stop terugvalt naar ingepland en na een vertragingsbericht.
- De portaalkant staat in de portaal-repository (tak `claude/koppeling-planner`), achter de schakelaar `PLANNER_KOPPELING`, met een eigen tabel `planner_links`.

Tests: 118.

## Nieuw in versie 0.16: proef "Nieuw binnen" op het startscherm

Eerste bouwsteen van het ene pakket van portaal en planner (`docs/plan-een-pakket.md`). Het ontwerp staat in `docs/ontwerp-0.16/`, schermafbeeldingen in `docs/schermen-0.16/`.

- Op het startscherm **Vandaag** staat, direct onder het zwarte blok, **Nieuw binnen**: links de werkorders die op beoordeling wachten, in het midden het gekozen ticket (klant, adres, fiets en klacht, foto's, soort klus en duur), rechts **Inplannen** met een kaartje en de eerste mogelijkheden voor dat adres.
- Vier handelingen: **Goedkeuren en inplannen** (boekt het gekozen moment; de klant krijgt de bevestiging), **Klant laten kiezen** (de klant krijgt de planlink), **In afwachting** (met reden) en **Afwijzen** (met reden).
- Dit is een **proef tegen een nagebootst portaal**: de tickets zijn verzonnen en op het scherm staat "Proef · nagebootst portaal". Het echte portaal is nog niet gekoppeld. De naad zit in `src/portaalbron.js`; de keuze loopt via `PORTAAL_BRON` (`uit` is de standaard, `nagebootst` voor de proef, later `portaal`). Met `uit` bestaat het onderdeel niet en is de planner zoals hij was.
- De lokale testomgeving (`start-lokaal.command`) start met de proef aan en zet acht proeftickets klaar; `npm run proeftickets` zet de proef terug naar het begin.
- WhatsApp per werkorder: een werkorder kan nu zonder toestemming voor WhatsApp staan (`whatsapp_toestemming`); dan gaat er geen WhatsApp uit. Bestaande werkorders en de bestaande portaal-API merken er niets van.

Tests: 103.

## Nieuw in versie 0.15: de monteur-pagina wordt een app, kantoor zoekt overal

Na een rondgang door de hele planner: wat ontbrak is toegevoegd. Ontwerpen (ElevenLabs) staan in `docs/ontwerp-0.15/`, schermafbeeldingen van het resultaat in `docs/schermen-0.15/`.

**Monteur-app** (`/monteur`, code nu in `public/monteur/`):
- Een tabbalk onderaan: **Vandaag**, **Kaart**, **Berichten**, **Meer**.
- Vandaag: voortgangsring, de volgende stop als grote kaart met een strook kaart, de rest compact; afgemelde stops onderaan.
- **Berichten** met kantoor, in twee richtingen, met snelle antwoorden ("Ik loop uit", "Klant niet thuis", "Bel me even"). Zonder bereik wacht een bericht in de wachtrij.
- **Eerder bij deze klant**: bij een stop de vorige bezoeken met de notitie van de monteur van toen.
- **Handtekening** van de klant op het scherm bij de akkoordverklaring.
- **Komende dagen**: per dag het aantal stops, de starttijd en of de rit definitief is.
- **Dagoverzicht** na het beëindigen van de dienst: stops, op tijd, tijd bij klanten, wat klanten zeiden, en morgen.
- Kiezen tussen Apple Kaarten, Google Maps en Waze.
- Een melding als kantoor de route aanpast (nieuw, vervallen, volgorde).

**Kantoor** (`/beheer`):
- **Zoek overal** (Ctrl/Cmd+K of `/`): werkorders, ritten, monteurs en schermen; een datum brengt je naar het planbord van die dag.
- **Tellers** in het menu en in de titel van het tabblad.
- **Gesprekken** met monteurs als tabblad en als paneel vanaf Vandaag, het planbord en een werkorder. Het oude tabblad "Berichten" heet nu "Klantberichten".
- De akkoordverklaring met handtekening in de werkorderdetails.
- De speld van de bus is ook in donkere modus herkenbaar; de rittabel is op een telefoon een rij blokjes.

**Klant** (`/volg/...`):
- Na een goede beoordeling de vraag om ook een **Google-review** te schrijven. Adres en minimum aantal sterren stel je in bij Instellingen > Klant en berichten; leeg = geen uitnodiging. Bij 1 of 2 sterren krijgt kantoor een melding.

**Onder de motorkap**: nieuwe tabel `monteurberichten`; pagina's en scripts worden bij elke aanvraag nagevraagd bij de server, zodat een pagina en haar modules na een uitrol niet uit de pas lopen. Tests: 83.

## Nieuw in versie 0.14: duidelijker, sterker, en een iPhone-app

Schermafbeeldingen staan in `docs/schermen-0.14/`.

- **Instellingen in zes tabbladen**: Bedrijf en huisstijl, Tijdvakken en boekregels, Ritten en route, Klant en berichten, WhatsApp, Portaal en kantoor. Elk tabblad zegt in één zin wat je er regelt en verwijst naar verwante menu-items. Bovenaan een zoekveld; onderaan een balk zodra er iets is gewijzigd dat nog niet is opgeslagen, en een vraag als je dan weggaat. Een tabblad heeft een eigen adres (`/beheer#instellingen/whatsapp`). Wat er wordt opgeslagen is niet veranderd.
- **Planbord**: elke rit een eigen kleur (kaart, spelden, dagverloop, tabel); ritten inklapbaar; in het dagverloop vallen korte klussen niet meer over elkaar en zie je bij aanwijzen het tijdvak van de klant; een stop aanwijzen licht hem op in dagverloop, tabel en kaart. "Nog in te plannen" heeft een zoekveld en per werkorder één knop per rit, en je kunt een werkorder naar een rit slepen.
- **Monteur-pagina**: donkere tekst op oranje (contrast 7,5 op 1, voor in de zon); alleen de stop die aan de beurt is staat voluit, de rest klap je open; een knop "Kaart" met de route en je eigen positie; een korte bevestiging na elke afmelding; "Vernieuwen" met het tijdstip.
- **Klantschermen**: nagelopen voor ophalen en afleveren, wachtlijst, afzeggen en smalle schermen (320 breed). De wachtlijstknop staat er alleen nog als hij werkt.
- **E-mails aan klanten** in dezelfde stijl: zwart blok met logo en onderwerp, witte kaart, oranje pilknop. Het logo is `public/logo-donker.png` zolang er bij Instellingen geen eigen logo staat; de mail haalt het op bij `BASE_URL`.
- **iPhone-app voor de monteurs** (`app/`): het iOS-project staat in de repository. De app vraagt één keer om het adres van de planner en opent daarna de monteur-pagina; locatie delen gaat door met het scherm uit. Er is een handmatige GitHub-workflow (`.github/workflows/ios.yml`) die naar TestFlight bouwt. **De app is niet gebouwd en niet op een iPhone getest**; de stappen staan in `app/LEESMIJ.md`.

## Nieuw in versie 0.13: de huisstijl van IkMaakJeFiets

Alle schermen zijn opnieuw vormgegeven in de stijl van ikmaakjefiets.nl. Er is niets veranderd aan wat de planner doet, op één ding na (zie het planportaal).

- **Ontwerp eerst.** Voor het dashboard, het planbord, de klantschermen en de monteur-pagina zijn schermontwerpen gemaakt met de beeldgenerator van ElevenLabs (model gpt-image-2). De gekozen ontwerpen staan in `docs/ontwerp-0.13/`; de naam "Fietsfix" daarin is door de generator verzonnen, in de planner staat het echte logo.
- **Huisstijl.** Het oranje van de website (`#F18C25`) met witte, vette tekst op knoppen; zwarte blokken met een grote kop in kapitalen bovenaan elk scherm; ronde pilknoppen; witte kaarten op warm lichtgrijs. Het logo van IkMaakJeFiets staat in de planner (`public/logo.svg`, en `public/logo-donker.svg` voor op zwart) en verschijnt vanzelf zolang er bij Instellingen geen eigen logo-adres is ingevuld.
- **Letters.** De website gebruikt PP Neue Corp, een letter waar een licentie voor nodig is. De planner gebruikt voor koppen Archivo (smal en vet, vrij te gebruiken) en voor lopende tekst Plus Jakarta Sans. Met de licentie is het één regel in `public/stijl.css` (`--kop-letter`).
- **Kantoor** (`/beheer`): zwart menu met logo en iconen, dashboard en planbord volgens het ontwerp, inlogscherm in de huisstijl. Op het planbord staat het door de klant gekozen tijdvak nu onder "Klant ziet".
- **Planportaal** (`/plan/...`): de klant tikt een tijdvak aan en bevestigt met een knop onderaan het scherm, in plaats van het meldingsvenster van de browser.
- **Track & trace** (`/volg/...`): tijdvak en voortgang in één zwart blok, daaronder de kaart en wie er komt.
- **Monteur-pagina** (`/monteur`): inlogscherm en route in de huisstijl, grotere knoppen met iconen, voortgang van de dag bovenaan. De afdrukpagina van een rit heeft het logo en is zuinig met inkt.
- Schermafbeeldingen van het resultaat staan naast de ontwerpen in `docs/ontwerp-0.13/`.
- De standaard huiskleur voor een nieuwe installatie is `#F18C25` (was `#EF8A25`); een bestaande installatie houdt de kleur die bij Instellingen staat.

## Nieuw in versie 0.12.2: Cloudflare ervoor

- `docker-compose.cloudflare.yml`: een Cloudflare Tunnel in plaats van Caddy. Cloudflare regelt het adres en https, de server heeft geen open poorten voor het web.
- `deploy/installeer.sh` neemt het token van de tunnel aan (`TUNNEL_TOKEN='...'`) en zet de twee regels in `.env`.
- `deploy/CLOUDFLARE.md` legt uit wat Cloudflare wel en niet doet (de planner draait niet óp Cloudflare) en beschrijft de stappen.

## Nieuw in versie 0.12.1: de koppeling voor het portaal

- De portaalcode in GitHub (`IkMaakJeFiets-Portal`) is doorgelezen. Alles wat naar Bumbal gaat loopt via één bestand, `server/freightliveService.ts`. De koppeling is daardoor klein: één nieuw bestand (`plannerService.ts`) en dertien regels in het bestaande.
- In `deploy/portaal-koppeling/portaal/` staan het bestand, de wijziging als patch (`planner-koppeling.patch`) en de uitleg (`PATCH.md`).
- Proef per postcodegebied: met `PLANNER_PROEF=postcodes` gaan alleen werkbonnen in het proefgebied naar de planner, de rest blijft naar Bumbal gaan. Zonder die instelling verandert er niets.
- Nieuw in de API: `PATCH /api/v1/werkorders/:referentie`, waarmee het portaal gewijzigde fietsgegevens onder de omschrijving zet.

## Nieuw in versie 0.12: cloud en GitHub

- **GitHub.** `.github/workflows/test.yml` draait bij elke wijziging alle tests, met en zonder VROOM. `.github/workflows/deploy.yml` zet wat op `main` komt na geslaagde tests op de server.
- **Bijwerken met terugzetten.** `deploy/werkbij.sh` maakt een back-up, haalt de nieuwe versie op, bouwt, controleert en zet de vorige versie terug als de nieuwe niet start.
- **`deploy/CLOUD.md`**: de hele opzet stap voor stap (repository, server, sleutels).

## Nieuw in versie 0.11: dashboard, kaart, regio's en instellingen

- **Vandaag.** Een dashboard als startscherm: wat vraagt aandacht, hoeveel is er gedaan, wie is onderweg, de ritten met voortgang en volgende stop, de week in staafjes en alle routes op één kaart.
- **Kaart.** Rustige, gedempte kaart waarop routes en stops opvallen; genummerde stops per rit in een eigen kleur, afgeronde stops hol, de bus als vierkant.
- **Regio's tekenen.** Onder Regio's teken je een grens op de kaart: klikken om hoekpunten te zetten, slepen om te verplaatsen. De stippen zijn klantadressen van het laatste halfjaar. Een adres hoort bij een regio als de postcode in de lijst staat of als het binnen de grens ligt.
- **Instellingen in tabbladen**: Boeken, Klant en berichten, WhatsApp, Rijden, Portaal en kantoor, Bedrijf. Nog steeds één knop Opslaan.
- **Portaal.** Het menu heeft de donkere stijl van het portaal en een knop ernaartoe; "Open in portaal" bij een werkorder zodra het portaal een adres per ticket heeft. Voor de portaalcode: `statusVoorPortaal()` in het koppelpakket. Zie `deploy/portaal-koppeling/LEESMIJ.md`.
- `start-lokaal.command` start alles lokaal in één keer; de lokale testgegevens blijven voortaan bewaard tussen versies.

## Nieuw in versie 0.10: live gaan

- **WhatsApp via WATI.** De planner stuurt klantberichten als goedgekeurd WATI-sjabloon, met de variabelen ingevuld. Per soort bericht kies je onder Instellingen het sjabloon; op de Systeem-pagina stuur je een test naar je eigen telefoon. Teksten, variabelen en instellen: `deploy/whatsapp-sjablonen.md`. Een geweigerd bericht staat bij Berichten en op de aandachtslijst.
- **Installeren in één opdracht.** `sudo bash deploy/installeer.sh <domein>` op een verse Ubuntu-server: Docker, geheimen, starten, inrichting en back-up.
- **`LIVEGANG.md`**: de kortste weg van zip naar in gebruik, stap voor stap.

## Nieuw in versie 0.9: wat jullie in Bumbal gebruiken

Gemaakt na het doorlopen van jullie Bumbal-omgeving. `npm run inrichting` zet de inrichting klaar zoals die in Bumbal stond: zeven zones, de soorten werk, tijdvakken en sluittijden.

- **Soorten werk.** Naast een bezoek op locatie kent de planner nu ophalen en afleveren. Elk soort heeft eigen teksten voor de klant en mag eigen boekregels hebben.
- **Boekregels.** Per weekdag instelbaar welke tijdvakken te kiezen zijn (maandag 10:00-14:00 in plaats van 09:00-14:00) en tot wanneer de klant kan boeken (donderdag na 19:00 schuift door naar maandag). Standaard onder Instellingen, afwijkend per soort werk onder Soorten werk.
- **Ritten per soort werk en met meer zones.** Een rit is voor alle werk, alleen op locatie, of alleen ophalen en afleveren, en kan in meerdere zones rijden. Ritten hebben een naam ("Route AMST") en een voertuig.
- **Geblokkeerde dagen** voor het hele bedrijf, en een vaste week die om de week kan rijden (even of oneven weken).
- **Laden en lossen op het depot** gaat van de rijtijd af.
- **Akkoordverklaring.** Bij afronden bevestigt de klant op de telefoon van de monteur dat het werk gedaan is, met naam. Verplicht te maken bij reparatie en afleveren.
- **Bedankmail** na afronden, met de vraag om een beoordeling.
- **Je-vorm** in alle Nederlandse berichten en klantpagina's.
- **Prioriteit** per werkorder: voorrang staat vooraan in de wachtrij en krijgt bij krapte als eerste een plek.
- **WhatsApp**, op drie manieren:
  - Kantoor en monteur openen met één knop WhatsApp met het juiste bericht al ingevuld; versturen doe je zelf.
  - Klanten krijgen op hun pagina een knop "Stuur ons een WhatsApp" (nummer onder Instellingen).
  - Automatisch: zet `WHATSAPP_WEBHOOK_URL` en de planner stuurt elk klantbericht ook daarheen (`{ kanaal, naar, soort, taal, referentie, klant_naam, onderwerp, tekst, link }`, ondertekend met `WHATSAPP_WEBHOOK_SECRET`). Daarachter hangt jullie WhatsApp Business-dienst, die het als goedgekeurd sjabloon verstuurt. De planner praat niet zelf met WhatsApp.

Voor het portaal: stuur `"werksoort": "ophalen"` of `"afleveren"` mee (of `"soort"`), en zo nodig `"prioriteit": "hoog"`.

Let op bij bijwerken vanaf 0.8: de sluitregel is preciezer geworden. Met "minimaal dagen vooruit" op 2 of hoger schuift de eerste dag na het sluituur nu ook een dag op.

## Nieuw in versie 0.8: klaar maken voor een proef

Deze versie is gemaakt na een kritische doorlichting onder belasting. Het draaiboek voor de proef staat in `PILOT.md`.

Gevonden en hersteld:

- Het bericht "nieuw tijdvak" kon niet worden gemaakt en verdween zonder melding. Hersteld; berichten die mislukken staan nu op de Systeem-pagina.
- Na heropenen en opnieuw vastzetten kreeg elke klant opnieuw een e-mail. Nu alleen wie een ander uur krijgt.
- Een uitgeschakeld account of een uitgeschakelde monteur bleef ingelogd tot het cookie verliep. Nu stopt de toegang direct.
- Een back-up die binnen dezelfde minuut werd gemaakt overschreef de vorige. Bestandsnamen hebben nu seconden, en er is een getest `deploy/herstel.sh`.
- De planner start in productie niet meer met ontbrekende of voorbeeldgeheimen.
- Statusmeldingen aan het portaal worden bij een fout nog twee keer geprobeerd.
- Twee keer dezelfde afmelding van een monteur (dubbel tikken, haperend bereik) is geen fout meer.

Nieuw voor het team:

- **Aandachtslijst** bovenaan het planbord: rit niet vastgezet, monteur niet gestart, afspraak past niet in de route, adres niet gevonden, mislukte e-mails, afspraken die nooit zijn afgemeld, niet gelukte bezoeken zonder vervolg.
- **Andere monteur**: een rit overdragen aan een collega, of bij uitval de stops verdelen over de andere ritten. Alleen klanten met een ander uur krijgen bericht.
- **Herinnering** aan klanten die na drie dagen nog niet hebben gepland (hooguit twee keer, instelbaar).
- **Meldingen aan kantoor** per e-mail: niet gelukt bezoek, melding van een monteur, en een dagoverzicht na het sluitmoment.
- **Meldingen uit het team**: monteurs en kantoor leggen vast wat ze tegenkomen; te downloaden als CSV.
- **Notitie van kantoor** bij een werkorder en **bericht opnieuw sturen**.
- **Systeem-pagina** (beheerder): versie, rekenmotor, controle van de inrichting, testbericht en foutenlijst.
- **Proef naast Bumbal**: `hoortBijProef()` in het koppelpakket stuurt alleen een proefgebied naar de planner.
- `scripts/belastingproef.js` en `/gezond?alles=1` voor bewaking.

## Nieuw in versie 0.7

- **Eigen accounts voor kantoor.** Onder Gebruikers maak je per persoon een account (planner of beheerder). Een planner kan alles behalve instellingen en gebruikers wijzigen. Het algemene `ADMIN_PASSWORD` blijft werken als noodingang (laat het e-mailveld dan leeg).
- **Geschiedenis per werkorder.** Klik op een klant of referentie: je ziet alle gegevens, wie wat wanneer deed (portaal, klant, monteur, planner), de verstuurde berichten en de foto's.
- **Vaste weekindeling.** Leg vast welke monteur op welke weekdag rijdt; de planner zet die ritten elk uur vanzelf open (instelling "weken vooruit", standaard 4). Feestdagen en afwezigheid worden overgeslagen, en een rit die je bewust verwijdert komt niet terug.
- **Afwezigheid.** Meld een monteur afwezig: lege ritten vervallen, ritten met klanten worden genoemd zodat je ze kunt verplaatsen.
- **Weekoverzicht.** Bovenaan Ritten: per monteur per dag het aantal stops en hoe vol de werktijd is.
- **Wachtlijst.** Is er geen moment vrij, dan kan de klant om een seintje vragen. Zodra er plek is die voor deze klant echt past, krijgt hij één e-mail.
- **Engels.** De klant kan zijn pagina's op Engels zetten; de e-mails volgen. Het portaal mag ook `"taal": "en"` meesturen.
- **Opmerking voor de monteur.** De klant kan iets achterlaten ("fiets staat in de schuur"); de monteur ziet het bij de stop.
- **Spoed invoegen.** Een werkorder invoegen op een rit die al vaststaat of onderweg is, op de plek met de minste omweg. De klant krijgt direct een tijdvak.
- **Opnieuw plannen.** Na een niet gelukt of geannuleerd bezoek maak je met één knop een nieuwe poging. Het oude bezoek blijft in de rapportage (referentie krijgt `~1`), de klantlink en de referentie voor het portaal blijven gelijk.
- **Monteur-pagina.** Eigen vensters met snelle redenen in plaats van de kale browservraag.

## Nieuw in versie 0.6

- **Koppelpakket voor het portaal** in `deploy/portaal-koppeling/`: een kant-en-klare client, een voorbeeld voor het ontvangen van statusmeldingen, en uitleg. Daarnaast neemt de planner op `POST /api/bumbal/activity/set` dezelfde velden aan als de Bumbal-API, zodat het portaal met weinig wijzigingen kan overstappen.
- **iPhone-app-schil** in `app/`: een Capacitor-project om de monteur-pagina heen, zodat locatie delen doorgaat met het scherm uit. Aangemaakt en gecontroleerd tot en met het iOS-project; bouwen en testen moet op een Mac met Xcode. Zie `app/LEESMIJ.md`.
- **Vertragingsbericht**: loopt de monteur meer dan een instelbaar aantal minuten uit op het gemelde uur, dan krijgt de klant één keer een e-mail met de nieuwe verwachte tijd. De aankomsttijden worden nu elke minuut bijgewerkt, ook als niemand naar een scherm kijkt.
- **Foto bij een stop**: de monteur kan foto's maken; kantoor ziet ze op het planbord.
- **Afspraak afzeggen**: de klant kan zijn afspraak zelf afzeggen zolang verzetten ook kan, en later een nieuw moment kiezen.
- **Feestdagen** worden overgeslagen bij het openzetten van ritten (uit te zetten).
- **Routelijst afdrukken** per rit, of bewaren als pdf: het vangnet als telefoon of planner het niet doet.
- **Bewaartermijn**: klantgegevens van afgehandelde werkorders worden na een instelbaar aantal maanden gewist; datum, postcodegebied, tijden en status blijven voor de rapportage.
- **Beveiliging**: pagina's sturen geen verwijzer meer mee (de persoonlijke links van klanten bevatten een geheim token), en API-antwoorden worden niet opgeslagen door de browser.
- **Back-upscript** in `deploy/backup.sh`.

## Nieuw in versie 0.5

- **Nieuwe vormgeving** voor alle schermen en de e-mails, in de stijl van afspraak.ikmaakjefiets.nl: het oranje van het merk, het lettertype Plus Jakarta Sans, en een donkere weergave die het toestel volgt. Huiskleur en logo zijn instelbaar onder Instellingen.
- **Dagverloop** op het planbord: per monteur de dag als tijdlijn, met elke stop als blok, de pauze, en vandaag een lijn voor "nu". Daarboven de dag in cijfers, waaronder hoeveel stops uitlopen.
- **Beoordeling door de klant**: na het bezoek kan de klant op de volgpagina 1 tot 5 sterren en een opmerking geven. Het resultaat staat in de rapportage, de CSV en de statusmelding naar het portaal.
- **Zet in agenda**: de klant kan zijn afspraak als agenda-item downloaden.
- **Afmelden zonder bereik**: de monteur kan stops afmelden zonder verbinding. De afmeldingen worden op het toestel bewaard met het tijdstip van drukken en verstuurd zodra er weer bereik is.
- **Opgemaakte e-mails** met een knop naar de plan- of volgpagina.
- **Filter op status** in de werkorderlijst.

## Rekenmotor

Alle planberekeningen lopen via `src/rekenmotor.js`:

- **VROOM** (via vroom-express) doet de beschikbaarheidscontrole, het optimaliseren van een rit en het verdelen van een dag over monteurs. Tijdvakken, werktijden, pauze en "welke monteur mag deze klus doen" gaan als beperkingen mee.
- De planner levert zelf de **reistijdmatrix** aan VROOM. Met OSRM zijn dat echte rijtijden voor het optimaliseren; zonder OSRM een schatting op afstand (snelheid, omrijfactor en parkeertijd zijn instelbaar). Zo rekenen VROOM en de live aankomsttijden met dezelfde uitgangspunten.
- **Verdelen over monteurs** verdeelt eerst gelijk (geen monteur krijgt veel meer stops dan een ander). VROOM kiest uit zichzelf de minste reistijd en laat dan gerust een monteur thuis; dat is hier niet de bedoeling. Past gelijk verdelen niet door regio's of vaardigheden, dan verdeelt hij vrij.
- **Vangnet:** is VROOM even niet bereikbaar, of is `VROOM_URL` niet ingesteld, dan rekent een ingebouwde rekenmotor met dezelfde regels. Klanten kunnen dan gewoon blijven boeken. Het planbord meldt bij elke berekening welke motor rekende, en Instellingen toont of VROOM bereikbaar is.

## Zelf testen op je eigen computer

Met Docker Desktop staat alles in een paar minuten klaar, inclusief VROOM en een testmailbox:

```
docker compose -f docker-compose.lokaal.yml up -d --build
docker compose -f docker-compose.lokaal.yml exec planner node scripts/demo.js
docker compose -f docker-compose.lokaal.yml exec planner node scripts/testdag.js
```

Daarna: planbord op http://localhost:3000/beheer (wachtwoord `test`), testmailbox op http://localhost:8025. **`TESTEN.md` beschrijft stap voor stap wat je kunt doorlopen**, inclusief een gesimuleerde monteur die de route rijdt zodat je track & trace live ziet bewegen.

## Hosten met Docker (aanbevolen)

Nodig: een server (VPS) met Docker, en een (sub)domein dat naar die server wijst, bijvoorbeeld `plan.ikmaakjefiets.nl`.

1. Zet deze map op de server.
2. `cp deploy/.env.voorbeeld .env` en vul domein, wachtwoorden en `PORTAL_API_KEY` in.
3. `docker compose up -d`

Dat start vier onderdelen: de planner, PostgreSQL, VROOM, en Caddy voor HTTPS met een automatisch certificaat. Controleren of alles draait: `docker compose ps` en `https://<domein>/gezond`. De tabellen worden bij de eerste start aangemaakt. Ga daarna naar `https://<domein>/beheer`.

**Echte rijtijden (OSRM), optioneel:**

1. `sh deploy/osrm-voorbereiden.sh` downloadt de kaart van Nederland en bereidt hem voor. Dat vraagt eenmalig enkele GB werkgeheugen en schijfruimte.
2. Zet `OSRM_URL=http://osrm:5000` in `.env`.
3. `docker compose --profile osrm up -d`

Voorbeeldgegevens om meteen iets te zien: `docker compose exec planner node scripts/demo.js`.

Back-up van de database: `sh deploy/backup.sh` (bewaart de laatste 14; zie het script voor een dagelijkse back-up en voor terugzetten).

## Lokaal draaien (ontwikkelen)

Node 20 of hoger en een PostgreSQL-database:

```
npm install
DATABASE_URL=postgresql://... ADMIN_PASSWORD=... VROOM_URL=http://localhost:3000 npm start
```

Zonder `VROOM_URL` werkt alles ook, op de ingebouwde rekenmotor. Zie `.env.example` voor alle instellingen.

## Eerste inrichting

In `/beheer`, in deze volgorde:

1. **Instellingen**: controleer depot (Lemelerbergweg 48), tijdvakken, sluitmoment en pauze. Bovenaan staat of VROOM bereikbaar is.
2. **Monteurs**: naam, pincode en eventueel vaardigheden (bv. `e-bike`).
3. **Regio's**: naam en postcodes, bv. `1101-1109, 1011`.
4. **Werksoorten**: code, naam, duur en eventueel vereiste vaardigheden.
5. **Ritten**: zet per monteur ritten open voor een periode en weekdagen, met of zonder regio.

## Koppeling met het portaal

Alle aanroepen krijgen de header `Authorization: Bearer <PORTAL_API_KEY>`.

**Werkorder (activiteit) aanleveren of bijwerken** - `POST /api/v1/werkorders`

```json
{
  "referentie": "WO-2026-0123",
  "klant": { "naam": "J. Jansen", "email": "klant@example.com", "telefoon": "0612345678" },
  "adres": { "straat": "Voorbeeldstraat", "huisnummer": "12", "postcode": "1102 AB", "plaats": "Amsterdam" },
  "werksoort": "reparatie",
  "duur_min": 45,
  "omschrijving": "Achterband lek, remmen afstellen",
  "klanttype": "particulier"
}
```

Antwoord:

```json
{
  "referentie": "WO-2026-0123",
  "status": "planbaar",
  "plan_url": "https://.../plan/3f9c...",
  "volg_url": "https://.../volg/3f9c...",
  "datum": null, "tijdvak": null, "verwacht_van": null, "verwacht_tot": null,
  "adres_gevonden": true
}
```

- Alleen `referentie` is verplicht; `werksoort`, `duur_min`, `klanttype`, `vaardigheden` en `adres.lat`/`adres.lon` zijn optioneel.
- Zonder coördinaten zoekt de planner het adres op via PDOK. Een adres telt alleen als gevonden wanneer de postcode exact klopt. Lukt dat niet, dan wordt de status `adres_onbekend` en verschijnt de werkorder op het planbord om te corrigeren.
- Dezelfde `referentie` nog eens sturen werkt de werkorder bij.
- `"stuur_planlink": false` als het portaal de link liever zelf toont of mailt.

**Overige aanroepen**

| Aanroep | Doet |
| --- | --- |
| `GET /api/v1/werkorders/:referentie` | Actuele status, datum, tijdvak en verwacht uur |
| `GET /api/v1/werkorders/:referentie/opties` | Beschikbare dagen en tijdvakken (om de keuze in het portaal zelf te tonen) |
| `PATCH /api/v1/werkorders/:referentie` | Alleen `omschrijving`, `aanvulling`, `duur_min` of `prioriteit` bijwerken. Een `aanvulling` komt onder de omschrijving te staan en vervangt een eerdere aanvulling |
| `DELETE /api/v1/werkorders/:referentie` | Annuleren |

Kant-en-klare voorbeeldaanroepen staan in `deploy/api-voorbeelden.http`.

**Statusmeldingen terug naar het portaal**: zet `PORTAL_WEBHOOK_URL`. Elke melding, gelukt of mislukt, is terug te lezen onder het tabblad Berichten. Bij elke wijziging stuurt de planner een `POST` met
`{ referentie, status, datum, tijdvak, verwacht_van, verwacht_tot, reden, notitie, volg_url }`. Met `PORTAL_WEBHOOK_SECRET` krijgt het bericht een
header `X-Planner-Signature` (HMAC-SHA256 van de body).

Statussen: `adres_onbekend`, `planbaar`, `dag_gekozen`, `ingepland`, `onderweg`, `aangekomen`, `afgerond`, `niet_gelukt`, `geannuleerd`.

## Testen

```
DATABASE_URL=postgresql://.../planner_test VROOM_URL=http://localhost:3000 npm test
```

Let op: de test maakt de opgegeven database leeg. Gebruik een aparte testdatabase. Met `VROOM_URL` draait alles tegen de echte VROOM, zonder tegen de ingebouwde rekenmotor. Zonder `DATABASE_URL` draaien alleen de rekentests.

## Wat deze versie nog niet doet

- **Locatie delen op de achtergrond** werkt alleen in de iPhone-app uit `app/`, en die is nog niet gebouwd of getest. In de browser wordt de positie gedeeld zolang de pagina open en het scherm aan is; gaat de iPhone op slot, dan stopt het delen tot de monteur terugkomt.
- **Foto's versturen** kan alleen met bereik; afmelden kan ook zonder.
- **Beschikbaarheid rekent met de reistijdschatting**, ook als OSRM draait. Dat houdt het planportaal snel; de echte route wordt bij het optimaliseren met OSRM-tijden berekend.
- **Verdelen bij het boeken.** Een klant wordt bij het kiezen op de eerste passende rit gezet; pas "Verdeel over monteurs" kijkt naar de hele dag.
- **Alleen e-mail** (via `SMTP_URL`). Zonder SMTP worden berichten bewaard onder het tabblad Berichten, maar niet verstuurd.
- **Eén organisatie.** Elke tabel heeft al een `organisatie_id`, maar er is nog geen scherm om meerdere organisaties te beheren.
- **Kaarttegels** komen van de openbare OpenStreetMap-server. Voor productie is een eigen tegelaanbieder netter.

## Indeling van de code

```
src/server.js          start, routes en de minuutronde voor het sluitmoment
src/schema.sql         tabellen
src/planning.js        beschikbaarheid, kiezen, optimaliseren, verdelen, vastzetten, automatisch sluiten, live aankomsttijd
src/rekenmotor.js      VROOM-koppeling (vertaling heen en terug) met de ingebouwde rekenmotor als vangnet
src/optimizer.js       ingebouwde rekenmotor
src/reistijd.js        reistijdschatting of OSRM
src/geocode.js         adres opzoeken via PDOK
src/berichten.js       e-mail en webhook
src/routes/            portaal-API, klant, monteur, beheer
public/                de vier schermen
scripts/demo.js        voorbeeldgegevens (monteurs, regio's, ritten, werkorders)
scripts/testdag.js     complete testdag voor vandaag
scripts/simuleer.js    gesimuleerde monteur die de rit van vandaag rijdt
deploy/                Caddyfile, voorbeeld-.env, OSRM-voorbereiding, back-upscript en het koppelpakket voor het portaal
app/                   iPhone-app-schil (Capacitor) voor locatie delen met het scherm uit
Dockerfile, docker-compose.yml (server), docker-compose.lokaal.yml (testen op eigen computer)
TESTEN.md              testplan
test/                  rekentests, VROOM-vertaling en twee volledige doorlopen
```
