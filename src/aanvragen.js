// v2: de kern. Een aanvraag is wat de klant (of een partner, of kantoor) vraagt, van binnenkomst tot afgerond. Een aanvraag
// kan nul, één of meer werkorders van de planner hebben (werkplaats: nul; op locatie: één; ophalen en brengen: twee).
// Zie docs/v2-ontwerp.md (hoofdstuk 3) en docs/v2-bouwstenen.md (met voorbeelden).
//
//   maakAanvraag(invoer, { bron, rol, door, klantId?, partner? })   -> details (zoals aanvraagDetails, voor kantoor)
//   lijstAanvragen(filters)                -> { aanvragen, totaal }       voor kantoor (en, gefilterd, voor partner en klant)
//   aanvraagDetails(id, { voor })          -> alles over één aanvraag; voor = 'kantoor' | 'klant' | 'partner' bepaalt wat erin staat
//   aanvraagBijToken(token)                -> details voor de klant (/status/<token>), of null
//   zetStatus(id, nieuw, { door, rol, reden, afwachting_reden })    -> aanvraag-rij; alleen toegestane overgangen
//   wijzigAanvraag(id, velden, { door, rol })                       -> aanvraag-rij
//   schrijfLog(id, tekst, { door, rol, soort, voor_klant })         -> logboekregel
//   voegMemoToe(id, tekst, { door }) / memosVan(id)                 interne notities (nooit voor de klant)
//   zetFase(aanvraagFietsId, fase, { door, rol })                   werkplaatsfase per fiets, met controle op de volgorde
//   maakWerkorderVoorAanvraag(id, { soort, werksoort, duur_min, stuur_planlink }, door)   werkorder in de planner
//   koppelWerkorder(id, werkorderId, { door })                      een bestaande werkorder aan de aanvraag hangen
//   werkorderAfgerond(werkorderId)         haakje voor de planner: rondt de aanvraag af als dat kan (gooit nooit)
//   klantStatus(aanvraag, { werkorders, fietsen, taal })  -> wat de klant ziet: { code, tekst, toelichting, stappen, afspraak }
//   klantStatusVan(id, taal)               -> hetzelfde, met de werkorders en fietsen uit de database
//
// `rol` is wie handelt: 'klant' | 'partner' | 'kantoor' | 'werkplaats' | 'monteur' | 'systeem'; `door` is de naam (voor het logboek).
import { q, tx } from './db.js';
import { Fout, nieuwToken } from './auth.js';
import { nuMoment, minTekst, datumTekst } from './tijd.js';
import { vindOfMaakKlant, klantBijId, geldigEmail, schoonEmail, schoonPostcode, bevatLink } from './klanten.js';
import { berekenIndicatie, boekKortingscode, schoonCode, SOORTEN } from './prijs.js';
import { koppelConcept } from './opslag.js';
import { zoekAdres } from './geocode.js';
import { ga4 } from './integraties/ga4.js';
import { slaWerkorderOp } from './routes/portaal.js';
import { stuurKlantbericht, planUrl, volgUrl } from './berichten.js';
import { stuurAanvraagbericht } from './aanvraagberichten.js';
import { log as werkorderLog } from './logboek.js';

export { SOORTEN };
export const STATUSSEN = ['nieuw', 'afwachting', 'goedgekeurd', 'afgewezen', 'geannuleerd', 'afgerond'];
/** Welke status mag waarheen. Afgewezen, geannuleerd en afgerond zijn eindstations. */
export const OVERGANGEN = {
  nieuw: ['afwachting', 'goedgekeurd', 'afgewezen', 'geannuleerd'],
  // Terug naar 'nieuw' (alleen kantoor): waar op gewacht werd is er, de aanvraag komt weer in Nieuw binnen om in te plannen.
  afwachting: ['nieuw', 'goedgekeurd', 'afgewezen', 'geannuleerd'],
  goedgekeurd: ['afgerond', 'geannuleerd'],
  afgewezen: [], geannuleerd: [], afgerond: [],
};
/** De redenen voor "In afwachting": een vaste lijst, met vrije toelichting erbij (ook gebruikt door Nieuw binnen). */
export const AFWACHTING_REDENEN = [
  { code: 'onderdelen', tekst: 'Wacht op onderdelen' },
  { code: 'akkoord_klant', tekst: 'Wacht op akkoord van de klant' },
  { code: 'betaling', tekst: 'Wacht op betaling' },
  { code: 'informatie', tekst: 'Wacht op informatie' },
  { code: 'anders', tekst: 'Anders' },
];
export const FASES = ['verwacht', 'ingenomen', 'diagnose', 'wacht_op_onderdelen', 'in_reparatie', 'klaar', 'opgehaald'];
export const FASE_TEKST = {
  verwacht: 'Verwacht', ingenomen: 'Ingenomen', diagnose: 'Diagnose', wacht_op_onderdelen: 'Wacht op onderdelen',
  in_reparatie: 'In reparatie', klaar: 'Klaar', opgehaald: 'Opgehaald',
};
/** De volgorde in de werkplaats. Terug kan alleen waar dat in het echt gebeurt (toch een onderdeel nodig, toch niet klaar). */
export const FASE_OVERGANGEN = {
  verwacht: ['ingenomen'],
  ingenomen: ['diagnose'],
  diagnose: ['wacht_op_onderdelen', 'in_reparatie', 'klaar'],
  wacht_op_onderdelen: ['in_reparatie'],
  in_reparatie: ['wacht_op_onderdelen', 'klaar'],
  klaar: ['opgehaald', 'in_reparatie'],
  opgehaald: [],
};
const ROLLEN = ['klant', 'partner', 'kantoor', 'werkplaats', 'monteur', 'systeem'];
const ACTIEVE_WERKORDER = ['adres_onbekend', 'planbaar', 'dag_gekozen', 'ingepland', 'onderweg', 'aangekomen'];

const tekst = (v, max = 500) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const getal = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const isId = v => /^\d{1,9}$/.test(String(v ?? ''));
const naamVan = door => String((door && typeof door === 'object' ? door.naam : door) || 'systeem').slice(0, 80);

// ---- Logboek en memo's ------------------------------------------------------------------------------
export async function schrijfLog(aanvraagId, regel, { door = 'systeem', rol = 'systeem', soort = 'notitie', voor_klant = false } = {}, vraag = q) {
  const [r] = await vraag('INSERT INTO aanvraag_logboek (aanvraag_id, op, door, rol, soort, tekst, voor_klant) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [aanvraagId, nuMoment(), naamVan(door), ROLLEN.includes(rol) ? rol : 'systeem', String(soort).slice(0, 40), String(regel).slice(0, 1000), !!voor_klant]);
  return r;
}

export async function voegMemoToe(aanvraagId, inhoud, { door } = {}) {
  const t = tekst(inhoud, 4000);
  if (!t) throw new Fout(400, 'Een memo mag niet leeg zijn.');
  if (!(await haalAanvraag(aanvraagId))) throw new Fout(404, 'Aanvraag niet gevonden');
  const [m] = await q('INSERT INTO memos (aanvraag_id, door, tekst, aangemaakt_op) VALUES ($1,$2,$3,$4) RETURNING *', [aanvraagId, naamVan(door), t, nuMoment()]);
  return m;
}
export const memosVan = aanvraagId => q('SELECT * FROM memos WHERE aanvraag_id=$1 ORDER BY id', [aanvraagId]);

// ---- Aanmaken ---------------------------------------------------------------------------------------
/**
 * Een nieuwe aanvraag. `invoer`:
 *   { soort: 'op_locatie'|'ophalen_brengen'|'werkplaats',
 *     klant: { naam, email, telefoon, zakelijk, bedrijfsnaam },          (bij een ingelogde klant: wat ontbreekt komt uit het account)
 *     adres: { straat, huisnummer, postcode, plaats, lat?, lon? },       (niet nodig bij werkplaats)
 *     fietsen: [{ fiets_id?, merk, model, type, klacht }],              (1 tot 10; fiets_id alleen een fiets van deze klant)
 *     klant_opmerking, fast_lane, garantie, kortingscode, whatsapp_toestemming, marketing_toestemming, taal,
 *     concept,                                                          (bijlagen die al met dit formulier zijn geüpload)
 *     instructies, duur_min,                                            (alleen partner en kantoor)
 *     extra: {...} }                                                    (vrije gegevens van het scherm, hooguit 4 kB)
 * `opties`: { bron: 'klant'|'partner'|'kantoor', rol, door, klantId (uit de sessie), partner: { partner_id, gebruiker_id } (uit de sessie) }.
 * Buiten het servicegebied (op locatie, ophalen en brengen) weigert dit voor klant en partner; kantoor mag het wel.
 */
export async function maakAanvraag(invoer = {}, { bron = 'klant', rol = bron, door = null, klantId = null, partner = null, zonderBericht = false } = {}) {
  if (!['klant', 'partner', 'kantoor'].includes(bron)) throw new Error(`Onbekende bron: ${bron}`);
  if (bron === 'partner' && !partner?.partner_id) throw new Error('Een aanvraag van een partner heeft de partner uit de sessie nodig');
  const soort = String(invoer.soort || '');
  if (!SOORTEN.includes(soort)) throw new Fout(400, 'Kies wat voor reparatie het is: op locatie, ophalen en brengen, of in de werkplaats.');
  const intern = bron !== 'klant';

  // Wie: de ingelogde klant, of de gegevens uit het formulier.
  const account = klantId ? await klantBijId(klantId) : null;
  if (klantId && !account) throw new Fout(401, 'Niet ingelogd');
  const k = invoer.klant || {};
  const email = account ? account.email : schoonEmail(k.email) || null;
  const naam = tekst(k.naam, 200) || account?.naam || null;
  const telefoon = tekst(k.telefoon, 40) || account?.telefoon || null;
  if (!naam) throw new Fout(400, 'Vul een naam in.');
  // Een naam van het openbare formulier komt in onze mails; een webadres hoort daar niet in.
  if (bron === 'klant' && (bevatLink(k.naam) || bevatLink(k.bedrijfsnaam, { domeinMag: true }))) throw new Fout(400, 'Vul bij de naam geen webadres in.');
  if (email && !geldigEmail(email)) throw new Fout(400, 'Vul een geldig e-mailadres in.');
  if (bron === 'klant' && !email) throw new Fout(400, 'Vul je e-mailadres in, dan houden we je op de hoogte.');
  if (bron === 'klant' && !telefoon) throw new Fout(400, 'Vul je telefoonnummer in, zodat de monteur je kan bereiken.');

  // Waar.
  const a = invoer.adres || {};
  const adres = { straat: tekst(a.straat, 200), huisnummer: tekst(a.huisnummer, 20), postcode: schoonPostcode(a.postcode), plaats: tekst(a.plaats, 120), lat: getal(a.lat), lon: getal(a.lon) };
  if (soort !== 'werkplaats') {
    if (!adres.postcode || !/^\d{4}[A-Z]{2}$/.test(adres.postcode)) throw new Fout(400, 'Vul een geldige postcode in, bijvoorbeeld 1012 AB.');
    if (!adres.huisnummer) throw new Fout(400, 'Vul een huisnummer in.');
    if (adres.lat == null || adres.lon == null) {
      const p = await zoekAdres(adres);
      if (p) { adres.lat = p.lat; adres.lon = p.lon; }
    }
  }

  // Welke fietsen.
  const fietsen = (Array.isArray(invoer.fietsen) ? invoer.fietsen : []).slice(0, 11);
  if (!fietsen.length) throw new Fout(400, 'Vertel welke fiets het is en wat eraan mankeert.');
  if (fietsen.length > 10) throw new Fout(400, 'Hooguit tien fietsen per aanvraag.');
  const schoneFietsen = fietsen.map((f, i) => {
    const klacht = tekst(f?.klacht, 2000);
    if (!klacht && bron === 'klant') throw new Fout(400, `Vertel wat er mis is met fiets ${i + 1}.`);
    return { fiets_id: isId(f?.fiets_id) ? Number(f.fiets_id) : null, merk: tekst(f?.merk, 80), model: tekst(f?.model, 80), type: tekst(f?.type, 80), klacht };
  });

  // Prijsindicatie en servicegebied.
  const code = schoonCode(invoer.kortingscode) || null;
  const prijs = await berekenIndicatie({ soort, postcode: adres.postcode, lat: adres.lat, lon: adres.lon, fast_lane: !!invoer.fast_lane, kortingscode: code });
  if (!prijs.in_gebied && bron !== 'kantoor') throw new Fout(400, prijs.melding.nl);
  if (code && !prijs.kortingscode?.geldig) throw new Fout(400, prijs.kortingscode?.reden || 'Deze kortingscode is niet geldig.');
  const fastLane = !!invoer.fast_lane && prijs.fast_lane_mogelijk;

  const extra = invoer.extra && typeof invoer.extra === 'object' && !Array.isArray(invoer.extra) ? invoer.extra : {};
  if (JSON.stringify(extra).length > 4096) throw new Fout(400, 'Te veel extra gegevens.');
  const duur = intern && invoer.duur_min != null && invoer.duur_min !== '' ? Math.round(Number(invoer.duur_min)) : null;
  if (duur != null && !(duur >= 5 && duur <= 600)) throw new Fout(400, 'duur_min moet tussen 5 en 600 liggen');
  const taal = invoer.taal === 'en' ? 'en' : invoer.taal === 'nl' ? 'nl' : account?.taal || 'nl';
  const wie = door ? naamVan(door) : bron === 'partner' ? 'partner' : naam;

  const id = await tx(async vraag => {
    // De klant: bij een account de ingelogde klant; anders vinden of aanmaken op e-mailadres (zonder e-mail: geen klant).
    let klant = account;
    if (!klant && email) {
      klant = await vindOfMaakKlant({ email, naam, telefoon, zakelijk: !!k.zakelijk, bedrijfsnaam: k.bedrijfsnaam, ...(soort !== 'werkplaats' ? adres : {}), taal,
        whatsapp_toestemming: invoer.whatsapp_toestemming === true, marketing_toestemming: invoer.marketing_toestemming === true }, vraag,
        // Alleen kantoor vult een bestaande klantkaart aan; het openbare formulier en een partner hebben niet bewezen wie ze zijn.
        { vulAan: bron === 'kantoor' });
    }
    if (code && !(await boekKortingscode(code, vraag))) throw new Fout(409, 'Deze kortingscode is net niet meer geldig.');
    const [r] = await vraag(
      `INSERT INTO aanvragen (klant_id, bron, partner_id, partner_gebruiker_id, soort, naam, email, telefoon, zakelijk, bedrijfsnaam,
              straat, huisnummer, postcode, plaats, lat, lon, klant_opmerking, instructies, duur_min, prijsindicatie_cent, voorrijkosten_cent,
              korting_cent, kortingscode, fast_lane, garantie, whatsapp_toestemming, taal, token, extra, aangemaakt_op, bijgewerkt_op)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$30) RETURNING id, nummer`,
      [klant?.id ?? null, bron, partner?.partner_id ?? null, partner?.gebruiker_id ?? null, soort, naam, email, telefoon, !!k.zakelijk || !!klant?.zakelijk, tekst(k.bedrijfsnaam, 200) || klant?.bedrijfsnaam || null,
        adres.straat, adres.huisnummer, adres.postcode, adres.plaats, adres.lat, adres.lon, tekst(invoer.klant_opmerking, 2000), intern ? tekst(invoer.instructies, 2000) : null, duur,
        prijs.totaal_cent, prijs.regels.find(x => x.code === 'voorrijkosten')?.bedrag_cent ?? (soort === 'werkplaats' ? 0 : null),
        prijs.korting_cent, code, fastLane, !!invoer.garantie, invoer.whatsapp_toestemming === true, taal, nieuwToken(), extra, nuMoment()]);
    const fase = soort === 'op_locatie' ? null : 'verwacht';
    for (const [i, f] of schoneFietsen.entries()) {
      // Een bestaande fiets mag alleen als hij van deze klant is; anders telt hij als een nieuwe (zonder koppeling).
      let fietsId = null, bekend = null;
      // En alleen als we zeker weten wie de klant is (ingelogd, of ingevuld door kantoor): op het openbare formulier is
      // de klant gevonden op een e-mailadres dat iedereen kan invullen, en dan zou merk en model van andermans fiets
      // op de statuspagina van de invuller komen te staan.
      if (f.fiets_id && klant && (account || bron === 'kantoor')) [bekend] = await vraag('SELECT * FROM fietsen WHERE id=$1 AND klant_id=$2', [f.fiets_id, klant.id]);
      if (bekend) fietsId = bekend.id;
      await vraag('INSERT INTO aanvraag_fietsen (aanvraag_id, fiets_id, merk, model, type, klacht, werkplaats_fase, fase_sinds, volgorde) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [r.id, fietsId, f.merk ?? bekend?.merk ?? null, f.model ?? bekend?.model ?? null, f.type ?? bekend?.type ?? null, f.klacht, fase, fase ? nuMoment() : null, i]);
    }
    if (invoer.concept) await koppelConcept(String(invoer.concept), r.id, vraag);
    const via = bron === 'partner' ? ' door een partner' : bron === 'kantoor' ? ' door kantoor' : '';
    await schrijfLog(r.id, `Aanvraag ${r.nummer} ingediend${via}`, { door: wie, rol, soort: 'aangemaakt', voor_klant: true }, vraag);
    return r.id;
  });
  // De klant krijgt een bevestiging met de link naar de statuspagina (een partner ziet zijn werkorder in het portaal).
  // zonderBericht: de aanroeper stuurt zelf één bericht dat dit dekt (garantie toekennen), anders krijgt de klant er twee.
  if (bron !== 'partner' && !zonderBericht) await stuurAanvraagbericht(id, 'ingediend');
  const uit = await aanvraagDetails(id, { voor: 'kantoor' });
  ga4.meldGebeurtenis('aanvraag_ingediend', { referentie: uit.nummer, soort, bron }).catch(() => {});
  return uit;
}

// ---- Lezen ------------------------------------------------------------------------------------------
export async function haalAanvraag(id, vraag = q) {
  if (!isId(id)) return null;
  const [a] = await vraag('SELECT * FROM aanvragen WHERE id=$1', [Number(id)]);
  return a || null;
}

/** De werkorders van de planner bij een aanvraag, met de dag en het soort werk. */
export async function werkordersVan(aanvraagIds, vraag = q) {
  const ids = (Array.isArray(aanvraagIds) ? aanvraagIds : [aanvraagIds]).map(Number);
  if (!ids.length) return [];
  return vraag(`SELECT w.id, w.aanvraag_id, w.extern_ref, w.status, w.token, w.tijdvak_code, w.venster_van, w.venster_tot, w.eta_min,
                       w.gepland_aankomst_min, w.afmeld_reden, r.datum, COALESCE(s.soort, 'stop') AS soort, s.naam AS werksoort
                  FROM werkorders w LEFT JOIN ritten r ON r.id=w.rit_id LEFT JOIN werksoorten s ON s.id=w.werksoort_id
                 WHERE w.aanvraag_id = ANY($1) ORDER BY w.id`, [ids]);
}
const fietsenVanAanvragen = (ids, vraag = q) => vraag('SELECT * FROM aanvraag_fietsen WHERE aanvraag_id = ANY($1) ORDER BY aanvraag_id, volgorde, id', [ids.map(Number)]);

/**
 * Lijst voor kantoor. filters: { status (tekst of lijst), soort, bron, partner_id, klant_id, fast_lane, fase (werkplaatsfase van
 * minstens één fiets), zoek (nummer, naam, e-mail, telefoon, postcode), van, tot (JJJJ-MM-DD, dag van binnenkomst),
 * sorteer: 'nieuwste' (standaard) | 'oudste' | 'wachtend' (Fast Lane eerst, dan wie het langst wacht), limiet (max 200), vanaf }.
 * Voor een partner of klant: geef partner_id of klant_id ALTIJD uit de sessie mee.
 */
export async function lijstAanvragen(f = {}) {
  const waar = ['a.organisatie_id=1'], w = [];
  const zet = (sql, waarde) => { w.push(waarde); waar.push(sql.replace('$?', `$${w.length}`)); };
  const lijst = v => (Array.isArray(v) ? v : String(v).split(',')).map(x => String(x).trim()).filter(Boolean);
  if (f.status) zet('a.status = ANY($?)', lijst(f.status).filter(s => STATUSSEN.includes(s)));
  if (f.soort) zet('a.soort = ANY($?)', lijst(f.soort));
  if (f.bron) zet('a.bron = ANY($?)', lijst(f.bron));
  if (f.partner_id != null) zet('a.partner_id = $?', Number(f.partner_id));
  if (f.klant_id != null) zet('a.klant_id = $?', Number(f.klant_id));
  if (f.fast_lane === true || f.fast_lane === 'true' || f.fast_lane === '1') waar.push('a.fast_lane');
  if (f.fase) zet('EXISTS (SELECT 1 FROM aanvraag_fietsen x WHERE x.aanvraag_id=a.id AND x.werkplaats_fase = ANY($?))', lijst(f.fase));
  if (/^\d{4}-\d\d-\d\d$/.test(String(f.van || ''))) zet("(a.aangemaakt_op AT TIME ZONE 'Europe/Amsterdam')::date >= $?", f.van);
  if (/^\d{4}-\d\d-\d\d$/.test(String(f.tot || ''))) zet("(a.aangemaakt_op AT TIME ZONE 'Europe/Amsterdam')::date <= $?", f.tot);
  const zoek = String(f.zoek || '').trim().slice(0, 100);
  if (zoek) {
    const cijfers = zoek.replace(/\D/g, '');
    w.push(`%${zoek.replace(/[%_\\]/g, m => `\\${m}`)}%`, zoek.replace(/\s/g, '').toUpperCase(), cijfers.length >= 6 ? `%${cijfers}%` : null);
    const [z, pc, nr] = [w.length - 2, w.length - 1, w.length];
    // Een postcode mag ook half: "1102" vindt alles in 1102. Verder: het kenmerk van een partner en merk of model van een fiets.
    const postcodeDeel = /^\d{4}[A-Z]{0,2}$/.test(w[pc - 1]) ? `a.postcode LIKE $${pc} || '%'` : `a.postcode = $${pc}`;
    waar.push(`(a.nummer ILIKE $${z} OR a.naam ILIKE $${z} OR a.email ILIKE $${z} OR a.bedrijfsnaam ILIKE $${z} OR ${postcodeDeel}
               OR a.extra->>'kenmerk' ILIKE $${z}
               OR EXISTS (SELECT 1 FROM aanvraag_fietsen zf WHERE zf.aanvraag_id=a.id
                          AND (zf.merk ILIKE $${z} OR zf.model ILIKE $${z} OR (coalesce(zf.merk,'') || ' ' || coalesce(zf.model,'')) ILIKE $${z}))
               OR ($${nr}::text IS NOT NULL AND regexp_replace(coalesce(a.telefoon,''), '\\D', '', 'g') LIKE $${nr}))`);
  }
  const volgorde = { oudste: 'a.aangemaakt_op ASC, a.id ASC', wachtend: 'a.fast_lane DESC, a.aangemaakt_op ASC, a.id ASC' }[f.sorteer] || 'a.aangemaakt_op DESC, a.id DESC';
  const limiet = Math.min(200, Math.max(1, Number(f.limiet) || 50)), vanaf = Math.max(0, Number(f.vanaf) || 0);
  const [{ totaal }] = await q(`SELECT count(*)::int AS totaal FROM aanvragen a WHERE ${waar.join(' AND ')}`, w);
  const rijen = await q(
    `SELECT a.id, a.nummer, a.status, a.soort, a.bron, a.naam, a.email, a.telefoon, a.zakelijk, a.bedrijfsnaam, a.postcode, a.plaats, a.straat, a.huisnummer,
            a.fast_lane, a.garantie, a.prijsindicatie_cent, a.klant_id, a.partner_id, p.naam AS partner_naam, a.afwachting_reden, a.aangemaakt_op, a.bijgewerkt_op, a.taal,
            (SELECT count(*)::int FROM aanvraag_fietsen x WHERE x.aanvraag_id=a.id) AS aantal_fietsen,
            (SELECT count(*)::int FROM bijlagen b WHERE b.aanvraag_id=a.id) AS aantal_bijlagen
       FROM aanvragen a LEFT JOIN partners p ON p.id=a.partner_id
      WHERE ${waar.join(' AND ')} ORDER BY ${volgorde} LIMIT ${limiet} OFFSET ${vanaf}`, w);
  const ids = rijen.map(r => r.id);
  const [wos, fts] = ids.length ? [await werkordersVan(ids), await fietsenVanAanvragen(ids)] : [[], []];
  return {
    totaal,
    aanvragen: rijen.map(r => {
      const ks = klantStatus(r, { werkorders: wos.filter(x => x.aanvraag_id === r.id), fietsen: fts.filter(x => x.aanvraag_id === r.id) });
      return { ...r, klant_status: { code: ks.code, tekst: ks.tekst } };
    }),
  };
}

const BIJLAGE_VELDEN = 'id, aanvraag_fiets_id, soort, mime, grootte, naam, rol, aangemaakt_op';

/**
 * Alles over één aanvraag. `voor`:
 *   'kantoor'  alles, met de klant uit het klantenbestand, memo's en het hele logboek
 *   'klant' / 'partner'  zonder interne instructies, memo's en interne logregels; ROEP DIT ALLEEN AAN NA DE CONTROLE
 *              DAT DE AANVRAAG VAN DEZE KLANT OF PARTNER IS (klant_id / partner_id uit de sessie), of via aanvraagBijToken.
 */
export async function aanvraagDetails(id, { voor = 'kantoor', taal = null } = {}) {
  const a = await haalAanvraag(id);
  if (!a) return null;
  const kantoor = voor === 'kantoor';
  const [fietsen, werkorders, bijlagen, logboek, memos, klant, partner] = await Promise.all([
    fietsenVanAanvragen([a.id]),
    werkordersVan(a.id),
    q(`SELECT ${BIJLAGE_VELDEN} FROM bijlagen WHERE aanvraag_id=$1 ORDER BY id`, [a.id]),
    q(`SELECT id, op, door, rol, soort, tekst, voor_klant FROM aanvraag_logboek WHERE aanvraag_id=$1 ${kantoor ? '' : 'AND voor_klant'} ORDER BY id`, [a.id]),
    kantoor ? memosVan(a.id) : [],
    kantoor && a.klant_id ? q(`SELECT id, naam, email, telefoon, zakelijk, bedrijfsnaam, straat, huisnummer, postcode, plaats, taal, whatsapp_toestemming,
                                       marketing_toestemming, email_bevestigd_op, (wachtwoord_hash IS NOT NULL) AS heeft_wachtwoord, aangemaakt_op FROM klanten WHERE id=$1`, [a.klant_id]).then(r => r[0] || null) : null,
    a.partner_id ? q('SELECT id, naam FROM partners WHERE id=$1', [a.partner_id]).then(r => r[0] || null) : null,
  ]);
  const status = klantStatus(a, { werkorders, fietsen, taal: taal || a.taal });
  const uit = {
    ...a, fietsen: fietsen.map(f => ({ ...f, fase_tekst: f.werkplaats_fase ? FASE_TEKST[f.werkplaats_fase] : null })),
    bijlagen, logboek, partner, klant_status: status,
    werkorders: werkorders.map(w => ({ ...w, token: undefined, plan_url: planUrl(w), volg_url: volgUrl(w), datum_tekst: w.datum ? datumTekst(w.datum, taal || a.taal) : null })),
  };
  if (kantoor) Object.assign(uit, { klant, memos });
  else { delete uit.instructies; delete uit.oud_id; delete uit.beslist_door; if (voor === 'klant') delete uit.partner_gebruiker_id; }
  return uit;
}

/** Voor de statuspagina zonder account: het token uit de link. */
export async function aanvraagBijToken(token, taal = null) {
  if (!/^[a-f0-9]{32}$/.test(String(token || ''))) return null;
  const [a] = await q('SELECT id FROM aanvragen WHERE token=$1', [token]);
  return a ? aanvraagDetails(a.id, { voor: 'klant', taal }) : null;
}

// ---- Status -----------------------------------------------------------------------------------------
const STATUS_LOG = { nieuw: 'Terug naar beoordelen', goedgekeurd: 'Goedgekeurd', afgewezen: 'Afgewezen', geannuleerd: 'Geannuleerd', afgerond: 'Afgerond', afwachting: 'In afwachting' };

export async function zetStatus(id, nieuw, { door = 'systeem', rol = 'kantoor', reden = null, afwachting_reden = null } = {}) {
  if (!STATUSSEN.includes(nieuw)) throw new Fout(400, `Onbekende status: ${nieuw}`);
  const toelichting = tekst(reden, 1000);
  const wachtReden = nieuw === 'afwachting' ? AFWACHTING_REDENEN.find(r => r.code === afwachting_reden) : null;
  if (nieuw === 'afwachting' && !wachtReden) throw new Fout(400, 'Kies een reden voor het wachten.');
  if (nieuw === 'afwachting' && wachtReden.code === 'anders' && !toelichting) throw new Fout(400, 'Geef bij "Anders" een toelichting.');
  if (nieuw === 'afgewezen' && !toelichting) throw new Fout(400, 'Geef een reden voor het afwijzen.');
  const uit = await tx(async vraag => {
    const [a] = await vraag('SELECT * FROM aanvragen WHERE id=$1 FOR UPDATE', [isId(id) ? Number(id) : 0]);
    if (!a) throw new Fout(404, 'Aanvraag niet gevonden');
    if (!OVERGANGEN[a.status].includes(nieuw)) throw new Fout(409, `Een aanvraag die ${a.status} is kan niet naar ${nieuw}.`);
    if (nieuw === 'nieuw' && rol !== 'kantoor') throw new Fout(403, 'Alleen kantoor kan een aanvraag opnieuw laten beoordelen.');
    if (nieuw === 'geannuleerd') {
      // Werkorders die al lopen houden het annuleren tegen; de rest gaat mee uit de planning.
      const [bezig] = await vraag(`SELECT extern_ref, status FROM werkorders WHERE aanvraag_id=$1 AND status IN ('onderweg','aangekomen') LIMIT 1`, [a.id]);
      if (bezig) throw new Fout(409, `Werkorder ${bezig.extern_ref} is al ${bezig.status}; annuleren kan nu niet.`);
      const weg = await vraag(`UPDATE werkorders SET status='geannuleerd', rit_id=NULL, volgorde=NULL WHERE aanvraag_id=$1 AND status IN ('adres_onbekend','planbaar','dag_gekozen','ingepland') RETURNING id`, [a.id]);
      for (const w of weg) await werkorderLog(w.id, `Geannuleerd met aanvraag ${a.nummer}`, naamVan(door));
    }
    const beslist = ['goedgekeurd', 'afgewezen', 'afwachting'].includes(nieuw);
    const [r] = await vraag(
      `UPDATE aanvragen SET status=$2, bijgewerkt_op=$3,
              reden = CASE WHEN $4::boolean THEN $5 WHEN $2='nieuw' THEN NULL ELSE reden END,
              afwachting_reden = CASE WHEN $2='afwachting' THEN $6 WHEN $2='nieuw' THEN NULL ELSE afwachting_reden END,
              beslist_op = CASE WHEN $7::boolean THEN $3 ELSE beslist_op END,
              beslist_door = CASE WHEN $7::boolean THEN $8 ELSE beslist_door END,
              afgerond_op = CASE WHEN $2='afgerond' THEN $3 ELSE afgerond_op END
        WHERE id=$1 RETURNING *`,
      [a.id, nieuw, nuMoment(), ['afwachting', 'afgewezen', 'geannuleerd'].includes(nieuw), toelichting, wachtReden?.code ?? null, beslist, naamVan(door)]);
    const regel = nieuw === 'afwachting' ? `In afwachting: ${wachtReden.tekst}` : STATUS_LOG[nieuw];
    await schrijfLog(a.id, regel, { door, rol, soort: 'status', voor_klant: nieuw !== 'nieuw' }, vraag);
    if (toelichting && nieuw !== 'afgewezen') await schrijfLog(a.id, `Toelichting: ${toelichting}`, { door, rol, soort: 'status' }, vraag);
    if (toelichting && nieuw === 'afgewezen') await schrijfLog(a.id, `Reden: ${toelichting}`, { door, rol, soort: 'status', voor_klant: true }, vraag);
    return r;
  });
  if (nieuw === 'goedgekeurd') ga4.meldGebeurtenis('aanvraag_goedgekeurd', { referentie: uit.nummer, soort: uit.soort, bron: uit.bron }).catch(() => {});
  // Bericht aan de klant of de partner (src/aanvraagberichten.js bepaalt of dit moment er een heeft). klant_bericht is de
  // status van dat bericht ('verzonden', 'niet verzonden (...)', 'mislukt: ...') of null als er geen bericht bij hoort.
  const klant_bericht = ['afwachting', 'afgewezen', 'geannuleerd', 'goedgekeurd'].includes(nieuw)
    ? await stuurAanvraagbericht(uit.id, nieuw, { redenTekst: wachtReden && wachtReden.code !== 'anders' ? wachtReden.tekst : null }) : null;
  return { ...uit, klant_bericht };
}

// ---- Wijzigen ---------------------------------------------------------------------------------------
const WIJZIGBAAR = {
  naam: v => tekst(v, 200) || '', email: v => (v ? schoonEmail(v) : null), telefoon: v => tekst(v, 40), bedrijfsnaam: v => tekst(v, 200), zakelijk: v => !!v,
  straat: v => tekst(v, 200), huisnummer: v => tekst(v, 20), postcode: schoonPostcode, plaats: v => tekst(v, 120), lat: getal, lon: getal,
  klant_opmerking: v => tekst(v, 2000), instructies: v => tekst(v, 2000), fast_lane: v => !!v, garantie: v => !!v,
  whatsapp_toestemming: v => !!v, taal: v => (v === 'en' ? 'en' : 'nl'),
  duur_min: v => { const d = v == null || v === '' ? null : Math.round(Number(v)); if (d != null && !(d >= 5 && d <= 600)) throw new Fout(400, 'duur_min moet tussen 5 en 600 liggen'); return d; },
};
/** Wat een klant of partner zelf mag wijzigen, zolang de aanvraag nog niet is beoordeeld (nieuw of afwachting). */
const ZELF = { klant: ['telefoon', 'klant_opmerking', 'whatsapp_toestemming', 'taal'], partner: ['telefoon', 'klant_opmerking', 'instructies', 'straat', 'huisnummer', 'postcode', 'plaats'] };

export async function wijzigAanvraag(id, velden = {}, { door = 'systeem', rol = 'kantoor' } = {}) {
  const a = await haalAanvraag(id);
  if (!a) throw new Fout(404, 'Aanvraag niet gevonden');
  const mag = ZELF[rol] || Object.keys(WIJZIGBAAR);
  if (ZELF[rol] && !['nieuw', 'afwachting'].includes(a.status)) throw new Fout(409, 'Deze aanvraag is al beoordeeld; neem contact op met IkMaakJeFiets om iets te wijzigen.');
  if (['afgewezen', 'geannuleerd', 'afgerond'].includes(a.status)) throw new Fout(409, `Een aanvraag die ${a.status} is kan niet meer worden gewijzigd.`);
  const zet = [], w = [a.id], gewijzigd = [];
  for (const k of mag) {
    if (velden[k] === undefined) continue;
    const nieuw = WIJZIGBAAR[k](velden[k]);
    if (k === 'email' && nieuw && !geldigEmail(nieuw)) throw new Fout(400, 'Vul een geldig e-mailadres in.');
    if (String(nieuw ?? '') === String(a[k] ?? '')) continue;
    w.push(nieuw); zet.push(`${k}=$${w.length}`); gewijzigd.push(k);
  }
  if (velden.extra !== undefined && rol !== 'klant' && rol !== 'partner') {
    if (typeof velden.extra !== 'object' || Array.isArray(velden.extra) || JSON.stringify(velden.extra).length > 4096) throw new Fout(400, 'Ongeldige extra gegevens.');
    w.push(velden.extra); zet.push(`extra=$${w.length}`); gewijzigd.push('extra');
  }
  if (!zet.length) return a;
  w.push(nuMoment());
  const [r] = await q(`UPDATE aanvragen SET ${zet.join(', ')}, bijgewerkt_op=$${w.length} WHERE id=$1 RETURNING *`, w);
  await schrijfLog(a.id, `Gewijzigd: ${gewijzigd.join(', ')}`, { door, rol, soort: 'wijziging' });
  return r;
}

// ---- Werkplaats -------------------------------------------------------------------------------------
const fietsNaam = f => [f.merk, f.model].filter(Boolean).join(' ') || f.type || 'Fiets';

export async function zetFase(aanvraagFietsId, fase, { door = 'systeem', rol = 'werkplaats' } = {}) {
  if (!FASES.includes(fase)) throw new Fout(400, `Onbekende fase: ${fase}`);
  const { a } = await tx(async vraag => {
    const [f] = await vraag(`SELECT af.*, a.status AS aanvraag_status, a.soort AS aanvraag_soort FROM aanvraag_fietsen af JOIN aanvragen a ON a.id=af.aanvraag_id
                              WHERE af.id=$1 FOR UPDATE OF af`, [isId(aanvraagFietsId) ? Number(aanvraagFietsId) : 0]);
    if (!f) throw new Fout(404, 'Fiets niet gevonden');
    if (f.aanvraag_soort === 'op_locatie') throw new Fout(409, 'Deze fiets wordt op locatie gerepareerd en komt niet in de werkplaats.');
    if (f.aanvraag_status !== 'goedgekeurd') throw new Fout(409, 'De aanvraag is nog niet goedgekeurd (of al afgesloten).');
    const oud = f.werkplaats_fase || 'verwacht';
    if (oud === fase) return { a: null };
    if (!FASE_OVERGANGEN[oud].includes(fase)) throw new Fout(409, `Van "${FASE_TEKST[oud]}" naar "${FASE_TEKST[fase]}" kan niet.`);
    await vraag('UPDATE aanvraag_fietsen SET werkplaats_fase=$2, fase_sinds=$3 WHERE id=$1', [f.id, fase, nuMoment()]);
    await schrijfLog(f.aanvraag_id, `${fietsNaam(f)}: ${FASE_TEKST[fase].toLowerCase()}`, { door, rol, soort: 'fase', voor_klant: true }, vraag);
    return { a: f.aanvraag_id };
  });
  if (a) await naFase(a, door);
  const [f] = await q('SELECT * FROM aanvraag_fietsen WHERE id=$1', [Number(aanvraagFietsId)]);
  // Werkplaats: zijn nu alle fietsen van de aanvraag klaar, dan krijgt de klant het bericht dat hij kan ophalen.
  let klant_bericht = null;
  if (a && fase === 'klaar') {
    const rest = await q(`SELECT 1 FROM aanvraag_fietsen WHERE aanvraag_id=$1 AND COALESCE(werkplaats_fase, 'verwacht') NOT IN ('klaar', 'opgehaald') LIMIT 1`, [a]);
    if (!rest.length) klant_bericht = await stuurAanvraagbericht(a, 'klaar');
  }
  return { ...f, fase_tekst: FASE_TEKST[f.werkplaats_fase], klant_bericht };
}

/**
 * Na een nieuwe fase: zijn alle fietsen opgehaald, dan is de aanvraag afgerond. Bij ophalen en brengen: zijn alle fietsen
 * klaar, dan maakt de planner de tweede werkorder (afleveren) en krijgt de klant de link om een moment te kiezen.
 */
async function naFase(aanvraagId, door) {
  const a = await haalAanvraag(aanvraagId);
  if (a?.status !== 'goedgekeurd') return;
  const fietsen = await q('SELECT werkplaats_fase FROM aanvraag_fietsen WHERE aanvraag_id=$1', [a.id]);
  if (fietsen.length && fietsen.every(f => f.werkplaats_fase === 'opgehaald')) {
    await zetStatus(a.id, 'afgerond', { door: 'systeem', rol: 'systeem' });
    return;
  }
  if (a.soort === 'ophalen_brengen' && fietsen.every(f => ['klaar', 'opgehaald'].includes(f.werkplaats_fase))) {
    const wos = await werkordersVan(a.id);
    if (wos.some(w => w.soort === 'afleveren' && w.status !== 'geannuleerd')) return;
    try {
      await maakWerkorderVoorAanvraag(a.id, { soort: 'afleveren' }, door);
    } catch (e) {
      await schrijfLog(a.id, `De werkorder om terug te brengen kon niet worden gemaakt: ${e.message}`, { rol: 'systeem', soort: 'werkorder' });
    }
  }
}

// ---- Werkorders van de planner ---------------------------------------------------------------------
const fietsRegel = f => [[[f.merk, f.model].filter(Boolean).join(' '), f.type ? `(${f.type})` : ''].filter(Boolean).join(' '), f.klacht].filter(Boolean).join(': ');

/**
 * Maakt een werkorder in de planner voor deze aanvraag (via slaWerkorderOp, zoals het portaal dat deed) en hangt hem eraan.
 * soort: 'stop' (op locatie), 'ophalen' of 'afleveren'. Standaard volgt het soort uit de aanvraag (op_locatie -> stop,
 * ophalen_brengen -> ophalen). De referentie is het aanvraagnummer; bij afleveren met '-T' erachter (terug).
 * stuur_planlink: de klant krijgt de link om zelf een moment te kiezen (standaard ja).
 */
export async function maakWerkorderVoorAanvraag(aanvraagId, { soort = null, werksoort = null, duur_min = null, stuur_planlink = true } = {}, door = 'systeem') {
  const a = await haalAanvraag(aanvraagId);
  if (!a) throw new Fout(404, 'Aanvraag niet gevonden');
  if (a.status !== 'goedgekeurd') throw new Fout(409, 'Alleen voor een goedgekeurde aanvraag komt er een werkorder.');
  const plansoort = soort || { op_locatie: 'stop', ophalen_brengen: 'ophalen' }[a.soort];
  if (!['stop', 'ophalen', 'afleveren'].includes(plansoort)) throw new Fout(409, 'De planner plant geen werkplaatsafspraken.');
  const fietsen = await q('SELECT * FROM aanvraag_fietsen WHERE aanvraag_id=$1 ORDER BY volgorde, id', [a.id]);
  const referentie = plansoort === 'afleveren' ? `${a.nummer}-T` : a.nummer;
  let wo = await slaWerkorderOp({
    referentie, soort: plansoort, werksoort: werksoort || undefined, duur_min: duur_min ?? a.duur_min ?? undefined,
    klant: { naam: a.naam, email: a.email, telefoon: a.telefoon },
    adres: { straat: a.straat, huisnummer: a.huisnummer, postcode: a.postcode, plaats: a.plaats, ...(a.lat != null ? { lat: a.lat, lon: a.lon } : {}) },
    omschrijving: fietsen.map(fietsRegel).filter(Boolean).join('\n').slice(0, 4000) || null,
    klanttype: a.zakelijk ? 'zakelijk' : 'particulier', taal: a.taal, prioriteit: a.fast_lane ? 'hoog' : undefined, stuur_planlink: false,
  }, 1, naamVan(door));
  [wo] = await q('UPDATE werkorders SET aanvraag_id=$2, whatsapp_toestemming=$3, kantoor_notitie=COALESCE(kantoor_notitie, $4) WHERE id=$1 RETURNING *',
    [wo.id, a.id, a.whatsapp_toestemming, a.instructies ? `Instructies bij aanvraag ${a.nummer}: ${a.instructies}` : null]);
  const wat = { stop: 'Werkorder', ophalen: 'Werkorder om op te halen', afleveren: 'Werkorder om terug te brengen' }[plansoort];
  await schrijfLog(a.id, `${wat} ${wo.extern_ref} aangemaakt in de planner`, { door, rol: 'systeem', soort: 'werkorder' });
  if (stuur_planlink && wo.status === 'planbaar') await stuurKlantbericht(wo, 'planlink');
  return wo;
}

export async function koppelWerkorder(aanvraagId, werkorderId, { door = 'systeem' } = {}) {
  const a = await haalAanvraag(aanvraagId);
  if (!a) throw new Fout(404, 'Aanvraag niet gevonden');
  const [wo] = await q('UPDATE werkorders SET aanvraag_id=$2 WHERE id=$1 AND organisatie_id=1 RETURNING id, extern_ref', [isId(werkorderId) ? Number(werkorderId) : 0, a.id]);
  if (!wo) throw new Fout(404, 'Werkorder niet gevonden');
  await schrijfLog(a.id, `Werkorder ${wo.extern_ref} gekoppeld`, { door, rol: 'systeem', soort: 'werkorder' });
  return wo;
}

/**
 * Haakje voor de planner (src/routes/monteur.js, bij "klaar"): een werkorder is afgerond. Bij een stop op locatie of bij
 * terugbrengen is de aanvraag dan klaar (als er geen andere werkorder meer loopt); bij ophalen gaat de fiets naar de werkplaats.
 * Gooit nooit een fout: het afmelden door de monteur mag hier niet op vastlopen.
 */
export async function werkorderAfgerond(werkorderId) {
  try {
    const [wo] = await q(`SELECT w.id, w.aanvraag_id, w.extern_ref, COALESCE(s.soort, 'stop') AS soort FROM werkorders w LEFT JOIN werksoorten s ON s.id=w.werksoort_id WHERE w.id=$1`, [werkorderId]);
    if (!wo?.aanvraag_id) return;
    const a = await haalAanvraag(wo.aanvraag_id);
    if (a?.status !== 'goedgekeurd') return;
    if (wo.soort === 'ophalen') {
      await schrijfLog(a.id, 'De monteur heeft je fiets opgehaald; hij gaat naar de werkplaats', { door: 'monteur', rol: 'monteur', soort: 'werkorder', voor_klant: true });
      return;
    }
    if (wo.soort === 'afleveren') {
      await q(`UPDATE aanvraag_fietsen SET werkplaats_fase='opgehaald', fase_sinds=$2 WHERE aanvraag_id=$1 AND werkplaats_fase IS DISTINCT FROM 'opgehaald'`, [a.id, nuMoment()]);
      await schrijfLog(a.id, 'Je fiets is teruggebracht', { door: 'monteur', rol: 'monteur', soort: 'werkorder', voor_klant: true });
    }
    const [{ open }] = await q(`SELECT count(*)::int AS open FROM werkorders WHERE aanvraag_id=$1 AND id<>$2 AND status = ANY($3)`, [a.id, wo.id, ACTIEVE_WERKORDER]);
    // Bij ophalen en brengen is de aanvraag pas klaar als de fiets terug is.
    if (open === 0 && (a.soort !== 'ophalen_brengen' || wo.soort === 'afleveren')) await zetStatus(a.id, 'afgerond', { door: 'systeem', rol: 'systeem' });
  } catch (e) {
    console.error('Aanvraag afronden na werkorder mislukt:', e.message);
    await q('INSERT INTO fouten (plek, tekst, detail) VALUES ($1,$2,$3)', ['aanvraag afronden', String(e.message).slice(0, 500), `werkorder ${werkorderId}`]).catch(() => {});
  }
}

// ---- Wat de klant ziet ------------------------------------------------------------------------------
const KLANTTEKST = {
  aangemeld: ['Aangemeld', 'Received'],
  in_behandeling: ['In behandeling', 'Being reviewed'],
  afspraak_plannen: ['Afspraak plannen', 'Schedule appointment'],
  ingepland: ['Ingepland', 'Scheduled'],
  onderweg: ['Monteur onderweg', 'Mechanic on the way'],
  aan_het_werk: ['Aan het werk', 'Working on it'],
  klaar_voor_ophalen: ['Klaar voor ophalen', 'Ready for pick-up'],
  terugbrengen: ['We brengen je fiets terug', 'Bringing your bike back'],
  afgerond: ['Afgerond', 'Completed'],
  afgewezen: ['Niet aangenomen', 'Declined'],
  geannuleerd: ['Geannuleerd', 'Cancelled'],
};
/** De stappen op de statuslijn, per soort aanvraag. */
export const KLANTSTAPPEN = {
  op_locatie: ['aangemeld', 'in_behandeling', 'afspraak_plannen', 'ingepland', 'onderweg', 'aan_het_werk', 'afgerond'],
  ophalen_brengen: ['aangemeld', 'in_behandeling', 'afspraak_plannen', 'ingepland', 'aan_het_werk', 'terugbrengen', 'afgerond'],
  werkplaats: ['aangemeld', 'in_behandeling', 'aan_het_werk', 'klaar_voor_ophalen', 'afgerond'],
};
const TOELICHTING = {
  wacht: { onderdelen: ['We wachten op onderdelen.', "We're waiting for parts."], akkoord_klant: ['We wachten op je akkoord.', "We're waiting for your approval."],
    betaling: ['We wachten op je betaling.', "We're waiting for your payment."], informatie: ['We hebben nog informatie van je nodig.', 'We need some more information from you.'],
    anders: ['We nemen contact met je op.', "We'll get in touch with you."] },
  werkplaats_brengen: ['Je kunt je fiets naar onze werkplaats brengen.', 'You can bring your bike to our workshop.'],
  plan: ['Kies een dag en tijdvak via de link in je mail.', 'Pick a day and time slot using the link in your email.'],
};
const ACTIEF_OP_WEG = ['adres_onbekend', 'planbaar', 'dag_gekozen', 'ingepland', 'onderweg', 'aangekomen', 'afgerond'];

/**
 * Wat de klant ziet, afgeleid uit de status van de aanvraag, de werkorders (met `soort` en `datum`, zoals werkordersVan
 * ze geeft) en de werkplaatsfases van de fietsen. Puur: leest niets uit de database.
 * Geeft { code, tekst, toelichting, stappen: [{ code, tekst, klaar, huidig }], afspraak: { datum, datum_tekst, van, tot } | null }.
 * Bij afgewezen en geannuleerd staat er geen stap op "huidig" (de lijn stopt).
 */
export function klantStatus(aanvraag, { werkorders = [], fietsen = [], taal = null } = {}) {
  const t = (taal || aanvraag.taal) === 'en' ? 1 : 0;
  const soort = KLANTSTAPPEN[aanvraag.soort] ? aanvraag.soort : 'op_locatie';
  const levend = werkorders.filter(w => ACTIEF_OP_WEG.includes(w.status));
  const laatste = s => levend.filter(w => w.soort === s).at(-1) || null;
  const fases = fietsen.map(f => f.werkplaats_fase || 'verwacht');
  let code, toelichting = null, wo = null;

  switch (aanvraag.status) {
    case 'nieuw': code = 'aangemeld'; break;
    case 'afwachting': code = 'in_behandeling'; toelichting = TOELICHTING.wacht[aanvraag.afwachting_reden]?.[t] ?? null; break;
    case 'afgewezen': code = 'afgewezen'; break;
    case 'geannuleerd': code = 'geannuleerd'; break;
    case 'afgerond': code = 'afgerond'; break;
    default: { // goedgekeurd
      const inWerkplaats = fases.some(f => ['ingenomen', 'diagnose', 'wacht_op_onderdelen', 'in_reparatie'].includes(f));
      const allesKlaar = fases.length > 0 && fases.every(f => ['klaar', 'opgehaald'].includes(f));
      const vanWerkorder = (w, opWeg = 'onderweg', bezig = 'aan_het_werk') => {
        if (!w) return 'in_behandeling';
        if (['adres_onbekend', 'planbaar'].includes(w.status)) { toelichting = TOELICHTING.plan[t]; return 'afspraak_plannen'; }
        if (['dag_gekozen', 'ingepland'].includes(w.status)) return 'ingepland';
        if (w.status === 'onderweg') return opWeg;
        return bezig; // aangekomen, afgerond
      };
      if (soort === 'werkplaats') {
        if (allesKlaar) code = 'klaar_voor_ophalen';
        else if (inWerkplaats || fases.some(f => f === 'klaar')) code = 'aan_het_werk';
        else { code = 'in_behandeling'; toelichting = TOELICHTING.werkplaats_brengen[t]; }
      } else if (soort === 'ophalen_brengen') {
        const terug = laatste('afleveren');
        if (terug) {
          // De fiets is klaar en gaat terug: de klant kiest (of heeft gekozen) wanneer; onderweg is onderweg.
          wo = terug;
          code = terug.status === 'onderweg' ? 'onderweg' : terug.status === 'afgerond' ? 'afgerond' : 'terugbrengen';
          if (['adres_onbekend', 'planbaar'].includes(terug.status)) toelichting = TOELICHTING.plan[t];
        } else if (allesKlaar) code = 'terugbrengen';
        else if (inWerkplaats) code = 'aan_het_werk';
        else { wo = laatste('ophalen'); code = vanWerkorder(wo); }
      } else {
        wo = laatste('stop') || levend.at(-1) || null;
        code = vanWerkorder(wo);
        if (wo?.status === 'afgerond') code = 'afgerond';
      }
    }
  }
  const stappen = KLANTSTAPPEN[soort];
  // Waar op de lijn: de stap zelf, of (bij een code die niet op deze lijn staat) de dichtstbijzijnde ervoor.
  const plek = code === 'onderweg' && soort === 'ophalen_brengen' ? (wo?.soort === 'afleveren' ? 'terugbrengen' : 'ingepland') : code;
  const i = stappen.indexOf(plek);
  const eind = ['afgewezen', 'geannuleerd'].includes(code);
  const afspraak = wo?.datum && ['dag_gekozen', 'ingepland', 'onderweg', 'aangekomen'].includes(wo.status)
    ? { datum: wo.datum, datum_tekst: datumTekst(wo.datum, t ? 'en' : 'nl'), van: wo.venster_van != null ? minTekst(wo.venster_van) : null, tot: wo.venster_tot != null ? minTekst(wo.venster_tot) : null }
    : null;
  return {
    code, tekst: KLANTTEKST[code][t], toelichting,
    stappen: stappen.map((s, j) => ({ code: s, tekst: KLANTTEKST[s][t], klaar: !eind && j < i, huidig: !eind && j === i })),
    afspraak,
  };
}

export async function klantStatusVan(aanvraagId, taal = null) {
  const a = await haalAanvraag(aanvraagId);
  if (!a) return null;
  return klantStatus(a, { werkorders: await werkordersVan(a.id), fietsen: await fietsenVanAanvragen([a.id]), taal });
}
