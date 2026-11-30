// Beheer, vierde deel (versie 0.15): berichten met monteurs, de tellers voor het menu en zoeken door alles heen.
import { Router } from 'express';
import { q } from '../db.js';
import { veilig, Fout, eisBeheer } from '../auth.js';
import { aandacht } from '../operatie.js';
import { nu, datumTekst, momentTekst } from '../tijd.js';
import { gesprek, plaatsBericht, markeerGelezen, schoonBericht, alsId } from '../monteurberichten.js';
import { aantalNieuw } from '../portaalbron.js';

export const beheer4 = Router();
beheer4.use(eisBeheer);
const ORG = 1;

// ---- Berichten tussen kantoor en monteur ---------------------------------------------------------
/** Per monteur één gesprek. Elke actieve monteur staat erin, plus oud-monteurs met wie nog een gesprek loopt. */
beheer4.get('/monteurberichten', veilig(async (_req, res) => {
  const rijen = await q(
    `SELECT m.id AS monteur_id, m.naam, m.actief, l.id AS laatste_id, l.van, l.tekst, l.aangemaakt_op,
            (SELECT count(*)::int FROM monteurberichten b WHERE b.monteur_id = m.id AND b.van = 'monteur' AND b.gelezen_op IS NULL) AS ongelezen
       FROM monteurs m LEFT JOIN LATERAL (SELECT b.id, b.van, b.tekst, b.aangemaakt_op FROM monteurberichten b WHERE b.monteur_id = m.id ORDER BY b.id DESC LIMIT 1) l ON true
      WHERE m.organisatie_id=$1 AND (m.actief OR l.id IS NOT NULL)
      ORDER BY (SELECT count(*) FROM monteurberichten b WHERE b.monteur_id = m.id AND b.van = 'monteur' AND b.gelezen_op IS NULL) > 0 DESC, l.id DESC NULLS LAST, m.naam`, [ORG]);
  res.json({
    gesprekken: rijen.map(r => ({
      monteur_id: r.monteur_id, naam: r.naam, actief: r.actief,
      laatste: r.laatste_id ? { van: r.van, tekst: r.tekst, tijd_tekst: momentTekst(r.aangemaakt_op) } : null,
      ongelezen: r.ongelezen,
    })),
  });
}));

async function vindMonteur(id) {
  const [m] = alsId(id) ? await q('SELECT id, naam, actief FROM monteurs WHERE id=$1 AND organisatie_id=$2', [alsId(id), ORG]) : [];
  if (!m) throw new Fout(404, 'Monteur niet gevonden');
  return m;
}

/** Het gesprek met één monteur. Wat de monteur schreef staat daarna op gelezen; in dit antwoord zie je nog wat nieuw was. */
beheer4.get('/monteurberichten/:monteurId', veilig(async (req, res) => {
  const m = await vindMonteur(req.params.monteurId);
  const berichten = await gesprek(m.id);
  await markeerGelezen(m.id, 'monteur');
  res.json({ monteur: { id: m.id, naam: m.naam }, berichten });
}));

beheer4.post('/monteurberichten/:monteurId', veilig(async (req, res) => {
  const m = await vindMonteur(req.params.monteurId);
  if (!m.actief) throw new Fout(409, `${m.naam} is niet meer actief en kan geen berichten lezen.`);
  const tekst = schoonBericht(req.body.tekst);
  // Een werkorder die niet bestaat wordt stil weggelaten.
  const [wo] = alsId(req.body.werkorder_id) ? await q('SELECT id FROM werkorders WHERE id=$1 AND organisatie_id=$2', [alsId(req.body.werkorder_id), ORG]) : [];
  const id = await plaatsBericht({ monteurId: m.id, van: 'kantoor', afzender: req.gebruiker.naam, tekst, werkorderId: wo?.id ?? null, orgId: ORG });
  res.status(201).json({ ok: true, id });
}));

// ---- Tellers voor het menu -----------------------------------------------------------------------
/** Het menu vraagt dit elke halve minuut op: alleen aantallen, geen lijsten. */
beheer4.get('/tellers', veilig(async (req, res) => {
  const [t] = await q(
    `SELECT (SELECT count(*)::int FROM meldingen WHERE organisatie_id=$1 AND afgehandeld_op IS NULL) AS meldingen,
            (SELECT count(*)::int FROM monteurberichten WHERE organisatie_id=$1 AND van = 'monteur' AND gelezen_op IS NULL) AS berichten`, [ORG]);
  // nieuw (0.16): tickets uit het portaal die op beoordeling wachten; 0 zolang PORTAAL_BRON uit staat.
  res.json({ meldingen: t.meldingen, berichten: t.berichten, aandacht: (await aandacht(ORG)).length, nieuw: await aantalNieuw(req.gebruiker) });
}));

// ---- Zoeken overal -------------------------------------------------------------------------------
const adresTekst = wo => [[wo.straat, wo.huisnummer].filter(Boolean).join(' '), [wo.postcode, wo.plaats].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** 'JJJJ-MM-DD', 'D-M' of 'D-M-JJJJ' als datum, of null als het geen (bestaande) datum is. Zonder jaar: dit jaar. */
function alsDatum(tekst) {
  const iso = tekst.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), nl = tekst.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{4}))?$/);
  if (!iso && !nl) return null;
  const [jaar, maand, dag] = iso ? [iso[1], iso[2], iso[3]] : [nl[3] || nu().datum.slice(0, 4), nl[2], nl[1]];
  const datum = `${jaar}-${String(maand).padStart(2, '0')}-${String(dag).padStart(2, '0')}`;
  const d = new Date(`${datum}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === datum ? datum : null;
}

beheer4.get('/zoek', veilig(async (req, res) => {
  const tekst = String(req.query.q || '').trim().slice(0, 100);
  if (tekst.length < 2) return res.json({ werkorders: [], monteurs: [], ritten: [] });
  // Tekens die in LIKE iets betekenen tellen hier als gewone tekens.
  const lijkt = s => `%${s.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
  const deel = lijkt(tekst), aaneen = lijkt(tekst.replace(/\s/g, ''));
  // Een telefoonnummer vind je ook als het anders is geschreven (spaties, streepjes, +31 of 06).
  const cijfers = /^[\d\s+()-]+$/.test(tekst) ? tekst.replace(/\D/g, '') : '';
  const nummer = cijfers.length >= 3 ? `%${cijfers.length >= 9 ? cijfers.replace(/^(0031|31|0)/, '') : cijfers}%` : null;
  const werkorders = await q(
    `SELECT w.id, w.extern_ref, w.klant_naam, w.straat, w.huisnummer, w.postcode, w.plaats, w.status, r.datum
       FROM werkorders w LEFT JOIN ritten r ON r.id = w.rit_id
      WHERE w.organisatie_id=$1 AND (lower(w.klant_naam) LIKE $2 OR lower(w.extern_ref) LIKE $2 OR lower(coalesce(w.email, '')) LIKE $2
         OR lower(coalesce(w.straat, '') || ' ' || coalesce(w.huisnummer, '')) LIKE $2 OR replace(lower(coalesce(w.postcode, '')), ' ', '') LIKE $3
         OR lower(coalesce(w.telefoon, '')) LIKE $2 OR ($4::text IS NOT NULL AND regexp_replace(coalesce(w.telefoon, ''), '[^0-9]', '', 'g') LIKE $4))
      ORDER BY w.aangemaakt_op DESC, w.id DESC LIMIT 8`, [ORG, deel, aaneen, nummer]);
  const monteurs = await q('SELECT id, naam FROM monteurs WHERE organisatie_id=$1 AND lower(naam) LIKE $2 ORDER BY actief DESC, naam LIMIT 8', [ORG, deel]);
  // Ritten: een datum geeft de ritten van die dag, een naam de komende ritten van die monteur.
  const datum = alsDatum(tekst);
  const ritten = datum
    ? await q(`SELECT r.id, r.datum, r.status, m.naam AS monteur FROM ritten r JOIN monteurs m ON m.id = r.monteur_id WHERE r.organisatie_id=$1 AND r.datum=$2 ORDER BY m.naam LIMIT 8`, [ORG, datum])
    : await q(`SELECT r.id, r.datum, r.status, m.naam AS monteur FROM ritten r JOIN monteurs m ON m.id = r.monteur_id
                WHERE r.organisatie_id=$1 AND r.datum >= $2 AND lower(m.naam) LIKE $3 ORDER BY r.datum, m.naam LIMIT 8`, [ORG, nu().datum, deel]);
  res.json({
    werkorders: werkorders.map(w => ({ id: w.id, extern_ref: w.extern_ref, klant_naam: w.klant_naam, adres: adresTekst(w), status: w.status, datum: w.datum ?? null })),
    monteurs,
    ritten: ritten.map(r => ({ id: r.id, datum: r.datum, datum_tekst: datumTekst(r.datum), monteur: r.monteur, status: r.status })),
  });
}));
