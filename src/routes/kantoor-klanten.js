// v2: kantoor, klanten. Gemount op /api/beheer (src/server.js), na de bestaande beheerroutes. Hier komt (bouwstap 2, kantoor):
//   - klanten zoeken en bekijken (met hun fietsen, aanvragen, abonnement)   src/klanten.js, src/aanvragen.js
//   - gegevens wijzigen                 wijzigKlant, wijzigFiets
//   - een link om in te loggen sturen   src/accounts.js: maakCode('klant', id, 'inloggen'), stuurAccountMail
//   - samenvoegen van dubbele klanten   (nog te bouwen in src/klanten.js; daar hoort het, niet in dit bestand)
//
// TOEGANG: ingelogd als kantoor met de rol beheerder of planner (eisBeheer, hieronder voor alle routes); de rol werkplaats
// komt hier niet in. Kies paden die nog niet bestaan onder /api/beheer (bv. /aanvragen, /klanten, /partners,
// /kortingscodes): de routes van de planner gaan voor.
import { Router } from 'express';
import { eisBeheer } from '../auth.js';

export const kantoorKlanten = Router();
kantoorKlanten.use(eisBeheer);
