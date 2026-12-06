// v2: kantoor, partners. Gemount op /api/beheer (src/server.js), na de bestaande beheerroutes.
//
//   GET  /partners?status=&zoek=                lijst met stand en tellers (aangevraagd = nieuwe aanmelding)
//   GET  /partners/teller                       { aangemeld } voor een teller in het menu
//   POST /partners                              partner aanmaken door kantoor (beheerder), eventueel met een eerste contactpersoon
//   GET  /partners/:id                          partnerkaart: gegevens, contactpersonen, aanvragen
//   PUT  /partners/:id                          gegevens wijzigen (niet de status)
//   POST /partners/:id/besluit { besluit, bericht }   goedkeuren, afwijzen, blokkeren, deblokkeren (beheerder); mail aan de partner
//   POST /partners/:id/gebruikers               contactpersoon toevoegen, met uitnodiging (beheerder)
//   PUT  /partners/:id/gebruikers/:gid          naam wijzigen, blokkeren of deblokkeren (beheerder)
//   POST /partners/:id/gebruikers/:gid/uitnodigen   een link om een wachtwoord in te stellen (beheerder)
//
// Rechten komen alleen doordat kantoor ze geeft: een partner kan pas inloggen als zijn status `actief` is (eisPartner)
// én de contactpersoon actief is. Afwijzen zet de status op `geblokkeerd` (het model kent geen aparte stand 'afgewezen');
// elk besluit komt met datum en naam bovenaan de interne notitie, want een logboek per partner is er nog niet.
// Eigen SQL: de kern heeft voor partners nog geen module.
//
// TOEGANG: kantoor met de rol beheerder of planner (eisBeheer); alles wat rechten geeft of afneemt alleen een beheerder.
import { Router } from 'express';
import { q, tx } from '../db.js';
import { eisBeheer, eisBeheerder, veilig, Fout, beperk } from '../auth.js';
import { maakCode, stuurAccountMail } from '../accounts.js';
import { lijstAanvragen } from '../aanvragen.js';
import { geldigEmail, schoonEmail, schoonPostcode } from '../klanten.js';
import { basisUrl, voornaam } from '../berichten.js';
import { nu, nuMoment } from '../tijd.js';

export const kantoorPartners = Router();
kantoorPartners.use(eisBeheer);

const zoekRem = beperk(600);
const schrijfRem = beperk(200);
const mailRem = beperk(30);
export const UITNODIGING_UREN = 72;

const tekst = (v, max = 200) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const isId = v => /^\d{1,9}$/.test(String(v ?? ''));
const veldFout = (veld, bericht, status = 400) => Object.assign(new Fout(status, bericht), { veld });
// Een Fout met `veld` gaat als { fout, veld } naar het scherm, zodat de melding bij het juiste veld komt.
const metVeld = fn => veilig(async (req, res, next) => {
  try { await fn(req, res, next); } catch (e) { if (e.veld && e.status < 500) return res.status(e.status).json({ fout: e.message, veld: e.veld }); throw e; }
});

async function haalPartner(id, vraag = q) {
  const [p] = isId(id) ? await vraag('SELECT * FROM partners WHERE id=$1 AND organisatie_id=1', [id]) : [];
  if (!p) throw new Fout(404, 'Partner niet gevonden');
  return p;
}
const gebruikersVan = (partnerId, vraag = q) => vraag(
  `SELECT id, naam, email, actief, (wachtwoord_hash IS NOT NULL) AS heeft_wachtwoord, email_bevestigd_op, laatst_ingelogd, aangemaakt_op
     FROM partner_gebruikers WHERE partner_id=$1 ORDER BY actief DESC, id`, [partnerId]);

function partnerInvoer(b = {}, { nieuw = false } = {}) {
  const v = {};
  if (b.naam !== undefined || nieuw) { v.naam = tekst(b.naam, 200); if (!v.naam) throw veldFout('naam', 'Vul de naam van het bedrijf in.'); }
  if (b.kvk !== undefined) { v.kvk = tekst(b.kvk, 20)?.replace(/\s/g, '') ?? null; if (v.kvk && !/^\d{8}$/.test(v.kvk)) throw veldFout('kvk', 'Een KvK-nummer heeft 8 cijfers.'); }
  if (b.contact_email !== undefined) { v.contact_email = schoonEmail(b.contact_email) || null; if (v.contact_email && !geldigEmail(v.contact_email)) throw veldFout('contact_email', 'Vul een geldig e-mailadres in.'); }
  if (b.contact_telefoon !== undefined) { v.contact_telefoon = tekst(b.contact_telefoon, 40); if (v.contact_telefoon && !/^\+?[\d\s()./-]{6,40}$/.test(v.contact_telefoon)) throw veldFout('contact_telefoon', 'Vul een geldig telefoonnummer in.'); }
  if (b.postcode !== undefined) { v.postcode = schoonPostcode(b.postcode); if (v.postcode && !/^\d{4}[A-Z]{2}$/.test(v.postcode)) throw veldFout('postcode', 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.'); }
  for (const [k, max] of [['contact_naam', 200], ['straat', 200], ['huisnummer', 20], ['plaats', 120], ['notitie', 4000]]) if (b[k] !== undefined) v[k] = tekst(b[k], max);
  return v;
}
function gebruikerInvoer(b = {}) {
  const naam = tekst(b.naam, 200), email = schoonEmail(b.email);
  if (!naam) throw veldFout('gebruiker_naam', 'Vul de naam van de contactpersoon in.');
  if (!geldigEmail(email)) throw veldFout('gebruiker_email', 'Vul een geldig e-mailadres in.');
  return { naam, email };
}

/** Een link om een wachtwoord in te stellen. De link zelf komt nooit in een antwoord of logregel. */
async function nodigUit(g, partnerNaam) {
  const code = await maakCode('partner', g.id, 'wachtwoord_vergeten', { minuten: UITNODIGING_UREN * 60 });
  return stuurAccountMail({
    aan: g.email, onderwerp: `Je account voor het partnerportaal van IkMaakJeFiets`,
    tekst: `Hoi${voornaam(g.naam) ? ` ${voornaam(g.naam)}` : ''},\n\nJe bent toegevoegd als contactpersoon van ${partnerNaam} in het partnerportaal van IkMaakJeFiets. Daar meld je reparaties aan en volg je ze.\n\nKies via deze link je wachtwoord:\n\n${basisUrl()}/partner/nieuw-wachtwoord?code=${code}\n\nDe link werkt één keer en is ${UITNODIGING_UREN} uur geldig.`,
  });
}
/** Mail aan iedereen van de partner (contactadres en actieve contactpersonen, elk adres één keer). */
async function mailPartner(p, onderwerp, tekstVan) {
  const adressen = new Map();
  if (p.contact_email) adressen.set(p.contact_email, p.contact_naam || null);
  for (const g of await q('SELECT naam, email FROM partner_gebruikers WHERE partner_id=$1 AND actief', [p.id])) adressen.set(g.email, g.naam);
  const uit = [];
  for (const [aan, naam] of adressen) uit.push({ aan, status: await stuurAccountMail({ aan, onderwerp, tekst: tekstVan(naam) }) });
  return uit;
}
const notitieRegel = (wie, wat) => `${nu().datum.split('-').reverse().join('-')} ${wat} (${wie})`;

// ---- Lijst -----------------------------------------------------------------------------------------------
kantoorPartners.get('/partners', zoekRem, veilig(async (req, res) => {
  const waar = ['p.organisatie_id=1'], w = [];
  if (['aangevraagd', 'actief', 'geblokkeerd'].includes(req.query.status)) { w.push(req.query.status); waar.push(`p.status=$${w.length}`); }
  const zoek = String(req.query.zoek || '').trim().slice(0, 100);
  if (zoek) {
    w.push(`%${zoek.replace(/[%_\\]/g, m => `\\${m}`)}%`);
    waar.push(`(p.naam ILIKE $${w.length} OR p.contact_naam ILIKE $${w.length} OR p.contact_email ILIKE $${w.length} OR p.kvk ILIKE $${w.length}
              OR EXISTS (SELECT 1 FROM partner_gebruikers g WHERE g.partner_id=p.id AND (g.naam ILIKE $${w.length} OR g.email ILIKE $${w.length})))`);
  }
  const partners = await q(
    `SELECT p.id, p.naam, p.kvk, p.contact_naam, p.contact_email, p.plaats, p.status, p.aangemaakt_op,
            (SELECT count(*)::int FROM partner_gebruikers g WHERE g.partner_id=p.id AND g.actief) AS gebruikers,
            (SELECT count(*)::int FROM aanvragen a WHERE a.partner_id=p.id) AS aanvragen,
            (SELECT count(*)::int FROM aanvragen a WHERE a.partner_id=p.id AND a.status IN ('nieuw','afwachting','goedgekeurd')) AS lopend,
            (SELECT max(a.aangemaakt_op) FROM aanvragen a WHERE a.partner_id=p.id) AS laatste_aanvraag
       FROM partners p WHERE ${waar.join(' AND ')}
      ORDER BY (p.status='aangevraagd') DESC, (p.status='geblokkeerd') ASC, lower(p.naam) LIMIT 500`, w);
  const tellers = Object.fromEntries((await q('SELECT status, count(*)::int AS n FROM partners WHERE organisatie_id=1 GROUP BY status')).map(r => [r.status, r.n]));
  res.json({ partners, tellers: { aangevraagd: tellers.aangevraagd || 0, actief: tellers.actief || 0, geblokkeerd: tellers.geblokkeerd || 0 } });
}));

kantoorPartners.get('/partners/teller', veilig(async (_req, res) => {
  const [{ n }] = await q(`SELECT count(*)::int AS n FROM partners WHERE organisatie_id=1 AND status='aangevraagd'`);
  res.json({ aangemeld: n });
}));

// ---- Aanmaken door kantoor ---------------------------------------------------------------------------------
kantoorPartners.post('/partners', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const v = partnerInvoer(req.body, { nieuw: true });
  const g = req.body?.gebruiker && (req.body.gebruiker.naam || req.body.gebruiker.email) ? gebruikerInvoer(req.body.gebruiker) : null;
  const status = req.body?.status === 'aangevraagd' ? 'aangevraagd' : 'actief';
  const { p, gebruiker } = await tx(async vraag => {
    const rij = { ...v, status, notitie: [notitieRegel(req.gebruiker.naam, 'aangemaakt door kantoor'), v.notitie].filter(Boolean).join('\n') };
    const kol = Object.keys(rij);
    const [p] = await vraag(`INSERT INTO partners (${kol.join(', ')}) VALUES (${kol.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, kol.map(k => rij[k]));
    let gebruiker = null;
    if (g) {
      const [bestaat] = await vraag('SELECT 1 FROM partner_gebruikers WHERE email=$1', [g.email]);
      if (bestaat) throw veldFout('gebruiker_email', 'Dit e-mailadres hoort al bij een contactpersoon (van deze of een andere partner).', 409);
      [gebruiker] = await vraag('INSERT INTO partner_gebruikers (partner_id, naam, email) VALUES ($1,$2,$3) RETURNING id, naam, email', [p.id, g.naam, g.email]);
    }
    return { p, gebruiker };
  });
  const mail = gebruiker && req.body.gebruiker.uitnodigen !== false ? await nodigUit(gebruiker, p.naam) : null;
  res.status(201).json({ partner: p, mail });
}));

// ---- Partnerkaart --------------------------------------------------------------------------------------------
kantoorPartners.get('/partners/:id', veilig(async (req, res) => {
  const p = await haalPartner(req.params.id);
  const [gebruikers, aanvragen, [cijfers]] = await Promise.all([
    gebruikersVan(p.id),
    lijstAanvragen({ partner_id: p.id, limiet: 100 }),
    q(`SELECT count(*)::int AS totaal, count(*) FILTER (WHERE status IN ('nieuw','afwachting','goedgekeurd'))::int AS lopend,
              count(*) FILTER (WHERE status='afgerond')::int AS afgerond FROM aanvragen WHERE partner_id=$1`, [p.id]),
  ]);
  res.json({ partner: p, gebruikers, aanvragen: aanvragen.aanvragen, cijfers });
}));

kantoorPartners.put('/partners/:id', schrijfRem, metVeld(async (req, res) => {
  const p = await haalPartner(req.params.id);
  const v = partnerInvoer(req.body);
  const kol = Object.keys(v);
  if (!kol.length) return res.json(p);
  const [rij] = await q(`UPDATE partners SET ${kol.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1 RETURNING *`, [p.id, ...kol.map(k => v[k])]);
  res.json(rij);
}));

// ---- Besluiten over de stand ---------------------------------------------------------------------------------
const BESLUITEN = {
  goedkeuren: { van: ['aangevraagd'], naar: 'actief', tekst: 'goedgekeurd' },
  afwijzen: { van: ['aangevraagd'], naar: 'geblokkeerd', tekst: 'aanmelding afgewezen', reden: true },
  blokkeren: { van: ['actief'], naar: 'geblokkeerd', tekst: 'geblokkeerd', reden: true },
  deblokkeren: { van: ['geblokkeerd'], naar: 'actief', tekst: 'gedeblokkeerd' },
};
kantoorPartners.post('/partners/:id/besluit', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const b = BESLUITEN[req.body?.besluit];
  if (!b) throw new Fout(400, 'Kies goedkeuren, afwijzen, blokkeren of deblokkeren.');
  const bericht = tekst(req.body.bericht, 2000);
  if (b.reden && !bericht) throw veldFout('bericht', 'Schrijf erbij waarom. Bij afwijzen krijgt de partner dit te lezen.');
  const mailen = req.body.mailen !== false;
  const p = await tx(async vraag => {
    const oud = await haalPartner(req.params.id, vraag);
    if (!b.van.includes(oud.status)) throw new Fout(409, `Dat kan niet: de partner staat op ${oud.status}.`);
    const regel = notitieRegel(req.gebruiker.naam, b.tekst + (bericht ? `: ${bericht}` : ''));
    const [rij] = await vraag(`UPDATE partners SET status=$2, notitie=$3 WHERE id=$1 RETURNING *`, [oud.id, b.naar, [regel, oud.notitie].filter(Boolean).join('\n').slice(0, 8000)]);
    return rij;
  });
  let mail = [];
  const besluit = req.body.besluit;
  if (mailen && (besluit === 'goedkeuren' || besluit === 'afwijzen' || bericht)) {
    const onderwerp = { goedkeuren: 'Welkom als partner van IkMaakJeFiets', afwijzen: 'Je aanmelding als partner van IkMaakJeFiets', blokkeren: 'Je partneraccount bij IkMaakJeFiets is geblokkeerd', deblokkeren: 'Je partneraccount bij IkMaakJeFiets werkt weer' }[besluit];
    const kern = {
      goedkeuren: `Goed nieuws: ${p.naam} is goedgekeurd als partner. Je kunt nu inloggen in het partnerportaal en reparaties aanmelden:\n\n${basisUrl()}/partner`,
      afwijzen: `Bedankt voor je aanmelding als partner. We hebben besloten ${p.naam} (nu) niet als partner aan te nemen.`,
      blokkeren: `Het partneraccount van ${p.naam} is geblokkeerd. Je kunt voorlopig niet inloggen in het partnerportaal.`,
      deblokkeren: `Het partneraccount van ${p.naam} werkt weer. Je kunt inloggen via ${basisUrl()}/partner`,
    }[besluit];
    mail = await mailPartner(p, onderwerp, naam => `Hoi${voornaam(naam) ? ` ${voornaam(naam)}` : ''},\n\n${kern}${bericht ? `\n\n${bericht}` : ''}\n\nGroet,\nIkMaakJeFiets`);
  }
  res.json({ partner: p, mail });
}));

// ---- Contactpersonen -------------------------------------------------------------------------------------------
kantoorPartners.post('/partners/:id/gebruikers', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const p = await haalPartner(req.params.id);
  const g = gebruikerInvoer(req.body);
  const [bestaat] = await q('SELECT partner_id FROM partner_gebruikers WHERE email=$1', [g.email]);
  if (bestaat) throw veldFout('gebruiker_email', bestaat.partner_id === p.id ? 'Deze contactpersoon staat er al.' : 'Dit e-mailadres hoort al bij een contactpersoon van een andere partner.', 409);
  const [rij] = await q('INSERT INTO partner_gebruikers (partner_id, naam, email) VALUES ($1,$2,$3) RETURNING id, naam, email', [p.id, g.naam, g.email]);
  const mail = req.body.uitnodigen !== false ? await nodigUit(rij, p.naam) : null;
  res.status(201).json({ gebruiker: (await gebruikersVan(p.id)).find(x => x.id === rij.id), mail, partner_actief: p.status === 'actief' });
}));

kantoorPartners.put('/partners/:id/gebruikers/:gid', eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const p = await haalPartner(req.params.id);
  if (!isId(req.params.gid)) throw new Fout(404, 'Contactpersoon niet gevonden');
  const zet = [], w = [req.params.gid, p.id];
  if (req.body?.naam !== undefined) { const n = tekst(req.body.naam, 200); if (!n) throw veldFout('gebruiker_naam', 'Vul een naam in.'); w.push(n); zet.push(`naam=$${w.length}`); }
  if (req.body?.actief !== undefined) { w.push(req.body.actief === true); zet.push(`actief=$${w.length}`); }
  if (!zet.length) throw new Fout(400, 'Er is niets om te wijzigen.');
  const [rij] = await q(`UPDATE partner_gebruikers SET ${zet.join(', ')} WHERE id=$1 AND partner_id=$2 RETURNING id`, w);
  if (!rij) throw new Fout(404, 'Contactpersoon niet gevonden');
  res.json((await gebruikersVan(p.id)).find(x => x.id === rij.id));
}));

kantoorPartners.post('/partners/:id/gebruikers/:gid/uitnodigen', eisBeheerder, mailRem, veilig(async (req, res) => {
  const p = await haalPartner(req.params.id);
  const [g] = isId(req.params.gid) ? await q('SELECT id, naam, email, actief FROM partner_gebruikers WHERE id=$1 AND partner_id=$2', [req.params.gid, p.id]) : [];
  if (!g) throw new Fout(404, 'Contactpersoon niet gevonden');
  if (!g.actief) throw new Fout(409, 'Deze contactpersoon is geblokkeerd. Deblokkeer eerst.');
  res.json({ ok: true, status: await nodigUit(g, p.naam), geldig_uren: UITNODIGING_UREN, partner_actief: p.status === 'actief', op: nuMoment() });
}));
