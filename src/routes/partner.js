// v2: het partnerportaal. Gemount op /api/partner (src/server.js). Partners (fietsenwinkels, leasemaatschappijen,
// bezorgdiensten, verhuurders) maken hier werkorders aan voor hun eigen klanten of medewerkers en volgen die.
// In de code heet een werkorder van een partner een aanvraag (src/aanvragen.js); op het scherm heet hij werkorder.
//
// Openbaar (boven partner.use(eisPartner), elk met openbaar('reden') en een rem):
//   POST /inloggen, /uitloggen, /wachtwoord-vergeten, /wachtwoord-instellen (code uit de mail), /aanmelden
// Alleen voor een ingelogde gebruiker van een actieve partner (eisPartner; een partner die niet actief is krijgt 403):
//   GET  /ik                         wie is er ingelogd
//   GET  /overzicht                  tellers en wat aandacht vraagt (dashboard)
//   GET  /werkorders                 lijst met filters (groep, status, van, tot, zoek, pagina)
//   GET  /werkorders.csv             dezelfde lijst als CSV (alleen de eigen werkorders)
//   POST /werkorders                 een nieuwe werkorder (maakAanvraag met de partner uit de sessie)
//   GET  /werkorders/:id             één werkorder (aanvraagDetails voor: 'partner')
//   GET  /werkorders/:id/bijlagen/:b een bijlage tonen
//   POST /werkorders/:id/bijlagen    een bestand toevoegen aan een lopende werkorder
//   POST /werkorders/:id/bericht     een bericht of aanvulling aan kantoor (logregel, niet zichtbaar voor de eindklant)
//   POST /werkorders/:id/annuleren   zolang de werkorder nog niet is beoordeeld (nieuw of in afwachting)
//   POST /upload, DELETE /upload/:id bestanden bij een werkorder die nog niet is ingediend (concept-token van het formulier)
//   GET  /postcode                   postcode controleren (servicegebied, Fast Lane mogelijk, straat en plaats via PDOK)
//   GET  /eindklanten                eindklanten uit eerdere werkorders van deze partner
//   GET  /bedrijf, POST /bedrijf     bedrijfsgegevens en collega's; telefoon en contact-e-mail zelf te wijzigen
//   POST /wachtwoord                 eigen wachtwoord wijzigen
//
// TOEGANG: de partner komt ALTIJD uit de sessie (req.partner.partner_id), nooit uit het verzoek. Een werkorder, bijlage
// of eindklant van een andere partner geeft 404 (niet 403: dan verraad je dat hij bestaat).
import { Router } from 'express';
import { q, tx } from '../db.js';
import { Fout, veilig, openbaar, beperk, hashWachtwoord } from '../auth.js';
import {
  eisPartner, controleerWachtwoord, controleerNieuwWachtwoord, zetWachtwoord, accountBijEmail, maakCode, gebruikCode,
  logIn, logUit, beperkInloggen, stuurAccountMail, magMailNaar,
} from '../accounts.js';
import { maakAanvraag, aanvraagDetails, zetStatus, schrijfLog, werkordersVan, klantStatus, AFWACHTING_REDENEN, FASE_TEKST } from '../aanvragen.js';
import { bewaarBijlage, haalBijlage, verwijderBijlage, ontvangUpload, stuurBestand, bestandsnaamUit } from '../opslag.js';
import { servicegebied, berekenIndicatie } from '../prijs.js';
import { geldigEmail, schoonEmail, schoonPostcode, bevatLink } from '../klanten.js';
import { zoekAdres } from '../geocode.js';
import { basisUrl, meldKantoor } from '../berichten.js';
import { nu, nuMoment, lokaal, minTekst } from '../tijd.js';

export const partner = Router();
const wacht = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
const opAchtergrond = fn => { setImmediate(() => Promise.resolve().then(fn).catch(e => console.error('Partnermail op de achtergrond mislukt:', e.message))); };

// ---- Hulp -------------------------------------------------------------------------------------------------
const tekst = (v, max = 200) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const isId = v => /^\d{1,9}$/.test(String(v ?? ''));
const geldigeTelefoon = t => /^[+()\d\s-]{8,20}$/.test(t) && t.replace(/\D/g, '').length >= 9;
const geldigePostcode = p => /^\d{4}[A-Z]{2}$/.test(p || '');
const SOORT_TEKST = { op_locatie: 'Op locatie', ophalen_brengen: 'Ophalen en brengen', werkplaats: 'Naar de werkplaats' };
/** Soorten bedrijf en verwachte aantallen in het aanmeldformulier (bewaard in de interne notitie van de partner). */
export const BEDRIJFSSOORTEN = { fietsenwinkel: 'Fietsenwinkel', lease: 'Leasemaatschappij', bezorging: 'Bezorgdienst', verhuur: 'Verhuurder', anders: 'Anders' };
export const AANTALLEN = { tot_5: 'Tot 5 per maand', '5_20': '5 tot 20 per maand', '20_50': '20 tot 50 per maand', meer_50: 'Meer dan 50 per maand' };
const FASES_IN_WERKPLAATS = ['ingenomen', 'diagnose', 'wacht_op_onderdelen', 'in_reparatie', 'klaar'];

/** De werkorder als hij van deze partner is, anders 404. */
async function eigenWerkorder(req, id = req.params.id) {
  const [a] = isId(id) ? await q('SELECT id, status, nummer FROM aanvragen WHERE id=$1 AND partner_id=$2', [Number(id), req.partner.partner_id]) : [];
  if (!a) throw new Fout(404, 'Werkorder niet gevonden');
  return a;
}

// Groepen zoals het dashboard ze telt; dezelfde SQL voor de tellers en voor het filter in de lijst.
const IN_WERKPLAATS = `(a.status='goedgekeurd' AND EXISTS (SELECT 1 FROM aanvraag_fietsen x WHERE x.aanvraag_id=a.id AND x.werkplaats_fase = ANY('{${FASES_IN_WERKPLAATS.join(',')}}')))`;
const INGEPLAND = `(a.status='goedgekeurd' AND NOT ${IN_WERKPLAATS} AND EXISTS (SELECT 1 FROM werkorders w WHERE w.aanvraag_id=a.id AND w.status IN ('dag_gekozen','ingepland','onderweg','aangekomen')))`;
const GROEPEN = {
  open: `a.status IN ('nieuw','afwachting','goedgekeurd')`,
  nieuw: `a.status='nieuw'`,
  behandeling: `(a.status='afwachting' OR (a.status='goedgekeurd' AND NOT ${IN_WERKPLAATS} AND NOT ${INGEPLAND}))`,
  afwachting: `a.status='afwachting'`,
  ingepland: INGEPLAND,
  werkplaats: IN_WERKPLAATS,
  afgerond: `a.status='afgerond'`,
  afgewezen: `a.status='afgewezen'`,
  geannuleerd: `a.status='geannuleerd'`,
};
/** 400 met een melding per veld ({ fout, velden }), zodat het scherm de fout bij het juiste veld zet. */
const weiger = (res, velden) => res.status(400).json({ fout: Object.values(velden)[0], velden });
const eersteVanMaand = () => `${nu().datum.slice(0, 8)}01`;

/** Hoe een partner de stand ziet: nuchterder dan de klant (Nieuw, In afwachting, Afgewezen), verder de klantstatus. */
function partnerStatus(a, ks) {
  if (a.status === 'nieuw') return { code: 'nieuw', tekst: 'Nieuw', soort: 'nieuw' };
  if (a.status === 'afwachting') return { code: 'afwachting', tekst: 'In afwachting', soort: 'let-op' };
  if (a.status === 'afgewezen') return { code: 'afgewezen', tekst: 'Afgewezen', soort: 'fout' };
  if (a.status === 'geannuleerd') return { code: 'geannuleerd', tekst: 'Geannuleerd', soort: 'uit' };
  if (a.status === 'afgerond') return { code: 'afgerond', tekst: 'Afgerond', soort: 'goed' };
  return { code: ks.code, tekst: ks.tekst, soort: ['klaar_voor_ophalen', 'terugbrengen'].includes(ks.code) ? 'goed' : ['onderweg', 'aan_het_werk'].includes(ks.code) ? 'live' : 'bezig' };
}
const wachtReden = code => AFWACHTING_REDENEN.find(r => r.code === code)?.tekst || null;

/** De filters uit de querystring, als SQL. De partner komt uit de sessie. */
function filterSql(req) {
  const w = [req.partner.partner_id];
  const waar = ['a.partner_id=$1'];
  const zet = (sql, waarde) => { w.push(waarde); waar.push(sql.replaceAll('$?', `$${w.length}`)); };
  const groep = String(req.query.groep || '');
  if (Object.hasOwn(GROEPEN, groep)) waar.push(GROEPEN[groep]);
  if (/^\d{4}-\d\d-\d\d$/.test(String(req.query.van || ''))) zet(`(a.aangemaakt_op AT TIME ZONE 'Europe/Amsterdam')::date >= $?::date`, req.query.van);
  if (/^\d{4}-\d\d-\d\d$/.test(String(req.query.tot || ''))) zet(`(a.aangemaakt_op AT TIME ZONE 'Europe/Amsterdam')::date <= $?::date`, req.query.tot);
  if (['op_locatie', 'ophalen_brengen', 'werkplaats'].includes(req.query.soort)) zet('a.soort = $?', req.query.soort);
  const zoek = String(req.query.zoek || '').trim().slice(0, 100);
  if (zoek) {
    w.push(`%${zoek.replace(/[%_\\]/g, m => `\\${m}`)}%`, zoek.replace(/\s/g, '').toUpperCase());
    const z = w.length - 1, pc = w.length;
    waar.push(`(a.nummer ILIKE $${z} OR a.extra->>'kenmerk' ILIKE $${z} OR a.naam ILIKE $${z} OR a.postcode = $${pc})`);
  }
  return { waar: waar.join(' AND '), w };
}

const LIJST_VELDEN = `a.id, a.nummer, a.status, a.soort, a.naam, a.telefoon, a.email, a.straat, a.huisnummer, a.postcode, a.plaats, a.fast_lane,
  a.afwachting_reden, a.reden, a.extra->>'kenmerk' AS kenmerk, a.aangemaakt_op, a.afgerond_op, a.bijgewerkt_op, a.taal, g.naam AS ingediend_door`;

/** Rijen met fietsen, werkorders en de status zoals de partner hem ziet. */
async function verrijk(rijen) {
  const ids = rijen.map(r => r.id);
  if (!ids.length) return [];
  const [wos, fts] = await Promise.all([werkordersVan(ids), q('SELECT * FROM aanvraag_fietsen WHERE aanvraag_id = ANY($1) ORDER BY aanvraag_id, volgorde, id', [ids])]);
  return rijen.map(r => {
    const fietsen = fts.filter(f => f.aanvraag_id === r.id);
    const ks = klantStatus(r, { werkorders: wos.filter(x => x.aanvraag_id === r.id), fietsen, taal: 'nl' });
    return {
      ...r, wacht_reden: wachtReden(r.afwachting_reden), status_partner: partnerStatus(r, ks), afspraak: ks.afspraak,
      fietsen: fietsen.map(f => ({ merk: f.merk, model: f.model, type: f.type, klacht: f.klacht, fase: f.werkplaats_fase, fase_tekst: f.werkplaats_fase ? FASE_TEKST[f.werkplaats_fase] : null })),
    };
  });
}

// ---- Openbaar: inloggen, wachtwoord, aanmelden ----------------------------------------------------------
partner.post('/inloggen', openbaar('partner logt in met e-mail en wachtwoord'), beperkInloggen(), veilig(async (req, res) => {
  const wie = await controleerWachtwoord('partner', req.body?.email, req.body?.wachtwoord);
  if (!wie) throw new Fout(401, 'E-mailadres of wachtwoord klopt niet.');
  await logIn(req, res, 'partner', wie.id);
  // Is de partner (nog) niet actief, dan geeft /ik een 403 met de uitleg; het scherm toont dan de wachtpagina.
  res.json({ ok: true });
}));

partner.post('/uitloggen', openbaar('wist alleen het eigen cookie'), (req, res) => { logUit(req, res, 'partner'); res.json({ ok: true }); });

const remVergeten = beperk(5, 15 * 60_000);
partner.post('/wachtwoord-vergeten', openbaar('partner vraagt een link om een nieuw wachtwoord te kiezen; zelfde antwoord of het adres bestaat of niet'), remVergeten, veilig(async (req, res) => {
  const email = schoonEmail(req.body?.email);
  if (!geldigEmail(email)) throw new Fout(400, 'Vul een geldig e-mailadres in.');
  const begin = Date.now();
  const wie = await accountBijEmail('partner', email);
  if (wie && magMailNaar('partner-vergeten', email)) {
    const code = await maakCode('partner', wie.id, 'wachtwoord_vergeten');
    // Op de achtergrond, en het antwoord duurt altijd even lang: zo verraadt de wachttijd niet of het adres bestaat.
    opAchtergrond(() => stuurAccountMail({ aan: email, onderwerp: 'Nieuw wachtwoord voor het partnerportaal',
      tekst: `Je hebt gevraagd om een nieuw wachtwoord voor het partnerportaal van IkMaakJeFiets.\n\nKies een nieuw wachtwoord via deze link (een uur geldig):\n\n${basisUrl()}/partner/nieuw-wachtwoord?code=${code}\n\nHeb je dit niet gevraagd? Dan hoef je niets te doen.` }));
  }
  await wacht(300 - (Date.now() - begin));
  res.json({ ok: true });
}));

// De link uit een mail: "wachtwoord vergeten" of een uitnodiging van kantoor (wachtwoord_vergeten of email_bevestigen).
const remInstellen = beperk(10, 15 * 60_000);
partner.post('/wachtwoord-instellen', openbaar('wachtwoord kiezen met de eenmalige code uit de mail; de code is de toegang'), remInstellen, veilig(async (req, res) => {
  const wachtwoord = controleerNieuwWachtwoord(req.body?.wachtwoord); // eerst controleren, zodat een te kort wachtwoord de code niet opmaakt
  const code = String(req.body?.code || '');
  let wie = null;
  for (const doel of ['wachtwoord_vergeten', 'email_bevestigen']) { wie = await gebruikCode(doel, code); if (wie) break; }
  if (!wie || wie.soort !== 'partner') throw new Fout(400, 'Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.');
  await zetWachtwoord('partner', wie.id, wachtwoord);
  await logIn(req, res, 'partner', wie.id);
  res.json({ ok: true });
}));

const remAanmelden = beperk(5, 60 * 60_000);
partner.post('/aanmelden', openbaar('een bedrijf meldt zich aan als partner; kantoor keurt goed voordat er rechten zijn'), remAanmelden, veilig(async (req, res) => {
  const b = req.body || {};
  // Lokveld: een echt mens ziet dit veld niet. Gevuld: hetzelfde antwoord, maar er gebeurt niets.
  if (String(b.website || '').trim()) return res.status(201).json({ ok: true });
  const fouten = {};
  const bedrijf = tekst(b.bedrijfsnaam, 200);
  if (!bedrijf || bedrijf.length < 2) fouten.bedrijfsnaam = 'Vul de naam van het bedrijf in.';
  else if (bevatLink(bedrijf, { domeinMag: true })) fouten.bedrijfsnaam = 'Vul hier alleen de naam in, geen webadres.';
  const kvk = String(b.kvk || '').replace(/\s/g, '');
  if (!/^\d{8}$/.test(kvk)) fouten.kvk = 'Een KvK-nummer heeft 8 cijfers.';
  if (!Object.hasOwn(BEDRIJFSSOORTEN, String(b.soort))) fouten.soort = 'Kies wat voor bedrijf het is.';
  const straat = tekst(b.straat, 200), huisnummer = tekst(b.huisnummer, 20), postcode = schoonPostcode(b.postcode), plaats = tekst(b.plaats, 120);
  if (!straat) fouten.straat = 'Vul de straat in.';
  if (!huisnummer) fouten.huisnummer = 'Vul het huisnummer in.';
  if (!geldigePostcode(postcode)) fouten.postcode = 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.';
  if (!plaats) fouten.plaats = 'Vul de plaats in.';
  const naam = tekst(b.naam, 200);
  if (!naam) fouten.naam = 'Vul de naam van de contactpersoon in.';
  else if (bevatLink(naam)) fouten.naam = 'Vul hier alleen de naam in, geen webadres.';
  const email = schoonEmail(b.email);
  if (!geldigEmail(email)) fouten.email = 'Vul een geldig e-mailadres in.';
  const telefoon = tekst(b.telefoon, 40);
  if (!telefoon || !geldigeTelefoon(telefoon)) fouten.telefoon = 'Vul een geldig telefoonnummer in.';
  if (!Object.hasOwn(AANTALLEN, String(b.aantallen))) fouten.aantallen = 'Kies hoeveel werkorders je ongeveer verwacht.';
  let hash = null;
  try { hash = hashWachtwoord(controleerNieuwWachtwoord(b.wachtwoord)); } catch (e) { fouten.wachtwoord = e.message; }
  if (Object.keys(fouten).length) return weiger(res, fouten);

  const notitie = `Aangemeld via het partnerportaal. Soort bedrijf: ${BEDRIJFSSOORTEN[b.soort]}. Verwacht: ${AANTALLEN[b.aantallen]}.`;
  let nieuw = false;
  try {
    nieuw = await tx(async vraag => {
      const [bestaat] = await vraag('SELECT id FROM partner_gebruikers WHERE email=$1', [email]);
      if (bestaat) return false;
      const [p] = await vraag(`INSERT INTO partners (naam, kvk, contact_naam, contact_email, contact_telefoon, straat, huisnummer, postcode, plaats, status, notitie)
                               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'aangevraagd',$10) RETURNING id`, [bedrijf, kvk, naam, email, telefoon, straat, huisnummer, postcode, plaats, notitie]);
      await vraag('INSERT INTO partner_gebruikers (partner_id, naam, email, wachtwoord_hash) VALUES ($1,$2,$3,$4)', [p.id, naam, email, hash]);
      return true;
    });
  } catch (e) { if (e.code !== '23505') throw e; } // twee keer tegelijk: als bekend behandelen

  // Hetzelfde antwoord of het adres nu bekend was of niet; wie al een account heeft, krijgt dat per mail te horen.
  if (!magMailNaar('partner-aanmelden', email)) { /* te veel mails naar dit adres: geen mail, hetzelfde antwoord */ } else if (nieuw) {
    await stuurAccountMail({ aan: email, onderwerp: 'We hebben je aanmelding als partner ontvangen',
      tekst: `Bedankt voor de aanmelding van ${bedrijf} als partner van IkMaakJeFiets.\n\nWe bekijken de aanmelding en laten binnen twee werkdagen weten of het rond is. Je kunt al inloggen op ${basisUrl()}/partner; zodra we je aanmelding hebben goedgekeurd, kun je werkorders aanmaken.` });
    await meldKantoor('Nieuwe aanmelding als partner', `${bedrijf} heeft zich aangemeld als partner (${BEDRIJFSSOORTEN[b.soort]}, ${AANTALLEN[b.aantallen].toLowerCase()}). Beoordeel de aanmelding bij Partners.`);
  } else {
    await stuurAccountMail({ aan: email, onderwerp: 'Je hebt al een account voor het partnerportaal',
      tekst: `Er is een aanmelding als partner gedaan met dit e-mailadres, maar er bestaat al een account mee.\n\nLog in op ${basisUrl()}/partner. Weet je het wachtwoord niet meer? Kies dan "Wachtwoord vergeten".\n\nHeb je dit niet zelf gedaan? Dan hoef je niets te doen.` });
  }
  res.status(201).json({ ok: true });
}));

// ---- Alleen voor een ingelogde gebruiker van een actieve partner ----------------------------------------
partner.use(eisPartner);

partner.get('/ik', (req, res) => res.json({ naam: req.partner.naam, email: req.partner.email, partner_naam: req.partner.partner_naam }));

partner.get('/overzicht', veilig(async (req, res) => {
  const pid = req.partner.partner_id;
  const tel = sql => q(`SELECT count(*)::int AS n FROM aanvragen a WHERE a.partner_id=$1 AND ${sql}`, [pid]).then(r => r[0].n);
  const [nieuw, behandeling, ingepland, werkplaats, klaar] = await Promise.all([
    tel(GROEPEN.nieuw), tel(GROEPEN.behandeling), tel(GROEPEN.ingepland), tel(GROEPEN.werkplaats),
    q(`SELECT count(*)::int AS n FROM aanvragen a WHERE a.partner_id=$1 AND a.status='afgerond' AND (a.afgerond_op AT TIME ZONE 'Europe/Amsterdam')::date >= $2::date`, [pid, eersteVanMaand()]).then(r => r[0].n),
  ]);
  // Aandacht: in afwachting (met de reden van kantoor) en afgewezen in de laatste dertig dagen.
  const aandacht = await q(`SELECT ${LIJST_VELDEN} FROM aanvragen a LEFT JOIN partner_gebruikers g ON g.id=a.partner_gebruiker_id
     WHERE a.partner_id=$1 AND (a.status='afwachting' OR (a.status='afgewezen' AND a.bijgewerkt_op > $2::timestamptz - interval '30 days'))
     ORDER BY a.status='afwachting' DESC, a.bijgewerkt_op DESC LIMIT 20`, [pid, nuMoment()]);
  const lopend = await q(`SELECT ${LIJST_VELDEN} FROM aanvragen a LEFT JOIN partner_gebruikers g ON g.id=a.partner_gebruiker_id
     WHERE a.partner_id=$1 AND ${GROEPEN.open} ORDER BY a.aangemaakt_op DESC, a.id DESC LIMIT 8`, [pid]);
  const [{ n: totaal }] = await q('SELECT count(*)::int AS n FROM aanvragen WHERE partner_id=$1', [pid]);
  res.json({ tellers: { nieuw, behandeling, ingepland, werkplaats, klaar_deze_maand: klaar }, totaal, aandacht: await verrijk(aandacht), lopend: await verrijk(lopend) });
}));

partner.get('/werkorders', veilig(async (req, res) => {
  const { waar, w } = filterSql(req);
  const per = Math.min(100, Math.max(5, Number(req.query.per) || 25));
  const pagina = Math.max(1, Math.min(10000, Number(req.query.pagina) || 1));
  const [{ totaal }] = await q(`SELECT count(*)::int AS totaal FROM aanvragen a WHERE ${waar}`, w);
  const rijen = await q(`SELECT ${LIJST_VELDEN} FROM aanvragen a LEFT JOIN partner_gebruikers g ON g.id=a.partner_gebruiker_id
                          WHERE ${waar} ORDER BY a.aangemaakt_op DESC, a.id DESC LIMIT ${per} OFFSET ${(pagina - 1) * per}`, w);
  res.json({ totaal, pagina, per, werkorders: await verrijk(rijen) });
}));

// CSV: velden die met =, +, -, @ (of een tab of regelterugloop) beginnen krijgen een ' ervoor, zodat een rekenblad ze
// niet als formule uitvoert. Puntkomma als scheidingsteken en een BOM, zodat Excel in het Nederlands het goed opent.
export function csvVeld(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
const datumTijd = m => { if (!m) return ''; const l = lokaal(m); return `${l.datum.split('-').reverse().join('-')} ${minTekst(l.min)}`; };

partner.get('/werkorders.csv', veilig(async (req, res) => {
  const { waar, w } = filterSql(req);
  const rijen = await verrijk(await q(`SELECT ${LIJST_VELDEN} FROM aanvragen a LEFT JOIN partner_gebruikers g ON g.id=a.partner_gebruiker_id
                                        WHERE ${waar} ORDER BY a.aangemaakt_op DESC, a.id DESC LIMIT 5000`, w));
  const kop = ['Nummer', 'Kenmerk', 'Ingediend', 'Ingediend door', 'Soort', 'Status', 'Eindklant', 'Telefoon', 'E-mail', 'Adres', 'Postcode', 'Plaats', 'Aantal fietsen', 'Fietsen', 'Afspraak', 'Afgerond'];
  const regels = rijen.map(r => [
    r.nummer, r.kenmerk, datumTijd(r.aangemaakt_op), r.ingediend_door, SOORT_TEKST[r.soort], r.status_partner.tekst, r.naam, r.telefoon, r.email,
    [r.straat, r.huisnummer].filter(Boolean).join(' '), r.postcode, r.plaats, r.fietsen.length,
    r.fietsen.map(f => [[f.merk, f.model].filter(Boolean).join(' ') || f.type || 'Fiets', f.klacht].filter(Boolean).join(': ')).join(' | '),
    r.afspraak ? `${r.afspraak.datum}${r.afspraak.van ? ` ${r.afspraak.van}-${r.afspraak.tot}` : ''}` : '', datumTijd(r.afgerond_op),
  ]);
  const inhoud = '\uFEFF' + [kop, ...regels].map(r => r.map(csvVeld).join(';')).join('\r\n') + '\r\n';
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="werkorders-${nu().datum}.csv"`, 'Cache-Control': 'no-store' }).send(inhoud);
}));

partner.get('/werkorders/:id', veilig(async (req, res) => {
  const a = await eigenWerkorder(req);
  const d = await aanvraagDetails(a.id, { voor: 'partner' });
  // Wat de partner zelf aan kantoor schreef (geen regel voor de eindklant) hoort ook in zijn logboek.
  const eigen = await q(`SELECT id, op, door, rol, soort, tekst, voor_klant FROM aanvraag_logboek WHERE aanvraag_id=$1 AND rol='partner' AND NOT voor_klant`, [a.id]);
  const logboek = [...d.logboek, ...eigen].sort((x, y) => new Date(x.op) - new Date(y.op) || x.id - y.id);
  const { token, klant_id: _k, lat: _la, lon: _lo, prijsindicatie_cent: _p, voorrijkosten_cent: _v, korting_cent: _kc, kortingscode: _kode, ...rest } = d;
  const [g] = d.partner_gebruiker_id ? await q('SELECT naam FROM partner_gebruikers WHERE id=$1 AND partner_id=$2', [d.partner_gebruiker_id, req.partner.partner_id]) : [];
  res.json({
    ...rest, logboek, kenmerk: d.extra?.kenmerk || null, ingediend_door: g?.naam || null, wacht_reden: wachtReden(d.afwachting_reden),
    status_partner: partnerStatus(d, d.klant_status), status_url: `${basisUrl()}/status/${token}`,
    mag_annuleren: ['nieuw', 'afwachting'].includes(d.status), mag_aanvullen: !['afgerond', 'afgewezen', 'geannuleerd'].includes(d.status),
  });
}));

partner.get('/werkorders/:id/bijlagen/:bid', veilig(async (req, res) => {
  const a = await eigenWerkorder(req);
  const [b] = isId(req.params.bid) ? await q('SELECT id FROM bijlagen WHERE id=$1 AND aanvraag_id=$2', [Number(req.params.bid), a.id]) : [];
  const bestand = b ? await haalBijlage(b.id) : null;
  if (!bestand) throw new Fout(404, 'Bijlage niet gevonden');
  stuurBestand(res, { ...bestand, naam: bestand.naam || `bijlage-${b.id}` }, { download: !!req.query.download });
}));

const remUpload = beperk(120, 10 * 60_000);
partner.post('/werkorders/:id/bijlagen', remUpload, ontvangUpload(), veilig(async (req, res) => {
  const a = await eigenWerkorder(req);
  if (['afgerond', 'afgewezen', 'geannuleerd'].includes(a.status)) throw new Fout(409, 'Bij een afgesloten werkorder kan niets meer worden toegevoegd.');
  const b = await bewaarBijlage(req.body, { aanvraagId: a.id, naam: bestandsnaamUit(req), door: req.partner.naam, rol: 'partner' });
  await schrijfLog(a.id, `Bestand toegevoegd (${b.soort})`, { door: req.partner.naam, rol: 'partner', soort: 'bijlage' });
  res.status(201).json(b);
}));

const remBericht = beperk(30, 10 * 60_000);
partner.post('/werkorders/:id/bericht', remBericht, veilig(async (req, res) => {
  const a = await eigenWerkorder(req);
  const t = tekst(req.body?.tekst, 1000);
  if (!t) throw new Fout(400, 'Schrijf eerst een bericht.');
  if (['afgerond', 'afgewezen', 'geannuleerd'].includes(a.status)) throw new Fout(409, 'Deze werkorder is afgesloten. Bel of mail kantoor als er nog iets is.');
  // Een logregel van de partner, niet zichtbaar voor de eindklant op de statuspagina; kantoor ziet hem in het logboek.
  const regel = await schrijfLog(a.id, `Bericht van de partner: ${t}`, { door: req.partner.naam, rol: 'partner', soort: 'partner_bericht' });
  await meldKantoor(`Bericht van ${req.partner.partner_naam} bij ${a.nummer}`, t);
  res.status(201).json(regel);
}));

const remAnnuleren = beperk(30, 10 * 60_000);
partner.post('/werkorders/:id/annuleren', remAnnuleren, veilig(async (req, res) => {
  const a = await eigenWerkorder(req);
  if (!['nieuw', 'afwachting'].includes(a.status)) throw new Fout(409, 'Deze werkorder is al ingepland of afgesloten; annuleren kan alleen nog via kantoor.');
  await zetStatus(a.id, 'geannuleerd', { door: req.partner.naam, rol: 'partner', reden: tekst(req.body?.reden, 500) || 'Geannuleerd door de partner' });
  res.json({ ok: true });
}));

// ---- Nieuwe werkorder -------------------------------------------------------------------------------------
partner.post('/upload', remUpload, ontvangUpload(), veilig(async (req, res) => {
  res.status(201).json(await bewaarBijlage(req.body, { concept: String(req.query.concept || ''), naam: bestandsnaamUit(req), door: req.partner.naam, rol: 'partner' }));
}));

partner.delete('/upload/:id', veilig(async (req, res) => {
  // Alleen een bestand van een formulier dat nog niet is ingediend, met het concept-token van dat formulier.
  const concept = String(req.query.concept || '');
  const [b] = isId(req.params.id) && /^[A-Za-z0-9_-]{16,64}$/.test(concept)
    ? await q('SELECT id FROM bijlagen WHERE id=$1 AND concept=$2 AND aanvraag_id IS NULL', [Number(req.params.id), concept]) : [];
  if (!b) throw new Fout(404, 'Bestand niet gevonden');
  await verwijderBijlage(b.id);
  res.json({ ok: true });
}));

const remPostcode = beperk(300, 10 * 60_000);
partner.get('/postcode', remPostcode, veilig(async (req, res) => {
  const postcode = schoonPostcode(req.query.postcode);
  if (!geldigePostcode(postcode)) throw new Fout(400, 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.');
  const huisnummer = tekst(req.query.huisnummer, 20);
  const gebied = await servicegebied({ postcode });
  const indicatie = gebied.in_gebied ? await berekenIndicatie({ soort: 'op_locatie', postcode, fast_lane: true }) : null;
  let straat = null, plaats = null, lat = null, lon = null;
  if (huisnummer) {
    const p = await zoekAdres({ postcode, huisnummer });
    if (p) {
      ({ lat, lon } = p);
      // 'Javaplein 21, 1095CJ Amsterdam' -> straat en plaats
      const m = String(p.weergave || '').match(/^(.*?)\s+\S+,\s*\d{4}\s?[A-Z]{2}\s+(.+)$/);
      if (m) { straat = m[1]; plaats = m[2]; }
    }
  }
  res.json({ postcode, in_gebied: gebied.in_gebied, regio: gebied.regio?.naam || null, fast_lane_mogelijk: !!indicatie?.fast_lane_mogelijk, straat, plaats, lat, lon });
}));

partner.get('/eindklanten', veilig(async (req, res) => {
  const zoek = String(req.query.zoek || '').trim().slice(0, 80);
  const w = [req.partner.partner_id];
  let extra = '';
  if (zoek) {
    w.push(`%${zoek.replace(/[%_\\]/g, m => `\\${m}`)}%`, zoek.replace(/\s/g, '').toUpperCase());
    extra = `AND (naam ILIKE $2 OR postcode = $3 OR email ILIKE $2 OR telefoon ILIKE $2 OR straat ILIKE $2)`;
  }
  const rijen = await q(`SELECT * FROM (
      SELECT DISTINCT ON (lower(naam), coalesce(postcode,''), coalesce(huisnummer,'')) naam, telefoon, email, straat, huisnummer, postcode, plaats, aangemaakt_op
        FROM aanvragen WHERE partner_id=$1 AND naam <> '' ${extra}
       ORDER BY lower(naam), coalesce(postcode,''), coalesce(huisnummer,''), aangemaakt_op DESC) x
     ORDER BY aangemaakt_op DESC LIMIT 8`, w);
  res.json(rijen.map(({ aangemaakt_op: laatst, ...r }) => ({ ...r, laatst })));
}));

const remIndienen = beperk(200, 60 * 60_000);
partner.post('/werkorders', remIndienen, veilig(async (req, res) => {
  const b = req.body || {};
  const soort = String(b.soort || '');
  const k = b.klant || {};
  const fouten = {};
  if (!['op_locatie', 'ophalen_brengen', 'werkplaats'].includes(soort)) fouten.soort = 'Kies hoe de reparatie gaat.';
  const opLocatie = soort !== 'werkplaats';
  // Brengt de partner de fietsen zelf, dan mag de naam van de eindklant leeg: dan staat de partner er zelf.
  const naam = tekst(k.naam, 200) || (opLocatie ? null : req.partner.partner_naam);
  if (!naam) fouten.naam = 'Vul de naam van de klant in.';
  const telefoon = tekst(k.telefoon, 40);
  if (opLocatie && !telefoon) fouten.telefoon = 'Vul het telefoonnummer van de klant in; de monteur belt als hij eraan komt.';
  else if (telefoon && !geldigeTelefoon(telefoon)) fouten.telefoon = 'Dit telefoonnummer klopt niet.';
  const email = k.email ? schoonEmail(k.email) : null;
  if (email && !geldigEmail(email)) fouten.email = 'Dit e-mailadres klopt niet.';
  const a = b.adres || {};
  if (opLocatie) {
    if (!geldigePostcode(schoonPostcode(a.postcode))) fouten.postcode = 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.';
    if (!tekst(a.huisnummer, 20)) fouten.huisnummer = 'Vul het huisnummer in.';
    if (!tekst(a.straat, 200)) fouten.straat = 'Vul de straat in.';
    if (!tekst(a.plaats, 120)) fouten.plaats = 'Vul de plaats in.';
  }
  const fietsen = Array.isArray(b.fietsen) ? b.fietsen.slice(0, 11) : [];
  if (!fietsen.length) fouten.fietsen = 'Voeg minstens één fiets toe.';
  if (fietsen.length > 10) fouten.fietsen = 'Hooguit tien fietsen per werkorder.';
  fietsen.forEach((f, i) => { if (!tekst(f?.klacht, 2000)) fouten[`klacht_${i}`] = `Vertel wat er mis is met fiets ${i + 1}.`; });
  const kenmerk = tekst(b.kenmerk, 60);
  if (Object.keys(fouten).length) return weiger(res, fouten);

  const uit = await maakAanvraag({
    soort, klant: { naam, telefoon, email },
    // De plek op de kaart zoekt de kern zelf op bij het adres (nooit van buiten: anders is het servicegebied te omzeilen).
    adres: opLocatie ? { straat: a.straat, huisnummer: a.huisnummer, postcode: a.postcode, plaats: a.plaats } : {},
    fietsen: fietsen.map(f => ({ merk: tekst(f.merk, 80), model: tekst(f.model, 80), type: tekst(f.type, 80), klacht: tekst(f.klacht, 2000) })),
    instructies: tekst(b.opmerking, 2000), fast_lane: b.fast_lane === true, concept: /^[A-Za-z0-9_-]{16,64}$/.test(String(b.concept || '')) ? b.concept : undefined,
    extra: kenmerk ? { kenmerk } : {},
  }, { bron: 'partner', rol: 'partner', door: req.partner.naam, partner: { partner_id: req.partner.partner_id, gebruiker_id: req.partner.gebruiker_id } });
  res.status(201).json({ id: uit.id, nummer: uit.nummer, aantal_bijlagen: uit.bijlagen.length });
}));

// ---- Bedrijf en account -----------------------------------------------------------------------------------
partner.get('/bedrijf', veilig(async (req, res) => {
  const [p] = await q(`SELECT naam, kvk, contact_naam, contact_email, contact_telefoon, straat, huisnummer, postcode, plaats, status, aangemaakt_op FROM partners WHERE id=$1`, [req.partner.partner_id]);
  const collegas = await q(`SELECT id, naam, email, actief, laatst_ingelogd, (wachtwoord_hash IS NOT NULL) AS heeft_wachtwoord FROM partner_gebruikers WHERE partner_id=$1 ORDER BY actief DESC, naam`, [req.partner.partner_id]);
  res.json({ bedrijf: p, collegas: collegas.map(c => ({ ...c, ik: c.id === req.partner.gebruiker_id })) });
}));

const remBedrijf = beperk(30, 10 * 60_000);
partner.post('/bedrijf', remBedrijf, veilig(async (req, res) => {
  const telefoon = tekst(req.body?.contact_telefoon, 40);
  const email = schoonEmail(req.body?.contact_email);
  const fouten = {};
  if (!telefoon || !geldigeTelefoon(telefoon)) fouten.contact_telefoon = 'Vul een geldig telefoonnummer in.';
  if (!geldigEmail(email)) fouten.contact_email = 'Vul een geldig e-mailadres in.';
  if (Object.keys(fouten).length) return weiger(res, fouten);
  await q('UPDATE partners SET contact_telefoon=$2, contact_email=$3 WHERE id=$1', [req.partner.partner_id, telefoon, email]);
  res.json({ ok: true });
}));

partner.post('/wachtwoord', beperkInloggen(), veilig(async (req, res) => {
  const nieuw = req.body?.nieuw;
  const wie = await controleerWachtwoord('partner', req.partner.email, req.body?.huidig);
  if (!wie || wie.id !== req.partner.gebruiker_id) return weiger(res, { huidig: 'Je huidige wachtwoord klopt niet.' });
  try { controleerNieuwWachtwoord(nieuw); } catch (e) { return weiger(res, { nieuw: e.message }); }
  await zetWachtwoord('partner', wie.id, nieuw);
  await logIn(req, res, 'partner', wie.id); // de oude sessies zijn nu ongeldig; deze krijgt een nieuw cookie
  res.json({ ok: true });
}));
