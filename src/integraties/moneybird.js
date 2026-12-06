// Moneybird: de boekhouding. Stand: INTEGRATIE_MONEYBIRD (uit | nagebootst | echt). Zie gedeeld.js.
// Tot de geldstroom in v2 is bewezen, voert het oude portaal dit uit (docs/v2-ontwerp.md, hoofdstuk 5).
//   vindOfMaakContact(klant)          -> { contact_id }
//   legFactuurVast(factuur)           -> { factuur_id }        factuur = { nummer, klant_id, regels: [{ omschrijving, bedrag_cent }] }
//   boekBetaling(factuur_id, betaling) -> { ok }               betaling = { bedrag_cent, datum, kenmerk }
import { koppeling, nepId } from './gedeeld.js';

export const moneybird = koppeling('moneybird', {
  vindOfMaakContact: { referentie: k => (k?.id != null ? `klant-${k.id}` : null), nagebootst: async () => ({ contact_id: nepId('MB') }) },
  legFactuurVast: { referentie: f => f?.nummer, nagebootst: async () => ({ factuur_id: nepId('MBF') }) },
  boekBetaling: { referentie: id => id, nagebootst: async () => ({ ok: true }) },
});
