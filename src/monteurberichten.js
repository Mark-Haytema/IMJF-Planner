// Berichten tussen kantoor en een monteur, twee kanten op. Elke monteur heeft één gesprek met kantoor.
// 'van' is wie het bericht schreef; gelezen_op wordt gezet zodra de andere kant het heeft gezien.
import { q } from './db.js';
import { Fout } from './auth.js';
import { nu, nuMoment, vanLokaal, datumPlus, momentTekst } from './tijd.js';

const MAX_TEKST = 2000;

/** De tekst van een nieuw bericht: verplicht en hooguit 2000 tekens. */
export function schoonBericht(tekst) {
  const t = String(tekst ?? '').trim();
  if (!t) throw new Fout(400, 'Schrijf eerst een bericht.');
  if (t.length > MAX_TEKST) throw new Fout(400, `Je bericht is te lang: hooguit ${MAX_TEKST} tekens.`);
  return t;
}

/** Een nummer uit de aanroep als geldig id, of null. */
export function alsId(waarde) {
  const n = Number(waarde);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : null;
}

const vorm = b => ({
  id: b.id, van: b.van, afzender: b.afzender, tekst: b.tekst,
  tijd: b.aangemaakt_op.toISOString(), tijd_tekst: momentTekst(b.aangemaakt_op),
  werkorder: b.werkorder_id ? { id: b.werkorder_id, klant_naam: b.klant_naam } : null,
  gelezen: !!b.gelezen_op,
});

/** Het gesprek met één monteur: de laatste 14 dagen, hooguit 100 berichten, van oud naar nieuw. */
export async function gesprek(monteurId) {
  const vanaf = vanLokaal(datumPlus(nu().datum, -14));
  const rijen = await q(
    `SELECT b.*, w.klant_naam FROM monteurberichten b LEFT JOIN werkorders w ON w.id = b.werkorder_id
      WHERE b.monteur_id=$1 AND b.aangemaakt_op >= $2 ORDER BY b.id DESC LIMIT 100`, [monteurId, vanaf]);
  return rijen.reverse().map(vorm);
}

/** Zet een bericht in het gesprek en geeft het id terug. */
export async function plaatsBericht({ monteurId, van, afzender, tekst, werkorderId = null, orgId = 1 }) {
  const [rij] = await q(
    `INSERT INTO monteurberichten (organisatie_id, monteur_id, van, afzender, tekst, werkorder_id, aangemaakt_op) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [orgId, monteurId, van, String(afzender || '').slice(0, 120) || null, tekst, werkorderId, nuMoment()]);
  return rij.id;
}

/** Hoeveel berichten van de ander heeft deze kant nog niet gezien? `van` is de schrijver: 'kantoor' of 'monteur'. */
export async function telOngelezen(monteurId, van) {
  const [{ n }] = await q('SELECT count(*)::int AS n FROM monteurberichten WHERE monteur_id=$1 AND van=$2 AND gelezen_op IS NULL', [monteurId, van]);
  return n;
}

/** Zet alle berichten van de ander in dit gesprek op gelezen. */
export async function markeerGelezen(monteurId, van) {
  await q('UPDATE monteurberichten SET gelezen_op=$3 WHERE monteur_id=$1 AND van=$2 AND gelezen_op IS NULL', [monteurId, van, nuMoment()]);
}

/** De werkorder waar een bericht van de monteur over gaat telt alleen als hij op een rit van die monteur staat. */
export async function eigenWerkorder(monteurId, werkorderId) {
  const id = alsId(werkorderId);
  if (!id) return null;
  const [wo] = await q('SELECT w.id, w.klant_naam, w.extern_ref FROM werkorders w JOIN ritten r ON r.id = w.rit_id WHERE w.id=$1 AND r.monteur_id=$2', [id, monteurId]);
  return wo || null;
}
