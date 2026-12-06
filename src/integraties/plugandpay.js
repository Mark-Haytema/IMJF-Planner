// Plug&Pay: abonnementen. Stand: INTEGRATIE_PLUGANDPAY (uit | nagebootst | echt). Zie gedeeld.js.
// Eerst alleen lezen (docs/v2-ontwerp.md, hoofdstuk 5).
//   abonnementVan(klant)       -> { plan, status, extern_id, sinds } of null als de klant er geen heeft
//   verwerkWijziging(melding)  -> { extern_id, status }       een melding van Plug&Pay dat een abonnement is gewijzigd
import { q } from '../db.js';
import { koppeling } from './gedeeld.js';

export const plugandpay = koppeling('plugandpay', {
  abonnementVan: {
    referentie: k => (k?.id != null ? `klant-${k.id}` : null),
    // Nagebootst: wat er in de eigen tabel abonnementen staat (zo zijn de schermen te testen met de voorbeeldgegevens).
    nagebootst: async k => {
      const [a] = k?.id != null ? await q(`SELECT plan, status, extern_id, sinds FROM abonnementen WHERE klant_id=$1 ORDER BY (status='actief') DESC, id DESC LIMIT 1`, [k.id]) : [];
      return a || null;
    },
  },
  verwerkWijziging: { referentie: m => m?.extern_id, nagebootst: async m => ({ extern_id: m?.extern_id ?? null, status: m?.status ?? 'actief' }) },
});
