// Geschiedenis per werkorder: wat is er gebeurd, wanneer en door wie.
// "door" is 'klant', 'portaal', 'systeem', of de naam van een kantoorgebruiker of monteur.
import { q } from './db.js';

/** Legt een gebeurtenis vast. Gooit nooit een fout: de geschiedenis mag het werk niet tegenhouden. */
export async function log(werkorderId, tekst, door = 'systeem') {
  try { await q('INSERT INTO gebeurtenissen (werkorder_id, tekst, door) VALUES ($1,$2,$3)', [werkorderId, String(tekst).slice(0, 500), String(door || 'systeem').slice(0, 80)]); }
  catch (e) { console.warn('Geschiedenis niet vastgelegd:', e.message); }
}
