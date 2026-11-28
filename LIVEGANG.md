# Livegang: van zip naar in gebruik

Dit is de kortste weg naar echt gebruik. Reken op één dag inrichten, een paar dagen schaduwdraaien en dan omschakelen. De uitgebreide versie, met dagritme en wat te doen bij storing, staat in `PILOT.md`.

Wil je de code in GitHub en elke wijziging vanzelf op de server? Volg dan `deploy/CLOUD.md` in plaats van stap 3 hieronder; de rest blijft gelijk.

## Dag 1: neerzetten (ongeveer twee uur, plus wachttijd)

| Stap | Wat | Wie | Duur |
|---|---|---|---|
| 1 | **Server huren.** Een gewone Ubuntu 24.04-server met 2 vCPU en 4 GB geheugen is genoeg voor de planner, de database en VROOM. Wil je later echte rijtijden (OSRM met de kaart van Nederland), neem dan 8 GB. | Mark | 10 min |
| 2 | **Domein laten wijzen.** Maak bij je DNS-beheerder een A-record, bijvoorbeeld `plan.ikmaakjefiets.nl`, naar het IP-adres van de server. | Mark | 5 min + wachten |
| 3 | **Installeren.** Zet de zip op de server, pak uit en draai `sudo bash deploy/installeer.sh plan.ikmaakjefiets.nl`. Het script installeert Docker, maakt de geheimen, start alles, zet jullie zones en soorten werk klaar en plant de back-up. Bewaar het wachtwoord dat het toont. | Mark | 15 min |
| 4 | **E-mail.** Vul in `.env` de `SMTP_URL` van jullie maildienst in en draai `docker compose up -d`. | Mark | 10 min |
| 5 | **Inrichting nalopen** in het beheerscherm: zones, soorten werk en boekregels kloppen? Voeg monteurs toe (naam en pincode), leg de vaste week vast (per rit: monteur, soort werk, zones, voertuig) en maak accounts voor kantoor. Vul bij Instellingen het e-mailadres van kantoor en jullie WhatsApp-nummer in. | Kantoor | 45 min |
| 6 | **Controle.** De Systeem-pagina moet alles afvinken. Stuur het testbericht aan kantoor. | Mark | 5 min |
| 7 | **iPhone.** Elke monteur opent `https://<domein>/monteur`, logt in, staat locatie toe en zet de pagina op het beginscherm. | Monteurs | 5 min p.p. |

## Tegelijk: WhatsApp via WATI

De sjablonen moeten door WhatsApp worden goedgekeurd; begin daar dus direct mee. Alles staat in `deploy/whatsapp-sjablonen.md`: de tien teksten, de variabelen en de drie waarden voor `.env`. Tot de sjablonen zijn goedgekeurd gaan berichten per e-mail en kun je per klant met één knop een WhatsApp sturen.

## Dag 2 tot 4: schaduwdraaien

Voer per dag vijf tot tien echte werkorders ook handmatig in de planner in, met je eigen e-mailadres en telefoonnummer als klant. Kantoor plant en zet vast, één monteur meldt af. Vergelijk volgorde en tijden met Bumbal en stel de reistijd bij (Instellingen: snelheid, omrijfactor, parkeertijd). Met routes tot 80 km is dat belangrijker dan binnen Amsterdam.

Wat er nu nog niet is getest en in deze dagen vanzelf aan bod komt: de monteur-pagina op een echte iPhone, de maildienst, het certificaat en WATI.

## Omschakelen

1. **Portaal koppelen.** Vervang in de portaalcode de aanroep naar Bumbal door `meldWerkorderAan()` uit `deploy/portaal-koppeling/planner-client.js`, met `hoortBijProef()` ervoor. Stuur `werksoort: 'reparatie'`, `'ophalen'` of `'afleveren'` mee. Zet `PLANNER_PROEF=postcodes` met een klein gebied, of meteen `alles`.
2. **Lopende afspraken.** Activiteiten die al in Bumbal zijn ingepland maak je daar af. Tickets die in Bumbal nog op "planbaar" staan zet je over door ze in het portaal opnieuw aan te bieden, of door ze handmatig in te voeren; de klant krijgt dan een nieuwe planlink.
3. **Terug kan altijd:** `PLANNER_PROEF=uit` stuurt nieuwe werkorders weer naar Bumbal.
4. **Bumbal opzeggen** pas na twee weken zonder dringende punten.

## Wat ik van jullie nodig heb om te helpen

- De portaalcode die nu de Bumbal-activiteit aanmaakt: dan maak ik de koppeling op maat in plaats van een voorbeeld.
- Welke maildienst jullie gebruiken, als je de `SMTP_URL` niet zelf wilt uitzoeken.
