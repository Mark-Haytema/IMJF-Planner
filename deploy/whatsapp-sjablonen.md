# WhatsApp-sjablonen voor WATI

De planner stuurt klantberichten ook via WhatsApp als WATI is ingesteld. WhatsApp staat een bedrijf alleen toe om zelf een gesprek te beginnen met een vooraf goedgekeurd sjabloon. Die sjablonen maak je één keer aan in WATI; daarna vult de planner de variabelen in.

## Instellen

1. **Sjablonen aanmaken in WATI.** Gebruik de teksten hieronder. Kies als categorie "Utility" (servicebericht), taal Nederlands. Wacht tot WhatsApp ze heeft goedgekeurd.
2. **Sleutel maken in WATI** (Connector > API). Zet op de server in `.env`:
   - `WATI_API_URL`: het API-adres dat WATI toont. Met `WATI_CHANNEL_NUMBER` erbij is dat alleen `https://live-mt-server.wati.io`; zonder is het het adres met jullie nummer erachter, bijvoorbeeld `https://live-mt-server.wati.io/123456`.
   - `WATI_TOKEN`: de sleutel (met of zonder het woord Bearer ervoor).
   - `WATI_CHANNEL_NUMBER`: jullie eigen WhatsApp-nummer, bijvoorbeeld `31201234567`. Aanbevolen; het nummer van de klant staat dan niet in het webadres van de aanroep.
3. **Herstart de planner** (`docker compose up -d`).
4. **Sjabloonnamen invullen** in het beheerscherm onder Instellingen > Automatisch via WhatsApp. Een leeg veld betekent: dat bericht gaat alleen per e-mail.
5. **Testen** op de Systeem-pagina: stuur elk sjabloon één keer naar je eigen telefoon.

De klant krijgt elk bericht per e-mail én per WhatsApp. Wil je een bericht alleen per WhatsApp, dan kan dat nu nog niet.

## Variabelen

De planner stuurt deze variabelen mee; een sjabloon gebruikt alleen wat het nodig heeft. In WATI schrijf je ze als `{{naam}}`.

| Variabele | Inhoud | Gevuld bij |
|---|---|---|
| `naam` | voornaam van de klant (bij "Dhr. Jansen" en dergelijke de hele naam) | altijd |
| `bedrijf` | IkMaakJeFiets | altijd |
| `wat` | "het bezoek van onze monteur", "het ophalen van je fiets" of "het bezorgen van je fiets" | altijd |
| `link` | planlink of volglink, wat bij het bericht hoort | altijd |
| `referentie` | ticketnummer uit het portaal | altijd |
| `datum` | bijvoorbeeld "dinsdag 24 november" | bevestiging, tijdvak, nieuw tijdvak, afgezegd |
| `tijdvak` | het gekozen blok, bijvoorbeeld "09:00 - 14:00" | bevestiging |
| `van`, `tot` | het uur, bijvoorbeeld "10:15" en "11:15" | tijdvak, nieuw tijdvak |
| `tijd` | nieuwe verwachte tijd | vertraging |

Let op: een variabele die leeg is stuurt de planner niet mee. Gebruik in een sjabloon dus alleen variabelen die bij dat bericht gevuld zijn, anders weigert WATI het bericht.

## Voorstel voor de teksten

De namen zijn een voorstel; je mag ze anders noemen, als je dezelfde naam maar bij Instellingen invult.

| Bericht | Sjabloonnaam | Tekst |
|---|---|---|
| Uitnodiging | `imjf_uitnodiging` | Hoi {{naam}}, je kunt nu zelf een dag en tijdvak kiezen voor {{wat}}: {{link}} |
| Herinnering | `imjf_herinnering` | Hoi {{naam}}, je hebt nog geen moment gekozen voor {{wat}}. Kiezen kan in een minuut: {{link}} |
| Bevestiging | `imjf_bevestiging` | Hoi {{naam}}, je afspraak staat gepland op {{datum}}, tussen {{tijdvak}}. De dag ervoor krijg je een tijdvak van een uur. Bekijken of verzetten: {{link}} |
| Tijdvak | `imjf_tijdvak` | Hoi {{naam}}, we komen {{datum}} tussen {{van}} en {{tot}} voor {{wat}}. Dit kan op de dag zelf nog iets verschuiven. Live volgen: {{link}} |
| Nieuw tijdvak | `imjf_nieuw_tijdvak` | Hoi {{naam}}, onze planning is aangepast. We komen nu {{datum}} tussen {{van}} en {{tot}}. Sorry voor het ongemak. Live volgen: {{link}} |
| Onderweg | `imjf_onderweg` | Hoi {{naam}}, we zijn onderweg naar jou. Volg ons live: {{link}} |
| Vertraging | `imjf_vertraging` | Hoi {{naam}}, we lopen wat uit en verwachten nu rond {{tijd}} bij je te zijn. Sorry voor het ongemak. Live volgen: {{link}} |
| Afgerond | `imjf_afgerond` | Hoi {{naam}}, bedankt voor je vertrouwen in {{bedrijf}}! We horen graag hoe het ging: {{link}} |
| Afgezegd | `imjf_afgezegd` | Hoi {{naam}}, je afspraak op {{datum}} is afgezegd. Je kunt een nieuw moment kiezen: {{link}} |
| Plek vrij | `imjf_plek_vrij` | Hoi {{naam}}, er is een moment vrijgekomen bij jou in de buurt. Je kunt nu een dag kiezen: {{link}} |

Voor Engelstalige klanten: vul bij een bericht geen apart sjabloon in en ze krijgen het Nederlandse sjabloon; hun e-mail is wel Engels.

## Wat niet is getest

De aanroep is getest tegen een nagebootste WATI, niet tegen jullie echte account. De eerste echte proef is stap 5 hierboven. Meldt de Systeem-pagina "mislukt", dan staat de reden van WATI erbij; de meest voorkomende zijn een verkeerde sjabloonnaam, een sjabloon dat nog niet is goedgekeurd, of een variabele in het sjabloon die de planner bij dat bericht niet meestuurt.
