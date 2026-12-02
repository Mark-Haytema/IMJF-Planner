// v2: kantoor, aanvragen. Gemount op /api/beheer (src/server.js), na de bestaande beheerroutes. Hier komt (bouwstap 2, kantoor):
//   - de lijst met filters en zoeken   src/aanvragen.js: lijstAanvragen(req.query)
//   - één aanvraag met alles            aanvraagDetails(id, { voor: 'kantoor' })
//   - besluiten (goedkeuren, afwachting, afwijzen, annuleren)   zetStatus(id, status, { door: req.gebruiker.naam, rol: 'kantoor', ... })
//   - wijzigen, memo's, logboek         wijzigAanvraag, voegMemoToe, memosVan, schrijfLog
//   - een werkorder maken of koppelen   maakWerkorderVoorAanvraag, koppelWerkorder
//   - een aanvraag namens de klant      maakAanvraag(invoer, { bron: 'kantoor', rol: 'kantoor', door: req.gebruiker.naam })
//   - bijlagen bekijken                 src/opslag.js: haalBijlage (stuur Content-Type mee en 'X-Content-Type-Options: nosniff')
// Nieuw binnen (src/routes/beheer5.js) blijft het startscherm voor wat binnenkomt; dit is het overzicht van alles.
//
// TOEGANG: ingelogd als kantoor met de rol beheerder of planner (eisBeheer, hieronder voor alle routes); de rol werkplaats
// komt hier niet in. Kies paden die nog niet bestaan onder /api/beheer (bv. /aanvragen, /klanten, /partners,
// /kortingscodes): de routes van de planner gaan voor.
import { Router } from 'express';
import { eisBeheer } from '../auth.js';

export const kantoorAanvragen = Router();
kantoorAanvragen.use(eisBeheer);
