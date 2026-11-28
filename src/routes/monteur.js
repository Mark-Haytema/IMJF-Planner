// De monteur-pagina: route van vandaag, stops afmelden en locatie delen.
import { Router } from 'express';
import { q, organisatie } from '../db.js';
import { veilig, Fout, eisMonteur, teken, zetCookie, gelijk, beperk } from '../auth.js';
import { berekenEta } from '../planning.js';
import { stuurKlantbericht, meldPortaal, meldKantoor, waLink } from '../berichten.js';
import { nu, minTekst, datumTekst } from '../tijd.js';
import { log } from '../logboek.js';

export const monteur = Router();

monteur.get('/lijst', veilig(async (_req, res) => {
  res.json(await q('SELECT id, naam FROM monteurs WHERE actief ORDER BY naam'));
}));

monteur.post('/login', beperk(), veilig(async (req, res) => {
  const [m] = await q('SELECT * FROM monteurs WHERE id=$1 AND actief', [Number(req.body.monteur_id) || 0]);
  if (!m || !gelijk(req.body.pincode, m.pincode)) throw new Fout(401, 'Naam of pincode klopt niet');
  zetCookie(req, res, 'monteur', teken({ rol: 'monteur', id: m.id }, 30), 30);
  res.json({ ok: true, naam: m.naam });
}));

monteur.post('/uitloggen', (req, res) => { zetCookie(req, res, 'monteur', '', 0); res.json({ ok: true }); });

monteur.use(eisMonteur);

async function ritVanVandaag(monteurId) {
  const [rit] = await q('SELECT * FROM ritten WHERE monteur_id=$1 AND datum=$2', [monteurId, nu().datum]);
  return rit;
}

monteur.get('/vandaag', veilig(async (req, res) => {
  const [m] = await q('SELECT naam FROM monteurs WHERE id=$1', [req.monteurId]);
  const n = nu();
  const rit = await ritVanVandaag(req.monteurId);
  if (!rit) return res.json({ naam: m.naam, datum_tekst: datumTekst(n.datum), rit: null, stops: [] });
  await berekenEta(rit.id);
  const o = await organisatie(rit.organisatie_id);
  const stops = await q(
    `SELECT w.id, w.volgorde, w.status, w.klant_naam, w.telefoon, w.straat, w.huisnummer, w.postcode, w.plaats, w.lat, w.lon,
            w.omschrijving, w.duur_min, w.tijdvak_code, w.gepland_aankomst_min, w.eta_min, w.afmeld_reden, w.monteur_notitie, w.klant_opmerking, w.spoed, (SELECT count(*)::int FROM fotos f WHERE f.werkorder_id=w.id) AS fotos, s.naam AS werksoort, COALESCE(s.soort, 'stop') AS soort, w.prioriteit
       FROM werkorders w LEFT JOIN werksoorten s ON s.id = w.werksoort_id
      WHERE w.rit_id=$1 AND w.status <> 'geannuleerd' ORDER BY w.volgorde NULLS LAST, w.id`, [rit.id]);
  res.json({
    naam: m.naam, datum_tekst: datumTekst(n.datum),
    rit: { id: rit.id, status: rit.status, start: minTekst(rit.start_min), eind: minTekst(rit.eind_min),
      pauze: rit.pauze_min > 0 && rit.pauze_start_min != null ? { na_min: rit.pauze_start_min, tekst: `${minTekst(rit.pauze_start_min)} - ${minTekst(rit.pauze_start_min + rit.pauze_min)}` } : null },
    depot: { adres: o.depot_adres, lat: o.depot_lat, lon: o.depot_lon }, akkoord_verplicht: !!o.instellingen.akkoord_verplicht,
    stops: stops.map(s => ({
      whatsapp_url: waLink(s.telefoon, `Hoi ${s.klant_naam || ''}, hier is ${m.naam} van ${o.naam}. `),
      ...s, gepland: minTekst(s.gepland_aankomst_min), verwacht: minTekst(s.eta_min ?? s.gepland_aankomst_min),
      tijdvak: o.instellingen.tijdvakken.find(t => t.code === s.tijdvak_code)?.label,
    })),
  });
}));

monteur.post('/rit/start', veilig(async (req, res) => {
  const rit = await ritVanVandaag(req.monteurId);
  if (!rit) throw new Fout(404, 'Geen rit vandaag');
  if (rit.status === 'onderweg') return res.json({ ok: true });
  if (rit.status !== 'vastgezet') throw new Fout(409, 'De rit is nog niet vastgezet door kantoor.');
  await q(`UPDATE ritten SET status='onderweg', gestart_op=now() WHERE id=$1`, [rit.id]);
  await berekenEta(rit.id);
  res.json({ ok: true });
}));

monteur.post('/rit/einde', veilig(async (req, res) => {
  const rit = await ritVanVandaag(req.monteurId);
  if (!rit || rit.status !== 'onderweg') throw new Fout(409, 'Er is geen rit bezig');
  const [{ n }] = await q(`SELECT count(*)::int AS n FROM werkorders WHERE rit_id=$1 AND status = ANY($2)`, [rit.id, ['ingepland', 'onderweg', 'aangekomen']]);
  if (n > 0) throw new Fout(409, `Er staan nog ${n} stops open. Meld ze eerst af.`);
  await q(`UPDATE ritten SET status='klaar' WHERE id=$1`, [rit.id]);
  // Na de dienst is de positie niet meer nodig.
  await q('DELETE FROM posities WHERE monteur_id=$1', [req.monteurId]);
  res.json({ ok: true });
}));

monteur.post('/stop/:id/:actie', veilig(async (req, res, next) => {
  if (req.params.actie === 'foto') return next(); // foto's hebben hun eigen route, verderop
  const rit = await ritVanVandaag(req.monteurId);
  if (!rit || rit.status !== 'onderweg') throw new Fout(409, 'Start eerst je dienst');
  const [wo] = await q('SELECT * FROM werkorders WHERE id=$1 AND rit_id=$2', [Number(req.params.id) || 0, rit.id]);
  if (!wo) throw new Fout(404, 'Stop niet gevonden');
  // Twee keer dezelfde afmelding (dubbel getikt, of opnieuw verstuurd na een haperende verbinding) is geen fout.
  const alGedaan = { onderweg: ['onderweg'], aangekomen: ['aangekomen'], klaar: ['afgerond'], niet_gelukt: ['niet_gelukt'] }[req.params.actie];
  if (alGedaan?.includes(wo.status)) return res.json({ ok: true, al_gedaan: true });
  const n = nu();
  // Een afmelding die zonder bereik is gedaan komt later binnen, met het tijdstip waarop de monteur drukte.
  const gemeld = Number(req.body.min);
  if (Number.isInteger(gemeld) && gemeld <= n.min && gemeld >= n.min - 720) n.min = gemeld;
  switch (req.params.actie) {
    case 'onderweg':
      if (wo.status !== 'ingepland') throw new Fout(409, 'Deze stop is al gestart of afgemeld');
      await q(`UPDATE werkorders SET status='ingepland' WHERE rit_id=$1 AND status='onderweg'`, [rit.id]);
      await q(`UPDATE werkorders SET status='onderweg' WHERE id=$1`, [wo.id]);
      await stuurKlantbericht(wo, 'onderweg');
      break;
    case 'aangekomen':
      if (!['ingepland', 'onderweg'].includes(wo.status)) throw new Fout(409, 'Deze stop is al afgemeld');
      await q(`UPDATE werkorders SET status='aangekomen', aankomst_min=$2, aangekomen_op=now() WHERE id=$1`, [wo.id, n.min]);
      break;
    case 'klaar':
    case 'niet_gelukt': {
      if (!['ingepland', 'onderweg', 'aangekomen'].includes(wo.status)) throw new Fout(409, 'Deze stop is al afgemeld');
      const mislukt = req.params.actie === 'niet_gelukt';
      const reden = mislukt ? String(req.body.reden || '').trim().slice(0, 300) : null;
      if (mislukt && !reden) throw new Fout(400, 'Geef een reden op');
      const notitie = String(req.body.notitie || '').trim().slice(0, 1000) || null;
      // Akkoordverklaring van de klant bij afronden: is het werk gedaan, werkt de fiets, wie tekent ervoor.
      let akkoord = null;
      if (!mislukt) {
        const a = req.body.akkoord, o = await organisatie(rit.organisatie_id);
        const [ws] = wo.werksoort_id ? await q('SELECT soort FROM werksoorten WHERE id=$1', [wo.werksoort_id]) : [];
        if (a && String(a.naam || '').trim()) akkoord = { uitgevoerd: a.uitgevoerd !== false, werkt: a.werkt !== false, toelichting: String(a.toelichting || '').trim().slice(0, 1000) || null, naam: String(a.naam).trim().slice(0, 120), verklaard: a.verklaard === true, op: new Date().toISOString() };
        // Bij ophalen valt er nog niets te verklaren; bij een reparatie of bij afleveren wel.
        if (o.instellingen.akkoord_verplicht && ws?.soort !== 'ophalen' && !(akkoord?.verklaard)) throw new Fout(400, 'Laat de klant de akkoordverklaring invullen: naam en akkoord zijn verplicht.');
        if (akkoord) await q('UPDATE werkorders SET akkoord=$2 WHERE id=$1', [wo.id, JSON.stringify(akkoord)]);
      }
      await q(`UPDATE werkorders SET status=$2, vertrek_min=$3, vertrokken_op=now(), aankomst_min=COALESCE(aankomst_min,$3), afmeld_reden=$4, monteur_notitie=$5 WHERE id=$1`,
        [wo.id, mislukt ? 'niet_gelukt' : 'afgerond', n.min, reden, notitie]);
      break;
    }
    default:
      throw new Fout(400, 'Onbekende actie');
  }
  const [ik] = await q('SELECT naam FROM monteurs WHERE id=$1', [req.monteurId]);
  const wat = { onderweg: 'Monteur vertrok naar de klant', aangekomen: 'Monteur aangekomen', klaar: 'Bezoek afgerond', niet_gelukt: `Bezoek niet gelukt: ${String(req.body.reden || '').slice(0, 200)}` }[req.params.actie];
  await log(wo.id, `${wat} (${minTekst(n.min)})`, ik?.naam || 'monteur');
  if (req.params.actie === 'niet_gelukt') meldKantoor(`Bezoek niet gelukt: ${wo.klant_naam}`, `${ik?.naam || 'De monteur'} meldde om ${minTekst(n.min)} dat het bezoek bij ${wo.klant_naam} (${wo.extern_ref}) niet is gelukt.\nReden: ${String(req.body.reden || '').slice(0, 300)}\n\nOpen de werkorder om een nieuwe afspraak klaar te zetten.`);
  if (req.params.actie === 'klaar' && (await organisatie(rit.organisatie_id)).instellingen.bedankmail) await stuurKlantbericht(wo, 'afgerond');
  await berekenEta(rit.id);
  meldPortaal(wo.id);
  res.json({ ok: true });
}));

/** Foto bij een stop (bv. het resultaat of de reden dat het niet lukte). Het toestel verkleint de foto vooraf. */
monteur.post('/stop/:id/foto', veilig(async (req, res) => {
  const rit = await ritVanVandaag(req.monteurId);
  const [wo] = rit ? await q('SELECT id FROM werkorders WHERE id=$1 AND rit_id=$2', [Number(req.params.id) || 0, rit.id]) : [];
  if (!wo) throw new Fout(404, 'Stop niet gevonden');
  const m = String(req.body.data || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Fout(400, 'Geen geldige foto');
  const data = Buffer.from(m[2], 'base64');
  if (data.length > 2_500_000) throw new Fout(413, 'De foto is te groot');
  const [{ n }] = await q('SELECT count(*)::int AS n FROM fotos WHERE werkorder_id=$1', [wo.id]);
  if (n >= 6) throw new Fout(409, 'Maximaal zes foto\'s per stop');
  await q('INSERT INTO fotos (werkorder_id, mime, data) VALUES ($1,$2,$3)', [wo.id, m[1], data]);
  res.status(201).json({ ok: true, aantal: n + 1 });
}));

monteur.post('/positie', veilig(async (req, res) => {
  const lat = Number(req.body.lat), lon = Number(req.body.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Fout(400, 'Ongeldige positie');
  // Alleen tijdens een lopende rit wordt de positie bewaard.
  const rit = await ritVanVandaag(req.monteurId);
  if (!rit || rit.status !== 'onderweg') return res.json({ ok: true, bewaard: false });
  await q(
    `INSERT INTO posities (monteur_id, tijdstip, lat, lon, nauwkeurigheid) VALUES ($1, now(), $2, $3, $4)
     ON CONFLICT (monteur_id) DO UPDATE SET tijdstip=now(), lat=$2, lon=$3, nauwkeurigheid=$4`,
    [req.monteurId, lat, lon, Number(req.body.nauwkeurigheid) || null]);
  res.json({ ok: true, bewaard: true });
}));

/** De monteur meldt iets aan kantoor: een probleem met de app, een verkeerd adres, een idee. */
monteur.post('/melding', eisMonteur, veilig(async (req, res) => {
  const tekst = String(req.body.tekst || '').trim().slice(0, 2000);
  if (!tekst) throw new Fout(400, 'Schrijf kort op wat er aan de hand is.');
  const woId = Number(req.body.werkorder_id) || null;
  await q('INSERT INTO meldingen (van, rol, tekst, werkorder_id) VALUES ($1,$2,$3,$4)', [req.monteurNaam, 'monteur', tekst, woId]);
  meldKantoor(`Melding van ${req.monteurNaam}`, tekst);
  res.status(201).json({ ok: true });
}));
