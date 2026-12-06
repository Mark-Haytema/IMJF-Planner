// API voor het bestaande portaal (portal/afspraak.ikmaakjefiets.nl).
// Het portaal levert een gevalideerde werkorder aan en krijgt de planlink voor de klant terug.
import { Router } from 'express';
import { q, organisatie } from '../db.js';
import { eisPortaal, veilig, Fout, nieuwToken, gelijk, merkToegang } from '../auth.js';
import { zoekAdres } from '../geocode.js';
import { beschikbareOpties } from '../planning.js';
import { planUrl, volgUrl, klantVenster, stuurKlantbericht, meldPortaal } from '../berichten.js';
import { minTekst } from '../tijd.js';
import { log } from '../logboek.js';

export const portaal = Router();
portaal.use(eisPortaal);

/** Maakt een werkorder aan of werkt hem bij; gedeeld met het beheerscherm. */
export async function slaWerkorderOp(body, orgId = 1, door = 'portaal') {
  const ref = String(body.referentie || '').trim();
  if (!ref) throw new Fout(400, 'referentie is verplicht');
  const o = await organisatie(orgId);
  const klant = body.klant || {}, adres = body.adres || {};
  let werksoort = null;
  if (body.werksoort) {
    [werksoort] = await q('SELECT * FROM werksoorten WHERE organisatie_id=$1 AND code=$2', [orgId, body.werksoort]);
    if (!werksoort) throw new Fout(400, `Onbekende werksoort: ${body.werksoort}`);
  } else if (['stop', 'ophalen', 'afleveren'].includes(body.soort)) {
    // Geen code meegegeven, wel het soort werk: de eerste werksoort van dat soort.
    [werksoort] = await q('SELECT * FROM werksoorten WHERE organisatie_id=$1 AND soort=$2 ORDER BY id LIMIT 1', [orgId, body.soort]);
    if (!werksoort && body.soort !== 'stop') throw new Fout(400, `Er is nog geen werksoort voor ${body.soort} aangemaakt`);
  }
  const duur = Number(body.duur_min) || werksoort?.duur_min || o.instellingen.standaard_duur_min;
  const vaardigheden = body.vaardigheden || werksoort?.vaardigheden || [];
  let punt = adres.lat != null && adres.lon != null ? { lat: Number(adres.lat), lon: Number(adres.lon) } : await zoekAdres(adres);

  const [bestaand] = await q('SELECT * FROM werkorders WHERE organisatie_id=$1 AND extern_ref=$2', [orgId, ref]);
  if (bestaand && !['planbaar', 'adres_onbekend', 'dag_gekozen'].includes(bestaand.status)) {
    throw new Fout(409, `Werkorder ${ref} is al ${bestaand.status} en kan niet meer via de API worden gewijzigd`);
  }
  const waarden = [
    klant.naam || '', klant.email || null, klant.telefoon || null,
    adres.straat || null, adres.huisnummer != null ? String(adres.huisnummer) : null, (adres.postcode || '').replace(/\s/g, '').toUpperCase() || null, adres.plaats || null,
    punt?.lat ?? null, punt?.lon ?? null, werksoort?.id ?? null, body.omschrijving || null, duur,
    body.klanttype === 'zakelijk' ? 'zakelijk' : 'particulier', vaardigheden,
  ];
  const taal = body.taal === 'en' ? 'en' : body.taal === 'nl' ? 'nl' : null;
  const prio = body.prioriteit === undefined ? null : ({ hoog: 1, laag: -1, gewoon: 0 }[body.prioriteit] ?? Math.max(-1, Math.min(1, Math.round(Number(body.prioriteit)) || 0)));
  let wo;
  if (bestaand) {
    const status = bestaand.status === 'dag_gekozen' ? 'dag_gekozen' : punt ? 'planbaar' : 'adres_onbekend';
    [wo] = await q(
      `UPDATE werkorders SET klant_naam=$1,email=$2,telefoon=$3,straat=$4,huisnummer=$5,postcode=$6,plaats=$7,lat=$8,lon=$9,
              werksoort_id=$10,omschrijving=$11,duur_min=$12,klanttype=$13,vaardigheden=$14,status=$15 WHERE id=$16 RETURNING *`,
      [...waarden, status, bestaand.id],
    );
    if (taal) [wo] = await q('UPDATE werkorders SET taal=$2 WHERE id=$1 RETURNING *', [wo.id, taal]);
    if (prio != null) [wo] = await q('UPDATE werkorders SET prioriteit=$2 WHERE id=$1 RETURNING *', [wo.id, prio]);
    await log(wo.id, 'Gegevens bijgewerkt', door);
  } else {
    [wo] = await q(
      `INSERT INTO werkorders (klant_naam,email,telefoon,straat,huisnummer,postcode,plaats,lat,lon,werksoort_id,omschrijving,duur_min,
              klanttype,vaardigheden,status,token,organisatie_id,extern_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
      [...waarden, punt ? 'planbaar' : 'adres_onbekend', nieuwToken(), orgId, ref],
    );
    if (taal) [wo] = await q('UPDATE werkorders SET taal=$2 WHERE id=$1 RETURNING *', [wo.id, taal]);
    if (prio != null) [wo] = await q('UPDATE werkorders SET prioriteit=$2 WHERE id=$1 RETURNING *', [wo.id, prio]);
    await log(wo.id, punt ? 'Werkorder aangemaakt' : 'Werkorder aangemaakt, adres niet gevonden', door);
    if (body.stuur_planlink !== false && punt) await stuurKlantbericht(wo, 'planlink');
  }
  return wo;
}

export async function werkorderAntwoord(wo) {
  const o = await organisatie(wo.organisatie_id);
  const [rit] = wo.rit_id ? await q('SELECT datum FROM ritten WHERE id=$1', [wo.rit_id]) : [];
  const v = klantVenster(wo, o.instellingen);
  return {
    referentie: wo.extern_ref, status: wo.status, plan_url: planUrl(wo), volg_url: volgUrl(wo),
    datum: rit?.datum ?? null, tijdvak: wo.tijdvak_code,
    verwacht_van: v ? minTekst(v.van) : null, verwacht_tot: v ? minTekst(v.tot) : null,
    adres_gevonden: wo.lat != null,
  };
}

async function vind(ref) {
  const [wo] = await q('SELECT * FROM werkorders WHERE organisatie_id=1 AND extern_ref=$1', [ref]);
  if (!wo) throw new Fout(404, 'Werkorder niet gevonden');
  return wo;
}

portaal.post('/werkorders', veilig(async (req, res) => {
  res.status(201).json(await werkorderAntwoord(await slaWerkorderOp(req.body)));
}));

portaal.get('/werkorders/:ref', veilig(async (req, res) => {
  res.json(await werkorderAntwoord(await vind(req.params.ref)));
}));

/** Omschrijving, aanvulling, duur of prioriteit bijwerken zonder de rest opnieuw te sturen (bv. als in het portaal de fietsgegevens wijzigen). */
portaal.patch('/werkorders/:ref', veilig(async (req, res) => {
  const [wo] = await q('SELECT * FROM werkorders WHERE organisatie_id=1 AND extern_ref=$1', [req.params.ref]);
  if (!wo) throw new Fout(404, 'Werkorder niet gevonden');
  const b = req.body || {};
  const duur = b.duur_min === undefined ? wo.duur_min : Math.round(Number(b.duur_min));
  if (!(duur >= 5 && duur <= 600)) throw new Fout(400, 'duur_min moet tussen 5 en 600 liggen');
  const prio = b.prioriteit === undefined ? wo.prioriteit : ({ hoog: 1, laag: -1, gewoon: 0 }[b.prioriteit] ?? 0);
  // 'aanvulling' komt onder de bestaande omschrijving te staan en vervangt een eerdere aanvulling, zodat de tekst niet blijft groeien.
  const KOP = '\n\nBijgewerkt vanuit het portaal:\n';
  let tekst = b.omschrijving === undefined ? wo.omschrijving : String(b.omschrijving);
  if (b.aanvulling !== undefined) tekst = `${(tekst || '').split(KOP)[0]}${String(b.aanvulling).trim() ? KOP + String(b.aanvulling).trim() : ''}`;
  const [nieuw] = await q('UPDATE werkorders SET omschrijving=$2, duur_min=$3, prioriteit=$4 WHERE id=$1 RETURNING *',
    [wo.id, tekst == null ? null : tekst.slice(0, 4000), duur, prio]);
  await log(wo.id, 'Gegevens bijgewerkt vanuit het portaal', 'portaal');
  res.json(await werkorderAntwoord(nieuw));
}));

portaal.get('/werkorders/:ref/opties', veilig(async (req, res) => {
  res.json(await beschikbareOpties(await vind(req.params.ref)));
}));

portaal.delete('/werkorders/:ref', veilig(async (req, res) => {
  const wo = await vind(req.params.ref);
  if (['onderweg', 'aangekomen', 'afgerond'].includes(wo.status)) throw new Fout(409, `Werkorder is al ${wo.status}`);
  await q(`UPDATE werkorders SET status='geannuleerd', rit_id=NULL, volgorde=NULL WHERE id=$1`, [wo.id]);
  await log(wo.id, 'Geannuleerd', 'portaal');
  meldPortaal(wo.id);
  res.json({ referentie: wo.extern_ref, status: 'geannuleerd' });
}));

// ---- Bumbal-vormige invoer ---------------------------------------------------------------------
// Het portaal maakt nu activiteiten aan via de Bumbal-API (POST /activity/set). Deze route neemt
// dezelfde velden aan en maakt er een werkorder van, zodat in het portaal alleen het adres en de sleutel
// hoeven te veranderen. Het antwoord is dat van de planner (met plan_url), aangevuld met een id.
export const bumbal = Router();

bumbal.use(merkToegang((req, _res, next) => {
  const sleutel = process.env.PORTAL_API_KEY;
  const gegeven = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.headers.apikey || req.headers['x-api-key'] || req.query.apiKey || '';
  if (!sleutel || !gegeven || !gelijk(gegeven, sleutel)) return next(new Fout(401, 'Ongeldige API-sleutel'));
  next();
}, 'api-sleutel'));

/** Vertaalt een Bumbal-activiteit naar de velden van de planner. */
export function vanBumbalActiviteit(a, bekendeVaardigheden = []) {
  const adres = a.address || a.address_applied || {};
  const com = a.communication || {};
  const tags = (a.tags || []).map(t => String(t.name ?? t).trim().toLowerCase()).filter(Boolean);
  return {
    referentie: String(a.nr || a.reference || '').trim(),
    klant: { naam: adres.full_name || adres.name_1 || adres.party_name || '', email: com.email || adres.email || null, telefoon: com.phone_nr || adres.phone_nr || null },
    adres: {
      straat: adres.street_1 || null,
      huisnummer: [adres.house_nr, adres.house_nr_addendum].filter(Boolean).join('') || null,
      postcode: adres.zipcode || null, plaats: adres.city || null,
      lat: adres.latitude ?? undefined, lon: adres.longitude ?? undefined,
    },
    duur_min: Number(a.duration) || undefined,
    // Ophalen en afleveren herkennen we aan het soort activiteit van Bumbal (pickup, dropoff); de rest is een gewone stop.
    ...(t => (/pick|ophal/.test(t) ? { soort: 'ophalen' } : /drop|deliver|aflever|bezorg/.test(t) ? { soort: 'afleveren' } : {}))(String(a.activity_type_name || a.type_name || '').toLowerCase()),
    omschrijving: [a.description, a.remarks].filter(Boolean).join(' - ') || null,
    // Alleen tags die als vaardigheid van een monteur bestaan tellen mee; anders zou een onbekende tag elke boeking blokkeren.
    vaardigheden: tags.filter(t => bekendeVaardigheden.includes(t)),
  };
}

bumbal.post('/activity/set', veilig(async (req, res) => {
  const a = req.body?.data || req.body || {};
  const monteurs = await q('SELECT vaardigheden FROM monteurs WHERE organisatie_id=1 AND actief');
  const body = vanBumbalActiviteit(a, [...new Set(monteurs.flatMap(m => m.vaardigheden))]);
  if (!body.referentie) throw new Fout(400, 'nr of reference is verplicht');
  const wo = await slaWerkorderOp(body);
  res.status(201).json({ id: wo.id, nr: wo.extern_ref, ...(await werkorderAntwoord(wo)) });
}));
