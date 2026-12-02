// v2: het openbare deel. Gemount op /api/aanvraag (src/server.js). Hier komt (bouwstap 2, aanvraagformulier en statuspagina):
//   - postcode controleren en de prijsindicatie tonen          src/prijs.js: servicegebied, berekenIndicatie
//   - bestanden uploaden bij een formulier dat nog niet is ingediend (met een `concept`-token van het formulier)
//                                                              src/opslag.js: ontvangUpload, bewaarBijlage({ concept })
//   - de aanvraag indienen                                     src/aanvragen.js: maakAanvraag(invoer, { bron: 'klant' })
//     (is de klant ingelogd, dan de klant uit de sessie: lees req.cookies.klant NIET zelf, maar zet eisKlant op een eigen route
//      in src/routes/account.js, of geef klantId alleen uit req.klant mee)
//   - de status zonder account: GET /status/:token             src/aanvragen.js: aanvraagBijToken(token, taal)
//
// TOEGANG: alles hier is openbaar. Elke route krijgt daarom openbaar('reden') uit src/auth.js (anders faalt
// test/routes-toegang.test.js) en, omdat iedereen hier kan aankloppen, een rem per bezoeker: beperk(max, vensterMs).
// Voorbeeld:
//   aanvraag.post('/indienen', openbaar('aanvraagformulier: indienen'), beperk(20), veilig(async (req, res) => { ... }));
// Geef nooit iets terug dat bij een andere klant hoort: de statuspagina gaat alleen op het geheime token.
import { Router } from 'express';

export const aanvraag = Router();
