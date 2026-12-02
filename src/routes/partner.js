// v2: het partnerportaal. Gemount op /api/partner (src/server.js). Hier komt (bouwstap 2, partnerportaal):
//   - inloggen, wachtwoord vergeten, uitloggen; aanmelden als nieuwe partner (status 'aangevraagd': rechten pas als
//     kantoor de partner op actief zet)          src/accounts.js
//   - werkorders (aanvragen) aanmaken voor hun klanten
//                                                src/aanvragen.js: maakAanvraag(invoer, { bron: 'partner', rol: 'partner',
//                                                  door: req.partner.naam, partner: { partner_id: req.partner.partner_id, gebruiker_id: req.partner.gebruiker_id } })
//   - hun aanvragen volgen                       lijstAanvragen({ partner_id: req.partner.partner_id }), aanvraagDetails(id, { voor: 'partner' })
//
// TOEGANG: wat openbaar is (inloggen, aanmelden) staat BOVEN de regel met eisPartner, met openbaar('reden') en een rem.
// Daaronder: req.partner uit de sessie. De partner komt NOOIT uit het verzoek; een aanvraag van een andere partner geeft 404.
import { Router } from 'express';
import { eisPartner } from '../accounts.js';

export const partner = Router();

// ---- Openbaar (inloggen, aanmelden): hierboven, met openbaar('reden') en een rem ----------------------

// ---- Alleen voor een ingelogde gebruiker van een actieve partner ----------------------------------------
partner.use(eisPartner);
