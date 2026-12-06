// API achter het planbord en het beheer (kantoor).
import { Router } from 'express';
import { schoonRegels } from '../regels.js';
import { waNummer } from '../berichten.js';
import { q, organisatie, STANDAARD_INSTELLINGEN } from '../db.js';
import { veilig, Fout, eisBeheer, teken, zetCookie, gelijk, beperk, klopWachtwoord } from '../auth.js';
import { log } from '../logboek.js';
import { werkPlanningBij, isAfwezig } from '../automaat.js';
import { optimaliseerRit, zetVolgorde as herbereken, zetVast, heropen, berekenEta, ritBoekbaar, verdeelDag, verplaats, ACTIEF } from '../planning.js';
import { slaWerkorderOp } from './portaal.js';
import { zoekAdres } from '../geocode.js';
import { planUrl, volgUrl, klantVenster, meldPortaal, stuurKlantbericht } from '../berichten.js';
import { nu, datumPlus, weekdag, minTekst, feestdag } from '../tijd.js';
import { motorStatus } from '../rekenmotor.js';
import { zonderHandtekening } from '../akkoord.js';
import { tussenbewijs } from './kantoor-tweestap.js';

export const beheer = Router();
const ORG = 1;

beheer.post('/login', beperk(), veilig(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (email) {
    // Inloggen met een eigen account.
    const [g] = await q('SELECT * FROM gebruikers WHERE lower(email)=$1 AND actief', [email]);
    if (!g || !klopWachtwoord(req.body.wachtwoord, g.wachtwoord_hash)) throw new Fout(401, 'E-mailadres of wachtwoord klopt niet');
    // v2: met de tweede stap aan is het wachtwoord niet genoeg. Er komt een kort geldig tussenbewijs terug (geen sessie);
    // daarmee en met een code uit de app gaat het verder via POST /api/beheer/login/code (src/routes/kantoor-tweestap.js).
    if (g.totp_actief) return res.json({ ok: false, tweede_stap: true, bewijs: tussenbewijs(g) });
    await q('UPDATE gebruikers SET laatst_ingelogd=now() WHERE id=$1', [g.id]);
    zetCookie(req, res, 'beheer', teken({ rol: 'beheer', gid: g.id, naam: g.naam, niveau: g.rol }, 7), 7);
    return res.json({ ok: true, naam: g.naam, rol: g.rol });
  }
  // Zonder e-mailadres: het gedeelde beheerwachtwoord (voor de eerste inrichting en als noodtoegang).
  const ww = process.env.ADMIN_PASSWORD;
  if (!ww) throw new Fout(500, 'ADMIN_PASSWORD is niet ingesteld');
  if (!gelijk(req.body.wachtwoord, ww)) throw new Fout(401, 'Wachtwoord klopt niet');
  zetCookie(req, res, 'beheer', teken({ rol: 'beheer' }, 7), 7);
  res.json({ ok: true, naam: 'Beheer', rol: 'beheerder' });
}));
beheer.post('/uitloggen', (req, res) => { zetCookie(req, res, 'beheer', '', 0); res.json({ ok: true }); });

beheer.use(eisBeheer);

// ---- Stamgegevens: monteurs, regio's, werksoorten -------------------------------------------
const lijst = v => (Array.isArray(v) ? v : String(v || '').split(',')).map(s => String(s).trim().toLowerCase()).filter(Boolean);
const TABELLEN = {
  monteurs: { velden: { naam: String, pincode: String, vaardigheden: lijst, actief: Boolean }, sorteer: 'naam' },
  regios: { velden: { naam: String, postcodes: String }, sorteer: 'naam' },
  werksoorten: { velden: { code: String, naam: String, duur_min: Number, vaardigheden: lijst, soort: v => (['ophalen', 'afleveren'].includes(v) ? v : 'stop') }, sorteer: 'naam' },
  voertuigen: { velden: { naam: String, kenteken: String, actief: Boolean }, sorteer: 'naam' },
  geblokkeerd: { velden: { datum: v => { if (!/^\d{4}-\d\d-\d\d$/.test(String(v))) throw new Fout(400, 'Kies een datum'); return String(v); }, omschrijving: String }, sorteer: 'datum' },
};
for (const [tabel, def] of Object.entries(TABELLEN)) {
  const waarden = body => Object.entries(def.velden).filter(([k]) => body[k] !== undefined).map(([k, type]) => [k, type(body[k])]);
  beheer.get(`/${tabel}`, veilig(async (_req, res) => res.json(await q(`SELECT * FROM ${tabel} WHERE organisatie_id=$1 ORDER BY ${def.sorteer}`, [ORG]))));
  beheer.post(`/${tabel}`, veilig(async (req, res) => {
    const w = waarden(req.body);
    const [rij] = await q(`INSERT INTO ${tabel} (organisatie_id, ${w.map(x => x[0]).join(',')}) VALUES ($1, ${w.map((_, i) => `$${i + 2}`).join(',')}) RETURNING *`, [ORG, ...w.map(x => x[1])]);
    res.status(201).json(rij);
  }));
  beheer.put(`/${tabel}/:id`, veilig(async (req, res) => {
    const w = waarden(req.body);
    const [rij] = await q(`UPDATE ${tabel} SET ${w.map((x, i) => `${x[0]}=$${i + 3}`).join(',')} WHERE id=$1 AND organisatie_id=$2 RETURNING *`, [req.params.id, ORG, ...w.map(x => x[1])]);
    if (!rij) throw new Fout(404, 'Niet gevonden');
    res.json(rij);
  }));
  beheer.delete(`/${tabel}/:id`, veilig(async (req, res) => {
    try { await q(`DELETE FROM ${tabel} WHERE id=$1 AND organisatie_id=$2`, [req.params.id, ORG]); }
    catch { throw new Fout(409, 'Kan niet verwijderd worden: er hangen nog ritten of werkorders aan. Zet een monteur op niet-actief.'); }
    res.json({ ok: true });
  }));
}

// ---- Instellingen ----------------------------------------------------------------------------
beheer.get('/instellingen', veilig(async (_req, res) => {
  const o = await organisatie(ORG);
  res.json({ naam: o.naam, depot_adres: o.depot_adres, depot_lat: o.depot_lat, depot_lon: o.depot_lon, instellingen: o.instellingen });
}));

beheer.put('/instellingen', veilig(async (req, res) => {
  if (req.gebruiker.rol !== 'beheerder') throw new Fout(403, 'Alleen een beheerder mag de instellingen wijzigen.');
  const o = await organisatie(ORG);
  const inst = { ...o.instellingen };
  for (const k of Object.keys(STANDAARD_INSTELLINGEN)) {
    if (req.body.instellingen?.[k] === undefined) continue;
    if (k === 'achtergronden') continue; // eigen route: PUT /api/beheer/achtergronden/keuze (src/routes/kantoor-achtergronden.js)
    if (k.startsWith('dynamisch_')) continue; // eigen route met grenzen: PUT /api/beheer/dynamisch/instellingen (src/routes/kantoor-dynamisch.js)
    if (k === 'tijdvakken') {
      const tv = req.body.instellingen.tijdvakken.map(t => ({ code: String(t.code), label: String(t.label), van: Number(t.van), tot: Number(t.tot), ...(t.standaard === false ? { standaard: false } : {}) }));
      if (!tv.length || tv.some(t => !t.code || !(t.tot > t.van))) throw new Fout(400, 'Ongeldig tijdvak');
      inst.tijdvakken = tv;
    } else if (k === 'merkkleur') {
      const kleur = String(req.body.instellingen.merkkleur).trim();
      if (!/^#[0-9a-f]{6}$/i.test(kleur)) throw new Fout(400, 'Huiskleur moet een kleurcode zijn zoals #F18C25');
      inst.merkkleur = kleur.toUpperCase();
    } else if (k === 'logo_url') {
      const url = String(req.body.instellingen.logo_url).trim();
      if (url && !/^https:\/\/[^\s"'<>]+$/i.test(url)) throw new Fout(400, 'Het logo moet een https-adres zijn');
      inst.logo_url = url;
    } else if (k === 'review_url') {
      const url = String(req.body.instellingen.review_url ?? '').trim();
      if (url && !/^https:\/\/[^\s"'<>]+$/i.test(url)) throw new Fout(400, 'Het adres voor reviews moet een https-adres zijn');
      inst.review_url = url;
    } else if (k === 'review_min_sterren') {
      const sterren = Number(req.body.instellingen.review_min_sterren);
      if (!Number.isInteger(sterren) || sterren < 1 || sterren > 5) throw new Fout(400, 'Kies voor de review-uitnodiging een heel aantal sterren van 1 tot 5');
      inst.review_min_sterren = sterren;
    } else if (k === 'regels') {
      try { inst.regels = schoonRegels(req.body.instellingen.regels, inst); } catch (e) { throw new Fout(400, e.message); }
    } else if (k === 'portaal_url' || k === 'portaal_ticket_url') {
      const u = String(req.body.instellingen[k] || '').trim();
      if (u && !/^https:\/\/[^\s]+$/.test(u)) throw new Fout(400, 'Een adres van het portaal begint met https://');
      inst[k] = u;
    } else if (k === 'aanvraag_soorten') {
      // Welke soorten het openbare aanvraagformulier aanbiedt; kantoor en partners houden ze alle drie.
      const gekozen = req.body.instellingen.aanvraag_soorten;
      const lijst = Array.isArray(gekozen) ? ['op_locatie', 'ophalen_brengen', 'werkplaats'].filter(s => gekozen.includes(s)) : [];
      if (!lijst.length) throw new Fout(400, 'Kies minstens één soort reparatie voor het aanvraagformulier');
      inst.aanvraag_soorten = lijst;
    } else if (k === 'whatsapp_sjablonen') {
      // WATI-sjabloonnamen per soort bericht: kleine letters, cijfers en lage streepjes, zoals WATI ze noemt.
      const uit = {};
      for (const [soort, naam] of Object.entries(req.body.instellingen.whatsapp_sjablonen || {})) {
        const n = String(naam || '').trim();
        if (!n) continue;
        if (!/^[a-z_]{3,20}$/.test(soort) || !/^[A-Za-z0-9_]{1,100}$/.test(n)) throw new Fout(400, `Ongeldige sjabloonnaam bij ${soort}: gebruik de naam precies zoals hij in WATI staat (letters, cijfers en lage streepjes)`);
        uit[soort] = n;
      }
      inst.whatsapp_sjablonen = uit;
    } else if (k === 'whatsapp_nummer') {
      const nr = String(req.body.instellingen.whatsapp_nummer).trim();
      if (nr && !waNummer(nr)) throw new Fout(400, 'Vul een geldig telefoonnummer voor WhatsApp in, bijvoorbeeld 06 12345678');
      inst.whatsapp_nummer = nr;
    } else if (k === 'kantoor_email') {
      const adres = String(req.body.instellingen.kantoor_email).trim();
      if (adres && !/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(adres)) throw new Fout(400, 'Vul voor kantoor één geldig e-mailadres in');
      inst.kantoor_email = adres;
    } else {
      const n = Number(req.body.instellingen[k]);
      if (!Number.isFinite(n) || n < 0) throw new Fout(400, `Ongeldige waarde voor ${k}`);
      inst[k] = n;
    }
  }
  let { depot_lat: lat, depot_lon: lon } = o;
  const adres = req.body.depot_adres ?? o.depot_adres;
  let adresGevonden = true;
  if (adres !== o.depot_adres) {
    const p = await zoekAdres({ vrij: adres });
    if (p) { lat = p.lat; lon = p.lon; } else adresGevonden = false;
  }
  await q('UPDATE organisaties SET naam=$2, depot_adres=$3, depot_lat=$4, depot_lon=$5, instellingen=$6 WHERE id=$1', [ORG, req.body.naam || o.naam, adres, lat, lon, inst]);
  res.json({ ok: true, adres_gevonden: adresGevonden });
}));

// ---- Ritten ----------------------------------------------------------------------------------
beheer.get('/ritten', veilig(async (req, res) => {
  const o = await organisatie(ORG);
  const van = req.query.van || nu().datum;
  const ritten = await q(
    `SELECT r.*, m.naam AS monteur_naam, (SELECT string_agg(x.naam, ', ' ORDER BY x.naam) FROM regios x WHERE x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AS regio_naam, (SELECT v.naam FROM voertuigen v WHERE v.id = r.voertuig_id) AS voertuig_naam,
            (SELECT count(*)::int FROM werkorders w WHERE w.rit_id=r.id AND w.status <> 'geannuleerd') AS stops,
            (SELECT coalesce(sum(duur_min),0)::int FROM werkorders w WHERE w.rit_id=r.id AND w.status <> 'geannuleerd') AS werk_min
       FROM ritten r JOIN monteurs m ON m.id=r.monteur_id LEFT JOIN regios g ON g.id=r.regio_id
      WHERE r.organisatie_id=$1 AND r.datum >= $2 ORDER BY r.datum, m.naam LIMIT 400`, [ORG, van]);
  res.json(ritten.map(r => ({ ...r, boekbaar: ritBoekbaar(r, o.instellingen) })));
}));

/** Zet ritten open: één datum, of een periode met weekdagen. */
beheer.post('/ritten', veilig(async (req, res) => {
  const b = req.body;
  const van = String(b.van || ''), tot = String(b.tot || b.van || '');
  if (!/^\d{4}-\d\d-\d\d$/.test(van) || !/^\d{4}-\d\d-\d\d$/.test(tot) || tot < van) throw new Fout(400, 'Ongeldige periode');
  if (datumPlus(van, 120) < tot) throw new Fout(400, 'Maximaal 120 dagen per keer');
  const dagen = Array.isArray(b.weekdagen) && b.weekdagen.length ? b.weekdagen.map(Number) : [0, 1, 2, 3, 4, 5, 6];
  const start = Number(b.start_min ?? 510), eind = Number(b.eind_min ?? 1110);
  if (!(eind > start)) throw new Fout(400, 'Eindtijd moet na de starttijd liggen');
  if (!b.monteur_id) throw new Fout(400, 'Kies een monteur');
  const pauze = Math.max(0, Number(b.pauze_min ?? (await organisatie(ORG)).instellingen.pauze_min) || 0);
  let gemaakt = 0, overgeslagen = 0;
  const feestdagen = [];
  let afwezig = 0, geblokkeerd = 0;
  const dicht = new Set((await q('SELECT datum FROM geblokkeerd WHERE organisatie_id=$1 AND datum BETWEEN $2 AND $3', [ORG, van, tot])).map(x => x.datum));
  const werk = ['stop', 'transport'].includes(b.werk) ? b.werk : 'alles', extra = (Array.isArray(b.extra_regio_ids) ? b.extra_regio_ids : []).map(Number).filter(Boolean);
  for (let d = van; d <= tot; d = datumPlus(d, 1)) {
    if (!dagen.includes(weekdag(d))) continue;
    if (b.sla_feestdagen_over !== false && feestdag(d)) { feestdagen.push(`${feestdag(d)} (${d})`); continue; }
    if (await isAfwezig(Number(b.monteur_id), d)) { afwezig++; continue; }
    if (dicht.has(d)) { geblokkeerd++; continue; }
    const r = await q(
      `INSERT INTO ritten (organisatie_id, datum, monteur_id, regio_id, start_min, eind_min, alleen_zakelijk, pauze_min, werk, extra_regio_ids, voertuig_id, naam)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (datum, monteur_id) DO NOTHING RETURNING id`,
      [ORG, d, Number(b.monteur_id), b.regio_id ? Number(b.regio_id) : null, start, eind, !!b.alleen_zakelijk, pauze, werk, extra, b.voertuig_id ? Number(b.voertuig_id) : null, String(b.naam || '').trim().slice(0, 60) || null]);
    r.length ? gemaakt++ : overgeslagen++;
  }
  werkPlanningBij(ORG, 'wijziging').catch(() => {}); // wie op de wachtlijst staat krijgt een seintje
  res.status(201).json({ gemaakt, overgeslagen, feestdagen, afwezig, ...(geblokkeerd ? { geblokkeerd } : {}) });
}));

beheer.put('/ritten/:id', veilig(async (req, res) => {
  const [rit] = await q('SELECT * FROM ritten WHERE id=$1', [req.params.id]);
  if (!rit) throw new Fout(404, 'Rit niet gevonden');
  const b = req.body;
  if (!['open', 'gesloten'].includes(rit.status)) throw new Fout(409, 'Een vastgezette of gereden rit kan niet meer gewijzigd worden. Heropen hem eerst.');
  if (b.status !== undefined && !['open', 'gesloten'].includes(b.status)) throw new Fout(409, 'Deze statuswijziging kan niet');
  if (Number(b.eind_min ?? rit.eind_min) <= Number(b.start_min ?? rit.start_min)) throw new Fout(400, 'Eindtijd moet na de starttijd liggen');
  await q('UPDATE ritten SET werk=$2, extra_regio_ids=$3, voertuig_id=$4, naam=$5 WHERE id=$1', [rit.id, ['alles', 'stop', 'transport'].includes(b.werk) ? b.werk : rit.werk,
    Array.isArray(b.extra_regio_ids) ? b.extra_regio_ids.map(Number).filter(Boolean) : rit.extra_regio_ids, b.voertuig_id === undefined ? rit.voertuig_id : (Number(b.voertuig_id) || null), b.naam === undefined ? rit.naam : (String(b.naam).trim().slice(0, 60) || null)]);
  await q('UPDATE ritten SET regio_id=$2, start_min=$3, eind_min=$4, alleen_zakelijk=$5, status=$6, pauze_min=$7 WHERE id=$1', [
    rit.id, b.regio_id === undefined ? rit.regio_id : b.regio_id ? Number(b.regio_id) : null,
    Number(b.start_min ?? rit.start_min), Number(b.eind_min ?? rit.eind_min), b.alleen_zakelijk ?? rit.alleen_zakelijk, b.status ?? rit.status,
    Math.max(0, Number(b.pauze_min ?? rit.pauze_min) || 0)]);
  // Andere werktijden of pauze: de tijden van de bestaande volgorde opnieuw doorrekenen.
  if (['start_min', 'eind_min', 'pauze_min'].some(k => b[k] !== undefined && Number(b[k]) !== rit[k])) {
    const [{ n }] = await q('SELECT count(*)::int AS n FROM werkorders WHERE rit_id=$1 AND volgorde IS NOT NULL', [rit.id]);
    if (n > 0) await herbereken(rit.id, []);
  }
  res.json({ ok: true });
}));

beheer.delete('/ritten/:id', veilig(async (req, res) => {
  const [{ n }] = await q(`SELECT count(*)::int AS n FROM werkorders WHERE rit_id=$1 AND status <> 'geannuleerd'`, [req.params.id]);
  if (n > 0) throw new Fout(409, `Er staan nog ${n} werkorders op deze rit. Haal ze er eerst af.`);
  const [rit] = await q('SELECT * FROM ritten WHERE id=$1', [req.params.id]);
  await q('DELETE FROM ritten WHERE id=$1', [req.params.id]);
  // Hoort de rit bij de vaste weekindeling, dan zou hij vanzelf terugkomen. Een afwezigheid voor die dag voorkomt dat.
  if (rit) {
    const [{ n: vast }] = await q('SELECT count(*)::int AS n FROM weekindeling WHERE monteur_id=$1 AND weekdag=$2', [rit.monteur_id, weekdag(rit.datum)]);
    if (vast && !(await isAfwezig(rit.monteur_id, rit.datum))) await q(`INSERT INTO afwezigheid (organisatie_id, monteur_id, van, tot, reden) VALUES ($1,$2,$3,$3,'Rit verwijderd')`, [ORG, rit.monteur_id, rit.datum]);
  }
  res.json({ ok: true });
}));

beheer.post('/ritten/:id/optimaliseer', veilig(async (req, res) => res.json(await optimaliseerRit(Number(req.params.id)))));
beheer.post('/ritten/:id/volgorde', veilig(async (req, res) => res.json(await herbereken(Number(req.params.id), (req.body.ids || []).map(Number)))));
beheer.post('/ritten/:id/vastzetten', veilig(async (req, res) => res.json(await zetVast(Number(req.params.id), req.gebruiker.naam))));
beheer.post('/ritten/:id/heropen', veilig(async (req, res) => { await heropen(Number(req.params.id)); res.json({ ok: true }); }));

// ---- Planbord: één dag ------------------------------------------------------------------------
function uitgebreid(wo, o) {
  const v = klantVenster(wo, o.instellingen);
  return {
    ...wo, plan_url: planUrl(wo), volg_url: volgUrl(wo),
    // De handtekening zelf hoort niet in lijsten; die staat alleen bij de details van de werkorder.
    akkoord: zonderHandtekening(wo.akkoord),
    gepland: minTekst(wo.gepland_aankomst_min), verwacht: minTekst(wo.eta_min),
    klant_venster: v ? `${minTekst(v.van)} - ${minTekst(v.tot)}` : '',
    tijdvak: o.instellingen.tijdvakken.find(t => t.code === wo.tijdvak_code)?.label || (wo.spoed ? 'spoed' : ''),
    te_laat: wo.gepland_aankomst_min != null && wo.venster_tot != null && wo.gepland_aankomst_min > wo.venster_tot,
    // Loopt uit: de verwachte aankomst valt later dan het uur dat bij vastzetten aan de klant is gemeld.
    fotos: Number(wo.fotos) || 0,
    loopt_uit: ['ingepland', 'onderweg'].includes(wo.status) && wo.eta_min != null && wo.gepland_aankomst_min != null && wo.eta_min > klantVenster({ ...wo, eta_min: null }, o.instellingen).tot,
  };
}

beheer.get('/dag/:datum', veilig(async (req, res) => {
  const o = await organisatie(ORG);
  const datum = req.params.datum;
  const ritten = await q(
    `SELECT r.*, m.naam AS monteur_naam, (SELECT string_agg(x.naam, ', ' ORDER BY x.naam) FROM regios x WHERE x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AS regio_naam, (SELECT v.naam FROM voertuigen v WHERE v.id = r.voertuig_id) AS voertuig_naam FROM ritten r JOIN monteurs m ON m.id=r.monteur_id
       LEFT JOIN regios g ON g.id=r.regio_id WHERE r.organisatie_id=$1 AND r.datum=$2 ORDER BY m.naam`, [ORG, datum]);
  for (const r of ritten) {
    await berekenEta(r.id);
    r.boekbaar = ritBoekbaar(r, o.instellingen);
    r.start = minTekst(r.start_min); r.eind = minTekst(r.eind_min);
    r.pauze = r.pauze_min > 0 && r.pauze_start_min != null ? `${minTekst(r.pauze_start_min)} - ${minTekst(r.pauze_start_min + r.pauze_min)}` : null;
    r.stops = (await q(`SELECT w.*, (SELECT count(*) FROM fotos f WHERE f.werkorder_id=w.id) AS fotos, s.naam AS werksoort, s.code AS werksoort_code, COALESCE(s.soort, 'stop') AS soort FROM werkorders w LEFT JOIN werksoorten s ON s.id=w.werksoort_id
                         WHERE w.rit_id=$1 AND w.status <> 'geannuleerd' ORDER BY w.volgorde NULLS LAST, w.id`, [r.id])).map(w => uitgebreid(w, o));
    const [p] = await q(`SELECT lat, lon, tijdstip FROM posities WHERE monteur_id=$1 AND tijdstip > now() - interval '10 minutes'`, [r.monteur_id]);
    r.positie = p || null;
  }
  const wachtrij = (await q(
    `SELECT w.*, (SELECT count(*) FROM fotos f WHERE f.werkorder_id=w.id) AS fotos, s.naam AS werksoort, s.code AS werksoort_code, COALESCE(s.soort, 'stop') AS soort FROM werkorders w LEFT JOIN werksoorten s ON s.id=w.werksoort_id
      WHERE w.organisatie_id=$1 AND w.status IN ('planbaar','adres_onbekend') ORDER BY w.prioriteit DESC, w.aangemaakt_op`, [ORG])).map(w => uitgebreid(w, o));
  res.json({ datum, depot: { adres: o.depot_adres, lat: o.depot_lat, lon: o.depot_lon }, tijdvakken: o.instellingen.tijdvakken, ritten, wachtrij });
}));

// ---- Werkorders -------------------------------------------------------------------------------
beheer.get('/werkorders', veilig(async (req, res) => {
  const o = await organisatie(ORG);
  const zoek = `%${String(req.query.zoek || '').toLowerCase()}%`;
  const rijen = await q(
    `SELECT w.*, r.datum, s.naam AS werksoort, s.code AS werksoort_code, COALESCE(s.soort, 'stop') AS soort FROM werkorders w LEFT JOIN ritten r ON r.id=w.rit_id LEFT JOIN werksoorten s ON s.id=w.werksoort_id
      WHERE w.organisatie_id=$1 AND ($2 = '%%' OR lower(w.klant_naam || ' ' || w.extern_ref || ' ' || coalesce(w.postcode,'') || ' ' || coalesce(w.straat,'')) LIKE $2)
        AND ($3 = '' OR w.status = $3)
      ORDER BY w.aangemaakt_op DESC LIMIT 200`, [ORG, zoek, String(req.query.status || '')]);
  res.json(rijen.map(w => uitgebreid(w, o)));
}));

beheer.post('/werkorders', veilig(async (req, res) => {
  const nieuw = await slaWerkorderOp({ ...req.body, referentie: req.body.referentie || `H-${Date.now().toString(36).toUpperCase()}` }, ORG, req.gebruiker.naam);
  // Opnieuw gelezen: bij dynamisch plannen (0.22) kan de klant in plaats van de planlink "je hoort van ons" hebben gekregen.
  const [wo] = await q('SELECT * FROM werkorders WHERE id=$1', [nieuw.id]);
  res.status(201).json({ ...wo, akkoord: zonderHandtekening(wo.akkoord), plan_url: planUrl(wo) });
}));

/** Kantoor zet een werkorder handmatig op een rit (mag ook buiten de regels om, bv. spoed). */
beheer.post('/werkorders/:id/toewijzen', veilig(async (req, res) => {
  const o = await organisatie(ORG);
  const [wo] = await q('SELECT * FROM werkorders WHERE id=$1', [req.params.id]);
  const [rit] = await q('SELECT * FROM ritten WHERE id=$1', [Number(req.body.rit_id) || 0]);
  if (!wo || !rit) throw new Fout(404, 'Werkorder of rit niet gevonden');
  if (wo.lat == null) throw new Fout(409, 'Het adres van deze werkorder is niet gevonden. Corrigeer eerst het adres.');
  if (!['planbaar', 'dag_gekozen'].includes(wo.status)) throw new Fout(409, `Werkorder is ${wo.status}`);
  if (!['open', 'gesloten'].includes(rit.status)) throw new Fout(409, 'Heropen de rit om er werkorders aan toe te voegen.');
  const tv = o.instellingen.tijdvakken.find(t => t.code === req.body.tijdvak) || o.instellingen.tijdvakken[0];
  await q(`UPDATE werkorders SET rit_id=$2, tijdvak_code=$3, venster_van=$4, venster_tot=$5, status='dag_gekozen', volgorde=NULL, gepland_aankomst_min=NULL, eta_min=NULL WHERE id=$1`,
    [wo.id, rit.id, tv.code, tv.van, tv.tot]);
  await log(wo.id, `Op de rit van ${rit.datum} gezet (${tv.label})`, req.gebruiker.naam);
  meldPortaal(wo.id);
  res.json({ ok: true });
}));

beheer.post('/werkorders/:id/loskoppelen', veilig(async (req, res) => {
  const [wo] = await q('SELECT w.*, r.status AS rit_status FROM werkorders w LEFT JOIN ritten r ON r.id=w.rit_id WHERE w.id=$1', [req.params.id]);
  if (!wo) throw new Fout(404, 'Werkorder niet gevonden');
  if (!ACTIEF.includes(wo.status) || ['onderweg', 'aangekomen'].includes(wo.status)) throw new Fout(409, `Werkorder is ${wo.status}`);
  if (wo.rit_status === 'onderweg') throw new Fout(409, 'De rit is al onderweg; laat de monteur de stop afmelden.');
  await q(`UPDATE werkorders SET rit_id=NULL, tijdvak_code=NULL, venster_van=NULL, venster_tot=NULL, status='planbaar', volgorde=NULL, gepland_aankomst_min=NULL, eta_min=NULL, gemeld=NULL WHERE id=$1`, [wo.id]);
  await log(wo.id, 'Van de rit gehaald', req.gebruiker.naam);
  meldPortaal(wo.id);
  res.json({ ok: true });
}));

beheer.post('/werkorders/:id/annuleren', veilig(async (req, res) => {
  await q(`UPDATE werkorders SET status='geannuleerd', rit_id=NULL, volgorde=NULL WHERE id=$1 AND status NOT IN ('afgerond','onderweg','aangekomen')`, [req.params.id]);
  await log(Number(req.params.id), 'Geannuleerd', req.gebruiker.naam);
  meldPortaal(Number(req.params.id));
  res.json({ ok: true });
}));

beheer.get('/berichten', veilig(async (_req, res) => {
  res.json(await q(`SELECT b.*, w.extern_ref, w.klant_naam FROM berichten b LEFT JOIN werkorders w ON w.id=b.werkorder_id ORDER BY b.id DESC LIMIT 150`));
}));

// ---- Uitbreidingen versie 0.2 -----------------------------------------------------------------

/** Verdeelt alle werkorders van de dag opnieuw over de monteurs en bepaalt de routes. */
beheer.post('/dag/:datum/verdeel', veilig(async (req, res) => res.json(await verdeelDag(req.params.datum, ORG))));

beheer.post('/werkorders/:id/verplaats', veilig(async (req, res) => {
  await verplaats(Number(req.params.id), Number(req.body.rit_id));
  await log(Number(req.params.id), 'Naar een andere monteur gezet', req.gebruiker.naam);
  res.json({ ok: true });
}));

/** Werkorder bewerken, bv. om een adres te corrigeren dat niet gevonden werd. */
beheer.put('/werkorders/:id', veilig(async (req, res) => {
  const [oud] = await q('SELECT * FROM werkorders WHERE id=$1 AND organisatie_id=$2', [req.params.id, ORG]);
  if (!oud) throw new Fout(404, 'Werkorder niet gevonden');
  const b = req.body, adres = { ...(b.adres || {}) };
  const zelfde = k => String(adres[k] ?? '').replace(/\s/g, '').toUpperCase() === String(oud[k] ?? '').replace(/\s/g, '').toUpperCase();
  // Adres ongewijzigd: bestaande plek op de kaart houden in plaats van opnieuw opzoeken.
  if (oud.lat != null && ['straat', 'huisnummer', 'postcode', 'plaats'].every(zelfde)) { adres.lat = oud.lat; adres.lon = oud.lon; }
  const wo = await slaWerkorderOp({ ...b, adres, referentie: oud.extern_ref, stuur_planlink: false, taal: b.taal ?? oud.taal }, ORG, req.gebruiker.naam);
  if (oud.status === 'adres_onbekend' && wo.status === 'planbaar') await stuurKlantbericht(wo, 'planlink');
  // Staat hij al op een rit en is plek of duur gewijzigd, dan klopt de route niet meer.
  if (wo.rit_id && (wo.lat !== oud.lat || wo.lon !== oud.lon || wo.duur_min !== oud.duur_min)) {
    await q('UPDATE werkorders SET volgorde=NULL, gepland_aankomst_min=NULL, eta_min=NULL WHERE id=$1', [wo.id]);
  }
  res.json({ ok: true, status: wo.status, adres_gevonden: wo.lat != null });
}));

// ---- Rapportage --------------------------------------------------------------------------------
async function rapportRegels(van, tot) {
  const o = await organisatie(ORG);
  const rijen = await q(
    `SELECT w.*, r.datum, r.id AS rit, r.status AS rit_status, m.naam AS monteur_naam, s.naam AS werksoort
       FROM werkorders w JOIN ritten r ON r.id=w.rit_id JOIN monteurs m ON m.id=r.monteur_id LEFT JOIN werksoorten s ON s.id=w.werksoort_id
      WHERE w.organisatie_id=$1 AND r.datum BETWEEN $2 AND $3 AND w.status <> 'geannuleerd'
      ORDER BY r.datum, m.naam, w.volgorde NULLS LAST, w.id`, [ORG, van, tot]);
  return rijen.map(w => {
    // Het tijdvak van een uur zoals het bij vastzetten aan de klant is gemeld.
    const v = klantVenster({ ...w, eta_min: null }, o.instellingen);
    const bezocht = w.aankomst_min != null && v != null;
    return { ...w, gemeld: v, op_tijd: bezocht ? w.aankomst_min >= v.van - 1 && w.aankomst_min <= v.tot : null,
      afwijking: bezocht && w.gepland_aankomst_min != null ? w.aankomst_min - w.gepland_aankomst_min : null,
      tijdvak: o.instellingen.tijdvakken.find(t => t.code === w.tijdvak_code)?.label || '' };
  });
}

function periode(req) {
  const tot = /^\d{4}-\d\d-\d\d$/.test(req.query.tot || '') ? req.query.tot : nu().datum;
  const van = /^\d{4}-\d\d-\d\d$/.test(req.query.van || '') ? req.query.van : datumPlus(tot, -30);
  return { van, tot };
}

beheer.get('/rapport', veilig(async (req, res) => {
  const { van, tot } = periode(req);
  const regels = await rapportRegels(van, tot);
  const som = lijst => {
    const bezocht = lijst.filter(w => w.op_tijd != null), afw = lijst.filter(w => w.afwijking != null);
    return {
      stops: lijst.length, afgerond: lijst.filter(w => w.status === 'afgerond').length, niet_gelukt: lijst.filter(w => w.status === 'niet_gelukt').length,
      werk_min: lijst.reduce((t, w) => t + w.duur_min, 0), bezocht: bezocht.length, op_tijd: bezocht.filter(w => w.op_tijd).length,
      gem_afwijking: afw.length ? Math.round(afw.reduce((t, w) => t + w.afwijking, 0) / afw.length) : null,
      beoordelingen: lijst.filter(w => w.beoordeling != null).length,
      gem_beoordeling: lijst.some(w => w.beoordeling != null) ? Math.round(lijst.filter(w => w.beoordeling != null).reduce((t, w) => t + w.beoordeling, 0) / lijst.filter(w => w.beoordeling != null).length * 10) / 10 : null,
    };
  };
  const ritten = [];
  for (const w of regels) {
    let r = ritten.at(-1);
    if (!r || r.rit !== w.rit) { r = { rit: w.rit, datum: w.datum, monteur_naam: w.monteur_naam, rit_status: w.rit_status, regels: [] }; ritten.push(r); }
    r.regels.push(w);
  }
  res.json({
    van, tot, totaal: som(regels),
    ritten: ritten.map(r => {
      const aank = r.regels.map(w => w.aankomst_min).filter(x => x != null), vert = r.regels.map(w => w.vertrek_min).filter(x => x != null);
      return { rit: r.rit, datum: r.datum, monteur_naam: r.monteur_naam, rit_status: r.rit_status, ...som(r.regels),
        eerste_aankomst: aank.length ? minTekst(Math.min(...aank)) : '', laatste_vertrek: vert.length ? minTekst(Math.max(...vert)) : '' };
    }),
    beoordelingen: regels.filter(w => w.beoordeling != null).map(w => ({ datum: w.datum, extern_ref: w.extern_ref, klant_naam: w.klant_naam, monteur_naam: w.monteur_naam, score: w.beoordeling, tekst: w.beoordeling_tekst })),
    niet_gelukt: regels.filter(w => w.status === 'niet_gelukt').map(w => ({ datum: w.datum, extern_ref: w.extern_ref, klant_naam: w.klant_naam, monteur_naam: w.monteur_naam, reden: w.afmeld_reden })),
  });
}));

/** Alle bezoeken in de periode als CSV (puntkomma-gescheiden, opent direct in Excel). */
beheer.get('/rapport.csv', veilig(async (req, res) => {
  const { van, tot } = periode(req);
  const regels = await rapportRegels(van, tot);
  const cel = v => { const s = v == null ? '' : String(v); return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const kop = ['Datum', 'Monteur', 'Volgorde', 'Referentie', 'Klant', 'Postcode', 'Plaats', 'Werksoort', 'Duur (min)', 'Gekozen tijdvak', 'Gepland', 'Gemeld van', 'Gemeld tot', 'Aangekomen', 'Vertrokken', 'Afwijking (min)', 'Op tijd', 'Status', 'Reden', 'Notitie monteur', 'Beoordeling', 'Opmerking klant'];
  const rijen = regels.map(w => [w.datum, w.monteur_naam, w.volgorde, w.extern_ref, w.klant_naam, w.postcode, w.plaats, w.werksoort, w.duur_min, w.tijdvak,
    minTekst(w.gepland_aankomst_min), w.gemeld ? minTekst(w.gemeld.van) : '', w.gemeld ? minTekst(w.gemeld.tot) : '', minTekst(w.aankomst_min), minTekst(w.vertrek_min),
    w.afwijking, w.op_tijd == null ? '' : w.op_tijd ? 'ja' : 'nee', w.status, w.afmeld_reden, w.monteur_notitie, w.beoordeling, w.beoordeling_tekst]);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="bezoeken-${van}-tot-${tot}.csv"`);
  res.send('\ufeff' + [kop, ...rijen].map(r => r.map(cel).join(';')).join('\r\n'));
}));

beheer.get('/rekenmotor', veilig(async (_req, res) => res.json({ ...(await motorStatus()), osrm: !!process.env.OSRM_URL })));

// ---- Foto's van de monteur --------------------------------------------------------------------
beheer.get('/werkorders/:id/fotos', veilig(async (req, res) => {
  res.json(await q('SELECT id, aangemaakt_op FROM fotos WHERE werkorder_id=$1 ORDER BY id', [req.params.id]));
}));
beheer.get('/fotos/:id', veilig(async (req, res) => {
  const [f] = await q('SELECT mime, data FROM fotos WHERE id=$1', [req.params.id]);
  if (!f) throw new Fout(404, 'Foto niet gevonden');
  res.set('Content-Type', f.mime).set('Cache-Control', 'private, max-age=3600').send(f.data);
}));
