// v2: het klantaccount. Gemount op /api/account (src/server.js). Hier komt (bouwstap 2, klantaccount):
//   - inloggen met wachtwoord of per link, wachtwoord vergeten, e-mail bevestigen, uitloggen
//                                     src/accounts.js: controleerWachtwoord, maakCode, gebruikCode, logIn, logUit, stuurAccountMail
//   - mijn aanvragen en de status     src/aanvragen.js: lijstAanvragen({ klant_id: req.klant.id }), aanvraagDetails(id, { voor: 'klant' })
//   - mijn fietsen                    src/klanten.js: fietsenVan, maakFiets, wijzigFiets
//   - garantie, abonnement            tabellen garantieaanvragen, abonnementen; src/integraties/plugandpay.js
//   - mijn gegevens                   src/klanten.js: wijzigKlant
//
// TOEGANG: inloggen, link aanvragen en wachtwoord vergeten zijn openbaar en staan BOVEN de regel met eisKlant, elk met
// openbaar('reden') en een rem (beperkInloggen()). Al het andere staat eronder en krijgt de klant uit de sessie:
// req.klant.id. Gebruik NOOIT een klant-id uit het verzoek; controleer bij een aanvraag of fiets dat hij van req.klant is
// (bv. lijstAanvragen met klant_id: req.klant.id, of a.klant_id === req.klant.id, anders 404).
import { Router } from 'express';
import { eisKlant } from '../accounts.js';

export const account = Router();

// ---- Openbaar (inloggen en zo): hierboven, met openbaar('reden') en een rem --------------------------

// ---- Alleen voor de ingelogde klant ------------------------------------------------------------------
account.use(eisKlant);
