# IMJF Route: de monteur-pagina als iPhone-app

Een iPhone stopt met locatie delen zodra een webpagina naar de achtergrond gaat of het scherm op slot gaat. Deze map is een dunne schil (Capacitor) om de bestaande monteur-pagina heen. De app laadt gewoon `https://<jullie domein>/monteur`, maar deelt de locatie via iOS zelf, en dat gaat door met het scherm uit.

**Stand:** het project is hier aangemaakt en gecontroleerd tot en met het genereren van het iOS-project en de instellingen. Het is **niet gebouwd of op een iPhone getest**; dat kan alleen op een Mac met Xcode. Reken bij de eerste keer op wat zoekwerk in Xcode.

## Wat je nodig hebt

- Een Mac met Xcode (gratis in de App Store) en Node 20 of hoger.
- De planner draaiend op een domein met HTTPS (zie de README in de hoofdmap).
- Voor testen op je eigen iPhone volstaat een gratis Apple-ID. Voor verspreiden naar de monteurs via TestFlight is een Apple Developer-account nodig.

## Stappen

1. Zet in `capacitor.config.json` jullie eigen domein op de twee plekken waar nu `plan.ikmaakjefiets.nl` staat.
2. In deze map:

   ```
   npm install
   npx cap add ios
   node info-plist.js
   npx cap open ios
   ```

   `info-plist.js` zet de toestemmingsteksten en "locatie op de achtergrond" in het iOS-project.
3. In Xcode: kies bij *Signing & Capabilities* je team, sluit een iPhone aan en klik op de afspeelknop.
4. Op de iPhone: log in als monteur, start een dienst en kies bij de vraag om locatie **Altijd toestaan**. Krijg je alleen "Bij gebruik van app" te zien, zet het daarna om via Instellingen > IMJF Route > Locatie.
5. Zet de telefoon op slot, loop of rijd een stukje, en kijk op het planbord of de positie blijft bijwerken.

Na een wijziging in `capacitor.config.json`: `npx cap sync ios`.

## Hoe het werkt

- De monteur-pagina herkent de app aan de Capacitor-brug en aan de toevoeging `IMJFMonteurApp` in de browserkenmerken.
- In de app gebruikt de pagina de plug-in `@capacitor-community/background-geolocation` in plaats van de locatie van de browser. Lukt dat niet, dan valt de pagina terug op de browser, net als zonder app.
- Posities gaan naar dezelfde aanroep als nu (`/api/monteur/positie`), hooguit eens per 20 seconden en alleen tijdens een lopende dienst. Bij "Dienst beëindigen" stopt het delen.
- Aanpassingen aan de monteur-pagina komen vanzelf in de app; die laadt de pagina van de server. Alleen bij een wijziging in deze map is een nieuwe build nodig.

## Aandachtspunten

- **Privacy van de monteurs.** Locatie delen met het scherm uit is ingrijpender dan in de browser. Leg vast dat het alleen tijdens de dienst gebeurt en waarvoor, en informeer de monteurs vooraf. De planner bewaart alleen de laatste positie en wist die bij het einde van de dienst.
- **Batterij.** Doorlopend locatie delen kost stroom; een lader in de bus is geen overbodige luxe.
- **App Store.** Apple beoordeelt apps die locatie op de achtergrond gebruiken kritisch. Voor een handvol eigen monteurs is TestFlight of een directe installatie vanuit Xcode de eenvoudigste weg.
- **Android** is niet ingericht. De plug-in ondersteunt het wel; daar zijn extra instellingen voor nodig.
