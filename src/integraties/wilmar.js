// Wilmar: de werkplaats en de facturen. Stand: INTEGRATIE_WILMAR (uit | nagebootst | echt). Zie gedeeld.js.
//   maakWerkorder(aanvraag)                -> { extern_id }                     werkorder in Wilmar voor een goedgekeurde aanvraag
//   werkWerkorderBij(extern_id, wijziging) -> { ok }
//   statusPerFiets(extern_id)              -> [{ fiets: volgnummer, status }]   status zoals Wilmar hem kent
//   haalFactuur(extern_id)                 -> { factuurnummer, totaal_cent, betaald } of null als er nog geen is
import { koppeling, nepId } from './gedeeld.js';

export const wilmar = koppeling('wilmar', {
  maakWerkorder: { referentie: a => a?.nummer, nagebootst: async () => ({ extern_id: nepId('WM') }) },
  werkWerkorderBij: { referentie: id => id, nagebootst: async () => ({ ok: true }) },
  statusPerFiets: { referentie: id => id, nagebootst: async () => [{ fiets: 1, status: 'in_reparatie' }] },
  haalFactuur: { referentie: id => id, nagebootst: async id => ({ factuurnummer: `F-${String(id).slice(-6)}`, totaal_cent: 8950, betaald: false }) },
});
