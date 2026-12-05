// v2: het klantaccount. Gemount op /api/account (src/server.js); de schermen staan in public/account/.
//
// TOEGANG: alles wat met inloggen te maken heeft (inloggen, account maken, bevestigen, wachtwoord vergeten, inloggen per
// link, e-mailadres bevestigen, uitloggen) is openbaar en staat BOVEN de regel met eisKlant, elk met openbaar('reden') en
// een rem. Al het andere staat eronder en krijgt de klant uit de sessie: req.klant.id. Een klant-id uit het verzoek wordt
// nooit gebruikt; een aanvraag, fiets, bijlage of garantieaanvraag van een ander geeft 404.
//
// Account maken, en waarom het zo gaat (niemand kan inloggen voordat het e-mailadres is bevestigd):
//   - Nieuw e-mailadres: de klant wordt gemaakt met het gekozen wachtwoord; bevestigen gaat met de link uit de mail
//     ÉN het wachtwoord. Zo kan iemand die een account maakt op andermans adres er later nooit in, ook niet als de
//     eigenaar van het adres op de link klikt.
//   - Er is al een klant met dit adres zonder wachtwoord (eerdere aanvraag zonder account): het wachtwoord uit het
//     formulier wordt NIET bewaard; de mail bevat een link om het adres te bevestigen en een wachtwoord te kiezen. Pas
//     daarna ziet de klant zijn eerdere aanvragen.
//   - Er is al een account: de mail zegt dat, met een link om een nieuw wachtwoord te kiezen.
//   In alle gevallen hetzelfde antwoord, na (minstens) dezelfde tijd; de mail gaat op de achtergrond.
//
// Eigen SQL (de kern heeft hier nog geen functie voor): een aanvraag van deze klant op nummer, de fietsen met hun
// aanvragen, garantieaanvragen (lijst, aanmaken, bijlagen), abonnementen lezen, het e-mailadres wijzigen, en een
// melding voor kantoor bij een verzoek om het account te verwijderen.
import crypto from 'node:crypto';
import { Router } from 'express';
import { q } from '../db.js';
import { veilig, Fout, openbaar, beperk, teken, lees, hashWachtwoord } from '../auth.js';
import {
  eisKlant, beperkInloggen, controleerWachtwoord, controleerNieuwWachtwoord, zetWachtwoord, accountBijEmail, maakCode,
  gebruikCode, logIn, logUit, stuurAccountMail, CODE_MINUTEN, magMailNaar, vervalCodes, heeftSessie,
} from '../accounts.js';
import { klantBijId, klantBijEmail, vindOfMaakKlant, wijzigKlant, fietsenVan, maakFiets, wijzigFiets, geldigEmail, schoonEmail, schoonPostcode, bevatLink } from '../klanten.js';
import { lijstAanvragen, aanvraagDetails, zetStatus, schrijfLog } from '../aanvragen.js';
import { bewaarBijlage, haalBijlage, verwijderBijlage, ontvangUpload, stuurBestand, bestandsnaamUit } from '../opslag.js';
import { basisUrl } from '../berichten.js';
import { nuMoment } from '../tijd.js';

export const account = Router();

// ---- Hulpjes ---------------------------------------------------------------------------------------------
const taalVan = req => (req.klant?.taal || (req.body?.taal === 'en' || req.query?.taal === 'en' ? 'en' : 'nl')) === 'en' ? 'en' : 'nl';
const T = (req, nl, en) => (taalVan(req) === 'en' ? en : nl);
const tekst = (v, max) => (v == null ? '' : String(v).trim().slice(0, max + 1));
const wacht = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
/** Op de achtergrond, zodat de duur van het antwoord niet verraadt of er een mail is gestuurd. */
const opAchtergrond = fn => { setImmediate(() => Promise.resolve().then(fn).catch(e => console.error('Accountmail op de achtergrond mislukt:', e.message))); };
const link = (pad, code) => `${basisUrl()}/account/${pad}?code=${encodeURIComponent(code)}`;
const ONDER = { nl: '\n\nGroet,\nIkMaakJeFiets', en: '\n\nKind regards,\nIkMaakJeFiets' };
const NIET_JIJ = { nl: '\n\nHeb je dit niet zelf gevraagd? Dan kun je deze mail negeren.', en: "\n\nDidn't ask for this? Then you can ignore this email." };

function controleerWachtwoordInvoer(req, w) {
  const s = String(w ?? '');
  if (s.length < 10) throw new Fout(400, T(req, 'Kies een wachtwoord van minstens 10 tekens.', 'Choose a password of at least 10 characters.'));
  if (s.length > 200) throw new Fout(400, T(req, 'Dit wachtwoord is te lang.', 'This password is too long.'));
  return controleerNieuwWachtwoord(s);
}
function controleerEmail(req, e) {
  const m = schoonEmail(e);
  if (!geldigEmail(m)) throw new Fout(400, T(req, 'Vul een geldig e-mailadres in.', 'Enter a valid email address.'));
  return m;
}
const geldigeCode = c => /^[A-Za-z0-9_-]{20,64}$/.test(String(c || ''));

// De mails over het account, in de taal van de klant.
const MAILS = {
  bevestigen: (taal, code) => taal === 'en'
    ? ['Confirm your email address', `Welcome to IkMaakJeFiets! Confirm your email address to activate your account:\n\n${link('bevestigen', code)}\n\nOr enter this code: ${code}\n\nThe link is valid for 48 hours. You'll be asked for the password you just chose.`]
    : ['Bevestig je e-mailadres', `Welkom bij IkMaakJeFiets! Bevestig je e-mailadres om je account te activeren:\n\n${link('bevestigen', code)}\n\nOf vul deze code in: ${code}\n\nDe link is 48 uur geldig. We vragen je dan om het wachtwoord dat je net hebt gekozen.`],
  kiezen: (taal, code) => taal === 'en'
    ? ['Activate your account', `You've used IkMaakJeFiets before with this email address. Confirm that it's you and choose a password:\n\n${link('wachtwoord-kiezen', code)}\n\nOr enter this code: ${code}\n\nAfterwards you'll also see your earlier repairs in your account. The link is valid for 48 hours.`]
    : ['Activeer je account', `Je hebt al eerder iets bij IkMaakJeFiets aangevraagd met dit e-mailadres. Bevestig dat jij het bent en kies je wachtwoord:\n\n${link('wachtwoord-kiezen', code)}\n\nOf vul deze code in: ${code}\n\nDaarna zie je in je account ook je eerdere reparaties. De link is 48 uur geldig.`],
  bestaat: (taal, code) => taal === 'en'
    ? ['You already have an account', `Someone (probably you) tried to create an account with this email address, but you already have one. Log in at ${basisUrl()}/account\n\nForgot your password? Choose a new one here (valid for 60 minutes):\n${link('nieuw-wachtwoord', code)}`]
    : ['Je hebt al een account', `Iemand (waarschijnlijk jij) probeerde een account te maken met dit e-mailadres, maar je hebt er al een. Log in op ${basisUrl()}/account\n\nWachtwoord vergeten? Kies hier een nieuw (60 minuten geldig):\n${link('nieuw-wachtwoord', code)}`],
  vergeten: (taal, code) => taal === 'en'
    ? ['Choose a new password', `Choose a new password for your IkMaakJeFiets account:\n\n${link('nieuw-wachtwoord', code)}\n\nOr enter this code: ${code}\n\nThe link is valid for 60 minutes.`]
    : ['Kies een nieuw wachtwoord', `Kies een nieuw wachtwoord voor je account bij IkMaakJeFiets:\n\n${link('nieuw-wachtwoord', code)}\n\nOf vul deze code in: ${code}\n\nDe link is 60 minuten geldig.`],
  inloggen: (taal, code) => taal === 'en'
    ? ['Your login link', `Log in to IkMaakJeFiets without a password:\n\n${link('inloggen-link', code)}\n\nOr enter this code: ${code}\n\nThe link is valid for 15 minutes and works once.`]
    : ['Je link om in te loggen', `Log in bij IkMaakJeFiets zonder wachtwoord:\n\n${link('inloggen-link', code)}\n\nOf vul deze code in: ${code}\n\nDe link is 15 minuten geldig en werkt één keer.`],
  emailwissel: (taal, url) => taal === 'en'
    ? ['Confirm your new email address', `You asked to use this email address for your IkMaakJeFiets account. Confirm it here:\n\n${url}\n\nThe link is valid for 48 hours. Until then your old address stays in use.`]
    : ['Bevestig je nieuwe e-mailadres', `Je wilt dit e-mailadres gebruiken voor je account bij IkMaakJeFiets. Bevestig het hier:\n\n${url}\n\nDe link is 48 uur geldig. Tot die tijd blijft je oude adres in gebruik.`],
  emailGewijzigd: taal => taal === 'en'
    ? ['Your email address has changed', 'The email address of your IkMaakJeFiets account has just been changed. From now on we\'ll email you at your new address.\n\nWasn\'t this you? Contact us right away.']
    : ['Je e-mailadres is gewijzigd', 'Het e-mailadres van je account bij IkMaakJeFiets is zojuist gewijzigd. We mailen je voortaan op je nieuwe adres.\n\nWas jij dit niet? Neem dan meteen contact met ons op.'],
};
async function mail(aan, taal, soort, ...arg) {
  // Hooguit vijf mails van één soort per uur naar één adres; daarboven doen we alsof (het antwoord aan de aanvrager blijft gelijk).
  if (!magMailNaar(`account-${soort}`, aan)) return 'niet verzonden (te veel mails naar dit adres)';
  const [onderwerp, inhoud] = MAILS[soort](taal, ...arg);
  const extra = ['emailGewijzigd'].includes(soort) ? '' : NIET_JIJ[taal];
  const metTaal = inhoud.replace(/(\/account\/[a-z-]+\?code=[A-Za-z0-9_%-]+)/g, `$1&taal=${taal === 'en' ? 'en' : 'nl'}`);
  return stuurAccountMail({ aan, onderwerp, tekst: metTaal + extra + ONDER[taal], taal });
}

// ---- Openbaar: inloggen en alles eromheen -------------------------------------------------------------
account.post('/inloggen', openbaar('klant logt in met e-mail en wachtwoord'), beperkInloggen(), veilig(async (req, res) => {
  const wie = await controleerWachtwoord('klant', req.body?.email, req.body?.wachtwoord);
  if (!wie) throw new Fout(401, T(req, 'E-mailadres of wachtwoord klopt niet.', 'Email address or password is incorrect.'));
  const k = await klantBijId(wie.id);
  if (!k.email_bevestigd_op) {
    // Alleen wie het goede wachtwoord heeft, hoort dat het adres nog niet is bevestigd; hij krijgt een nieuwe link.
    const code = await maakCode('klant', k.id, 'email_bevestigen');
    opAchtergrond(() => mail(k.email, k.taal, 'bevestigen', code));
    return res.status(403).json({ fout: T(req, 'Bevestig eerst je e-mailadres. We hebben je net een nieuwe link gestuurd.', 'Please confirm your email address first. We have just sent you a new link.'), onbevestigd: true });
  }
  await logIn(req, res, 'klant', k.id);
  res.json({ ok: true, taal: k.taal });
}));

account.post('/registreren', openbaar('klant maakt een account'), beperk(8), veilig(async (req, res) => {
  const begin = Date.now();
  const email = controleerEmail(req, req.body?.email);
  const naam = tekst(req.body?.naam, 200);
  if (!naam) throw new Fout(400, T(req, 'Vul je naam in.', 'Enter your name.'));
  if (naam.length > 200) throw new Fout(400, T(req, 'Deze naam is te lang.', 'This name is too long.'));
  if (bevatLink(naam)) throw new Fout(400, T(req, 'Vul bij je naam geen webadres in.', 'Please do not put a web address in your name.'));
  const wachtwoord = controleerWachtwoordInvoer(req, req.body?.wachtwoord);
  const taal = taalVan(req);

  const [bestaand] = await q('SELECT id, taal, wachtwoord_hash, email_bevestigd_op FROM klanten WHERE organisatie_id=1 AND email=$1 AND actief', [email]);
  if (!bestaand) {
    const k = await vindOfMaakKlant({ email, naam, taal });
    await zetWachtwoord('klant', k.id, wachtwoord);
    const code = await maakCode('klant', k.id, 'email_bevestigen');
    opAchtergrond(() => mail(email, taal, 'bevestigen', code));
  } else if (!bestaand.wachtwoord_hash) {
    // Een klant van eerder, zonder account. Het wachtwoord uit dit formulier telt niet: de eigenaar van het adres kiest het.
    hashWachtwoord(wachtwoord); // even veel rekenwerk als hierboven
    const code = await maakCode('klant', bestaand.id, 'email_bevestigen');
    opAchtergrond(() => mail(email, bestaand.taal, 'kiezen', code));
  } else if (!bestaand.email_bevestigd_op) {
    // Een account dat nooit is bevestigd: opnieuw beginnen met dit wachtwoord (bevestigen vraagt het wachtwoord, dus
    // wie andermans adres invult komt er alsnog niet in).
    await zetWachtwoord('klant', bestaand.id, wachtwoord);
    const code = await maakCode('klant', bestaand.id, 'email_bevestigen');
    opAchtergrond(() => mail(email, bestaand.taal, 'bevestigen', code));
  } else {
    hashWachtwoord(wachtwoord);
    const code = await maakCode('klant', bestaand.id, 'wachtwoord_vergeten');
    opAchtergrond(() => mail(email, bestaand.taal, 'bestaat', code));
  }
  await wacht(400 - (Date.now() - begin));
  res.json({ ok: true });
}));

/** Bevestigen van een nieuw account: de code uit de mail plus e-mail en wachtwoord. */
account.post('/bevestigen', openbaar('klant bevestigt zijn e-mailadres met de code uit de mail'), beperkInloggen(), veilig(async (req, res) => {
  if (!geldigeCode(req.body?.code)) throw new Fout(400, T(req, 'Deze code klopt niet.', 'This code is not valid.'));
  const wie = await controleerWachtwoord('klant', req.body?.email, req.body?.wachtwoord);
  if (!wie) throw new Fout(401, T(req, 'E-mailadres of wachtwoord klopt niet.', 'Email address or password is incorrect.'));
  const uit = await gebruikCode('email_bevestigen', req.body.code, { behoudWachtwoord: true }); // het wachtwoord is hierboven gecontroleerd
  if (!uit || uit.soort !== 'klant' || uit.id !== wie.id) {
    const k = await klantBijId(wie.id);
    if (k.email_bevestigd_op) { await logIn(req, res, 'klant', k.id); return res.json({ ok: true, al: true, taal: k.taal }); }
    throw new Fout(400, T(req, 'Deze link is verlopen of al gebruikt. Log in, dan sturen we je een nieuwe.', 'This link has expired or was already used. Log in and we will send you a new one.'));
  }
  const k = await klantBijId(wie.id);
  await logIn(req, res, 'klant', k.id);
  res.json({ ok: true, taal: k.taal });
}));

/** Een wachtwoord kiezen met een code uit de mail: na "wachtwoord vergeten", of als klant van eerder die een account maakt. */
account.post('/wachtwoord-kiezen', openbaar('klant kiest een wachtwoord met de code uit de mail'), beperkInloggen(), veilig(async (req, res) => {
  const doel = req.body?.soort === 'vergeten' ? 'wachtwoord_vergeten' : 'email_bevestigen';
  if (!geldigeCode(req.body?.code)) throw new Fout(400, T(req, 'Deze code klopt niet.', 'This code is not valid.'));
  const wachtwoord = controleerWachtwoordInvoer(req, req.body?.wachtwoord); // eerst controleren: een fout kost de code niet
  const uit = await gebruikCode(doel, req.body.code);
  if (!uit || uit.soort !== 'klant') throw new Fout(400, T(req, 'Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.', 'This link has expired or was already used. Please request a new one.'));
  await zetWachtwoord('klant', uit.id, wachtwoord);
  await logIn(req, res, 'klant', uit.id);
  const k = await klantBijId(uit.id);
  res.json({ ok: true, taal: k.taal });
}));

account.post('/wachtwoord-vergeten', openbaar('klant vraagt een link om een nieuw wachtwoord te kiezen'), beperk(6), veilig(async (req, res) => {
  const begin = Date.now();
  const email = controleerEmail(req, req.body?.email);
  const wie = await accountBijEmail('klant', email);
  if (wie) {
    const k = await klantBijId(wie.id);
    const code = await maakCode('klant', wie.id, 'wachtwoord_vergeten');
    opAchtergrond(() => mail(email, k.taal, 'vergeten', code));
  }
  await wacht(300 - (Date.now() - begin));
  res.json({ ok: true });
}));

account.post('/inloglink', openbaar('klant vraagt een link om zonder wachtwoord in te loggen'), beperk(6), veilig(async (req, res) => {
  const begin = Date.now();
  const email = controleerEmail(req, req.body?.email);
  const wie = await accountBijEmail('klant', email);
  if (wie) {
    const k = await klantBijId(wie.id);
    const code = await maakCode('klant', wie.id, 'inloggen');
    opAchtergrond(() => mail(email, k.taal, 'inloggen', code));
  }
  await wacht(300 - (Date.now() - begin));
  res.json({ ok: true });
}));

account.post('/inloglink/gebruik', openbaar('klant logt in met de link uit de mail'), beperkInloggen(), veilig(async (req, res) => {
  const uit = geldigeCode(req.body?.code) ? await gebruikCode('inloggen', req.body.code) : null;
  if (!uit || uit.soort !== 'klant') throw new Fout(400, T(req, 'Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.', 'This link has expired or was already used. Please request a new one.'));
  await logIn(req, res, 'klant', uit.id);
  const k = await klantBijId(uit.id);
  res.json({ ok: true, taal: k.taal });
}));

const codeHash = c => crypto.createHash('sha256').update(String(c)).digest('base64url').slice(0, 16);

/** Een nieuw e-mailadres bevestigen: de eenmalige code plus een ondertekend bewijs met het nieuwe adres erin. */
account.post('/email-bevestigen', openbaar('klant bevestigt zijn nieuwe e-mailadres met de link uit de mail'), beperkInloggen(), veilig(async (req, res) => {
  const bewijs = lees(String(req.body?.t || ''));
  const code = String(req.body?.code || '');
  const verlopen = T(req, 'Deze link is verlopen of al gebruikt. Vraag in je account opnieuw om je e-mailadres te wijzigen.', 'This link has expired or was already used. Please request the change again in your account.');
  if (!bewijs || bewijs.rol !== 'emailwissel' || !geldigeCode(code) || bewijs.h !== codeHash(code)) throw new Fout(400, verlopen);
  const ander = await klantBijEmail(bewijs.email);
  if (ander && ander.id !== bewijs.id) throw new Fout(409, T(req, 'Dit e-mailadres hoort al bij een ander account.', 'This email address already belongs to another account.'));
  const uit = await gebruikCode('email_bevestigen', code);
  if (!uit || uit.soort !== 'klant' || uit.id !== bewijs.id) throw new Fout(400, verlopen);
  const oud = await klantBijId(bewijs.id);
  const wasIngelogd = await heeftSessie(req, 'klant', bewijs.id);
  try {
    await q('UPDATE klanten SET email=$2, bijgewerkt_op=$3 WHERE id=$1', [bewijs.id, bewijs.email, nuMoment()]);
  } catch (e) {
    if (e.code === '23505') throw new Fout(409, T(req, 'Dit e-mailadres hoort al bij een ander account.', 'This email address already belongs to another account.'));
    throw e;
  }
  // Een ander adres: links die nog in de oude mailbox staan vervallen, en elke sessie ook (het adres zit in het stempel
  // van het cookie). Wie dit in zijn eigen ingelogde browser doet, blijft ingelogd.
  await vervalCodes('klant', bewijs.id);
  if (wasIngelogd) await logIn(req, res, 'klant', bewijs.id);
  if (oud?.email && oud.email !== bewijs.email) opAchtergrond(() => mail(oud.email, oud.taal, 'emailGewijzigd'));
  res.json({ ok: true, email: bewijs.email });
}));

/** Is er een geldige sessie? Altijd 200 (zodat het scherm zonder foutmelding kan kiezen tussen inloggen en het account). */
account.get('/sessie', openbaar('scherm vraagt of de klant is ingelogd; geeft alleen ja of nee'), beperk(120, 60_000), (req, res, next) => {
  eisKlant(req, res, fout => {
    if (fout && fout.status !== 401) return next(fout);
    res.json({ ingelogd: !fout });
  });
});

account.post('/uitloggen', openbaar('uitloggen wist alleen het eigen cookie'), beperk(30), (req, res) => {
  logUit(req, res, 'klant');
  res.json({ ok: true });
});

// ---- Alleen voor de ingelogde klant ------------------------------------------------------------------
account.use(eisKlant);

// ---- Mijn gegevens ----
const ABO_VELDEN = 'id, plan, status, bron, sinds, tot';
account.get('/ik', veilig(async (req, res) => {
  const k = await klantBijId(req.klant.id);
  const abonnementen = await q(`SELECT ${ABO_VELDEN} FROM abonnementen WHERE klant_id=$1 ORDER BY (status='actief') DESC, id DESC`, [k.id]);
  const [verzoek] = await q(`SELECT aangemaakt_op FROM meldingen WHERE rol='klant' AND tekst LIKE $1 AND afgehandeld_op IS NULL ORDER BY id DESC LIMIT 1`, [`Verzoek om account te verwijderen: klant #${k.id} %`]);
  res.json({
    id: k.id, naam: k.naam, email: k.email, telefoon: k.telefoon, straat: k.straat, huisnummer: k.huisnummer, postcode: k.postcode, plaats: k.plaats,
    taal: k.taal, whatsapp_toestemming: k.whatsapp_toestemming, heeft_wachtwoord: !!k.wachtwoord_hash, zakelijk: k.zakelijk, bedrijfsnaam: k.bedrijfsnaam,
    abonnementen, verwijderverzoek_op: verzoek?.aangemaakt_op ?? null,
  });
}));

account.post('/ik', beperk(30), veilig(async (req, res) => {
  const b = req.body || {}, velden = {};
  if (b.naam !== undefined) {
    const n = tekst(b.naam, 200);
    if (!n) throw new Fout(400, T(req, 'Vul je naam in.', 'Enter your name.'));
    if (n.length > 200) throw new Fout(400, T(req, 'Deze naam is te lang.', 'This name is too long.'));
    velden.naam = n;
  }
  if (b.telefoon !== undefined) {
    const t = tekst(b.telefoon, 40);
    if (t && (!/^[+0-9 ()-]{6,40}$/.test(t) || t.replace(/\D/g, '').length < 6)) throw new Fout(400, T(req, 'Vul een geldig telefoonnummer in.', 'Enter a valid phone number.'));
    velden.telefoon = t;
  }
  const adres = ['straat', 'huisnummer', 'postcode', 'plaats'];
  if (adres.some(k => b[k] !== undefined)) {
    const s = tekst(b.straat, 200), hn = tekst(b.huisnummer, 20), pc = schoonPostcode(b.postcode), pl = tekst(b.plaats, 120);
    if (s.length > 200 || hn.length > 20 || pl.length > 120) throw new Fout(400, T(req, 'Een van de adresvelden is te lang.', 'One of the address fields is too long.'));
    if (pc && !/^\d{4}[A-Z]{2}$/.test(pc)) throw new Fout(400, T(req, 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.', 'Enter a valid Dutch postcode, for example 1012 AB.'));
    Object.assign(velden, { straat: s, huisnummer: hn, postcode: pc, plaats: pl, lat: null, lon: null }); // de oude plek klopt niet meer
  }
  if (b.taal !== undefined) velden.taal = b.taal === 'en' ? 'en' : 'nl';
  if (b.whatsapp_toestemming !== undefined) velden.whatsapp_toestemming = b.whatsapp_toestemming === true;
  const k = await wijzigKlant(req.klant.id, velden);
  res.json({ ok: true, taal: k.taal });
}));

account.post('/ik/wachtwoord', beperkInloggen(), veilig(async (req, res) => {
  const k = await klantBijId(req.klant.id);
  if (k.wachtwoord_hash) {
    const wie = await controleerWachtwoord('klant', k.email, req.body?.huidig);
    if (!wie || wie.id !== k.id) throw new Fout(400, T(req, 'Je huidige wachtwoord klopt niet.', 'Your current password is incorrect.'));
  }
  const nieuw = controleerWachtwoordInvoer(req, req.body?.nieuw);
  await zetWachtwoord('klant', k.id, nieuw); // maakt alle andere sessies ongeldig
  await logIn(req, res, 'klant', k.id);      // deze blijft
  res.json({ ok: true });
}));

/** Overal uitloggen: hetzelfde wachtwoord opnieuw opslaan geeft een nieuwe hash, en daarmee zijn alle sessies ongeldig. */
account.post('/ik/overal-uitloggen', beperkInloggen(), veilig(async (req, res) => {
  const k = await klantBijId(req.klant.id);
  if (!k.wachtwoord_hash) throw new Fout(409, T(req, 'Kies eerst een wachtwoord; daarna kun je overal uitloggen.', 'Choose a password first; then you can log out everywhere.'));
  const wie = await controleerWachtwoord('klant', k.email, req.body?.wachtwoord);
  if (!wie || wie.id !== k.id) throw new Fout(400, T(req, 'Je wachtwoord klopt niet.', 'Your password is incorrect.'));
  await zetWachtwoord('klant', k.id, String(req.body.wachtwoord));
  logUit(req, res, 'klant');
  res.json({ ok: true });
}));

account.post('/ik/email', beperk(5), veilig(async (req, res) => {
  const k = await klantBijId(req.klant.id);
  const nieuw = controleerEmail(req, req.body?.email);
  if (nieuw === k.email) throw new Fout(400, T(req, 'Dit is al je e-mailadres.', 'This is already your email address.'));
  if (k.wachtwoord_hash) {
    const wie = await controleerWachtwoord('klant', k.email, req.body?.wachtwoord);
    if (!wie || wie.id !== k.id) throw new Fout(400, T(req, 'Je wachtwoord klopt niet.', 'Your password is incorrect.'));
  }
  // Of het nieuwe adres al bij iemand hoort, zeggen we hier niet; dat blijkt pas bij bevestigen (door de eigenaar ervan).
  const code = await maakCode('klant', k.id, 'email_bevestigen');
  const t = teken({ rol: 'emailwissel', id: k.id, email: nieuw, h: codeHash(code) }, CODE_MINUTEN.email_bevestigen / 1440);
  const url = `${basisUrl()}/account/email-bevestigen?code=${encodeURIComponent(code)}&t=${encodeURIComponent(t)}`;
  opAchtergrond(() => mail(nieuw, k.taal, 'emailwissel', url));
  res.json({ ok: true });
}));

account.post('/ik/verwijderen', beperk(3), veilig(async (req, res) => {
  const k = await klantBijId(req.klant.id);
  const toelichting = tekst(req.body?.toelichting, 1000);
  if (toelichting.length > 1000) throw new Fout(400, T(req, 'Je toelichting is te lang (hooguit 1000 tekens).', 'Your note is too long (1000 characters at most).'));
  const kop = `Verzoek om account te verwijderen: klant #${k.id} `;
  const [open] = await q(`SELECT id FROM meldingen WHERE rol='klant' AND tekst LIKE $1 AND afgehandeld_op IS NULL`, [`${kop}%`]);
  if (!open) {
    await q('INSERT INTO meldingen (organisatie_id, van, rol, tekst) VALUES (1,$1,$2,$3)',
      [k.naam || 'Klant', 'klant', `${kop}(${k.email}). Gegevens niet zelf gewist; graag afhandelen via kantoor.${toelichting ? ` Toelichting: ${toelichting}` : ''}`]);
  }
  res.json({ ok: true });
}));

// ---- Reparaties ----
const LOPEND = ['nieuw', 'afwachting', 'goedgekeurd'];
const GARANTIE_OPEN = ['nieuw', 'in_behandeling'];

async function eigenAanvraagId(req) {
  const nummer = String(req.params.nummer || '');
  if (!/^[A-Za-z0-9-]{1,30}$/.test(nummer)) throw new Fout(404, T(req, 'Reparatie niet gevonden', 'Repair not found'));
  const [a] = await q('SELECT id FROM aanvragen WHERE nummer=$1 AND klant_id=$2', [nummer, req.klant.id]);
  if (!a) throw new Fout(404, T(req, 'Reparatie niet gevonden', 'Repair not found'));
  return a.id;
}

const magAnnuleren = a => ['nieuw', 'afwachting'].includes(a.status)
  || (a.status === 'goedgekeurd'
    && !a.werkorders.some(w => ['onderweg', 'aangekomen', 'afgerond'].includes(w.status))
    && !a.fietsen.some(f => f.werkplaats_fase && f.werkplaats_fase !== 'verwacht'));

/** Wat de klant van een aanvraag te zien krijgt (geen interne velden, geen tokens). */
function voorKlant(a, garantie = []) {
  const afspraakLinks = a.werkorders.filter(w => w.status !== 'geannuleerd').map(w => ({ soort: w.soort, status: w.status, datum: w.datum, datum_tekst: w.datum_tekst,
    van: w.venster_van, tot: w.venster_tot, plan_url: w.plan_url, volg_url: w.volg_url }));
  return {
    nummer: a.nummer, status: a.status, soort: a.soort, aangemaakt_op: a.aangemaakt_op, afgerond_op: a.afgerond_op, bron: a.bron,
    straat: a.straat, huisnummer: a.huisnummer, postcode: a.postcode, plaats: a.plaats, klant_opmerking: a.klant_opmerking,
    prijsindicatie_cent: a.prijsindicatie_cent, kortingscode: a.kortingscode || null, korting_cent: a.korting_cent || 0, fast_lane: a.fast_lane, garantie: a.garantie, reden: a.status === 'afgewezen' ? a.reden : null,
    klant_status: a.klant_status,
    fietsen: a.fietsen.map(f => ({ id: f.id, fiets_id: f.fiets_id, merk: f.merk, model: f.model, type: f.type, klacht: f.klacht, fase: f.werkplaats_fase })),
    bijlagen: a.bijlagen.filter(b => b.rol === 'klant').map(b => ({ id: b.id, soort: b.soort, mime: b.mime, naam: b.naam, grootte: b.grootte })),
    logboek: a.logboek.map(l => ({ op: l.op, tekst: l.tekst })),
    werkorders: afspraakLinks,
    mag_annuleren: magAnnuleren(a),
    mag_garantie: a.status === 'afgerond' && !garantie.some(g => GARANTIE_OPEN.includes(g.status)),
    garantieaanvragen: garantie,
  };
}

async function garantieVan(klantId, { aanvraagId = null } = {}) {
  // nieuwe_nummer: de reparatie onder garantie die kantoor bij toekennen maakte (alleen als die van deze klant is).
  const rijen = await q(`SELECT g.id, g.aanvraag_id, a.nummer, g.fiets_id, g.omschrijving, g.status, g.besluit, g.beslist_op, g.aangemaakt_op, n.nummer AS nieuwe_nummer
                           FROM garantieaanvragen g LEFT JOIN aanvragen a ON a.id=g.aanvraag_id
                           LEFT JOIN aanvragen n ON n.id=g.nieuwe_aanvraag_id AND n.klant_id=g.klant_id
                          WHERE g.klant_id=$1 ${aanvraagId ? 'AND g.aanvraag_id=$2' : ''} ORDER BY g.id DESC`, aanvraagId ? [klantId, aanvraagId] : [klantId]);
  if (!rijen.length) return [];
  const bijlagen = await q('SELECT id, garantieaanvraag_id, soort, mime, naam, grootte FROM bijlagen WHERE garantieaanvraag_id = ANY($1) ORDER BY id', [rijen.map(r => r.id)]);
  return rijen.map(r => ({ ...r, bijlagen: bijlagen.filter(b => b.garantieaanvraag_id === r.id).map(({ garantieaanvraag_id, ...b }) => b) }));
}

account.get('/aanvragen', veilig(async (req, res) => {
  const { aanvragen } = await lijstAanvragen({ klant_id: req.klant.id, limiet: 200 });
  const lopend = aanvragen.filter(a => LOPEND.includes(a.status));
  // Lopende met alles erbij (statuslijn, afspraak); de geschiedenis kort.
  const details = await Promise.all(lopend.map(a => aanvraagDetails(a.id, { voor: 'klant', taal: req.klant.taal })));
  const kort = a => ({ nummer: a.nummer, status: a.status, soort: a.soort, aangemaakt_op: a.aangemaakt_op, aantal_fietsen: a.aantal_fietsen, klant_status: a.klant_status });
  const fietsen = await q(`SELECT af.aanvraag_id, af.merk, af.model, af.type FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id WHERE a.klant_id=$1 ORDER BY af.volgorde, af.id`, [req.klant.id]);
  const fietsNamen = id => fietsen.filter(f => f.aanvraag_id === id).map(f => [f.merk, f.model].filter(Boolean).join(' ') || f.type).filter(Boolean);
  res.json({
    lopend: details.filter(Boolean).map(a => ({ ...voorKlant(a), fiets_namen: fietsNamen(a.id) })),
    geschiedenis: aanvragen.filter(a => !LOPEND.includes(a.status)).map(a => ({ ...kort(a), fiets_namen: fietsNamen(a.id) })),
  });
}));

account.get('/aanvragen/:nummer', veilig(async (req, res) => {
  const id = await eigenAanvraagId(req);
  const a = await aanvraagDetails(id, { voor: 'klant', taal: req.klant.taal });
  res.json(voorKlant(a, await garantieVan(req.klant.id, { aanvraagId: id })));
}));


account.get('/aanvragen/:nummer/bijlagen/:id', veilig(async (req, res) => {
  const id = await eigenAanvraagId(req);
  const [rij] = /^\d{1,9}$/.test(req.params.id) ? await q(`SELECT id FROM bijlagen WHERE id=$1 AND aanvraag_id=$2 AND rol='klant'`, [Number(req.params.id), id]) : [];
  const b = rij ? await haalBijlage(rij.id) : null;
  if (!b) throw new Fout(404, T(req, 'Bestand niet gevonden', 'File not found'));
  stuurBestand(res, b);
}));

account.post('/aanvragen/:nummer/annuleren', beperk(10), veilig(async (req, res) => {
  const id = await eigenAanvraagId(req);
  const a = await aanvraagDetails(id, { voor: 'klant' });
  if (!magAnnuleren(a)) throw new Fout(409, T(req, 'Deze reparatie kun je niet meer zelf annuleren. Neem contact met ons op.', 'You can no longer cancel this repair yourself. Please contact us.'));
  try {
    await zetStatus(id, 'geannuleerd', { door: req.klant.naam || 'klant', rol: 'klant', reden: 'Geannuleerd door de klant in het account' });
  } catch (e) {
    if (e.status === 409) throw new Fout(409, T(req, 'Annuleren kan nu niet meer: de monteur is al onderweg of bezig. Neem contact met ons op.', 'Cancelling is no longer possible: the mechanic is already on the way or at work. Please contact us.'));
    throw e;
  }
  res.json({ ok: true });
}));

// ---- Garantie ----
account.get('/garantie', veilig(async (req, res) => res.json(await garantieVan(req.klant.id))));

account.post('/aanvragen/:nummer/garantie', beperk(10), veilig(async (req, res) => {
  const id = await eigenAanvraagId(req);
  const a = await aanvraagDetails(id, { voor: 'klant' });
  if (a.status !== 'afgerond') throw new Fout(409, T(req, 'Garantie vraag je aan op een afgeronde reparatie.', 'You can request warranty on a completed repair.'));
  const omschrijving = tekst(req.body?.omschrijving, 2000);
  if (omschrijving.length < 10) throw new Fout(400, T(req, 'Vertel in een paar woorden wat er weer mis is (minstens 10 tekens).', 'Tell us in a few words what is wrong again (at least 10 characters).'));
  if (omschrijving.length > 2000) throw new Fout(400, T(req, 'Je omschrijving is te lang (hooguit 2000 tekens).', 'Your description is too long (2000 characters at most).'));
  // Welke fiets: een fiets uit deze reparatie (de aanvraagfiets), of de enige.
  let af = a.fietsen.length === 1 ? a.fietsen[0] : null;
  if (req.body?.aanvraag_fiets_id != null) af = a.fietsen.find(f => String(f.id) === String(req.body.aanvraag_fiets_id)) || null;
  if (a.fietsen.length > 1 && !af) throw new Fout(400, T(req, 'Kies om welke fiets het gaat.', 'Choose which bike it is about.'));
  const [open] = await q(`SELECT id FROM garantieaanvragen WHERE klant_id=$1 AND aanvraag_id=$2 AND status = ANY($3)`, [req.klant.id, id, GARANTIE_OPEN]);
  if (open) throw new Fout(409, T(req, 'Voor deze reparatie loopt al een garantieaanvraag.', 'There is already a warranty request for this repair.'));
  const fietsNaam = af ? [af.merk, af.model].filter(Boolean).join(' ') || af.type || 'fiets' : null;
  const [g] = await q(`INSERT INTO garantieaanvragen (klant_id, aanvraag_id, fiets_id, omschrijving) VALUES ($1,$2,$3,$4) RETURNING id`,
    [req.klant.id, id, af?.fiets_id ?? null, fietsNaam && a.fietsen.length > 1 ? `${fietsNaam}: ${omschrijving}` : omschrijving]);
  await schrijfLog(id, 'Garantie aangevraagd', { door: req.klant.naam || 'klant', rol: 'klant', soort: 'notitie', voor_klant: true });
  const [uit] = await garantieVan(req.klant.id, { aanvraagId: id }).then(l => l.filter(x => x.id === g.id));
  res.status(201).json(uit);
}));

async function eigenGarantie(req, { open = false } = {}) {
  const [g] = /^\d{1,9}$/.test(req.params.id) ? await q('SELECT id, status FROM garantieaanvragen WHERE id=$1 AND klant_id=$2', [Number(req.params.id), req.klant.id]) : [];
  if (!g) throw new Fout(404, T(req, 'Garantieaanvraag niet gevonden', 'Warranty request not found'));
  if (open && g.status !== 'nieuw') throw new Fout(409, T(req, 'Deze garantieaanvraag wordt al behandeld; bestanden toevoegen kan niet meer.', 'This warranty request is already being handled; you can no longer add files.'));
  return g;
}

account.post('/garantie/:id/bijlagen', beperk(40), ontvangUpload(), veilig(async (req, res) => {
  const g = await eigenGarantie(req, { open: true });
  res.status(201).json(await bewaarBijlage(req.body, { garantieaanvraagId: g.id, naam: bestandsnaamUit(req), door: req.klant.naam || 'klant', rol: 'klant' }));
}));

account.delete('/garantie/:id/bijlagen/:bid', beperk(40), veilig(async (req, res) => {
  const g = await eigenGarantie(req, { open: true });
  const [b] = /^\d{1,9}$/.test(req.params.bid) ? await q('SELECT id FROM bijlagen WHERE id=$1 AND garantieaanvraag_id=$2', [Number(req.params.bid), g.id]) : [];
  if (!b) throw new Fout(404, T(req, 'Bestand niet gevonden', 'File not found'));
  await verwijderBijlage(b.id);
  res.json({ ok: true });
}));

account.get('/garantie/:id/bijlagen/:bid', veilig(async (req, res) => {
  const g = await eigenGarantie(req);
  const [rij] = /^\d{1,9}$/.test(req.params.bid) ? await q('SELECT id FROM bijlagen WHERE id=$1 AND garantieaanvraag_id=$2', [Number(req.params.bid), g.id]) : [];
  const b = rij ? await haalBijlage(rij.id) : null;
  if (!b) throw new Fout(404, T(req, 'Bestand niet gevonden', 'File not found'));
  stuurBestand(res, b);
}));

// ---- Fietsen ----
const FIETS_MAX = { merk: 80, model: 80, type: 80, framenummer: 80, kleur: 80, notitie: 2000 };
function fietsVelden(req, b = {}) {
  const uit = {};
  for (const [k, max] of Object.entries(FIETS_MAX)) {
    if (b[k] === undefined) continue;
    if (b[k] != null && typeof b[k] !== 'string') throw new Fout(400, T(req, 'Ongeldige invoer.', 'Invalid input.'));
    const w = tekst(b[k], max);
    if (w.length > max) throw new Fout(400, T(req, `Dit veld is te lang (hooguit ${max} tekens).`, `This field is too long (${max} characters at most).`));
    uit[k] = w;
  }
  return uit;
}

account.get('/fietsen', veilig(async (req, res) => {
  const fietsen = await fietsenVan(req.klant.id);
  const ids = fietsen.map(f => f.id);
  const rijen = ids.length ? await q(`SELECT af.fiets_id, a.id, a.nummer, a.status, a.soort, a.aangemaakt_op, a.afgerond_op, af.klacht
                                         FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id
                                        WHERE a.klant_id=$1 AND af.fiets_id = ANY($2) ORDER BY a.aangemaakt_op DESC, a.id DESC`, [req.klant.id, ids]) : [];
  const { aanvragen } = rijen.length ? await lijstAanvragen({ klant_id: req.klant.id, limiet: 200 }) : { aanvragen: [] };
  const statusVan = id => aanvragen.find(a => a.id === id)?.klant_status || null;
  res.json(fietsen.map(f => {
    const eigen = rijen.filter(r => r.fiets_id === f.id);
    const laatste = eigen.filter(r => r.status === 'afgerond').map(r => r.afgerond_op || r.aangemaakt_op).sort().at(-1) || null;
    return {
      id: f.id, merk: f.merk, model: f.model, type: f.type, framenummer: f.framenummer, kleur: f.kleur, notitie: f.notitie,
      lopend: eigen.some(r => LOPEND.includes(r.status)), laatste_reparatie: laatste,
      geschiedenis: eigen.map(r => ({ nummer: r.nummer, status: r.status, soort: r.soort, aangemaakt_op: r.aangemaakt_op, klacht: r.klacht, klant_status: statusVan(r.id) })),
    };
  }));
}));

account.post('/fietsen', beperk(30), veilig(async (req, res) => {
  const v = fietsVelden(req, req.body);
  if (!v.merk && !v.model && !v.type) throw new Fout(400, T(req, 'Vul minstens het merk, het model of het soort fiets in.', 'Fill in at least the brand, the model or the type of bike.'));
  const [{ n }] = await q('SELECT count(*)::int AS n FROM fietsen WHERE klant_id=$1 AND actief', [req.klant.id]);
  if (n >= 50) throw new Fout(409, T(req, 'Je hebt al 50 fietsen in je account.', 'You already have 50 bikes in your account.'));
  const f = await maakFiets(req.klant.id, v);
  res.status(201).json({ id: f.id });
}));

account.patch('/fietsen/:id', beperk(30), veilig(async (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) throw new Fout(404, T(req, 'Fiets niet gevonden', 'Bike not found'));
  const v = fietsVelden(req, req.body);
  const [f] = await q('SELECT * FROM fietsen WHERE id=$1 AND klant_id=$2 AND actief', [Number(req.params.id), req.klant.id]);
  if (!f) throw new Fout(404, T(req, 'Fiets niet gevonden', 'Bike not found'));
  const na = { merk: f.merk, model: f.model, type: f.type, ...v };
  if (!na.merk && !na.model && !na.type) throw new Fout(400, T(req, 'Vul minstens het merk, het model of het soort fiets in.', 'Fill in at least the brand, the model or the type of bike.'));
  if (!Object.keys(v).length) throw new Fout(400, T(req, 'Er is niets om te wijzigen.', 'There is nothing to change.'));
  await wijzigFiets(req.klant.id, f.id, v);
  res.json({ ok: true });
}));

/** Verwijderen = uit de lijst halen (actief uit); de geschiedenis bij eerdere reparaties blijft kloppen. */
account.delete('/fietsen/:id', beperk(30), veilig(async (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) throw new Fout(404, T(req, 'Fiets niet gevonden', 'Bike not found'));
  const [f] = await q('SELECT id FROM fietsen WHERE id=$1 AND klant_id=$2 AND actief', [Number(req.params.id), req.klant.id]);
  if (!f) throw new Fout(404, T(req, 'Fiets niet gevonden', 'Bike not found'));
  const [loopt] = await q(`SELECT a.nummer FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id
                            WHERE af.fiets_id=$1 AND a.klant_id=$2 AND a.status = ANY($3) LIMIT 1`, [f.id, req.klant.id, LOPEND]);
  if (loopt) throw new Fout(409, T(req, `Aan deze fiets hangt nog een lopende reparatie (${loopt.nummer}). Als die klaar is, kun je de fiets verwijderen.`, `This bike still has a repair in progress (${loopt.nummer}). Once it's done, you can remove the bike.`));
  await wijzigFiets(req.klant.id, f.id, { actief: false });
  res.json({ ok: true });
}));
