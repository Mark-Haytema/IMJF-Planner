// v2: inloggen voor klanten en partners. Kantoor logt in via src/routes/beheer.js (cookie `beheer`), de monteur met zijn
// pincode (cookie `monteur`); hier staan de twee nieuwe soorten: `klant` (tabel klanten) en `partner` (tabel partner_gebruikers).
//
//   zetWachtwoord(soort, id, wachtwoord)          wachtwoord (minstens 10 tekens) als scrypt-hash, zoals bij `gebruikers`
//   controleerWachtwoord(soort, email, wachtwoord) -> { soort, id } of null (een niet-bestaand adres kost evenveel tijd)
//   maakCode(soort, id, doel, { minuten })        -> de code (één keer, voor in een link); alleen de hash wordt bewaard
//   gebruikCode(doel, code)                       -> { soort, id } of null; werkt één keer en alleen binnen de geldigheid
//   logIn(req, res, soort, id) / logUit(req, res, soort)    het sessiecookie `klant` of `partner` zetten of wissen
//   eisKlant, eisPartner                          middleware: zet req.klant / req.partner uit de sessie, anders 401
//   beperkInloggen()                              de rem op pogingen (dezelfde als bij kantoor en monteur)
//   stuurAccountMail({ aan, onderwerp, tekst, taal })   e-mail over het account (bevestigen, link om in te loggen)
//
// `soort` is 'klant' of 'partner'. `doel` is 'email_bevestigen', 'wachtwoord_vergeten' of 'inloggen'.
// De eigenaar komt ALTIJD uit de sessie (req.klant.id, req.partner.partner_id), nooit uit het verzoek.
import crypto from 'node:crypto';
import { q } from './db.js';
import { Fout, teken, lees, zetCookie, hashWachtwoord, klopWachtwoord, beperk, merkToegang } from './auth.js';
import { nuMoment } from './tijd.js';
import { mailer, alsHtml } from './berichten.js';
import { organisatie } from './db.js';

const TABEL = { klant: 'klanten', partner: 'partner_gebruikers' };
const KOLOM = { klant: 'klant_id', partner: 'partner_gebruiker_id' };
const SESSIE_DAGEN = { klant: 30, partner: 14 };
// Hoe lang een code geldig is, in minuten.
export const CODE_MINUTEN = { email_bevestigen: 48 * 60, wachtwoord_vergeten: 60, inloggen: 15 };
const DOELEN = Object.keys(CODE_MINUTEN);

const tabel = soort => { if (!TABEL[soort]) throw new Error(`Onbekende soort account: ${soort}`); return TABEL[soort]; };
const schoonEmail = e => String(e || '').trim().toLowerCase();
const hashCode = c => crypto.createHash('sha256').update(String(c)).digest('hex');
// Een hash van de huidige wachtwoordhash in het cookie: na een nieuw wachtwoord zijn alle oude sessies ongeldig.
const stempel = h => crypto.createHash('sha256').update(String(h || '')).digest('base64url').slice(0, 12);
// Een vaste nephash, zodat een onbekend e-mailadres net zo lang duurt als een fout wachtwoord.
const NEP = hashWachtwoord('nep-wachtwoord-om-tijd-te-rekken');

export function controleerNieuwWachtwoord(wachtwoord) {
  const w = String(wachtwoord ?? '');
  if (w.length < 10) throw new Fout(400, 'Kies een wachtwoord van minstens 10 tekens.');
  if (w.length > 200) throw new Fout(400, 'Dit wachtwoord is te lang.');
  return w;
}

export async function zetWachtwoord(soort, id, wachtwoord) {
  const w = controleerNieuwWachtwoord(wachtwoord);
  const [rij] = await q(`UPDATE ${tabel(soort)} SET wachtwoord_hash=$2 WHERE id=$1 RETURNING id`, [id, hashWachtwoord(w)]);
  if (!rij) throw new Fout(404, 'Account niet gevonden');
  return true;
}

export async function controleerWachtwoord(soort, email, wachtwoord) {
  const [rij] = await q(`SELECT id, wachtwoord_hash FROM ${tabel(soort)} WHERE email=$1 AND actief`, [schoonEmail(email)]);
  const klopt = klopWachtwoord(wachtwoord, rij?.wachtwoord_hash || NEP);
  return rij?.wachtwoord_hash && klopt ? { soort, id: rij.id } : null;
}

/** Zoekt het account bij een e-mailadres (voor "wachtwoord vergeten" en "stuur me een link"): { soort, id } of null. */
export async function accountBijEmail(soort, email) {
  const [rij] = await q(`SELECT id FROM ${tabel(soort)} WHERE email=$1 AND actief`, [schoonEmail(email)]);
  return rij ? { soort, id: rij.id } : null;
}

export async function maakCode(soort, id, doel, { minuten = CODE_MINUTEN[doel] } = {}) {
  tabel(soort);
  if (!DOELEN.includes(doel)) throw new Error(`Onbekend doel: ${doel}`);
  const code = crypto.randomBytes(24).toString('base64url');
  const tot = new Date(nuMoment().getTime() + minuten * 60_000);
  // Een nieuwe code voor hetzelfde doel maakt de vorige ongeldig: er is er steeds hooguit één bruikbaar.
  await q(`UPDATE eenmalige_codes SET gebruikt_op=$3 WHERE ${KOLOM[soort]}=$1 AND doel=$2 AND gebruikt_op IS NULL`, [id, doel, nuMoment()]);
  await q(`INSERT INTO eenmalige_codes (doel, ${KOLOM[soort]}, code_hash, geldig_tot) VALUES ($1,$2,$3,$4)`, [doel, id, hashCode(code), tot]);
  return code;
}

export async function gebruikCode(doel, code) {
  if (!DOELEN.includes(doel) || !/^[A-Za-z0-9_-]{20,64}$/.test(String(code || ''))) return null;
  const nu = nuMoment();
  const [rij] = await q(
    `UPDATE eenmalige_codes SET gebruikt_op=$3 WHERE code_hash=$1 AND doel=$2 AND gebruikt_op IS NULL AND geldig_tot > $3
     RETURNING klant_id, partner_gebruiker_id`, [hashCode(code), doel, nu]);
  if (!rij) return null;
  const uit = rij.klant_id ? { soort: 'klant', id: rij.klant_id } : { soort: 'partner', id: rij.partner_gebruiker_id };
  // Wie een link uit zijn mail gebruikt, heeft daarmee ook zijn e-mailadres bevestigd.
  await q(`UPDATE ${tabel(uit.soort)} SET email_bevestigd_op=COALESCE(email_bevestigd_op, $2) WHERE id=$1`, [uit.id, nu]);
  return uit;
}

export async function logIn(req, res, soort, id) {
  const [rij] = await q(`UPDATE ${tabel(soort)} SET laatst_ingelogd=$2 WHERE id=$1 AND actief RETURNING wachtwoord_hash`, [id, nuMoment()]);
  if (!rij) throw new Fout(401, 'Dit account bestaat niet (meer).');
  zetCookie(req, res, soort, teken({ rol: soort, id, s: stempel(rij.wachtwoord_hash) }, SESSIE_DAGEN[soort]), SESSIE_DAGEN[soort]);
}

export function logUit(req, res, soort) { tabel(soort); zetCookie(req, res, soort, '', 0); }

/** De klant uit het cookie `klant`: req.klant = { id, naam, email, taal }. */
export const eisKlant = merkToegang(async function eisKlant(req, _res, next) {
  const s = lees(req.cookies.klant);
  if (!s || s.rol !== 'klant') return next(new Fout(401, 'Niet ingelogd'));
  try {
    const [k] = await q('SELECT id, naam, email, taal, wachtwoord_hash FROM klanten WHERE id=$1 AND actief', [s.id]);
    if (!k || stempel(k.wachtwoord_hash) !== s.s) return next(new Fout(401, 'Niet ingelogd'));
    req.klant = { id: k.id, naam: k.naam, email: k.email, taal: k.taal };
    next();
  } catch (e) { next(e); }
}, 'klant');

/**
 * De partner uit het cookie `partner`: req.partner = { gebruiker_id, naam, email, partner_id, partner_naam }.
 * Alleen zolang de gebruiker actief is én de partner door kantoor op actief is gezet.
 */
export const eisPartner = merkToegang(async function eisPartner(req, _res, next) {
  const s = lees(req.cookies.partner);
  if (!s || s.rol !== 'partner') return next(new Fout(401, 'Niet ingelogd'));
  try {
    const [g] = await q(`SELECT g.id, g.naam, g.email, g.wachtwoord_hash, p.id AS partner_id, p.naam AS partner_naam, p.status
                           FROM partner_gebruikers g JOIN partners p ON p.id=g.partner_id WHERE g.id=$1 AND g.actief`, [s.id]);
    if (!g || stempel(g.wachtwoord_hash) !== s.s) return next(new Fout(401, 'Niet ingelogd'));
    if (g.status !== 'actief') return next(new Fout(403, g.status === 'aangevraagd' ? 'Jullie aanmelding als partner wordt nog beoordeeld.' : 'Dit partneraccount is geblokkeerd.'));
    req.partner = { gebruiker_id: g.id, naam: g.naam, email: g.email, partner_id: g.partner_id, partner_naam: g.partner_naam };
    next();
  } catch (e) { next(e); }
}, 'partner');

/** De rem op inlogpogingen: hooguit `max` per adres per tien minuten. Maak per soort route een eigen exemplaar. */
export const beperkInloggen = (max = 10) => beperk(max);

/**
 * Een e-mail over het account. Wordt NIET in de tabel `berichten` bewaard met de tekst erin: een link om in te loggen
 * is een geheim, en `berichten` is in het beheer te lezen. Er komt alleen een regel zonder tekst. Gooit nooit een fout;
 * geeft de status terug ('verzonden', 'niet verzonden (geen SMTP ingesteld)', 'mislukt: ...').
 */
export async function stuurAccountMail({ aan, onderwerp, tekst, taal = 'nl' }) {
  let status = 'niet verzonden (geen SMTP ingesteld)';
  try {
    const o = await organisatie(1);
    const t = await mailer();
    if (t) {
      try { await t.sendMail({ from: process.env.MAIL_FROM || o.naam, to: aan, subject: onderwerp, text: tekst, html: alsHtml('account', onderwerp, tekst, o, taal) }); status = 'verzonden'; }
      catch (e) { status = `mislukt: ${e.message}`.slice(0, 200); }
    }
    await q('INSERT INTO berichten (werkorder_id, soort, aan, onderwerp, tekst, status) VALUES (NULL,$1,$2,$3,NULL,$4)', ['account', aan, onderwerp, status]);
  } catch (e) { console.error('Accountmail mislukt:', e.message); }
  return status;
}
