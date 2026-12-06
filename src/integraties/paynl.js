// Pay.nl: betalen. Stand: INTEGRATIE_PAYNL (uit | nagebootst | echt). Zie gedeeld.js.
//   maakBetaallink({ bedrag_cent, omschrijving, referentie }) -> { betaal_id, url }
//   verwerkBetaalstatus(melding)                               -> { betaal_id, status: 'betaald'|'open'|'mislukt' }
//   haalUitbetalingen({ van, tot })                            -> [{ datum, bedrag_cent, kenmerk }]
import { koppeling, nepId } from './gedeeld.js';
import { basisUrl } from '../berichten.js';

export const paynl = koppeling('paynl', {
  maakBetaallink: {
    referentie: b => b?.referentie,
    nagebootst: async b => { const id = nepId('PN'); return { betaal_id: id, url: `${basisUrl()}/betalen-nagebootst/${id}?bedrag=${Number(b?.bedrag_cent) || 0}` }; },
  },
  verwerkBetaalstatus: { referentie: m => m?.betaal_id, nagebootst: async m => ({ betaal_id: m?.betaal_id ?? null, status: 'betaald' }) },
  haalUitbetalingen: { nagebootst: async () => [] },
});
