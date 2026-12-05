// GA4: meten. Stand: INTEGRATIE_GA4 (uit | nagebootst | echt). Zie gedeeld.js.
//   meldGebeurtenis(naam, { referentie, soort, bron })  -> { ok }
// Gebeurtenissen: 'aanvraag_ingediend' en 'aanvraag_goedgekeurd'. Stuur nooit persoonsgegevens mee.
import { koppeling } from './gedeeld.js';

export const GEBEURTENISSEN = ['aanvraag_ingediend', 'aanvraag_goedgekeurd'];

export const ga4 = koppeling('ga4', {
  meldGebeurtenis: {
    referentie: (_naam, g) => g?.referentie,
    nagebootst: async naam => {
      if (!GEBEURTENISSEN.includes(naam)) throw new Error(`Onbekende gebeurtenis voor GA4: ${naam}`);
      return { ok: true };
    },
  },
});
