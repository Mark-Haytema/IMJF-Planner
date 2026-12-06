// Beheer, tweede deel: gebruikers, vaste weekindeling, afwezigheid, werkorder-details,
// opnieuw plannen en spoed invoegen.
import { Router } from 'express';
import { q, tx, organisatie } from '../db.js';
import { veilig, Fout, eisBeheer, eisBeheerder, hashWachtwoord, nieuwToken } from '../auth.js';
import { log } from '../logboek.js';
import { werkPlanningBij } from '../automaat.js';
import { voegInOpRit } from '../planning.js';
import { stuurKlantbericht, meldPortaal, planUrl, volgUrl, waLinkVoorStand } from '../berichten.js';
import { nu } from '../tijd.js';

export const beheer2 = Router();
beheer2.use(eisBeheer);
const ORG = 1;

beheer2.get('/ik', (req, res) => res.json(req.gebruiker));

// ---- Gebruikers (alleen een beheerder) ---------------------------------------------------------
const veiligeGebruiker = g => ({ id: g.id, naam: g.naam, email: g.email, rol: g.rol, actief: g.actief, laatst_ingelogd: g.laatst_ingelogd, tweede_stap: !!g.totp_actief });
function controleer(b, nieuw) {
  const naam = String(b.naam || '').trim(), email = String(b.email || '').trim().toLowerCase();
  if (!naam) throw new Fout(400, 'Vul een naam in');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Fout(400, 'Vul een geldig e-mailadres in');
  if ((nieuw || b.wachtwoord) && String(b.wachtwoord || '').length < 10) throw new Fout(400, 'Het wachtwoord moet minstens 10 tekens zijn');
  // v2: de rol werkplaats ziet alleen het werkplaatsbord (zie eisBeheer en eisRol in src/auth.js).
  return { naam, email, rol: ['beheerder', 'werkplaats'].includes(b.rol) ? b.rol : 'planner', actief: b.actief !== false };
}
async function nogEenBeheerder(behalveId) {
  const [{ n }] = await q(`SELECT count(*)::int AS n FROM gebruikers WHERE rol='beheerder' AND actief AND id <> $1`, [behalveId]);
  return n > 0;
}

beheer2.get('/gebruikers', eisBeheerder, veilig(async (_req, res) => res.json((await q('SELECT * FROM gebruikers WHERE organisatie_id=$1 ORDER BY naam', [ORG])).map(veiligeGebruiker))));

beheer2.post('/gebruikers', eisBeheerder, veilig(async (req, res) => {
  const g = controleer(req.body, true);
  try {
    const [rij] = await q('INSERT INTO gebruikers (organisatie_id, naam, email, wachtwoord_hash, rol, actief) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [ORG, g.naam, g.email, hashWachtwoord(req.body.wachtwoord), g.rol, g.actief]);
    res.status(201).json(veiligeGebruiker(rij));
  } catch (e) { if (e.code === '23505') throw new Fout(409, 'Er bestaat al een gebruiker met dit e-mailadres'); throw e; }
}));

beheer2.put('/gebruikers/:id', eisBeheerder, veilig(async (req, res) => {
  const id = Number(req.params.id), g = controleer(req.body, false);
  const [oud] = await q('SELECT * FROM gebruikers WHERE id=$1', [id]);
  if (!oud) throw new Fout(404, 'Gebruiker niet gevonden');
  // De laatste beheerder mag zichzelf niet buitensluiten (als er eigen accounts zijn, moet er één beheerder blijven).
  if (oud.rol === 'beheerder' && oud.actief && (g.rol !== 'beheerder' || !g.actief) && !(await nogEenBeheerder(id))) throw new Fout(409, 'Er moet minstens één actieve beheerder blijven');
  const [rij] = await q('UPDATE gebruikers SET naam=$2, email=$3, rol=$4, actief=$5, wachtwoord_hash=COALESCE($6, wachtwoord_hash) WHERE id=$1 RETURNING *',
    [id, g.naam, g.email, g.rol, g.actief, req.body.wachtwoord ? hashWachtwoord(req.body.wachtwoord) : null]);
  res.json(veiligeGebruiker(rij));
}));

beheer2.delete('/gebruikers/:id', eisBeheerder, veilig(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.gebruiker.id) throw new Fout(409, 'Je kunt je eigen account niet verwijderen');
  const [oud] = await q('SELECT * FROM gebruikers WHERE id=$1', [id]);
  if (oud?.rol === 'beheerder' && oud.actief && !(await nogEenBeheerder(id))) throw new Fout(409, 'Er moet minstens één actieve beheerder blijven');
  await q('DELETE FROM gebruikers WHERE id=$1', [id]);
  res.json({ ok: true });
}));

// ---- Rooster (tot 0.21: vaste weekindeling) ---------------------------------------------------
// Per monteur en weekdag één regel. Met `dynamisch` kiest de planner zelf de regio's (src/dynamisch.js); zonder is het een
// vaste rit in de opgegeven regio's, die vanzelf open gaat.
beheer2.get('/weekindeling', veilig(async (_req, res) => {
  res.json(await q(`SELECT w.*, m.naam AS monteur_naam, (SELECT string_agg(x.naam, ', ' ORDER BY x.naam) FROM regios x WHERE x.id = w.regio_id OR x.id = ANY(w.extra_regio_ids)) AS regio_naam FROM weekindeling w JOIN monteurs m ON m.id=w.monteur_id
                      LEFT JOIN regios g ON g.id=w.regio_id WHERE w.organisatie_id=$1 ORDER BY m.naam, (w.weekdag + 6) % 7`, [ORG]));
}));

beheer2.post('/weekindeling', veilig(async (req, res) => {
  const b = req.body, dagen = (Array.isArray(b.weekdagen) ? b.weekdagen : [b.weekdag]).map(Number).filter(d => d >= 0 && d <= 6);
  const start = Number(b.start_min ?? 510), eind = Number(b.eind_min ?? 1110);
  if (!b.monteur_id || !dagen.length) throw new Fout(400, 'Kies een monteur en minstens één dag');
  if (!(eind > start)) throw new Fout(400, 'Eindtijd moet na de starttijd liggen');
  const dynamisch = b.dynamisch === true || b.dynamisch === 1 || b.dynamisch === '1';
  for (const d of dagen) {
    await q(
      `INSERT INTO weekindeling (organisatie_id, monteur_id, weekdag, regio_id, start_min, eind_min, pauze_min, alleen_zakelijk, werk, extra_regio_ids, voertuig_id, naam, weken, dynamisch) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (monteur_id, weekdag) DO UPDATE SET regio_id=$4, start_min=$5, eind_min=$6, pauze_min=$7, alleen_zakelijk=$8, werk=$9, extra_regio_ids=$10, voertuig_id=$11, naam=$12, weken=$13, dynamisch=$14`,
      [ORG, Number(b.monteur_id), d, !dynamisch && b.regio_id ? Number(b.regio_id) : null, start, eind, Math.max(0, Number(b.pauze_min ?? 30) || 0), !!b.alleen_zakelijk,
        ['stop', 'transport'].includes(b.werk) ? b.werk : 'alles', dynamisch ? [] : (Array.isArray(b.extra_regio_ids) ? b.extra_regio_ids : []).map(Number).filter(Boolean), b.voertuig_id ? Number(b.voertuig_id) : null,
        String(b.naam || '').trim().slice(0, 60) || null, ['even', 'oneven'].includes(b.weken) ? b.weken : 'alle', dynamisch]);
  }
  res.status(201).json({ ok: true, ...(await werkPlanningBij(ORG, 'wijziging')) });
}));

beheer2.delete('/weekindeling/:id', veilig(async (req, res) => {
  await q('DELETE FROM weekindeling WHERE id=$1 AND organisatie_id=$2', [req.params.id, ORG]);
  res.json({ ok: true });
}));

// ---- Afwezigheid van monteurs ------------------------------------------------------------------
beheer2.get('/afwezigheid', veilig(async (_req, res) => {
  res.json(await q(`SELECT a.*, m.naam AS monteur_naam FROM afwezigheid a JOIN monteurs m ON m.id=a.monteur_id WHERE a.organisatie_id=$1 AND a.tot >= $2 ORDER BY a.van`, [ORG, nu().datum]));
}));

beheer2.post('/afwezigheid', veilig(async (req, res) => {
  const b = req.body, van = String(b.van || ''), tot = String(b.tot || b.van || '');
  if (!b.monteur_id || !/^\d{4}-\d\d-\d\d$/.test(van) || !/^\d{4}-\d\d-\d\d$/.test(tot) || tot < van) throw new Fout(400, 'Kies een monteur en een geldige periode');
  await q('INSERT INTO afwezigheid (organisatie_id, monteur_id, van, tot, reden) VALUES ($1,$2,$3,$4,$5)', [ORG, Number(b.monteur_id), van, tot, String(b.reden || '').slice(0, 200) || null]);
  // Lege ritten in de periode vervallen; ritten waar al klanten op staan blijven en worden gemeld.
  const leeg = await q(
    `DELETE FROM ritten r WHERE r.monteur_id=$1 AND r.datum BETWEEN $2 AND $3 AND r.status IN ('open','gesloten')
        AND NOT EXISTS (SELECT 1 FROM werkorders w WHERE w.rit_id = r.id AND w.status <> 'geannuleerd') RETURNING r.datum`, [Number(b.monteur_id), van, tot]);
  const metWerk = await q(
    `SELECT r.datum, count(w.id)::int AS stops FROM ritten r JOIN werkorders w ON w.rit_id=r.id AND w.status <> 'geannuleerd'
      WHERE r.monteur_id=$1 AND r.datum BETWEEN $2 AND $3 GROUP BY r.datum ORDER BY r.datum`, [Number(b.monteur_id), van, tot]);
  res.status(201).json({ ok: true, ritten_vervallen: leeg.length, ritten_met_werk: metWerk });
}));

beheer2.delete('/afwezigheid/:id', veilig(async (req, res) => {
  await q('DELETE FROM afwezigheid WHERE id=$1 AND organisatie_id=$2', [req.params.id, ORG]);
  res.json({ ok: true, ...(await werkPlanningBij(ORG, 'wijziging')) });
}));

// ---- Werkorder: alles op één plek ----------------------------------------------------------------
beheer2.get('/werkorders/:id/details', veilig(async (req, res) => {
  const [wo] = await q(
    `SELECT w.*, r.datum, r.status AS rit_status, m.naam AS monteur_naam, s.naam AS werksoort, s.code AS werksoort_code, COALESCE(s.soort, 'stop') AS soort
       FROM werkorders w LEFT JOIN ritten r ON r.id=w.rit_id LEFT JOIN monteurs m ON m.id=r.monteur_id LEFT JOIN werksoorten s ON s.id=w.werksoort_id
      WHERE w.id=$1 AND w.organisatie_id=$2`, [req.params.id, ORG]);
  if (!wo) throw new Fout(404, 'Werkorder niet gevonden');
  const o = await organisatie(ORG);
  res.json({
    ...wo, plan_url: planUrl(wo), volg_url: volgUrl(wo), whatsapp_url: await waLinkVoorStand(wo, wo.datum),
    tijdvak: o.instellingen.tijdvakken.find(t => t.code === wo.tijdvak_code)?.label || (wo.spoed ? 'spoed' : ''),
    geschiedenis: await q('SELECT tekst, door, op FROM gebeurtenissen WHERE werkorder_id=$1 ORDER BY id DESC', [wo.id]),
    berichten: await q(`SELECT soort, onderwerp, status, aangemaakt_op FROM berichten WHERE werkorder_id=$1 AND soort <> 'webhook' ORDER BY id DESC`, [wo.id]),
    fotos: await q('SELECT id, aangemaakt_op FROM fotos WHERE werkorder_id=$1 ORDER BY id', [wo.id]),
  });
}));

/**
 * Opnieuw plannen na een niet gelukt of geannuleerd bezoek. Het oude bezoek blijft staan voor de rapportage
 * (met een volgnummer achter de referentie); er komt een nieuwe werkorder die de referentie en de klantlink overneemt.
 */
beheer2.post('/werkorders/:id/opnieuw', veilig(async (req, res) => {
  const nieuw = await tx(async vraag => {
    const [oud] = await vraag('SELECT * FROM werkorders WHERE id=$1 AND organisatie_id=$2 FOR UPDATE', [req.params.id, ORG]);
    if (!oud) throw new Fout(404, 'Werkorder niet gevonden');
    if (!['niet_gelukt', 'geannuleerd'].includes(oud.status)) throw new Fout(409, 'Opnieuw plannen kan na een niet gelukt of geannuleerd bezoek.');
    if (oud.lat == null) throw new Fout(409, 'Van deze werkorder zijn de klantgegevens al gewist.');
    const [{ n }] = await vraag(`SELECT count(*)::int AS n FROM werkorders WHERE organisatie_id=$1 AND extern_ref LIKE $2`, [ORG, `${oud.extern_ref}~%`]);
    await vraag('UPDATE werkorders SET extern_ref=$2, token=$3 WHERE id=$1', [oud.id, `${oud.extern_ref}~${n + 1}`, nieuwToken()]);
    const [w] = await vraag(
      `INSERT INTO werkorders (organisatie_id, extern_ref, klant_naam, email, telefoon, straat, huisnummer, postcode, plaats, lat, lon, werksoort_id, omschrijving,
              duur_min, klanttype, vaardigheden, status, token, taal, klant_opmerking, vorige_id, prioriteit)
       SELECT organisatie_id, $2, klant_naam, email, telefoon, straat, huisnummer, postcode, plaats, lat, lon, werksoort_id, omschrijving,
              duur_min, klanttype, vaardigheden, 'planbaar', $3, taal, klant_opmerking, id, prioriteit FROM werkorders WHERE id=$1 RETURNING *`, [oud.id, oud.extern_ref, oud.token]);
    return w;
  });
  await log(nieuw.id, 'Opnieuw te plannen na een eerder bezoek', req.gebruiker.naam);
  if (req.body.stuur_planlink !== false) await stuurKlantbericht(nieuw, 'planlink');
  meldPortaal(nieuw.id);
  res.status(201).json({ id: nieuw.id, plan_url: planUrl(nieuw) });
}));

/** Spoed: invoegen op een rit die al vastgezet of onderweg is. */
beheer2.post('/werkorders/:id/invoegen', veilig(async (req, res) => {
  res.json(await voegInOpRit(Number(req.params.id), Number(req.body.rit_id), req.gebruiker.naam));
}));

/** Welke stappen van de eerste inrichting zijn gedaan? Voor de "aan de slag"-kaart op het planbord. */
beheer2.get('/inrichting', veilig(async (_req, res) => {
  const [t] = await q(`SELECT (SELECT count(*) FROM monteurs WHERE actief)::int AS monteurs, (SELECT count(*) FROM regios)::int AS regios,
                              (SELECT count(*) FROM ritten WHERE datum >= $1)::int AS ritten, (SELECT count(*) FROM werkorders)::int AS werkorders,
                              (SELECT count(*) FROM gebruikers)::int AS gebruikers`, [nu().datum]);
  res.json(t);
}));

/** Weekoverzicht: per monteur per dag de rit, de bezetting en afwezigheid. */
beheer2.get('/week/:maandag', veilig(async (req, res) => {
  const ma = req.params.maandag;
  if (!/^\d{4}-\d\d-\d\d$/.test(ma)) throw new Fout(400, 'Ongeldige datum');
  const dagen = [...Array(7)].map((_, i) => { const d = new Date(ma + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  const monteurs = await q('SELECT id, naam FROM monteurs WHERE organisatie_id=$1 AND actief ORDER BY naam', [ORG]);
  const ritten = await q(
    `SELECT r.id, r.datum, r.monteur_id, r.status, r.start_min, r.eind_min, r.pauze_min, r.werk, r.naam, (SELECT string_agg(x.naam, ', ' ORDER BY x.naam) FROM regios x WHERE x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AS regio_naam,
            count(w.id)::int AS stops, COALESCE(sum(w.duur_min), 0)::int AS werk_min
       FROM ritten r LEFT JOIN regios g ON g.id=r.regio_id LEFT JOIN werkorders w ON w.rit_id=r.id AND w.status <> 'geannuleerd'
      WHERE r.organisatie_id=$1 AND r.datum BETWEEN $2 AND $3 GROUP BY r.id, g.naam`, [ORG, dagen[0], dagen[6]]);
  const weg = await q('SELECT monteur_id, van, tot, reden FROM afwezigheid WHERE organisatie_id=$1 AND van <= $3 AND tot >= $2', [ORG, dagen[0], dagen[6]]);
  res.json({
    dagen,
    monteurs: monteurs.map(m => ({
      ...m,
      dagen: dagen.map(d => {
        const r = ritten.find(x => x.monteur_id === m.id && x.datum === d), a = weg.find(x => x.monteur_id === m.id && x.van <= d && x.tot >= d);
        return { datum: d, afwezig: a ? (a.reden || 'afwezig') : null, rit: r ? { ...r, ruimte_min: Math.max(1, r.eind_min - r.start_min - (r.pauze_min || 0)) } : null };
      }),
    })),
  });
}));
