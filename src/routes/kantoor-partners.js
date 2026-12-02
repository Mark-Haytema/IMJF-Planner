// v2: kantoor, partners. Gemount op /api/beheer (src/server.js), na de bestaande beheerroutes. Hier komt (bouwstap 2, kantoor):
//   - partners: aanmeldingen beoordelen (status aangevraagd -> actief of geblokkeerd), gegevens, gebruikers
//   - een gebruiker uitnodigen          src/accounts.js: maakCode('partner', id, 'wachtwoord_vergeten'), stuurAccountMail
// Rechten komen alleen doordat kantoor ze geeft (status actief); een partner kan zichzelf niets toekennen.
//
// TOEGANG: ingelogd als kantoor met de rol beheerder of planner (eisBeheer, hieronder voor alle routes); de rol werkplaats
// komt hier niet in. Kies paden die nog niet bestaan onder /api/beheer (bv. /aanvragen, /klanten, /partners,
// /kortingscodes): de routes van de planner gaan voor.
import { Router } from 'express';
import { eisBeheer } from '../auth.js';

export const kantoorPartners = Router();
kantoorPartners.use(eisBeheer);
