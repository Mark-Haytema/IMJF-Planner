import crypto from 'node:crypto';
import { q } from './db.js';

export class Fout extends Error {
  constructor(status, bericht) { super(bericht); this.status = status; }
}

const geheim = () => process.env.SESSION_SECRET || 'ontwikkel-geheim-vervang-mij';

export function teken(inhoud, dagen = 30) {
  const d = Buffer.from(JSON.stringify({ ...inhoud, exp: Date.now() + dagen * 864e5 })).toString('base64url');
  const s = crypto.createHmac('sha256', geheim()).update(d).digest('base64url');
  return `${d}.${s}`;
}

export function lees(token) {
  if (!token || !token.includes('.')) return null;
  const [d, s] = token.split('.');
  const verwacht = crypto.createHmac('sha256', geheim()).update(d).digest('base64url');
  if (s.length !== verwacht.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(verwacht))) return null;
  try {
    const inhoud = JSON.parse(Buffer.from(d, 'base64url').toString());
    return inhoud.exp > Date.now() ? inhoud : null;
  } catch { return null; }
}

export function gelijk(a, b) {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function cookies(req, _res, next) {
  req.cookies = {};
  for (const deel of (req.headers.cookie || '').split(';')) {
    const i = deel.indexOf('=');
    if (i > 0) req.cookies[deel.slice(0, i).trim()] = decodeURIComponent(deel.slice(i + 1).trim());
  }
  next();
}

export function zetCookie(req, res, naam, waarde, dagen) {
  const veilig = req.secure ? '; Secure' : '';
  res.append('Set-Cookie', `${naam}=${encodeURIComponent(waarde)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.round(dagen * 86400)}${veilig}`);
}

export async function eisBeheer(req, _res, next) {
  const s = lees(req.cookies.beheer);
  if (!s || s.rol !== 'beheer') return next(new Fout(401, 'Niet ingelogd'));
  // Een eigen account telt alleen zolang het bestaat en actief is; de rol komt uit de database, niet uit het cookie.
  if (s.gid != null) {
    try {
      const [g] = await q('SELECT naam, rol, email FROM gebruikers WHERE id=$1 AND actief', [s.gid]);
      if (!g) return next(new Fout(401, 'Niet ingelogd'));
      s.naam = g.naam; s.niveau = g.rol; s.email = g.email;
    } catch (e) { return next(e); }
  }
  // Wie is er ingelogd: een eigen account, of het gedeelde beheerwachtwoord (dan "Beheer" met alle rechten).
  req.gebruiker = { id: s.gid ?? null, naam: s.naam || 'Beheer', rol: s.niveau || 'beheerder' };
  // Het e-mailadres (voor de koppeling met het portaal) komt uit de database, nooit uit het cookie; met het gedeelde
  // wachtwoord is er geen. Niet opsombaar: wat de planner over de ingelogde gebruiker teruggeeft blijft zoals het was.
  Object.defineProperty(req.gebruiker, 'email', { value: s.gid != null ? s.email || null : null, enumerable: false });
  next();
}

export function eisBeheerder(req, _res, next) {
  if (req.gebruiker?.rol !== 'beheerder') return next(new Fout(403, 'Alleen een beheerder mag dit wijzigen.'));
  next();
}

/** Wachtwoord opslaan als scrypt-hash met een eigen zout per gebruiker. */
export function hashWachtwoord(wachtwoord) {
  const zout = crypto.randomBytes(16);
  return `${zout.toString('hex')}:${crypto.scryptSync(String(wachtwoord), zout, 64).toString('hex')}`;
}
export function klopWachtwoord(wachtwoord, opgeslagen) {
  const [zout, hash] = String(opgeslagen || '').split(':');
  if (!zout || !hash) return false;
  const proef = crypto.scryptSync(String(wachtwoord), Buffer.from(zout, 'hex'), 64);
  const echt = Buffer.from(hash, 'hex');
  return proef.length === echt.length && crypto.timingSafeEqual(proef, echt);
}

export async function eisMonteur(req, _res, next) {
  const s = lees(req.cookies.monteur);
  if (!s || s.rol !== 'monteur') return next(new Fout(401, 'Niet ingelogd'));
  try {
    const [m] = await q('SELECT naam FROM monteurs WHERE id=$1 AND actief', [s.id]);
    if (!m) return next(new Fout(401, 'Niet ingelogd'));
    req.monteurNaam = m.naam;
  } catch (e) { return next(e); }
  req.monteurId = s.id;
  next();
}

export function eisPortaal(req, _res, next) {
  const sleutel = process.env.PORTAL_API_KEY;
  const gegeven = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!sleutel || !gegeven || !gelijk(gegeven, sleutel)) return next(new Fout(401, 'Ongeldige API-sleutel'));
  next();
}

export const nieuwToken = () => crypto.randomBytes(16).toString('hex');

/** Vangt fouten uit async route-handlers af. */
export const veilig = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Remt raden naar wachtwoorden en pincodes: hooguit `max` pogingen per adres per tijdvenster. */
export function beperk(max = 10, vensterMs = 10 * 60_000) {
  const pogingen = new Map();
  return (req, _res, next) => {
    const nu = Date.now(), sleutel = req.ip || 'onbekend';
    const lijst = (pogingen.get(sleutel) || []).filter(t => nu - t < vensterMs);
    if (lijst.length >= max) return next(new Fout(429, 'Te veel pogingen. Probeer het over een paar minuten opnieuw.'));
    lijst.push(nu);
    pogingen.set(sleutel, lijst);
    if (pogingen.size > 5000) pogingen.clear();
    next();
  };
}
