// Wat de klant ziet: het planportaal (/plan/:token) en track & trace (/volg/:token).
// De link met het token is het enige wat de klant nodig heeft; er is geen login.
import { Router } from 'express';
import { achtergrondenVoorSchermen } from '../achtergronden.js';
import { regelsVoor } from '../regels.js';
import { waLink } from '../berichten.js';
import { q, organisatie } from '../db.js';
import { veilig, Fout } from '../auth.js';
import { beschikbareOpties, kiesOptie, magKiezen, berekenEta } from '../planning.js';
import { klantVenster, volgUrl, meldPortaal, meldKantoor, stuurKlantbericht } from '../berichten.js';
import { minTekst, datumTekst, nu, nuMoment } from '../tijd.js';
import { log } from '../logboek.js';
import { dynamischActief } from '../dynamisch.js';

export const klant = Router();

async function vind(token) {
  const [wo] = await q('SELECT * FROM werkorders WHERE token=$1', [String(token)]);
  if (!wo) throw new Fout(404, 'Deze link is niet (meer) geldig.');
  return wo;
}

/** Het adres voor een Google-review: alleen als het is ingesteld en de klant genoeg sterren gaf. Anders null. */
function reviewUrl(o, score) {
  const url = String(o.instellingen.review_url || '').trim(), minimaal = Number(o.instellingen.review_min_sterren) || 4;
  return url && score != null && score >= minimaal ? url : null;
}

const adresTekst = wo => [[wo.straat, wo.huisnummer].filter(Boolean).join(' '), [wo.postcode, wo.plaats].filter(Boolean).join(' ')].filter(Boolean).join(', ');

async function afspraak(wo, o) {
  if (!wo.rit_id) return null;
  const [rit] = await q('SELECT datum FROM ritten WHERE id=$1', [wo.rit_id]);
  const tv = o.instellingen.tijdvakken.find(t => t.code === wo.tijdvak_code);
  return { datum: rit.datum, datum_tekst: datumTekst(rit.datum, wo.taal), tijdvak: wo.tijdvak_code, label: tv?.label };
}

klant.get('/plan/:token', veilig(async (req, res) => {
  const wo = await vind(req.params.token);
  const o = await organisatie(wo.organisatie_id);
  const mag = await magKiezen(wo);
  const [ws] = wo.werksoort_id ? await q('SELECT * FROM werksoorten WHERE id=$1', [wo.werksoort_id]) : [];
  const opties = mag ? await beschikbareOpties(wo) : [];
  res.json({
    bedrijf: o.naam, klant_naam: wo.klant_naam, adres: adresTekst(wo), omschrijving: wo.omschrijving,
    status: wo.status, afspraak: await afspraak(wo, o), mag_kiezen: mag,
    tijdvakken: regelsVoor(o.instellingen, ws).alle().map(t => ({ code: t.code, label: t.label })), soort: ws?.soort || 'stop',
    taal: wo.taal, klant_opmerking: wo.klant_opmerking, op_wachtlijst: !!wo.wachtlijst_sinds,
    // 0.22: zet de planner per buurt zelf ritten open, dan zegt de pagina "je hoort van ons" in plaats van "geen plek".
    dynamisch: await dynamischActief(wo.organisatie_id ?? 1),
    dagen: [...new Set(opties.map(x => x.datum))].map(d => ({
      datum: d, tekst: datumTekst(d, wo.taal), tijdvakken: opties.filter(x => x.datum === d).map(x => x.tijdvak),
    })),
  });
}));

/** De klant zegt de afspraak af (kan zolang verzetten ook kan). De werkorder blijft staan om later opnieuw te plannen. */
klant.post('/plan/:token/afzeggen', veilig(async (req, res) => {
  const wo = await vind(req.params.token);
  if (wo.status !== 'dag_gekozen' || !(await magKiezen(wo))) throw new Fout(409, 'Deze afspraak kan niet meer online worden afgezegd. Neem contact met ons op.');
  const [rit] = await q('SELECT datum FROM ritten WHERE id=$1', [wo.rit_id]);
  await q(`UPDATE werkorders SET rit_id=NULL, tijdvak_code=NULL, venster_van=NULL, venster_tot=NULL, status='planbaar', volgorde=NULL, gepland_aankomst_min=NULL, eta_min=NULL WHERE id=$1`, [wo.id]);
  await log(wo.id, `Klant zegde de afspraak van ${rit.datum} af`, 'klant');
  await stuurKlantbericht(wo, 'afgezegd', { datum: rit.datum });
  meldPortaal(wo.id);
  res.json({ ok: true });
}));

klant.post('/plan/:token/kies', veilig(async (req, res) => {
  const wo = await vind(req.params.token);
  await kiesOptie(wo.id, String(req.body.datum), String(req.body.tijdvak));
  res.json({ ok: true });
}));

klant.get('/volg/:token', veilig(async (req, res) => {
  let wo = await vind(req.params.token);
  const o = await organisatie(wo.organisatie_id);
  let rit = null, monteur = null, voorU = null;
  if (wo.rit_id) {
    [rit] = await q('SELECT r.*, m.naam AS monteur_naam FROM ritten r JOIN monteurs m ON m.id=r.monteur_id WHERE r.id=$1', [wo.rit_id]);
    if (rit.datum === nu().datum && ['ingepland', 'onderweg'].includes(wo.status)) {
      await berekenEta(rit.id);
      wo = await vind(req.params.token);
    }
    if (['ingepland', 'onderweg'].includes(wo.status) && wo.volgorde != null) {
      [{ n: voorU }] = await q(`SELECT count(*)::int AS n FROM werkorders WHERE rit_id=$1 AND volgorde < $2 AND status = ANY($3)`, [rit.id, wo.volgorde, ['ingepland', 'onderweg', 'aangekomen']]);
    }
    // De positie van de monteur wordt alleen getoond terwijl hij naar déze klant onderweg is.
    if (wo.status === 'onderweg') {
      const [p] = await q(`SELECT lat, lon, tijdstip FROM posities WHERE monteur_id=$1 AND tijdstip > now() - interval '5 minutes'`, [rit.monteur_id]);
      if (p) monteur = { lat: p.lat, lon: p.lon };
    }
  }
  const v = ['ingepland', 'onderweg'].includes(wo.status) ? klantVenster(wo, o.instellingen) : null;
  res.json({
    bedrijf: o.naam, klant_naam: wo.klant_naam, adres: adresTekst(wo), status: wo.status,
    afspraak: await afspraak(wo, o),
    venster: v ? { van: minTekst(v.van), tot: minTekst(v.tot) } : null,
    // Onderweg naar deze klant: een concreet tijdstip, afgerond op vijf minuten.
    verwacht: wo.status === 'onderweg' && wo.eta_min != null ? minTekst(Math.max(Math.ceil(wo.eta_min / 5) * 5, Math.ceil(nu().min / 5) * 5)) : null,
    monteur_naam: rit && ['ingepland', 'onderweg', 'aangekomen'].includes(wo.status) ? rit.monteur_naam.split(' ')[0] : null,
    stops_voor_u: voorU, monteur,
    bestemming: wo.lat != null ? { lat: wo.lat, lon: wo.lon } : null,
    reden: wo.status === 'niet_gelukt' ? wo.afmeld_reden : null,
    kan_beoordelen: wo.status === 'afgerond', beoordeling: wo.beoordeling, taal: wo.taal,
    review_url: reviewUrl(o, wo.beoordeling),
    soort: wo.werksoort_id ? (await q('SELECT soort FROM werksoorten WHERE id=$1', [wo.werksoort_id]))[0]?.soort || 'stop' : 'stop',
  });
}));

/** Na het bezoek: de klant geeft 1 tot 5 sterren en eventueel een opmerking. */
klant.post('/volg/:token/beoordeling', veilig(async (req, res) => {
  const wo = await vind(req.params.token);
  if (wo.status !== 'afgerond') throw new Fout(409, 'Beoordelen kan nadat het bezoek is afgerond.');
  const score = Number(req.body.score);
  if (!Number.isInteger(score) || score < 1 || score > 5) throw new Fout(400, 'Kies 1 tot 5 sterren.');
  const tekst = String(req.body.tekst || '').trim().slice(0, 1000) || null;
  await q('UPDATE werkorders SET beoordeling=$2, beoordeling_tekst=$3, beoordeeld_op=$4 WHERE id=$1', [wo.id, score, tekst, nuMoment()]);
  await log(wo.id, `Klant gaf ${score} ${score === 1 ? 'ster' : 'sterren'}`, 'klant');
  // Een lage beoordeling gaat direct naar kantoor, zodat iemand de klant kan bellen.
  if (score <= 2) {
    const [rit] = wo.rit_id ? await q('SELECT r.datum, m.naam FROM ritten r JOIN monteurs m ON m.id=r.monteur_id WHERE r.id=$1', [wo.rit_id]) : [];
    meldKantoor(`Lage beoordeling: ${wo.klant_naam}`,
      `${wo.klant_naam} (${wo.extern_ref}) gaf ${score} ${score === 1 ? 'ster' : 'sterren'}${rit ? ` na het bezoek van ${rit.naam} op ${datumTekst(rit.datum)}` : ''}.\n\n${tekst ? `De klant schreef:\n${tekst}` : 'De klant schreef er niets bij.'}\n\nOpen de werkorder om de klant te bellen.`, wo.organisatie_id);
  }
  meldPortaal(wo.id);
  res.json({ ok: true, review_url: reviewUrl(await organisatie(wo.organisatie_id), score) });
}));

/** De afspraak als agenda-item (.ics), voor de agenda op telefoon of computer. */
klant.get('/plan/:token/afspraak.ics', veilig(async (req, res) => {
  const wo = await vind(req.params.token);
  const o = await organisatie(wo.organisatie_id);
  const a = await afspraak(wo, o);
  if (!a || !['dag_gekozen', 'ingepland', 'onderweg'].includes(wo.status)) throw new Fout(404, 'Er staat geen afspraak gepland.');
  const v = wo.status === 'dag_gekozen' ? null : klantVenster(wo, o.instellingen);
  const tv = o.instellingen.tijdvakken.find(t => t.code === wo.tijdvak_code);
  const van = v ? v.van : tv?.van ?? wo.venster_van, tot = v ? v.tot : tv?.tot ?? wo.venster_tot;
  const lokaal = min => `${a.datum.replace(/-/g, '')}T${minTekst(min).replace(':', '')}00`;
  const veiligTekst = s => String(s || '').replace(/[\\;,]/g, m => `\\${m}`).replace(/\r?\n/g, '\\n');
  const regels = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//IMJF planner//NL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE', 'TZID:Europe/Amsterdam',
    'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'END:DAYLIGHT',
    'END:VTIMEZONE',
    'BEGIN:VEVENT', `UID:${wo.token}@imjf-planner`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;TZID=Europe/Amsterdam:${lokaal(van)}`, `DTEND;TZID=Europe/Amsterdam:${lokaal(tot)}`,
    `SUMMARY:${veiligTekst(`Fietsreparatie ${o.naam}`)}`, `LOCATION:${veiligTekst(adresTekst(wo))}`,
    `DESCRIPTION:${veiligTekst(`De monteur komt tussen ${minTekst(van)} en ${minTekst(tot)}. Volgen of verzetten: ${volgUrl(wo)}`)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ];
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="afspraak.ics"');
  res.send(regels.join('\r\n') + '\r\n');
}));

/** De klant kiest de taal van zijn pagina's en e-mails. */
klant.post('/plan/:token/taal', veilig(async (req, res) => {
  const wo = await vind(req.params.token);
  await q('UPDATE werkorders SET taal=$2 WHERE id=$1', [wo.id, req.body.taal === 'en' ? 'en' : 'nl']);
  res.json({ ok: true });
}));

/** Iets wat de monteur moet weten ("bel aan bij de buren", "fiets staat in de schuur"). */
klant.post('/plan/:token/opmerking', veilig(async (req, res) => {
  const wo = await vind(req.params.token);
  if (!['planbaar', 'dag_gekozen', 'ingepland'].includes(wo.status)) throw new Fout(409, 'De opmerking kan niet meer worden gewijzigd.');
  const tekst = String(req.body.tekst || '').trim().slice(0, 500) || null;
  await q('UPDATE werkorders SET klant_opmerking=$2 WHERE id=$1', [wo.id, tekst]);
  await log(wo.id, tekst ? 'Klant liet een opmerking voor de monteur achter' : 'Klant wiste de opmerking', 'klant');
  res.json({ ok: true });
}));

/** Geen moment vrij? De klant vraagt om een seintje zodra er plek komt. */
klant.post('/plan/:token/wachtlijst', veilig(async (req, res) => {
  const wo = await vind(req.params.token);
  if (wo.status !== 'planbaar') throw new Fout(409, 'Er staat al een afspraak gepland.');
  if (!wo.email) throw new Fout(409, 'We hebben geen e-mailadres van je om een seintje naar te sturen.');
  const aan = req.body.aan !== false;
  await q('UPDATE werkorders SET wachtlijst_sinds=$2, wachtlijst_gemeld_op=NULL WHERE id=$1', [wo.id, aan ? new Date() : null]);
  await log(wo.id, aan ? 'Klant wil een seintje als er plek komt' : 'Klant hoeft geen seintje meer', 'klant');
  res.json({ ok: true });
}));

/** Huisstijl voor de schermen: naam, kleur, logo en per scherm de achtergrond. Openbaar, bevat niets vertrouwelijks. */
klant.get('/merk', veilig(async (_req, res) => {
  const o = await organisatie(1);
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ naam: o.naam, kleur: o.instellingen.merkkleur, logo: o.instellingen.logo_url || null, whatsapp: waLink(o.instellingen.whatsapp_nummer),
    achtergronden: await achtergrondenVoorSchermen(o.instellingen) });
}));
