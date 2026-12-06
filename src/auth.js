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
    if (i <= 0) continue;
    // Een cookie dat niet te ontcijferen is (bv. 'a=%') slaan we over; het mag geen foutmelding voor de hele site geven.
    try { req.cookies[deel.slice(0, i).trim()] = decodeURIComponent(deel.slice(i + 1).trim()); } catch { /* overslaan */ }
  }
  next();
}

export function zetCookie(req, res, naam, waarde, dagen) {
  const veilig = req.secure ? '; Secure' : '';
  res.append('Set-Cookie', `${naam}=${encodeURIComponent(waarde)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.round(dagen * 86400)}${veilig}`);
}

/**
 * Merkt een middleware als toegangscontrole. De bewaker voor routes (test/routes-toegang.test.js) herkent een route als
 * beschermd doordat er een functie met dit merk vóór staat. Elke nieuwe controle krijgt dit merk.
 */
export const TOEGANG = Symbol.for('imjf.toegang');
export const merkToegang = (fn, wat) => Object.assign(fn, { [TOEGANG]: wat });

/**
 * Een route die bewust voor iedereen open staat, met de reden erbij: router.get('/postcode', openbaar('formulier: postcode
 * controleren'), ...). De bewaker voor routes accepteert zo'n route alleen met een reden en somt ze allemaal op. Gebruik
 * het niet onder /api/beheer, /api/werkplaats of /api/monteur (daar weigert de bewaker het), en zet er bij iets dat
 * schrijft of zoekt een rem op (beperk). Doet zelf niets.
 */
export const OPENBAAR = Symbol.for('imjf.openbaar');
export function openbaar(reden) {
  if (!String(reden || '').trim()) throw new Error('openbaar(): geef de reden waarom deze route voor iedereen open staat');
  return Object.assign(function openbareRoute(_req, _res, next) { next(); }, { [OPENBAAR]: String(reden).trim() });
}

/** De rollen van kantoorgebruikers. `werkplaats` mag alleen het werkplaatsbord en wat daarbij hoort. */
export const KANTOORROLLEN = ['beheerder', 'planner', 'werkplaats'];

/**
 * Elke ingelogde kantoorgebruiker, welke rol ook (cookie `beheer`). Zet req.gebruiker = { id, naam, rol } (+ email,
 * niet opsombaar). Gebruik dit alleen samen met eisRol(...) of voor wat iedere kantoorgebruiker mag (de eigen tweede stap).
 */
export const eisKantoor = merkToegang(async function eisKantoor(req, _res, next) {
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
}, 'kantoor');

/** Kantoor met de rol beheerder of planner: het planbord en het beheer (/api/beheer). De rol werkplaats komt hier niet in. */
export const eisBeheer = merkToegang(function eisBeheer(req, res, next) {
  eisKantoor(req, res, fout => {
    if (fout) return next(fout);
    if (req.gebruiker.rol === 'werkplaats') return next(new Fout(403, 'Dit account is alleen voor de werkplaats.'));
    next();
  });
}, 'beheer');

/**
 * Eist een van de gegeven rollen van de ingelogde kantoorgebruiker. Zet eisKantoor of eisBeheer ervoor, bv.
 * router.use(eisKantoor, eisRol('beheerder', 'planner', 'werkplaats')).
 */
export function eisRol(...rollen) {
  if (!rollen.length || rollen.some(r => !KANTOORROLLEN.includes(r))) throw new Error(`eisRol: onbekende rol in ${rollen.join(', ')}`);
  return merkToegang(function eisRolCheck(req, _res, next) {
    if (!req.gebruiker) return next(new Fout(401, 'Niet ingelogd'));
    if (!rollen.includes(req.gebruiker.rol)) return next(new Fout(403, 'Je hebt geen toegang tot dit onderdeel.'));
    next();
  }, `rol:${rollen.join(',')}`);
}

export const eisBeheerder = merkToegang(function eisBeheerder(req, _res, next) {
  if (req.gebruiker?.rol !== 'beheerder') return next(new Fout(403, 'Alleen een beheerder mag dit wijzigen.'));
  next();
}, 'rol:beheerder');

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

export const eisMonteur = merkToegang(async function eisMonteur(req, _res, next) {
  const s = lees(req.cookies.monteur);
  if (!s || s.rol !== 'monteur') return next(new Fout(401, 'Niet ingelogd'));
  try {
    const [m] = await q('SELECT naam FROM monteurs WHERE id=$1 AND actief', [s.id]);
    if (!m) return next(new Fout(401, 'Niet ingelogd'));
    req.monteurNaam = m.naam;
  } catch (e) { return next(e); }
  req.monteurId = s.id;
  next();
}, 'monteur');

export const eisPortaal = merkToegang(function eisPortaal(req, _res, next) {
  const sleutel = process.env.PORTAL_API_KEY;
  const gegeven = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!sleutel || !gegeven || !gelijk(gegeven, sleutel)) return next(new Fout(401, 'Ongeldige API-sleutel'));
  next();
}, 'api-sleutel');

export const nieuwToken = () => crypto.randomBytes(16).toString('hex');

/** Vangt fouten uit async route-handlers af. */
export const veilig = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * Het adres waarop een rem telt. IPv6: het netwerk (/64), niet het losse adres; wie een IPv6-aansluiting heeft, heeft er
 * miljarden en zou anders voor elk verzoek een verse teller krijgen. IPv4 (ook als ::ffff:1.2.3.4): het hele adres.
 */
export function ipSleutel(req) {
  const ip = String(req.ip || 'onbekend').toLowerCase();
  const v4 = ip.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) return v4[1];
  if (!ip.includes(':')) return ip;
  // Uitschrijven tot acht groepen en de eerste vier houden.
  const [links, rechts = ''] = ip.split('::');
  const l = links ? links.split(':') : [], r = rechts ? rechts.split(':') : [];
  const groepen = ip.includes('::') ? [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r] : l;
  return groepen.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/**
 * Een teller per sleutel over een tijdvenster, in het geheugen. `tel(sleutel)` geeft false als de grens al bereikt is.
 * Raakt de lijst vol, dan gaan eerst de verlopen sleutels weg en daarna de oudste; nooit alles tegelijk (anders kan iemand
 * met veel adressen de tellers van anderen wissen).
 */
export function maakTeller(max, vensterMs, { grens = 20_000 } = {}) {
  const pogingen = new Map();
  const ruimOp = nu => {
    for (const [k, lijst] of pogingen) if (!lijst.length || nu - lijst.at(-1) >= vensterMs) pogingen.delete(k);
    for (const k of pogingen.keys()) { if (pogingen.size <= grens) break; pogingen.delete(k); }
  };
  const lijstVan = (sleutel, nu) => (pogingen.get(sleutel) || []).filter(t => nu - t < vensterMs);
  return {
    vol: sleutel => lijstVan(sleutel, Date.now()).length >= max,
    tel(sleutel) {
      const nu = Date.now(), lijst = lijstVan(sleutel, nu);
      if (lijst.length >= max) return false;
      lijst.push(nu);
      pogingen.delete(sleutel); pogingen.set(sleutel, lijst); // achteraan: de oudste staat vooraan
      if (pogingen.size > grens) ruimOp(nu);
      return true;
    },
    wis: sleutel => pogingen.delete(sleutel),
  };
}

/** Remt raden naar wachtwoorden en pincodes: hooguit `max` pogingen per adres (ipSleutel) per tijdvenster. */
export function beperk(max = 10, vensterMs = 10 * 60_000) {
  const teller = maakTeller(max, vensterMs);
  return (req, _res, next) => {
    if (!teller.tel(ipSleutel(req))) return next(new Fout(429, 'Te veel pogingen. Probeer het over een paar minuten opnieuw.'));
    next();
  };
}

/**
 * Houdt verzoeken van een andere website tegen (CSRF). De sessie zit in een cookie met SameSite=Lax; dat houdt vreemde
 * sites tegen, maar niet een andere site onder hetzelfde domein (een subdomein telt als dezelfde site). Daarom: een
 * verzoek dat iets wijzigt en uit een browser komt, moet van onze eigen pagina's komen. Een browser zegt dat zelf met
 * de koppen Origin en Sec-Fetch-Site; een programma dat geen browser is (het portaal met zijn sleutel, een test) stuurt
 * die niet en wordt niet geraakt.
 */
export function eigenHerkomst(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const herkomst = req.get('origin'), site = req.get('sec-fetch-site');
  if (!herkomst && !site) return next();
  // Vergelijken op de naam van de site (met poort), niet op http of https: achter een tussenstation (Cloudflare, een
  // proxy) weet de planner niet altijd zeker over welke van de twee het verzoek binnenkwam.
  const eigen = new Set([String(req.get('host') || '').toLowerCase()]);
  try { if (process.env.BASE_URL) eigen.add(new URL(process.env.BASE_URL).host.toLowerCase()); } catch { /* geen geldige BASE_URL */ }
  let gastheer = null;
  try { if (herkomst) gastheer = new URL(herkomst).host.toLowerCase(); } catch { /* 'null' of onzin: geweigerd */ }
  const goed = herkomst ? !!gastheer && eigen.has(gastheer) : site === 'same-origin' || site === 'none';
  next(goed ? undefined : new Fout(403, 'Dit verzoek komt niet van onze eigen pagina en is geweigerd.'));
}
