// v2: het werkplaatsbord. Gemount op /api/werkplaats (src/server.js). Hier komt (bouwstap 2, werkplaats):
//   - het bord: fietsen per fase           src/aanvragen.js: lijstAanvragen({ status: 'goedgekeurd', soort: ['werkplaats', 'ophalen_brengen'] }),
//                                           FASES, FASE_TEKST
//   - innemen en fases zetten              zetFase(aanvraagFietsId, fase, { door: req.gebruiker.naam, rol: 'werkplaats' })
//   - een fiets aan de klant hangen, QR    src/klanten.js: hangFietsAanKlant, qrTokenVoor
//   - foto's bij een fiets                 src/opslag.js: bewaarBijlage({ aanvraagId, aanvraagFietsId, rol: 'werkplaats' })
//   - memo's                               voegMemoToe, memosVan
//
// TOEGANG: ingelogd als kantoorgebruiker (cookie `beheer`, ook met de tweede stap) met de rol beheerder, planner of
// werkplaats. De rol werkplaats komt NIET in /api/beheer (eisBeheer weigert die); alles voor de werkplaats staat dus hier.
import { Router } from 'express';
import { eisKantoor, eisRol } from '../auth.js';

export const werkplaats = Router();
werkplaats.use(eisKantoor, eisRol('beheerder', 'planner', 'werkplaats'));
