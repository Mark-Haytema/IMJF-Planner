// De akkoordverklaring van de klant bij afronden. Sinds 0.15 kan er een handtekening bij: een PNG als data-URL,
// bewaard in hetzelfde JSON-veld. De handtekening gaat alleen mee in de details van één werkorder.
import { Fout } from './auth.js';

export const MAX_HANDTEKENING = 80_000;

/** Controleert de handtekening uit de monteur-app. Leeg mag (dan is er geen); iets anders dan een kleine PNG wordt geweigerd. */
export function schoonHandtekening(waarde) {
  if (waarde == null || waarde === '') return null;
  if (typeof waarde !== 'string') throw new Fout(400, 'De handtekening is niet geldig. Laat de klant opnieuw tekenen.');
  if (waarde.length > MAX_HANDTEKENING) throw new Fout(400, 'De handtekening is te groot. Laat de klant opnieuw tekenen, of rond af zonder handtekening.');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(waarde)) throw new Fout(400, 'De handtekening is niet geldig. Laat de klant opnieuw tekenen.');
  return waarde;
}

/** Voor lijsten en meldingen: de verklaring zonder de afbeelding; alleen dát er getekend is. */
export function zonderHandtekening(akkoord) {
  return akkoord && akkoord.handtekening ? { ...akkoord, handtekening: true } : akkoord;
}
