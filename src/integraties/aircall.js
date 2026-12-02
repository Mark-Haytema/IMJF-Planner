// Aircall: telefonie. Stand: INTEGRATIE_AIRCALL (uit | nagebootst | echt). Zie gedeeld.js.
//   herkenBeller(nummer)   -> { klant_id, naam, open_aanvragen } of null: wie belt er (opzoeken in de eigen klanten)
//   werkContactBij(klant)  -> { ok }                     naam en nummer van een klant in Aircall bijwerken
import { q } from '../db.js';
import { koppeling } from './gedeeld.js';

/** De laatste negen cijfers: 06-12345678, +31 6 12345678 en 0031612345678 zijn dan hetzelfde nummer. */
export const nummerSleutel = n => String(n || '').replace(/\D/g, '').slice(-9);

export const aircall = koppeling('aircall', {
  herkenBeller: {
    nagebootst: async nummer => {
      const s = nummerSleutel(nummer);
      if (s.length < 9) return null;
      const [k] = await q(`SELECT k.id, k.naam, (SELECT count(*)::int FROM aanvragen a WHERE a.klant_id=k.id AND a.status IN ('nieuw','afwachting','goedgekeurd')) AS open
                             FROM klanten k WHERE right(regexp_replace(coalesce(k.telefoon,''), '\\D', '', 'g'), 9) = $1 ORDER BY k.id LIMIT 1`, [s]);
      return k ? { klant_id: k.id, naam: k.naam, open_aanvragen: k.open } : null;
    },
  },
  werkContactBij: { referentie: k => (k?.id != null ? `klant-${k.id}` : null), nagebootst: async () => ({ ok: true }) },
});
