// v2: klanten en hun fietsen. Een klant is uniek op e-mailadres (in kleine letters).
//
//   vindOfMaakKlant(gegevens, vraag?)   -> klant-rij. Bestaat het adres al, dan worden lege velden aangevuld; wat er al
//                                          staat wordt nooit met leeg overschreven (en ook niet met iets anders: wie zijn
//                                          gegevens wil wijzigen doet dat in zijn account of via kantoor, met wijzigKlant)
//   klantBijId(id) / klantBijEmail(email)
//   wijzigKlant(id, velden)             -> klant-rij; alleen de velden die zijn meegegeven
//   fietsenVan(klantId, { ookInactief }) -> fietsen van een klant
//   maakFiets(klantId, velden)          -> fiets-rij
//   hangFietsAanKlant(aanvraagFietsId, vraag?) -> fiets-rij: de fiets uit een aanvraag wordt een fiets van de klant
//                                          (of de al gekoppelde fiets wordt teruggegeven)
// `vraag` is optioneel een q-functie binnen een transactie (zie tx in src/db.js).
import crypto from 'node:crypto';
import { q } from './db.js';
import { Fout } from './auth.js';
import { nuMoment } from './tijd.js';

const tekst = (v, max = 200) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
export const schoonEmail = e => String(e || '').trim().toLowerCase();
export const geldigEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(schoonEmail(e)) && schoonEmail(e).length <= 200;
/**
 * Staat er een webadres in deze tekst? Een naam die iedereen op een openbaar formulier kan invullen komt in onze mails
 * ("Hoi <naam>"); een link daarin zou onder onze naam bij een ander in de mailbox belanden. Zulke velden weigeren we.
 */
export const bevatLink = (v, { domeinMag = false } = {}) => /:\/\/|\bwww\.|\bhttps?:/i.test(String(v || ''))
  // Een bedrijf mag "Fietsen.nl" heten (domeinMag); in de naam van een persoon hoort ook dat niet. Een pad erachter nooit.
  || /[a-z0-9-]{3,}\.(nl|com|net|org|io|be|de|eu|info|biz|ru|cn|xyz|top|link|app|dev|co)\b/i.test(String(v || '')) && (!domeinMag || /\.[a-z]{2,}\//i.test(String(v)));
export const schoonPostcode = p => String(p || '').replace(/\s/g, '').toUpperCase() || null;

// Velden die vindOfMaakKlant aanvult en wijzigKlant mag wijzigen. Toestemmingen zijn ja/nee.
const VELDEN = {
  naam: v => tekst(v, 200), telefoon: v => tekst(v, 40), bedrijfsnaam: v => tekst(v, 200),
  straat: v => tekst(v, 200), huisnummer: v => tekst(v, 20), postcode: schoonPostcode, plaats: v => tekst(v, 120),
  lat: v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)), lon: v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)),
  taal: v => (v === 'en' ? 'en' : v === 'nl' ? 'nl' : null),
};
const JA_NEE = ['zakelijk', 'whatsapp_toestemming', 'marketing_toestemming'];

export async function klantBijId(id, vraag = q) {
  const [k] = await vraag('SELECT * FROM klanten WHERE id=$1', [id]);
  return k || null;
}
export async function klantBijEmail(email, vraag = q) {
  const [k] = await vraag('SELECT * FROM klanten WHERE organisatie_id=1 AND email=$1', [schoonEmail(email)]);
  return k || null;
}

/**
 * Klant vinden of aanmaken op e-mailadres. `gegevens`: { email (verplicht), naam, telefoon, zakelijk, bedrijfsnaam, straat,
 * huisnummer, postcode, plaats, lat, lon, taal, whatsapp_toestemming, marketing_toestemming }. Een toestemming die
 * wordt gegeven (true) wordt vastgelegd; een false haalt een eerder gegeven toestemming hier niet weg.
 * `vulAan` (standaard ja): bestaat de klant al, dan worden lege velden aangevuld en toestemmingen vastgelegd. Zet dit uit
 * als de invoer van iemand komt die niet heeft bewezen dat hij deze klant is (het openbare formulier zonder inloggen, een
 * partner): anders kan iedereen met alleen een e-mailadres een telefoonnummer of een toestemming op andermans klantkaart
 * zetten. De aanvraag zelf bewaart toch al zijn eigen naam, telefoon en adres.
 */
export async function vindOfMaakKlant(gegevens, vraag = q, { vulAan = true } = {}) {
  const email = schoonEmail(gegevens?.email);
  if (!geldigEmail(email)) throw new Fout(400, 'Vul een geldig e-mailadres in.');
  const nieuw = {};
  for (const [k, schoon] of Object.entries(VELDEN)) { const w = schoon(gegevens[k]); if (w != null) nieuw[k] = w; }
  for (const k of JA_NEE) if (gegevens[k] === true) nieuw[k] = true;
  const kolommen = Object.keys(nieuw);
  // In één opdracht, zodat twee aanvragen tegelijk met hetzelfde adres niet twee klanten maken.
  const [k] = await vraag(
    `INSERT INTO klanten (organisatie_id, email${kolommen.map(c => `, ${c}`).join('')}) VALUES (1, $1${kolommen.map((_, i) => `, $${i + 2}`).join('')})
     ON CONFLICT (organisatie_id, email) DO UPDATE SET
       ${[...(vulAan ? kolommen : []).map(c => JA_NEE.includes(c) ? `${c} = klanten.${c} OR EXCLUDED.${c}`
        : c === 'naam' ? `naam = CASE WHEN klanten.naam = '' THEN EXCLUDED.naam ELSE klanten.naam END`
        : `${c} = COALESCE(klanten.${c}, EXCLUDED.${c})`), 'bijgewerkt_op = klanten.bijgewerkt_op'].join(', ')}
     RETURNING *, (xmax = 0) AS nieuw`, [email, ...kolommen.map(c => nieuw[c])]);
  return k;
}

export async function wijzigKlant(id, velden, vraag = q) {
  const zet = [];
  const waarden = [id];
  if (velden.naam !== undefined && !tekst(velden.naam)) throw new Fout(400, 'Vul een naam in.');
  for (const [k, schoon] of Object.entries(VELDEN)) {
    if (velden[k] === undefined) continue;
    waarden.push(k === 'taal' ? (velden.taal === 'en' ? 'en' : 'nl') : schoon(velden[k]));
    zet.push(`${k}=$${waarden.length}`);
  }
  for (const k of JA_NEE) if (velden[k] !== undefined) { waarden.push(!!velden[k]); zet.push(`${k}=$${waarden.length}`); }
  if (!zet.length) return klantBijId(id, vraag);
  waarden.push(nuMoment());
  const [k] = await vraag(`UPDATE klanten SET ${zet.join(', ')}, bijgewerkt_op=$${waarden.length} WHERE id=$1 RETURNING *`, waarden);
  if (!k) throw new Fout(404, 'Klant niet gevonden');
  return k;
}

export async function fietsenVan(klantId, { ookInactief = false } = {}, vraag = q) {
  return vraag(`SELECT * FROM fietsen WHERE klant_id=$1 ${ookInactief ? '' : 'AND actief'} ORDER BY id`, [klantId]);
}

const FIETSVELDEN = ['merk', 'model', 'type', 'framenummer', 'kleur', 'notitie'];
export async function maakFiets(klantId, velden = {}, vraag = q) {
  const w = FIETSVELDEN.map(k => tekst(velden[k], k === 'notitie' ? 2000 : 80));
  if (!w[0] && !w[1] && !w[2]) throw new Fout(400, 'Vul minstens het merk, het model of het soort fiets in.');
  const [f] = await vraag(`INSERT INTO fietsen (klant_id, ${FIETSVELDEN.join(', ')}) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`, [klantId, ...w]);
  return f;
}

/** Wijzigt een fiets van deze klant (de klant komt uit de sessie of van kantoor; een fiets van een ander geeft 404). */
export async function wijzigFiets(klantId, fietsId, velden = {}, vraag = q) {
  const zet = [], waarden = [fietsId, klantId];
  for (const k of FIETSVELDEN) if (velden[k] !== undefined) { waarden.push(tekst(velden[k], k === 'notitie' ? 2000 : 80)); zet.push(`${k}=$${waarden.length}`); }
  if (velden.actief !== undefined) { waarden.push(!!velden.actief); zet.push(`actief=$${waarden.length}`); }
  if (!zet.length) throw new Fout(400, 'Er is niets om te wijzigen.');
  const [f] = await vraag(`UPDATE fietsen SET ${zet.join(', ')} WHERE id=$1 AND klant_id=$2 RETURNING *`, waarden);
  if (!f) throw new Fout(404, 'Fiets niet gevonden');
  return f;
}

/** Een QR-token voor een sticker op de fiets (werkplaats). Bestaat er al een, dan blijft die. */
export async function qrTokenVoor(fietsId, vraag = q) {
  const [f] = await vraag('UPDATE fietsen SET qr_token=COALESCE(qr_token, $2) WHERE id=$1 RETURNING qr_token', [fietsId, crypto.randomBytes(9).toString('base64url')]);
  if (!f) throw new Fout(404, 'Fiets niet gevonden');
  return f.qr_token;
}

export async function hangFietsAanKlant(aanvraagFietsId, vraag = q) {
  const [af] = await vraag(`SELECT af.*, a.klant_id FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id WHERE af.id=$1`, [aanvraagFietsId]);
  if (!af) throw new Fout(404, 'Fiets in de aanvraag niet gevonden');
  if (!af.klant_id) throw new Fout(409, 'Deze aanvraag hoort (nog) niet bij een klant.');
  if (af.fiets_id) { const [f] = await vraag('SELECT * FROM fietsen WHERE id=$1', [af.fiets_id]); if (f) return f; }
  const f = await maakFiets(af.klant_id, { merk: af.merk, model: af.model, type: af.type || 'fiets' }, vraag);
  await vraag('UPDATE aanvraag_fietsen SET fiets_id=$2 WHERE id=$1', [af.id, f.id]);
  return f;
}
