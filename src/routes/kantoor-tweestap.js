// v2: de tweede stap bij het inloggen van kantoor (src/totp.js). Gemount op /api/beheer, VÓÓR src/routes/beheer.js:
// daar staat beheer.use(eisBeheer), en die zou de inlogstap met de code anders tegenhouden. Daarom heeft hier elke route
// zijn eigen toegangscontrole en is er geen router.use met een controle (die zou alle /api/beheer-verzoeken raken).
//
//   POST /api/beheer/login                     (src/routes/beheer.js) met tweede stap aan: { tweede_stap: true, bewijs }
//   POST /api/beheer/login/code                { bewijs, code } of { bewijs, herstelcode } -> cookie `beheer`
//   GET  /api/beheer/tweestap                  wie ben ik en staat de tweede stap aan (elke kantoorgebruiker)
//   POST /api/beheer/tweestap/start            nieuw geheim: { geheim, otpauth } (nog niet actief)
//   POST /api/beheer/tweestap/bevestig         { code } -> aan; { herstelcodes } worden één keer getoond
//   POST /api/beheer/tweestap/herstelcodes     { wachtwoord } -> nieuwe herstelcodes (de oude vervallen)
//   POST /api/beheer/tweestap/uit              { wachtwoord } -> uit
//   POST /api/beheer/gebruikers/:id/tweestap-herstel   alleen een beheerder: zet de tweede stap van iemand anders uit
// Het gedeelde ADMIN_PASSWORD blijft een noodingang zonder tweede stap (zoals altijd); daarmee is er geen eigen account
// en dus ook geen tweede stap om aan te zetten.
import crypto from 'node:crypto';
import { Router } from 'express';
import { q } from '../db.js';
import { veilig, Fout, eisKantoor, eisBeheer, eisBeheerder, teken, lees, zetCookie, beperk, klopWachtwoord } from '../auth.js';
import { maakGeheim, otpauthAdres, controleer, maakHerstelcodes, gebruikHerstelcode, verberg, onthul } from '../totp.js';

export const kantoorTweestap = Router();

// Het tussenbewijs hoort bij precies deze stand van wachtwoord en geheim: wijzigt een van beide, dan vervalt het.
const stempel = g => crypto.createHash('sha256').update(`${g.wachtwoord_hash}|${g.totp_geheim}`).digest('base64url').slice(0, 16);
const BEWIJS_DAGEN = 5 / 1440; // vijf minuten

/** Kort geldig bewijs dat het wachtwoord klopte; geen sessie. Gebruikt door POST /api/beheer/login. */
export const tussenbewijs = g => teken({ rol: 'tweestap', gid: g.id, s: stempel(g) }, BEWIJS_DAGEN);

const eigenAccount = async req => {
  if (req.gebruiker.id == null) throw new Fout(409, 'Met het gedeelde beheerwachtwoord is er geen eigen account. Log in met je eigen account om de tweede stap in te stellen.');
  const [g] = await q('SELECT * FROM gebruikers WHERE id=$1 AND actief', [req.gebruiker.id]);
  if (!g) throw new Fout(401, 'Niet ingelogd');
  return g;
};

kantoorTweestap.post('/login/code', beperk(), veilig(async (req, res) => {
  const b = lees(req.body?.bewijs);
  const verlopen = new Fout(401, 'De inlogpoging is verlopen. Log opnieuw in.');
  if (!b || b.rol !== 'tweestap') throw verlopen;
  const [g] = await q('SELECT * FROM gebruikers WHERE id=$1 AND actief AND totp_actief', [b.gid]);
  if (!g || stempel(g) !== b.s) throw verlopen;
  const fout = new Fout(401, req.body?.herstelcode ? 'Deze herstelcode klopt niet of is al gebruikt.' : 'De code klopt niet. Probeer de volgende code uit de app.');
  if (req.body.herstelcode) {
    const over = gebruikHerstelcode(g.herstelcodes, req.body.herstelcode);
    if (!over) throw fout;
    // Alleen als er intussen niets aan de codes is veranderd: twee keer dezelfde herstelcode tegelijk werkt niet.
    const [ok] = await q('UPDATE gebruikers SET herstelcodes=$2 WHERE id=$1 AND herstelcodes=$3 RETURNING id', [g.id, over, g.herstelcodes]);
    if (!ok) throw fout;
  } else {
    const geheim = onthul(g.totp_geheim);
    if (!geheim) throw new Fout(409, 'De tweede stap van dit account werkt niet meer. Log in met een herstelcode of vraag een beheerder hem te herstellen.');
    const c = controleer(geheim, req.body.code, { laatsteStap: g.totp_laatste_stap });
    if (!c.ok) throw fout;
    const [ok] = await q('UPDATE gebruikers SET totp_laatste_stap=$2 WHERE id=$1 AND (totp_laatste_stap IS NULL OR totp_laatste_stap < $2) RETURNING id', [g.id, c.stap]);
    if (!ok) throw fout;
  }
  await q('UPDATE gebruikers SET laatst_ingelogd=now() WHERE id=$1', [g.id]);
  zetCookie(req, res, 'beheer', teken({ rol: 'beheer', gid: g.id, naam: g.naam, niveau: g.rol }, 7), 7);
  const [{ n }] = await q('SELECT cardinality(herstelcodes) AS n FROM gebruikers WHERE id=$1', [g.id]);
  res.json({ ok: true, naam: g.naam, rol: g.rol, herstelcodes_over: n });
}));

kantoorTweestap.get('/tweestap', eisKantoor, veilig(async (req, res) => {
  const [g] = req.gebruiker.id == null ? [] : await q('SELECT totp_actief, cardinality(herstelcodes) AS n FROM gebruikers WHERE id=$1', [req.gebruiker.id]);
  res.json({ naam: req.gebruiker.naam, rol: req.gebruiker.rol, eigen_account: req.gebruiker.id != null, actief: !!g?.totp_actief, herstelcodes_over: g?.n ?? 0 });
}));

kantoorTweestap.post('/tweestap/start', eisKantoor, veilig(async (req, res) => {
  const g = await eigenAccount(req);
  if (g.totp_actief) throw new Fout(409, 'De tweede stap staat al aan. Zet hem eerst uit om een nieuwe app te koppelen.');
  const geheim = maakGeheim();
  await q('UPDATE gebruikers SET totp_geheim=$2, totp_actief=false, totp_laatste_stap=NULL, herstelcodes=$3 WHERE id=$1', [g.id, verberg(geheim), []]);
  res.json({ geheim, otpauth: otpauthAdres({ geheim, account: g.email }) });
}));

kantoorTweestap.post('/tweestap/bevestig', eisKantoor, beperk(), veilig(async (req, res) => {
  const g = await eigenAccount(req);
  if (g.totp_actief) throw new Fout(409, 'De tweede stap staat al aan.');
  const geheim = onthul(g.totp_geheim);
  if (!geheim) throw new Fout(409, 'Begin opnieuw: vraag eerst een nieuw geheim op.');
  const c = controleer(geheim, req.body?.code);
  if (!c.ok) throw new Fout(400, 'De code klopt niet. Staat de klok van je telefoon goed?');
  const { codes, hashes } = maakHerstelcodes();
  await q('UPDATE gebruikers SET totp_actief=true, totp_laatste_stap=$2, herstelcodes=$3 WHERE id=$1', [g.id, c.stap, hashes]);
  res.json({ ok: true, herstelcodes: codes });
}));

kantoorTweestap.post('/tweestap/herstelcodes', eisKantoor, beperk(), veilig(async (req, res) => {
  const g = await eigenAccount(req);
  if (!g.totp_actief) throw new Fout(409, 'De tweede stap staat niet aan.');
  if (!klopWachtwoord(req.body?.wachtwoord, g.wachtwoord_hash)) throw new Fout(401, 'Wachtwoord klopt niet');
  const { codes, hashes } = maakHerstelcodes();
  await q('UPDATE gebruikers SET herstelcodes=$2 WHERE id=$1', [g.id, hashes]);
  res.json({ ok: true, herstelcodes: codes });
}));

kantoorTweestap.post('/tweestap/uit', eisKantoor, beperk(), veilig(async (req, res) => {
  const g = await eigenAccount(req);
  if (!klopWachtwoord(req.body?.wachtwoord, g.wachtwoord_hash)) throw new Fout(401, 'Wachtwoord klopt niet');
  await q('UPDATE gebruikers SET totp_geheim=NULL, totp_actief=false, totp_laatste_stap=NULL, herstelcodes=$2 WHERE id=$1', [g.id, []]);
  res.json({ ok: true });
}));

kantoorTweestap.post('/gebruikers/:id/tweestap-herstel', eisBeheer, eisBeheerder, veilig(async (req, res) => {
  const [g] = await q('UPDATE gebruikers SET totp_geheim=NULL, totp_actief=false, totp_laatste_stap=NULL, herstelcodes=$2 WHERE id=$1 RETURNING id', [Number(req.params.id) || 0, []]);
  if (!g) throw new Fout(404, 'Gebruiker niet gevonden');
  res.json({ ok: true });
}));
