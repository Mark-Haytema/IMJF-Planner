# Koppelingen: sleutels in het scherm, en GEHEIMEN_SLEUTEL

Sinds v3 vult kantoor de sleutels van WATI, Moneybird, Aircall, Wilmar en (sinds 0.22) Claude in bij **Instellingen > Koppelingen** (alleen een beheerder).
De sleutels staan versleuteld in de database (tabel `koppelingen`, AES-256-GCM, zie `src/geheimen.js`).
De sleutel om ze te versleutelen staat **niet** in de database, maar in `.env` op de server:

```
GEHEIMEN_SLEUTEL=<minstens 32 willekeurige tekens, bv. uit: openssl rand -base64 48>
```

- Ontbreekt `GEHEIMEN_SLEUTEL`, dan gebruikt de planner `SESSION_SECRET`. Dat werkt, maar dan kun je `SESSION_SECRET` niet meer
  vervangen zonder dat alle sleutels in het scherm opnieuw moeten worden ingevuld. Zet daarom vóór de proef een eigen `GEHEIMEN_SLEUTEL`.
- Wordt `GEHEIMEN_SLEUTEL` gewijzigd of raakt hij kwijt, dan zijn de bewaarde sleutels niet meer te lezen. De planner blijft werken;
  de koppelingen tellen als "niet ingesteld" en het scherm zegt welke sleutel opnieuw moet worden ingevuld.
- **Back-up:** `deploy/backup.sh` bewaart de database en de bijlagen, niet `.env`. Bewaar `.env` (met `GEHEIMEN_SLEUTEL`) apart en
  veilig, bijvoorbeeld in de wachtwoordkluis. Zonder die sleutel is een teruggezette database wel compleet, maar zijn de koppelingen leeg.
  Een gestolen database-back-up zonder `.env` geeft de sleutels niet prijs.
- `docker-compose.yml` geeft `GEHEIMEN_SLEUTEL` uit `.env` door aan de planner.

## Claude (dynamisch plannen, sinds 0.22)

De planner kan Claude vragen welke regio op welke dag een rit krijgt (zie README, versie 0.22). Daarvoor is een API-sleutel van
Anthropic nodig: maak die aan in de Anthropic Console (console.anthropic.com, een eigen account met een betaalwijze; dit is iets
anders dan een abonnement op claude.ai) en vul hem in bij **Instellingen > Koppelingen > Claude**. Test daarna de verbinding.

- Het model is `claude-opus-5-5`, tenzij je in het scherm een ander model invult.
- Zodra er een sleutel staat, beslist Claude; haal de sleutel weg of zet de stand op "uit" en de ingebouwde regels beslissen weer.
- Naar Anthropic gaan alleen aantallen per regio, datums en nummers van monteurs. Geen gegevens van klanten.
- De terugvaloptie van Anthropic staat aan: bij een storing of weigering kan een ander Claude-model antwoorden. Welk model
  antwoordde staat bij elke ronde in het scherm Dynamisch plannen, net als het aantal tokens.
- Als vangnet werkt ook `ANTHROPIC_API_KEY` (en `CLAUDE_MODEL`) in `.env`. Let op: staat die variabele op de server, dan staat
  Claude vanzelf aan.

## Regels in het scherm

- Een sleutel is na het opslaan niet meer te zien; alleen "ingesteld" en de laatste vier tekens.
- Wie het API-adres van WATI wijzigt, vult in dezelfde keer ook het token opnieuw in. Een bewaarde sleutel gaat zo nooit ongemerkt naar een ander adres. De adressen van Moneybird, Aircall en Wilmar staan vast.
- Een adres is altijd een https-adres met een naam (geen IP-adres) op internet, zonder ander poortnummer.
- Wordt een sleutel gewijzigd terwijl een collega net test, dan telt die test niet; test opnieuw.

## De omgeving als vangnet

Wat in het scherm staat gaat vóór. Anders gelden de omgevingsvariabelen: `WATI_API_URL`, `WATI_TOKEN`, `WATI_CHANNEL_NUMBER`,
`MONEYBIRD_ACCESS_TOKEN`, `MONEYBIRD_ADMINISTRATION_ID`, `AIRCALL_API_ID`, `AIRCALL_API_TOKEN`, `WILMAR_API_KEY`, `WILMAR_PASSWORD`,
`WILMAR_ORG_ID`, `WILMAR_BRANCH_ID` (dezelfde namen als in het oude portaal), en de stand per dienst `INTEGRATIE_<DIENST>`.
Geheimen worden per dienst niet gemengd: staat er in het scherm een sleutel, dan gelden de sleutels en het adres uit het scherm;
anders alleen die uit de omgeving.

## Alleen voor tests

`KOPPELINGEN_TESTADRESSEN=1` (of `NODE_ENV=test`) laat adressen op het eigen netwerk en `http://` toe, zodat een nepdienst op
localhost kan worden gebruikt. Met `NODE_ENV=production` werkt die schakelaar nooit. Zet hem nooit op de server.
