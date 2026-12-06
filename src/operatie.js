// De dagelijkse gang van zaken rond de planning: een monteur valt uit, een rit gaat naar een collega,
// wat vraagt aandacht van kantoor, klanten herinneren en het dagoverzicht voor kantoor.
import { q, organisatie } from './db.js';
import { Fout } from './auth.js';
import { nu, datumPlus, datumTekst, minTekst } from './tijd.js';
import { ACTIEF, heropen, verdeelDag, optimaliseerRit, zetVast, beschikbareOpties } from './planning.js';
import { stuurKlantbericht, meldKantoor } from './berichten.js';
import { log } from './logboek.js';
import { aandachtDynamisch, dynamischActief } from './dynamisch.js';

const mist = (stop, monteur) => (stop.vaardigheden || []).filter(v => !(monteur.vaardigheden || []).includes(v));

/** De hele rit gaat naar een collega die op die dag nog geen rit heeft. Tijden en volgorde blijven gelijk. */
export async function draagRitOver(ritId, monteurId, door = 'systeem') {
  const [rit] = await q('SELECT r.*, m.naam AS monteur_naam FROM ritten r JOIN monteurs m ON m.id=r.monteur_id WHERE r.id=$1', [ritId]);
  const [nieuw] = await q('SELECT * FROM monteurs WHERE id=$1 AND actief', [monteurId]);
  if (!rit || !nieuw) throw new Fout(404, 'Rit of monteur niet gevonden');
  if (!['open', 'gesloten', 'vastgezet'].includes(rit.status)) throw new Fout(409, 'Een rit die al onderweg of klaar is kan niet meer worden overgedragen.');
  if (nieuw.id === rit.monteur_id) throw new Fout(409, 'Deze monteur rijdt de rit al.');
  const [bezet] = await q('SELECT id FROM ritten WHERE datum=$1 AND monteur_id=$2', [rit.datum, monteurId]);
  if (bezet) throw new Fout(409, `${nieuw.naam} heeft op deze dag al een rit. Gebruik "Monteur valt uit" om de stops over de andere ritten te verdelen.`);
  const stops = await q('SELECT * FROM werkorders WHERE rit_id=$1 AND status = ANY($2)', [ritId, ACTIEF]);
  const nietKunnen = stops.filter(s => mist(s, nieuw).length);
  if (nietKunnen.length) throw new Fout(409, `${nieuw.naam} mist de vaardigheid voor ${nietKunnen.map(s => `${s.klant_naam} (${mist(s, nieuw).join(', ')})`).join('; ')}.`);
  await q('UPDATE ritten SET monteur_id=$2 WHERE id=$1', [ritId, monteurId]);
  for (const s of stops) await log(s.id, `Rit overgedragen van ${rit.monteur_naam} aan ${nieuw.naam}`, door);
  return { stops: stops.length, monteur: nieuw.naam };
}

/**
 * Een monteur valt uit. Zijn rit vervalt en zijn stops worden verdeeld over de andere ritten van die dag.
 * Ritten die al vaststonden worden daarna opnieuw vastgezet; alleen klanten met een ander uur krijgen bericht.
 * Wat nergens meer past blijft zonder plek staan, zodat kantoor die klanten kan bellen.
 */
export async function monteurValtUit(ritId, door = 'systeem', reden = '') {
  const [rit] = await q('SELECT r.*, m.naam AS monteur_naam FROM ritten r JOIN monteurs m ON m.id=r.monteur_id WHERE r.id=$1', [ritId]);
  if (!rit) throw new Fout(404, 'Rit niet gevonden');
  if (!['open', 'gesloten', 'vastgezet'].includes(rit.status)) throw new Fout(409, 'Deze rit is al onderweg of klaar. Voeg de resterende stops met spoed in op een andere rit.');
  if (rit.datum < nu().datum) throw new Fout(409, 'Deze rit is al voorbij.');
  const stops = await q('SELECT * FROM werkorders WHERE rit_id=$1 AND status = ANY($2) ORDER BY volgorde NULLS LAST, id', [ritId, ACTIEF]);
  const anderen = await q(`SELECT r.*, m.naam AS monteur_naam FROM ritten r JOIN monteurs m ON m.id=r.monteur_id WHERE r.datum=$1 AND r.organisatie_id=$2 AND r.id<>$3 ORDER BY r.id`, [rit.datum, rit.organisatie_id, ritId]);
  const bruikbaar = anderen.filter(a => ['open', 'gesloten', 'vastgezet'].includes(a.status));
  if (stops.length && !bruikbaar.length) {
    throw new Fout(409, anderen.length ? 'De andere ritten van deze dag zijn al onderweg. Voeg de stops één voor één met spoed in.' : 'Er rijdt die dag niemand anders. Draag de rit over aan een collega, of haal de klanten van de rit zodat ze een nieuwe dag kunnen kiezen.');
  }
  // Stonden er al uren gemeld (bij de uitgevallen rit of bij een collega), dan zetten we na het verdelen weer vast.
  const opnieuwVast = rit.status === 'vastgezet' || rit.datum === nu().datum ? bruikbaar.map(a => a.id) : bruikbaar.filter(a => a.status === 'vastgezet').map(a => a.id);
  for (const a of bruikbaar.filter(x => x.status === 'vastgezet')) await heropen(a.id);
  if (rit.status === 'vastgezet') await heropen(ritId);
  if (stops.length) await q('UPDATE werkorders SET rit_id=$2, volgorde=NULL, gepland_aankomst_min=NULL, eta_min=NULL WHERE id = ANY($1)', [stops.map(s => s.id), bruikbaar[0].id]);
  await q('DELETE FROM ritten WHERE id=$1', [ritId]);
  await q('INSERT INTO afwezigheid (organisatie_id, monteur_id, van, tot, reden) VALUES ($1,$2,$3,$3,$4)', [rit.organisatie_id, rit.monteur_id, rit.datum, String(reden || 'uitgevallen').slice(0, 200)]);
  for (const s of stops) await log(s.id, `${rit.monteur_naam} valt uit; afspraak verdeeld over de andere ritten`, door);

  let zonderPlek = [];
  if (stops.length) {
    const uit = bruikbaar.length >= 2 ? await verdeelDag(rit.datum, rit.organisatie_id) : await optimaliseerRit(bruikbaar[0].id);
    zonderPlek = uit.nietToegewezen || [];
  }
  let gemeld = 0;
  const nietVast = [];
  for (const id of opnieuwVast) {
    const [{ open }] = await q(`SELECT count(*)::int AS open FROM werkorders WHERE rit_id=$1 AND status='dag_gekozen' AND volgorde IS NULL`, [id]);
    if (open) { nietVast.push(id); continue; }
    try { gemeld += (await zetVast(id, door)).gemeld; } catch { nietVast.push(id); }
  }
  const namen = zonderPlek.length ? await q('SELECT klant_naam, telefoon, extern_ref FROM werkorders WHERE id = ANY($1)', [zonderPlek]) : [];
  return { verdeeld: stops.length - zonderPlek.length, zonder_plek: namen, opnieuw_gemeld: gemeld, niet_vastgezet: nietVast.length, over: bruikbaar.map(a => a.monteur_naam) };
}

/** Alles wat vandaag aandacht van kantoor vraagt, het dringendste eerst. Lege lijst = niets te doen. */
export async function aandacht(orgId = 1) {
  const o = await organisatie(orgId), inst = o.instellingen, n = nu();
  const morgen = datumPlus(n.datum, 1), naSluiten = n.min >= inst.sluit_uur * 60;
  const punten = [];
  const voeg = (ernst, soort, tekst, naar) => punten.push({ ernst, soort, tekst, naar });
  const een = (aantal, enkel, meer) => (aantal === 1 ? enkel : meer.replace('{n}', aantal));

  // Vandaag: ritten die niet zijn vastgezet of niet gestart.
  for (const r of await q(
    `SELECT r.id, r.datum, r.status, r.start_min, m.naam, count(w.id)::int AS stops FROM ritten r JOIN monteurs m ON m.id=r.monteur_id
       JOIN werkorders w ON w.rit_id=r.id AND w.status = ANY($3) WHERE r.organisatie_id=$1 AND r.datum BETWEEN $2 AND $4 GROUP BY r.id, m.naam ORDER BY r.datum, r.id`, [orgId, n.datum, ACTIEF, morgen])) {
    const vandaag = r.datum === n.datum;
    if (['open', 'gesloten'].includes(r.status) && (vandaag || naSluiten)) voeg(vandaag ? 'hoog' : 'gewoon', 'niet_vast', `De rit van ${r.naam} ${vandaag ? 'vandaag' : 'morgen'} (${een(r.stops, '1 stop', '{n} stops')}) is nog niet vastgezet: de klanten hebben nog geen uur en de monteur ziet de rit niet.`, { tab: 'planning', datum: r.datum });
    else if (vandaag && r.status === 'vastgezet' && n.min > r.start_min + 30) voeg('hoog', 'niet_gestart', `${r.naam} had om ${minTekst(r.start_min)} moeten vertrekken, maar heeft de dienst nog niet gestart.`, { tab: 'planning', datum: r.datum });
  }
  const [zp] = await q(`SELECT count(*)::int AS n, min(r.datum) AS datum FROM werkorders w JOIN ritten r ON r.id=w.rit_id WHERE w.organisatie_id=$1 AND r.datum >= $2 AND w.status='dag_gekozen' AND w.volgorde IS NULL AND r.auto_verwerkt`, [orgId, n.datum]);
  if (zp.n) voeg('hoog', 'zonder_plek', een(zp.n, '1 afspraak past niet in de route', '{n} afspraken passen niet in de route') + '. Verplaats ze naar een andere rit of bel de klant.', { tab: 'planning', datum: zp.datum });
  const [uitloop] = await q(`SELECT count(*)::int AS n FROM werkorders w JOIN ritten r ON r.id=w.rit_id WHERE w.organisatie_id=$1 AND r.datum=$2 AND r.status='onderweg' AND w.status IN ('ingepland','onderweg') AND w.vertraging_gemeld_min IS NOT NULL`, [orgId, n.datum]);
  if (uitloop.n) voeg('gewoon', 'uitloop', een(uitloop.n, '1 klant heeft vandaag een vertragingsbericht gekregen', '{n} klanten hebben vandaag een vertragingsbericht gekregen') + '.', { tab: 'planning', datum: n.datum });

  // Blijven hangen: afspraken van een voorbije dag die nooit zijn afgemeld.
  const [oud] = await q(`SELECT count(*)::int AS n, max(r.datum) AS datum FROM werkorders w JOIN ritten r ON r.id=w.rit_id WHERE w.organisatie_id=$1 AND r.datum < $2 AND w.status = ANY($3)`, [orgId, n.datum, ACTIEF]);
  if (oud.n) voeg('hoog', 'niet_afgemeld', een(oud.n, '1 afspraak van een eerdere dag is nooit afgemeld', '{n} afspraken van een eerdere dag zijn nooit afgemeld') + '. Meld ze af als gedaan of niet gelukt.', { tab: 'planning', datum: oud.datum });
  const [ng] = await q(`SELECT count(*)::int AS n FROM werkorders w WHERE w.organisatie_id=$1 AND w.status='niet_gelukt' AND w.lat IS NOT NULL AND w.vertrokken_op > now() - interval '21 days'
                          AND NOT EXISTS (SELECT 1 FROM werkorders v WHERE v.vorige_id = w.id)`, [orgId]);
  if (ng.n) voeg('gewoon', 'niet_gelukt', een(ng.n, '1 niet gelukt bezoek heeft nog geen vervolg', '{n} niet gelukte bezoeken hebben nog geen vervolg') + '. Open de werkorder en kies Opnieuw plannen, of laat het zo.', { tab: 'werkorders', status: 'niet_gelukt' });

  const [adres] = await q(`SELECT count(*)::int AS n FROM werkorders WHERE organisatie_id=$1 AND status='adres_onbekend'`, [orgId]);
  if (adres.n) voeg('hoog', 'adres', een(adres.n, 'Van 1 werkorder is het adres niet gevonden', 'Van {n} werkorders is het adres niet gevonden') + '; de klant kan nog niet plannen.', { tab: 'werkorders', status: 'adres_onbekend' });
  const [mail] = await q(`SELECT count(*) FILTER (WHERE soort <> 'webhook')::int AS mail, count(*) FILTER (WHERE soort = 'webhook')::int AS hook FROM berichten WHERE status LIKE 'mislukt%' AND aangemaakt_op > now() - interval '48 hours'`);
  if (mail.mail) voeg('hoog', 'mail', een(mail.mail, '1 bericht aan een klant is de afgelopen twee dagen niet aangekomen', '{n} berichten aan klanten zijn de afgelopen twee dagen niet aangekomen') + '.', { tab: 'berichten' });
  if (mail.hook) voeg('gewoon', 'webhook', een(mail.hook, '1 statusmelding aan het portaal is mislukt', '{n} statusmeldingen aan het portaal zijn mislukt') + '.', { tab: 'berichten' });
  const [team] = await q('SELECT count(*)::int AS n FROM meldingen WHERE organisatie_id=$1 AND afgehandeld_op IS NULL', [orgId]);
  if (team.n) voeg('gewoon', 'melding', een(team.n, '1 melding uit het team wacht op een reactie', '{n} meldingen uit het team wachten op een reactie') + '.', { tab: 'meldingen' });
  const [lang] = await q(`SELECT count(*)::int AS n FROM werkorders WHERE organisatie_id=$1 AND status='planbaar' AND lat IS NOT NULL AND (aangemaakt_op AT TIME ZONE 'Europe/Amsterdam')::date <= $2::date`, [orgId, datumPlus(n.datum, -7)]);
  if (lang.n) voeg('laag', 'wacht_lang', een(lang.n, '1 klant heeft na een week nog geen dag gekozen', '{n} klanten hebben na een week nog geen dag gekozen') + '.', { tab: 'werkorders', status: 'planbaar' });
  const [wl] = await q(`SELECT count(*)::int AS n FROM werkorders WHERE organisatie_id=$1 AND status='planbaar' AND wachtlijst_sinds IS NOT NULL AND wachtlijst_gemeld_op IS NULL`, [orgId]);
  if (wl.n) voeg('laag', 'wachtlijst', een(wl.n, '1 klant wacht op een vrij moment', '{n} klanten wachten op een vrij moment') + '. Zet ritten open om ruimte te maken.', { tab: 'ritten' });

  // Het dynamisch openzetten (src/dynamisch.js): wat de planner niet zelf kan oplossen.
  const dynamisch = await aandachtDynamisch(orgId).catch(() => []);
  if (dynamisch.length || wl.n) {
    const i = punten.findIndex(p => p.soort === 'wachtlijst');
    // Zet de planner zelf ritten open, dan is "zet ritten open" niet meer de raad: hij doet dat zodra er genoeg wachten.
    if (i >= 0 && await dynamischActief(orgId)) punten[i] = { ...punten[i], tekst: punten[i].tekst.replace('Zet ritten open om ruimte te maken.', 'De planner zet een rit open zodra er genoeg wachten.'), naar: { tab: 'dynamisch' } };
  }
  punten.push(...dynamisch);

  const rang = { hoog: 0, gewoon: 1, laag: 2 };
  return punten.sort((a, b) => rang[a.ernst] - rang[b.ernst]);
}

/** Klanten die hun planlink al een paar dagen hebben en nog niets kozen, krijgen een herinnering (hooguit twee). */
export async function stuurHerinneringen(orgId = 1) {
  const o = await organisatie(orgId), dagen = Number(o.instellingen.herinnering_dagen), n = nu();
  if (!(dagen > 0) || n.min < 9 * 60 || n.min > 20 * 60) return 0; // niet 's nachts mailen
  const lijst = await q(
    `SELECT * FROM werkorders WHERE organisatie_id=$1 AND status='planbaar' AND lat IS NOT NULL AND email IS NOT NULL AND email <> ''
        AND wachtlijst_sinds IS NULL AND herinnerd_aantal < 2
        AND COALESCE(herinnerd_dag, (aangemaakt_op AT TIME ZONE 'Europe/Amsterdam')::date) <= $2::date ORDER BY id LIMIT 50`, [orgId, datumPlus(n.datum, -dagen)]);
  let verstuurd = 0;
  for (const wo of lijst) {
    if (!(await beschikbareOpties(wo)).length) continue; // niets te kiezen: dan heeft herinneren geen zin
    await q('UPDATE werkorders SET herinnerd_aantal = herinnerd_aantal + 1, herinnerd_dag = $2 WHERE id=$1', [wo.id, n.datum]);
    await stuurKlantbericht(wo, 'herinnering');
    await log(wo.id, `Herinnering gestuurd (${wo.herinnerd_aantal + 1} van 2)`);
    verstuurd++;
  }
  return verstuurd;
}

/** Eén keer per dag, op het sluitmoment: wat moet kantoor nog doen voor morgen? Alleen als er iets te melden is. */
export async function dagoverzicht(orgId = 1) {
  const o = await organisatie(orgId), n = nu();
  if (!o.instellingen.kantoor_email || n.min < o.instellingen.sluit_uur * 60 + 5) return false;
  const [al] = await q(`SELECT waarde FROM toestand WHERE sleutel='dagoverzicht'`);
  if (al?.waarde === n.datum) return false;
  await q(`INSERT INTO toestand (sleutel, waarde) VALUES ('dagoverzicht', $1) ON CONFLICT (sleutel) DO UPDATE SET waarde=$1`, [n.datum]);
  const punten = (await aandacht(orgId)).filter(p => p.ernst !== 'laag');
  const morgen = datumPlus(n.datum, 1);
  const ritten = await q(`SELECT m.naam, r.status, count(w.id)::int AS stops FROM ritten r JOIN monteurs m ON m.id=r.monteur_id LEFT JOIN werkorders w ON w.rit_id=r.id AND w.status = ANY($3)
                           WHERE r.organisatie_id=$1 AND r.datum=$2 GROUP BY r.id, m.naam ORDER BY m.naam`, [orgId, morgen, ACTIEF]);
  if (!punten.length && !ritten.some(r => r.stops)) return false;
  const tekst = [`Morgen, ${datumTekst(morgen)}:`, ...(ritten.length ? ritten.map(r => `- ${r.naam}: ${r.stops} stops (${r.status})`) : ['- geen ritten']), '',
    punten.length ? 'Vraagt aandacht:' : 'Geen openstaande aandachtspunten.', ...punten.map(p => `- ${p.tekst}`)].join('\n');
  return meldKantoor(`Dagoverzicht: ${punten.length ? `${punten.length} aandachtspunten` : 'alles op orde'}`, tekst, orgId);
}

/** Fout vastleggen zodat een beheerder hem in het scherm terugziet; mag zelf nooit iets stukmaken. */
export async function legFoutVast(plek, fout) {
  try {
    await q('INSERT INTO fouten (plek, tekst, detail) VALUES ($1,$2,$3)', [String(plek).slice(0, 200), String(fout?.message || fout).slice(0, 500), String(fout?.stack || '').slice(0, 4000)]);
    await q('DELETE FROM fouten WHERE id < (SELECT max(id) - 500 FROM fouten)');
  } catch { /* de database zelf is stuk: dan staat het in de serverlog */ }
}
