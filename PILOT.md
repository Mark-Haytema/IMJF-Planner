# Draaiboek voor de proef (bèta)

Dit draaiboek brengt de planner in drie stappen naar een proef met echte klanten: klaarzetten, een week schaduwdraaien, en dan een proefgebied naast Bumbal. Bumbal blijft tot het einde van de proef gewoon werken; terugschakelen is één instelling.

## Wat is getest en wat niet

Getest (versie 0.9):

- 67 geautomatiseerde tests, met VROOM en met de ingebouwde rekenmotor.
- Belastingproef met 3 monteurs en 30 afspraken per dag, vier weken vooruit: de planpagina van de klant rekent alle dagen door in ongeveer 0,6 seconde met VROOM. Zelf herhalen: `node scripts/belastingproef.js` op een lege proefdatabase.
- De hele opzet in Docker (planner, database, VROOM, testmailbox), inclusief een gesimuleerde dag.
- Back-up maken en terugzetten met `deploy/backup.sh` en `deploy/herstel.sh`.

Nog niet getest, en dus onderdeel van stap 1:

- De monteur-pagina op een echte iPhone (locatie delen werkt alleen via https).
- De iPhone-app in `app/` (niet gebouwd; voor de proef niet nodig, zie "Bekende beperkingen").
- Een echte maildienst, een echt domein met certificaat, en de koppeling vanuit het portaal.
- `npm ci` binnen de Docker-build (in mijn testomgeving had de build geen internet).
- Echte rijtijden via OSRM; zonder OSRM rekent de planner met een schatting op afstand.

## Stap 1: klaarzetten (ongeveer een dag werk)

1. **Server en domein.** Volg "Hosten met Docker" in `README.md`. Kies een subdomein, bijvoorbeeld `plan.ikmaakjefiets.nl`.
2. **Geheimen.** Vul `.env` met lange, willekeurige waarden. De planner start in productie niet met de voorbeeldwaarden.
3. **E-mail.** Zet `SMTP_URL` en `MAIL_FROM`. Vul in het beheerscherm bij Instellingen het e-mailadres van kantoor in.
4. **Controle.** Open in het beheerscherm de pagina Systeem. Alle regels onder "Klaar voor gebruik?" moeten zijn afgevinkt. Klik op "Stuur testbericht aan kantoor" en kijk of het aankomt.
5. **Back-up.** Zet `deploy/backup.sh` in cron (elke nacht) en kopieer de map `backups/` dagelijks naar een andere plek. Oefen één keer `deploy/herstel.sh`.
6. **Inrichting.** Draai `npm run inrichting` voor de zones, soorten werk, tijdvakken en sluittijden zoals ze in Bumbal stonden, en loop ze na. Voeg dan monteurs met pincode toe en leg het werkrooster vast (Ritten > Werkrooster: per monteur de werkdagen; de planner kiest zelf de regio's, of kies per dag vaste regio's, soort werk en voertuig). Maak voor iedereen op kantoor een eigen account.
7. **Bewaking.** Laat een gratis bewakingsdienst elke paar minuten `https://<domein>/gezond?alles=1` opvragen. `ok: false` of geen antwoord betekent storing; `vroom_bereikbaar: false` betekent dat de planner zelf verder rekent en VROOM aandacht nodig heeft.
8. **iPhone.** Laat elke monteur de monteur-pagina openen, inloggen en locatie toestaan. Zet de pagina op het beginscherm.

## Stap 2: schaduwdraaien (één week, geen klanten)

Doel: het team leert het dagritme zonder risico. Klanten merken niets; Bumbal doet het echte werk.

- Voer elke dag vijf tot tien echte werkorders van die dag ook handmatig in (Werkorders > handmatig toevoegen), met je eigen e-mailadres als klant.
- Kantoor plant, optimaliseert en zet vast. Eén monteur meldt de stops af op de monteur-pagina terwijl hij zijn gewone Bumbal-rit rijdt.
- Vergelijk aan het eind van de dag: volgorde en tijden tegenover Bumbal, en de rapportage tegenover de werkelijkheid.
- Alles wat opvalt gaat in Meldingen (monteurs: knop "Iets melden aan kantoor").

Stel in deze week vast: kloppen de klusduren, de reistijdschatting (Instellingen: snelheid, omrijfactor, parkeertijd) en het sluitmoment?

## Stap 3: proefgebied naast Bumbal (twee tot vier weken)

1. Bouw in het portaal de keuze in met `hoortBijProef()` uit `deploy/portaal-koppeling/planner-client.js`. Begin met `PLANNER_PROEF=postcodes` en een klein gebied, bijvoorbeeld Amsterdam Zuidoost.
2. Zet `PORTAL_WEBHOOK_URL` zodat het portaal de status terugkrijgt.
3. Laat één monteur de proefritten rijden. Die monteur rijdt op proefdagen alleen via de planner.
4. Breid het gebied uit als een week zonder dringende punten is verlopen.

**Terugschakelen:** zet `PLANNER_PROEF=uit`. Nieuwe werkorders gaan weer naar Bumbal; afspraken die al in de planner staan worden daar afgemaakt.

## Dagritme tijdens de proef

| Wanneer | Wie | Wat |
|---|---|---|
| Begin van de dag | Kantoor | Planbord openen. Staat er "Vraagt nu aandacht", dan eerst dat oplossen. |
| Begin van de dag | Monteur | Inloggen, "Start dienst". Kantoor ziet het als iemand een half uur na vertrektijd niet is gestart. |
| Door de dag | Kantoor | Monteur ziek: knop "Andere monteur" op de rit. Spoedklus: "Spoed bij ..." in de wachtrij. |
| Door de dag | Monteur | Elke stop afmelden. Niet gelukt: reden kiezen; kantoor krijgt een e-mail. |
| Sluitmoment (standaard 17:00) | Planner | Ritten voor morgen worden automatisch geoptimaliseerd. |
| Na het sluitmoment | Kantoor | Ritten voor morgen controleren en vastzetten. Klanten krijgen dan hun uur. Kantoor krijgt een dagoverzicht per e-mail als er nog iets openstaat. |
| Wekelijks | Beheerder | Meldingen doorlopen, Systeem-pagina bekijken (fouten, mislukte e-mails), rapportage bespreken. |

Kies voor de proef bewust: zelf vastzetten (meer controle) of "automatisch vastzetten" aanzetten bij Instellingen (minder werk, en nooit een vergeten rit).

## Wanneer is de proef geslaagd?

Leg deze grenzen vooraf vast en pas ze aan naar eigen inzicht. De cijfers staan onder Rapportage.

- Minstens 85% van de bezoeken valt binnen het gemelde uur.
- Geen enkele klant heeft op de dag zelf geen uur gekregen.
- Geen open meldingen van het soort "ik kon mijn werk niet doen".
- Geen fouten op de Systeem-pagina die terugkomen.
- Kantoor is per dag niet meer tijd kwijt dan met Bumbal.

Stoppen of pauzeren: bij een storing van meer dan een uur op een proefdag, bij verloren gegevens, of als klanten verkeerde tijden krijgen.

## Als er iets misgaat

| Wat je ziet | Wat te doen |
|---|---|
| Planner onbereikbaar | `docker compose ps` en `docker compose logs planner --tail 100`. Meestal helpt `docker compose up -d`. Monteurs kunnen blijven afmelden; dat wordt verstuurd zodra de planner terug is. |
| VROOM reageert niet | Geen haast: de ingebouwde rekenmotor neemt het over. `docker compose restart vroom`. |
| E-mails komen niet aan | Systeem-pagina en Berichten tonen de foutmelding van de maildienst. Daarna per klant "Stuur bericht opnieuw" in het venster van de werkorder. |
| Monteur heeft geen bereik | Afmelden kan gewoon; het staat in de wachtrij op de telefoon. Foto's lukken pas met bereik. |
| Monteur valt uit | Planbord > rit > "Andere monteur". Klanten met een ander uur krijgen vanzelf bericht; wie niet meer past staat met telefoonnummer in de melding. |
| Klant belt: wil verzetten | Venster van de werkorder > planlink openen en samen kiezen, of de werkorder van de rit halen. |
| Gegevens kwijt of beschadigd | `sh deploy/herstel.sh backups/<laatste goede>`. Alles van na die back-up moet opnieuw worden ingevoerd. |

## Bekende beperkingen tijdens de proef

- **Locatie delen stopt als de iPhone op slot gaat of de pagina naar de achtergrond gaat.** De klant ziet dan de laatst bekende positie; de verwachte tijd blijft kloppen, want die volgt uit het afmelden van de stops. Voor de proef: telefoon in een houder, scherm aan. De app in `app/` lost dit op, maar vraagt een Apple Developer-account en is nog niet gebouwd.
- **Berichten gaan per e-mail.** WhatsApp sturen kan met één knop vanuit de werkorder (je verstuurt zelf). Automatisch via WhatsApp gaat via WATI zodra de sjablonen zijn goedgekeurd (`deploy/whatsapp-sjablonen.md`); dat is getest tegen een nagebootste WATI, nog niet tegen jullie account.
- **Reistijden zijn een schatting** zolang OSRM niet draait. Stel de snelheid in de schaduwweek bij.
- **Eén rit per monteur per dag.**
- **Geen "wachtwoord vergeten".** Een beheerder zet een nieuw wachtwoord.
- **Na "Monteur valt uit" op een dag met ritten die al onderweg zijn** moet kantoor de stops één voor één met spoed invoegen.
