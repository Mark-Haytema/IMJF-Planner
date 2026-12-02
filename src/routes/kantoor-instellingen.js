// v2: kantoor, instellingen. Gemount op /api/beheer (src/server.js), na de bestaande beheerroutes. Hier komt (bouwstap 2, kantoor):
//   - kortingscodes                    tabel kortingscodes (src/prijs.js rekent ermee)
//   - garantieaanvragen beoordelen     tabel garantieaanvragen (bij goedkeuren: maakAanvraag met garantie: true)
//   - servicegebied                    regios.voorrijkosten_cent, regios.fast_lane, regios.zichtbaar_voor_klant
//   - bedragen                         instellingen voorrijkosten_cent, ophalen_brengen_cent, fast_lane_cent (src/db.js)
//   - stand van de koppelingen         src/integraties: stand(dienst), tabel integratie_log (alleen lezen)
// WIJZIGEN mag alleen een beheerder: zet eisBeheerder (src/auth.js) op elke route die iets wijzigt.
//
// TOEGANG: ingelogd als kantoor met de rol beheerder of planner (eisBeheer, hieronder voor alle routes); de rol werkplaats
// komt hier niet in. Kies paden die nog niet bestaan onder /api/beheer (bv. /aanvragen, /klanten, /partners,
// /kortingscodes): de routes van de planner gaan voor.
import { Router } from 'express';
import { eisBeheer } from '../auth.js';

export const kantoorInstellingen = Router();
kantoorInstellingen.use(eisBeheer);
