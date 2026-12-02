// De monteur-pagina: route van vandaag, stops afmelden en locatie delen.
// Sinds 0.15 ook: de week vooruit, het dagoverzicht, berichten met kantoor en eerdere bezoeken bij een klant.
import { Router } from 'express';
import { q, organisatie } from '../db.js';
import { veilig, Fout, eisMonteur, teken, zetCookie, gelijk, beperk } from '../auth.js';
import { berekenEta } from '../planning.js';
import { stuurKlantbericht, meldPortaal, meldKantoor, waLink, klantVenster } from '../berichten.js';
import { nu, nuMoment, lokaal, datumPlus, minTekst, datumTekst } from '../tijd.js';
import { log } from '../logboek.js';
import { schoonHandtekening } from '../akkoord.js';
import { werkorderAfgerond } from '../aanvragen.js';
import { gesprek, plaatsBericht, telOngelezen, markeerGelezen, schoonBericht, eigenWerkorder, alsId } from '../monteurberichten.js';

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
  const ongelezen = await telOngelezen(req.monteurId, 'kantoor');
  if (!rit) return res.json({ naam: m.naam, datum_tekst: datumTekst(n.datum), rit: null, stops: [], ongelezen_berichten: ongelezen });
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
    ongelezen_berichten: ongelezen,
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
  await q(`UPDATE ritten SET status='onderweg', gestart_op=$2 WHERE id=$1`, [rit.id, nuMoment()]);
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
      // Een andere stop die als "onderweg" stond gaat terug naar ingepland; ook dat hoort het portaal te weten.
      for (const terug of await q(`UPDATE werkorders SET status='ingepland' WHERE rit_id=$1 AND status='onderweg' RETURNING id`, [rit.id])) meldPortaal(terug.id);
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
        // De handtekening (optioneel) is een kleine PNG; iets anders of iets groters wordt geweigerd voordat er iets is opgeslagen.
        const handtekening = schoonHandtekening(a?.handtekening);
        const [ws] = wo.werksoort_id ? await q('SELECT soort FROM werksoorten WHERE id=$1', [wo.werksoort_id]) : [];
        if (a && String(a.naam || '').trim()) akkoord = { uitgevoerd: a.uitgevoerd !== false, werkt: a.werkt !== false, toelichting: String(a.toelichting || '').trim().slice(0, 1000) || null, naam: String(a.naam).trim().slice(0, 120), verklaard: a.verklaard === true, op: new Date().toISOString(), ...(handtekening ? { handtekening } : {}) };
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
  if (req.params.actie === 'klaar') await werkorderAfgerond(wo.id); // v2: de aanvraag erboven afronden als dat kan (gooit nooit)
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
  // Sinds 0.15 staat de melding ook in het gesprek met kantoor, zodat kantoor daar kan antwoorden.
  const wo = await eigenWerkorder(req.monteurId, woId);
  await plaatsBericht({ monteurId: req.monteurId, van: 'monteur', afzender: req.monteurNaam, tekst, werkorderId: wo?.id ?? null });
  meldKantoor(`Melding van ${req.monteurNaam}`, tekst);
  res.status(201).json({ ok: true });
}));

// ---- Versie 0.15: de week vooruit, het dagoverzicht, berichten met kantoor, eerder bij deze klant ----

/** De zeven dagen na vandaag: rijdt de monteur, hoe laat, hoeveel stops en waar ongeveer. */
monteur.get('/vooruit', veilig(async (req, res) => {
  const vandaag = nu().datum, van = datumPlus(vandaag, 1), tot = datumPlus(vandaag, 7);
  const ritten = await q(
    `SELECT r.id, r.datum, r.status, r.start_min, r.eind_min,
            (SELECT string_agg(x.naam, ', ' ORDER BY x.naam) FROM regios x WHERE x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AS regio,
            (SELECT count(*)::int FROM werkorders w WHERE w.rit_id = r.id AND w.status <> 'geannuleerd') AS stops,
            (SELECT min(w.gepland_aankomst_min) FROM werkorders w WHERE w.rit_id = r.id AND w.status <> 'geannuleerd') AS eerste
       FROM ritten r WHERE r.monteur_id=$1 AND r.datum BETWEEN $2 AND $3`, [req.monteurId, van, tot]);
  const plaatsen = ritten.length ? await q(
    `SELECT rit_id, plaats FROM werkorders WHERE rit_id = ANY($1) AND status <> 'geannuleerd' AND plaats IS NOT NULL ORDER BY volgorde NULLS LAST, id`, [ritten.map(r => r.id)]) : [];
  const weg = await q('SELECT van, tot FROM afwezigheid WHERE monteur_id=$1 AND van <= $3 AND tot >= $2', [req.monteurId, van, tot]);
  const dagen = [];
  for (let d = van; d <= tot; d = datumPlus(d, 1)) {
    const r = ritten.find(x => x.datum === d);
    // Hooguit drie verschillende plaatsnamen, in de volgorde van de route.
    const namen = [];
    for (const p of plaatsen.filter(x => r && x.rit_id === r.id)) {
      const naam = p.plaats.trim();
      if (naam && namen.length < 3 && !namen.some(x => x.toLowerCase() === naam.toLowerCase())) namen.push(naam);
    }
    dagen.push({
      datum: d, datum_tekst: datumTekst(d), afwezig: weg.some(a => a.van <= d && a.tot >= d),
      rit: r ? { id: r.id, status: r.status, start: minTekst(r.start_min), eind: minTekst(r.eind_min), regio: r.regio || null, stops: r.stops,
        eerste: r.eerste != null ? minTekst(r.eerste) : null, definitief: ['vastgezet', 'onderweg', 'klaar'].includes(r.status), plaatsen: namen } : null,
    });
  }
  res.json({ dagen });
}));

/** Hoe ging de dag: stops, op tijd, werktijd, foto's en wat klanten ervan vonden. */
monteur.get('/dagoverzicht', veilig(async (req, res) => {
  const n = nu(), rit = await ritVanVandaag(req.monteurId);
  const o = await organisatie(rit?.organisatie_id ?? 1);
  const stops = rit ? await q(
    `SELECT w.status, w.aankomst_min, w.vertrek_min, w.gepland_aankomst_min, w.venster_van, (SELECT count(*)::int FROM fotos f WHERE f.werkorder_id = w.id) AS fotos
       FROM werkorders w WHERE w.rit_id=$1 AND w.status <> 'geannuleerd'`, [rit.id]) : [];
  const afgemeld = stops.filter(s => ['afgerond', 'niet_gelukt'].includes(s.status));
  // Op tijd: aangekomen binnen het uur dat bij vastzetten aan de klant is gemeld (dezelfde maat als in de rapportage van kantoor).
  const opTijd = afgemeld.filter(s => {
    const v = klantVenster({ ...s, eta_min: null }, o.instellingen);
    return v != null && s.aankomst_min != null && s.aankomst_min >= v.van - 1 && s.aankomst_min <= v.tot;
  }).length;
  // Beoordelingen van vandaag: op de stops van vandaag, en wat vandaag nog binnenkwam over een eerdere rit.
  const beoordelingen = await q(
    `SELECT w.klant_naam, w.beoordeling, w.beoordeling_tekst FROM werkorders w JOIN ritten r ON r.id = w.rit_id
      WHERE r.monteur_id=$1 AND w.beoordeling IS NOT NULL AND (r.datum = $2 OR (w.beoordeeld_op AT TIME ZONE 'Europe/Amsterdam')::date = $2::date)
      ORDER BY w.beoordeeld_op DESC NULLS LAST, w.id DESC LIMIT 50`, [req.monteurId, n.datum]);
  const [dertig] = await q(
    `SELECT round(avg(w.beoordeling), 1)::float AS gemiddelde, count(*)::int AS aantal FROM werkorders w JOIN ritten r ON r.id = w.rit_id
      WHERE r.monteur_id=$1 AND r.datum BETWEEN $2 AND $3 AND w.beoordeling IS NOT NULL`, [req.monteurId, datumPlus(n.datum, -30), n.datum]);
  res.json({
    datum_tekst: datumTekst(n.datum),
    rit: rit ? { status: rit.status, gestart: rit.gestart_op ? minTekst(lokaal(rit.gestart_op).min) : null } : null,
    stops: stops.length, afgerond: stops.filter(s => s.status === 'afgerond').length, niet_gelukt: stops.filter(s => s.status === 'niet_gelukt').length,
    open: stops.length - afgemeld.length, op_tijd: opTijd,
    werk_min: afgemeld.reduce((t, s) => t + (s.aankomst_min != null && s.vertrek_min != null ? Math.max(0, s.vertrek_min - s.aankomst_min) : 0), 0),
    fotos: stops.reduce((t, s) => t + s.fotos, 0),
    // Van de klant alleen de voornaam: de monteur hoeft achteraf niet de volledige naam terug te zien.
    beoordelingen: beoordelingen.map(b => ({ klant: String(b.klant_naam || '').trim().split(/\s+/)[0] || 'Klant', score: b.beoordeling, tekst: b.beoordeling_tekst })),
    laatste_30_dagen: { gemiddelde: dertig.gemiddelde, aantal: dertig.aantal },
  });
}));

/** Het gesprek met kantoor. Ophalen zet nog niets op gelezen; dat doet het scherm zodra de monteur het gesprek echt ziet. */
monteur.get('/berichten', veilig(async (req, res) => {
  res.json({ berichten: await gesprek(req.monteurId), ongelezen: await telOngelezen(req.monteurId, 'kantoor') });
}));

monteur.post('/berichten/gelezen', veilig(async (req, res) => {
  await markeerGelezen(req.monteurId, 'kantoor');
  res.json({ ok: true });
}));

monteur.post('/berichten', veilig(async (req, res) => {
  const tekst = schoonBericht(req.body.tekst);
  // Een werkorder die niet op een rit van deze monteur staat wordt stil weggelaten.
  const wo = await eigenWerkorder(req.monteurId, req.body.werkorder_id);
  const id = await plaatsBericht({ monteurId: req.monteurId, van: 'monteur', afzender: req.monteurNaam, tekst, werkorderId: wo?.id ?? null });
  meldKantoor(`Bericht van ${req.monteurNaam}`, `${wo ? `Over ${wo.klant_naam} (${wo.extern_ref}):\n` : ''}${tekst}\n\nAntwoorden kan in de planner, onder Berichten met monteurs.`);
  res.status(201).json({ ok: true, id });
}));

/** Eerder bij deze klant: de laatste bezoeken op hetzelfde e-mailadres, of anders op hetzelfde adres. */
monteur.get('/stop/:id/historie', veilig(async (req, res) => {
  const rit = await ritVanVandaag(req.monteurId), id = alsId(req.params.id);
  const [wo] = rit && id ? await q('SELECT id, organisatie_id, email, postcode, huisnummer FROM werkorders WHERE id=$1 AND rit_id=$2', [id, rit.id]) : [];
  if (!wo) throw new Fout(404, 'Stop niet gevonden');
  const email = String(wo.email || '').trim().toLowerCase(), pc = String(wo.postcode || '').replace(/\s/g, '').toUpperCase(), nr = String(wo.huisnummer || '').trim().toLowerCase();
  let waar, waarden;
  if (email) [waar, waarden] = ['lower(trim(w.email)) = $3', [email]];
  else if (pc && nr) [waar, waarden] = [`replace(upper(w.postcode), ' ', '') = $3 AND lower(trim(w.huisnummer)) = $4`, [pc, nr]];
  else return res.json({ eerder: [] });
  const rijen = await q(
    `SELECT w.status, w.omschrijving, w.monteur_notitie, w.afmeld_reden, s.naam AS werksoort, m.naam AS monteur,
            COALESCE(r.datum, (COALESCE(w.vertrokken_op, w.aangemaakt_op) AT TIME ZONE 'Europe/Amsterdam')::date) AS datum
       FROM werkorders w LEFT JOIN ritten r ON r.id = w.rit_id LEFT JOIN monteurs m ON m.id = r.monteur_id LEFT JOIN werksoorten s ON s.id = w.werksoort_id
      WHERE w.organisatie_id=$1 AND w.id <> $2 AND w.status IN ('afgerond', 'niet_gelukt') AND ${waar}
      ORDER BY datum DESC, w.id DESC LIMIT 5`, [wo.organisatie_id, wo.id, ...waarden]);
  const jaar = nu().datum.slice(0, 4);
  res.json({
    eerder: rijen.map(e => ({
      // Het jaar staat er alleen bij als het een ander jaar is dan nu.
      datum_tekst: datumTekst(e.datum) + (e.datum.slice(0, 4) === jaar ? '' : ` ${e.datum.slice(0, 4)}`),
      werksoort: e.werksoort || null, omschrijving: e.omschrijving || null, status: e.status, monteur: e.monteur || null,
      notitie: e.monteur_notitie || null, reden: e.afmeld_reden || null,
    })),
  });
}));
