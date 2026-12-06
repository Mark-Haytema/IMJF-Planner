// Tweede stap bij het inloggen van kantoor: tijdgebonden codes volgens RFC 6238 (TOTP, op HOTP uit RFC 4226), met
// alleen node:crypto. Werkt met elke gangbare app (Google Authenticator, Microsoft Authenticator, 1Password, ...).
//
//   maakGeheim()                         -> geheim in base32 (20 willekeurige bytes), om in de app te zetten
//   otpauthAdres({ geheim, account })    -> 'otpauth://totp/...' voor een QR-code of om over te tikken
//   code(geheim, stap)                   -> de code van één tijdstap (30 seconden)
//   controleer(geheim, invoer, { laatsteStap, moment })
//                                        -> { ok, stap }: klopt de code nu, een stap ervoor of erna; een stap die al eens
//                                           is gebruikt (stap <= laatsteStap) telt niet, zodat een afgekeken code niet
//                                           nog eens werkt. Bewaar `stap` na een geslaagde controle.
//   maakHerstelcodes(n)                  -> { codes, hashes }: codes één keer tonen, alleen de hashes bewaren
//   gebruikHerstelcode(hashes, invoer)   -> de overgebleven hashes zonder de gebruikte, of null als de code niet klopt
//   verberg(geheim) / onthul(opgeslagen) -> het geheim versleuteld bewaren (AES-256-GCM met een sleutel uit SESSION_SECRET)
import crypto from 'node:crypto';

const ALFABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STAP_SEC = 30;

export function base32(buf) {
  let bits = 0, waarde = 0, uit = '';
  for (const byte of buf) {
    waarde = (waarde << 8) | byte; bits += 8;
    while (bits >= 5) { uit += ALFABET[(waarde >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) uit += ALFABET[(waarde << (5 - bits)) & 31];
  return uit;
}

export function vanBase32(tekst) {
  const schoon = String(tekst || '').toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, waarde = 0;
  const uit = [];
  for (const teken of schoon) {
    const i = ALFABET.indexOf(teken);
    if (i < 0) throw new Error('Ongeldig geheim (geen base32)');
    waarde = (waarde << 5) | i; bits += 5;
    if (bits >= 8) { uit.push((waarde >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(uit);
}

export const maakGeheim = () => base32(crypto.randomBytes(20));

export function otpauthAdres({ geheim, account, uitgever = 'IkMaakJeFiets' }) {
  const label = encodeURIComponent(`${uitgever}:${account}`);
  return `otpauth://totp/${label}?secret=${geheim}&issuer=${encodeURIComponent(uitgever)}&algorithm=SHA1&digits=6&period=${STAP_SEC}`;
}

/** HOTP (RFC 4226) voor één teller. `sleutel` is een Buffer, of een base32-tekst. */
export function hotp(sleutel, teller, { cijfers = 6, algoritme = 'sha1' } = {}) {
  const k = Buffer.isBuffer(sleutel) ? sleutel : vanBase32(sleutel);
  const t = Buffer.alloc(8);
  t.writeBigUInt64BE(BigInt(teller));
  const mac = crypto.createHmac(algoritme, k).update(t).digest();
  const o = mac[mac.length - 1] & 0x0f;
  const getal = ((mac[o] & 0x7f) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3];
  return String(getal % 10 ** cijfers).padStart(cijfers, '0');
}

/** De tijdstap van een moment (ms sinds 1970, of een Date). */
export const stapVan = (moment = Date.now()) => Math.floor(Number(moment) / 1000 / STAP_SEC);

/** De code van één tijdstap. */
export const code = (geheim, stap = stapVan(), opties) => hotp(geheim, stap, opties);

/**
 * Controleert een ingetikte code. Eén stap speling naar voren en naar achteren (klok van de telefoon net ernaast, of net
 * na de wissel ingetikt). `laatsteStap` is de stap van de vorige geslaagde controle: die en eerdere tellen niet meer.
 * Het moment komt bewust van de echte klok (Date.now), niet van de nepklok in src/tijd.js: de app op de telefoon kent die niet.
 */
export function controleer(geheim, invoer, { laatsteStap = null, moment = Date.now() } = {}) {
  const schoon = String(invoer ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(schoon)) return { ok: false, stap: null };
  const nu = stapVan(moment);
  for (const stap of [nu, nu - 1, nu + 1]) {
    if (laatsteStap != null && stap <= Number(laatsteStap)) continue;
    const verwacht = code(geheim, stap);
    if (crypto.timingSafeEqual(Buffer.from(verwacht), Buffer.from(schoon))) return { ok: true, stap };
  }
  return { ok: false, stap: null };
}

// ---- Herstelcodes ---------------------------------------------------------------------------------
// Tien codes als 'abcd-efgh-jkmn' (geen letters die op elkaar lijken). Ze zijn lang en willekeurig, dus een snelle hash
// (sha256) is genoeg; alleen de hashes worden bewaard.
const HERSTEL = 'abcdefghjkmnpqrstuvwxyz23456789';
const herstelHash = c => crypto.createHash('sha256').update(String(c).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');

export function maakHerstelcodes(n = 10) {
  const codes = Array.from({ length: n }, () => {
    const b = crypto.randomBytes(12);
    const t = [...b].map(x => HERSTEL[x % HERSTEL.length]).join('');
    return `${t.slice(0, 4)}-${t.slice(4, 8)}-${t.slice(8, 12)}`;
  });
  return { codes, hashes: codes.map(herstelHash) };
}

/** Geeft de overgebleven hashes terug (de gebruikte eruit), of null als de code niet bij de hashes hoort. */
export function gebruikHerstelcode(hashes, invoer) {
  const schoon = String(invoer ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (schoon.length !== 12) return null;
  const h = herstelHash(schoon);
  const i = (hashes || []).findIndex(x => x.length === h.length && crypto.timingSafeEqual(Buffer.from(x), Buffer.from(h)));
  return i < 0 ? null : hashes.filter((_, j) => j !== i);
}

// ---- Het geheim versleuteld bewaren ---------------------------------------------------------------
// Een uitgelekte kopie van de database geeft zo nog geen codes. Wordt SESSION_SECRET gewijzigd, dan werkt de tweede stap
// van iedereen niet meer: een beheerder zet hem dan per gebruiker opnieuw (herstellen), of de gebruiker logt in met een herstelcode.
const sleutel = () => crypto.createHash('sha256').update(`totp:${process.env.SESSION_SECRET || 'ontwikkel-geheim-vervang-mij'}`).digest();

export function verberg(geheim) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', sleutel(), iv);
  const data = Buffer.concat([c.update(String(geheim), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64url')}:${c.getAuthTag().toString('base64url')}:${data.toString('base64url')}`;
}

export function onthul(opgeslagen) {
  const [v, iv, tag, data] = String(opgeslagen || '').split(':');
  if (v !== 'v1' || !iv || !tag || !data) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', sleutel(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}
