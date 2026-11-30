// De planlogica: welke dagen staan open, een keuze vastleggen, een rit optimaliseren,
// vastzetten en de live verwachte aankomsttijden.
import { q, tx, organisatie } from './db.js';
import { regelsVoor, pastOpRit } from './regels.js';
import { nu, datumPlus, minTekst } from './tijd.js';
import { matrix, matrixSnel, reisMin } from './reistijd.js';
import { plan } from './optimizer.js';
import { losOp } from './rekenmotor.js';
import { stuurKlantbericht, meldPortaal, klantVenster } from './berichten.js';
import { Fout } from './auth.js';
import { log } from './logboek.js';

export const ACTIEF = ['dag_gekozen', 'ingepland', 'onderweg', 'aangekomen'];

/** postcodes: "1101-1109, 1011 1012" - losse viercijferige postcodes en reeksen. */
export function postcodeInRegio(postcode, postcodes) {
  if (!postcodes) return false;
  const pc = parseInt(String(postcode || '').replace(/\s/g, '').slice(0, 4), 10);
  if (!pc || !postcodes) return false;
  for (const deel of postcodes.split(/[,;\s]+/)) {
    const m = deel.match(/^(\d{4})(?:-(\d{4}))?$/);
    if (m && pc >= Number(m[1]) && pc <= Number(m[2] || m[1])) return true;
  }
  return false;
}

/** Een rit is door de klant te kiezen zolang hij open staat en het sluitmoment niet voorbij is. */
export function ritBoekbaar(rit, inst, n = nu(), regels = regelsVoor(inst)) {
  return rit.status === 'open' && rit.datum >= regels.eersteDag(n) && rit.datum <= regels.laatsteDag(n);
}
/** Vertrek- en terugkomtijd voor de route: de rit zelf, min het laden en lossen op het depot. */
const vertrek = (rit, inst) => rit.start_min + (Number(inst.laad_start_min) || 0);
const terug = (rit, inst) => rit.eind_min - (Number(inst.laad_eind_min) || 0);
const werksoortVan = async (wo, vraag = q) => (wo.werksoort_id ? (await vraag('SELECT * FROM werksoorten WHERE id=$1', [wo.werksoort_id]))[0] || null : null);

const depot = o => ({ lat: o.depot_lat, lon: o.depot_lon });
const job = (wo, rit, inst) => ({ van: Math.max(wo.venster_van, vertrek(rit, inst)), tot: wo.venster_tot, duur: wo.duur_min, prioriteit: wo.prioriteit || 0 });
/** De pauze van een rit: begint tussen twee stops, binnen het pauzevenster uit de instellingen. */
export const pauzeVan = (rit, inst) => (rit.pauze_min > 0 ? { van: inst.pauze_van, tot: inst.pauze_tot, duur: rit.pauze_min } : null);

const alsRit = (rit, inst, mag) => ({ start: vertrek(rit, inst), eind: terug(rit, inst), pauze: pauzeVan(rit, inst), mag });

/** Past de kandidaat nog in de rit, naast wat er al op staat? De rekenmotor beslist. */
async function past(rit, bestaande, kandidaat, o) {
  const wos = [...bestaande, kandidaat];
  // Voor de beschikbaarheid volstaat de reistijdschatting; de echte route wordt later berekend.
  const M = matrixSnel([depot(o), ...wos], o.instellingen);
  const uit = await losOp({ jobs: wos.map(w => job(w, rit, o.instellingen)), M, ritten: [alsRit(rit, o.instellingen)] });
  return uit.nietToegewezen.length === 0;
}

/** Ligt het punt binnen een van de vlakken van deze grens? (ray casting; vlakken zijn lijsten van [lat, lon]) */
export function inGrens(punt, grens) {
  if (punt?.lat == null || punt?.lon == null || !Array.isArray(grens)) return false;
  const y = Number(punt.lat), x = Number(punt.lon);
  return grens.some(vlak => {
    let binnen = false;
    for (let i = 0, j = vlak.length - 1; i < vlak.length; j = i++) {
      const [yi, xi] = vlak[i], [yj, xj] = vlak[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) binnen = !binnen;
    }
    return binnen;
  });
}

export function ritGeschikt(rit, wo) {
  // Een regio is een lijst postcodes, een grens op de kaart, of allebei: het adres hoeft maar in één van de twee te vallen.
  if ((rit.regio_id || rit.extra_regio_ids?.length) && !postcodeInRegio(wo.postcode, rit.postcodes) && !(rit.grenzen || []).some(g => inGrens(wo, g))) return false;
  if (rit.alleen_zakelijk && wo.klanttype !== 'zakelijk') return false;
  if (!pastOpRit(rit.werk, wo.soort)) return false;
  return (wo.vaardigheden || []).every(v => rit.monteur_vaardigheden.includes(v));
}

/**
 * Alle dag + tijdvak-combinaties die de klant voor deze werkorder mag kiezen.
 * Een combinatie staat open als er een rit is in de regio van de klant, met een monteur
 * die de klus kan doen, en de werkorder nog in de route past.
 */
export async function beschikbareOpties(wo, vraag = q, alleen = null) {
  if (wo.lat == null) return [];
  const o = await organisatie(wo.organisatie_id);
  const inst = o.instellingen;
  const n = nu();
  const soort = await werksoortVan(wo, vraag), regels = regelsVoor(inst, soort);
  wo = { ...wo, soort: soort?.soort || 'stop' };
  const ritten = (await vraag(
    `SELECT r.*, (SELECT string_agg(x.postcodes, ',') FROM regios x WHERE x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AS postcodes, (SELECT jsonb_agg(x.grens) FROM regios x WHERE (x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AND x.grens IS NOT NULL) AS grenzen, m.vaardigheden AS monteur_vaardigheden
       FROM ritten r JOIN monteurs m ON m.id = r.monteur_id
      WHERE r.organisatie_id = $1 AND r.status = 'open' AND m.actief AND r.datum BETWEEN $2 AND $3
        AND NOT EXISTS (SELECT 1 FROM geblokkeerd b WHERE b.organisatie_id = r.organisatie_id AND b.datum = r.datum)
      ORDER BY r.datum, r.id`,
    [wo.organisatie_id, regels.eersteDag(n), regels.laatsteDag(n)],
  )).filter(r => ritGeschikt(r, wo) && (!alleen || r.datum === alleen.datum));
  if (!ritten.length) return [];
  const bezet = await vraag(
    `SELECT id, rit_id, lat, lon, duur_min, venster_van, venster_tot FROM werkorders
      WHERE rit_id = ANY($1) AND status = ANY($2) AND id <> $3`,
    [ritten.map(r => r.id), ACTIEF, wo.id],
  );
  // Elke combinatie van rit en tijdvak is één vraag aan de rekenmotor; ze lopen in groepjes tegelijk.
  const vragen = [];
  for (const rit of ritten) {
    const bestaande = bezet.filter(b => b.rit_id === rit.id);
    for (const tv of regels.tijdvakken(rit.datum)) {
      if (alleen && tv.code !== alleen.tijdvak) continue;
      if (tv.tot <= vertrek(rit, inst) || tv.van >= terug(rit, inst)) continue;
      vragen.push({ rit, tv, bestaande, kandidaat: { lat: wo.lat, lon: wo.lon, duur_min: wo.duur_min, venster_van: tv.van, venster_tot: tv.tot } });
    }
  }
  for (let i = 0; i < vragen.length; i += 8) {
    await Promise.all(vragen.slice(i, i + 8).map(async v => { v.past = await past(v.rit, v.bestaande, v.kandidaat, o); }));
  }
  const opties = [];
  const gezien = new Set();
  for (const v of vragen) {
    const sleutel = `${v.rit.datum}|${v.tv.code}`;
    if (!v.past || gezien.has(sleutel)) continue;
    gezien.add(sleutel);
    opties.push({ datum: v.rit.datum, tijdvak: v.tv.code, label: v.tv.label, rit_id: v.rit.id });
  }
  return opties;
}

/** Mag de klant (nog) zelf kiezen of verzetten? */
export async function magKiezen(wo) {
  if (wo.status === 'planbaar') return true;
  if (wo.status !== 'dag_gekozen' || !wo.rit_id) return false;
  const [rit] = await q('SELECT * FROM ritten WHERE id = $1', [wo.rit_id]);
  const o = await organisatie(wo.organisatie_id);
  // Verzetten en afzeggen kan zolang de dag van de afspraak zelf nog te boeken is.
  const regels = regelsVoor(o.instellingen, await werksoortVan(wo));
  return !!rit && rit.status === 'open' && rit.datum >= regels.eersteDag(nu());
}

/**
 * Voor kantoor (Nieuw binnen, 0.16): dezelfde momenten als de klant zou zien, ook voor een werkorder die nog niet in de
 * planner bestaat (zonder id: een denkbeeldige werkorder met alleen adres, soort klus en duur). Per moment komen de
 * monteur, het aantal stops dat al op die rit staat en de extra rijtijd voor die rit erbij.
 * Hele dagen, samen hooguit `max` momenten; `vanaf` slaat eerdere dagen over. `meer_vanaf` is de eerstvolgende dag
 * die niet meer in de lijst paste, of null.
 */
export async function optiesVoorKantoor(wo, { vanaf = null, max = 6 } = {}) {
  wo = { id: 0, organisatie_id: 1, klanttype: 'particulier', vaardigheden: [], ...wo };
  const alle = (await beschikbareOpties(wo)).filter(x => !vanaf || x.datum >= vanaf);
  const opties = [];
  let meerVanaf = null;
  for (const datum of [...new Set(alle.map(x => x.datum))]) {
    const dag = alle.filter(x => x.datum === datum);
    if (opties.length && opties.length + dag.length > max) { meerVanaf = datum; break; }
    opties.push(...dag.slice(0, max));
  }
  if (!opties.length) return { opties, meer_vanaf: null };
  const o = await organisatie(wo.organisatie_id), inst = o.instellingen;
  const ids = [...new Set(opties.map(x => x.rit_id))];
  const ritten = await q('SELECT r.*, m.naam AS monteur_naam FROM ritten r JOIN monteurs m ON m.id = r.monteur_id WHERE r.id = ANY($1)', [ids]);
  const bezet = await q('SELECT id, rit_id, lat, lon, duur_min, venster_van, venster_tot FROM werkorders WHERE rit_id = ANY($1) AND status = ANY($2) AND id <> $3', [ids, ACTIEF, wo.id]);
  // Rijtijd van de rit met en zonder dit adres, met dezelfde schatting als de beschikbaarheid. Lukt dat niet, dan null.
  const rijtijd = async (rit, wos) => {
    if (!wos.length) return 0;
    const uit = await losOp({ jobs: wos.map(w => job(w, rit, inst)), M: matrixSnel([depot(o), ...wos], inst), ritten: [alsRit(rit, inst)] });
    return uit.nietToegewezen.length ? null : uit.routes[0].reis;
  };
  for (const x of opties) {
    const rit = ritten.find(r => r.id === x.rit_id), bestaande = bezet.filter(b => b.rit_id === x.rit_id);
    const tv = inst.tijdvakken.find(t => t.code === x.tijdvak);
    x.monteur = rit?.monteur_naam ?? null;
    x.stops = bestaande.length;
    x.extra_min = null;
    if (!rit || !tv) continue;
    try {
      const [met, zonder] = await Promise.all([rijtijd(rit, [...bestaande, { lat: wo.lat, lon: wo.lon, duur_min: wo.duur_min, venster_van: tv.van, venster_tot: tv.tot }]), rijtijd(rit, bestaande)]);
      if (met != null && zonder != null) x.extra_min = Math.max(0, Math.round(met - zonder));
    } catch { /* de extra rijtijd is een hulpmiddel: zonder blijft het moment gewoon kiesbaar */ }
  }
  return { opties, meer_vanaf: meerVanaf };
}

/**
 * Boekt een moment voor een werkorder, zonder bericht en zonder regel in het logboek. Boekingen worden na elkaar
 * verwerkt, zodat een plek niet dubbel vergeven wordt. Wie het moment koos (de klant, of kantoor bij het goedkeuren)
 * regelt de aanroeper: kiesOptie hieronder voor de klant.
 */
export async function boekOptie(woId, datum, tijdvakCode) {
  return tx(async vraag => {
    await vraag('SELECT pg_advisory_xact_lock(4711)');
    const [w] = await vraag('SELECT * FROM werkorders WHERE id = $1', [woId]);
    if (!w) throw new Fout(404, 'Werkorder niet gevonden');
    if (!(await magKiezen(w))) throw new Fout(409, 'Deze afspraak kan niet meer online worden gewijzigd. Neem contact met ons op.');
    const optie = (await beschikbareOpties(w, vraag, { datum, tijdvak: tijdvakCode })).find(x => x.datum === datum && x.tijdvak === tijdvakCode);
    if (!optie) throw new Fout(409, 'Dit moment is helaas net niet meer beschikbaar. Kies een ander moment.');
    const o = await organisatie(w.organisatie_id);
    const tv = o.instellingen.tijdvakken.find(t => t.code === tijdvakCode);
    const [nieuw] = await vraag(
      `UPDATE werkorders SET rit_id=$2, tijdvak_code=$3, venster_van=$4, venster_tot=$5, status='dag_gekozen', spoed=false,
              volgorde=NULL, gepland_aankomst_min=NULL, eta_min=NULL, wachtlijst_sinds=NULL, wachtlijst_gemeld_op=NULL, gemeld=NULL WHERE id=$1 RETURNING *`,
      [woId, optie.rit_id, tv.code, tv.van, tv.tot],
    );
    return nieuw;
  });
}

/** Legt de keuze van de klant vast. */
export async function kiesOptie(woId, datum, tijdvakCode) {
  const wo = await boekOptie(woId, datum, tijdvakCode);
  await log(wo.id, `Klant koos ${datum}, ${wo.tijdvak_code}`, 'klant');
  await stuurKlantbericht(wo, 'bevestiging', { datum });
  meldPortaal(wo.id);
  return wo;
}

async function ritMetStops(ritId) {
  const [rit] = await q('SELECT * FROM ritten WHERE id = $1', [ritId]);
  if (!rit) throw new Fout(404, 'Rit niet gevonden');
  const stops = await q('SELECT * FROM werkorders WHERE rit_id = $1 AND status = ANY($2) ORDER BY volgorde NULLS LAST, id', [ritId, ACTIEF]);
  return { rit, stops, o: await organisatie(rit.organisatie_id) };
}

async function schrijfVolgorde(rit, stops, volgorde, p) {
  const tijden = p.tijden;
  await q('UPDATE ritten SET pauze_start_min=$2 WHERE id=$1', [rit.id, p.pauzeStart == null ? null : Math.round(p.pauzeStart)]);
  const geplaatst = new Set();
  for (let k = 0; k < volgorde.length; k++) {
    const s = stops[volgorde[k]];
    geplaatst.add(s.id);
    await q('UPDATE werkorders SET volgorde=$2, gepland_aankomst_min=$3, eta_min=NULL WHERE id=$1', [s.id, k + 1, Math.round(tijden[k].aankomst)]);
  }
  for (const s of stops) if (!geplaatst.has(s.id)) await q('UPDATE werkorders SET volgorde=NULL, gepland_aankomst_min=NULL WHERE id=$1', [s.id]);
}

/** Berekent de beste volgorde voor een rit. Geeft de werkorders terug die niet passen. */
export async function optimaliseerRit(ritId) {
  const { rit, stops, o } = await ritMetStops(ritId);
  if (!['open', 'gesloten'].includes(rit.status)) throw new Fout(409, 'Een vastgezette rit kan niet opnieuw worden geoptimaliseerd. Heropen hem eerst.');
  const M = await matrix([depot(o), ...stops], o.instellingen);
  const opl = await losOp({ jobs: stops.map(s => job(s, rit, o.instellingen)), M, ritten: [alsRit(rit, o.instellingen)] });
  const uit = opl.routes[0];
  await schrijfVolgorde(rit, stops, uit.volgorde, uit);
  return { motor: opl.motor, nietToegewezen: opl.nietToegewezen.map(i => stops[i].id), reis_min: Math.round(uit.reis), terug_min: Math.round(uit.einde) };
}

/** Legt een handmatige volgorde vast en rekent de tijden door (ook als een venster niet gehaald wordt). */
export async function zetVolgorde(ritId, ids) {
  const { rit, stops, o } = await ritMetStops(ritId);
  if (!['open', 'gesloten'].includes(rit.status)) throw new Fout(409, 'Heropen de rit om de volgorde te wijzigen.');
  const volgorde = ids.map(id => stops.findIndex(s => s.id === id)).filter(i => i >= 0);
  stops.forEach((_, i) => { if (!volgorde.includes(i)) volgorde.push(i); });
  const M = await matrix([depot(o), ...stops], o.instellingen);
  const p = plan(volgorde, stops.map(s => job(s, rit, o.instellingen)), M, vertrek(rit, o.instellingen), terug(rit, o.instellingen), false, pauzeVan(rit, o.instellingen));
  await schrijfVolgorde(rit, stops, volgorde, p);
  return { haalbaar: p.ok };
}

/** Zet de rit vast: de volgorde ligt vast en elke klant krijgt zijn tijdvak van een uur. */
export async function zetVast(ritId, door = 'systeem') {
  const { rit, stops } = await ritMetStops(ritId);
  if (!['open', 'gesloten'].includes(rit.status)) throw new Fout(409, 'Deze rit is al vastgezet.');
  if (stops.some(s => s.volgorde == null)) throw new Fout(409, 'Nog niet alle werkorders hebben een plek in de route. Optimaliseer eerst of haal ze uit de rit.');
  await q(`UPDATE ritten SET status='vastgezet' WHERE id=$1`, [ritId]);
  await q(`UPDATE werkorders SET status='ingepland' WHERE rit_id=$1 AND status='dag_gekozen'`, [ritId]);
  // De klant krijgt zijn uur één keer. Wordt de rit later heropend en opnieuw vastgezet, dan krijgt alleen
  // wie een ander uur heeft een nieuw bericht.
  const { o } = await ritMetStops(ritId);
  let gemeld = 0;
  for (const s of stops) {
    const v = klantVenster({ ...s, eta_min: null }, o.instellingen);
    const sleutel = `${rit.datum} ${v.van}`;
    if (s.gemeld !== sleutel) {
      await q('UPDATE werkorders SET gemeld=$2, vertraging_gemeld_min=NULL WHERE id=$1', [s.id, sleutel]);
      await stuurKlantbericht({ ...s, status: 'ingepland' }, s.gemeld ? 'gewijzigd' : 'tijdvak', { datum: rit.datum });
      gemeld++;
    }
    await log(s.id, `Rit vastgezet: stop ${s.volgorde}, gepland ${minTekst(s.gepland_aankomst_min)}${s.gemeld && s.gemeld !== sleutel ? ' (nieuw uur gemeld)' : ''}`, door);
    meldPortaal(s.id);
  }
  return { stops: stops.length, gemeld };
}

export async function heropen(ritId) {
  const [rit] = await q('SELECT * FROM ritten WHERE id=$1', [ritId]);
  if (!rit) throw new Fout(404, 'Rit niet gevonden');
  if (rit.status !== 'vastgezet') throw new Fout(409, 'Alleen een vastgezette rit die nog niet gestart is kan heropend worden.');
  await q(`UPDATE ritten SET status='gesloten' WHERE id=$1`, [ritId]);
  await q(`UPDATE werkorders SET status='dag_gekozen' WHERE rit_id=$1 AND status='ingepland'`, [ritId]);
}

/**
 * Werkt de verwachte aankomsttijd bij van alle stops die nog moeten komen.
 * Vertrekpunt is de laatste positie van de monteur (als die vers is), anders de vorige stop of het depot.
 */
export async function berekenEta(ritId) {
  const [rit] = await q('SELECT * FROM ritten WHERE id=$1', [ritId]);
  if (!rit) return;
  const n = nu();
  if (rit.datum !== n.datum || !['vastgezet', 'onderweg'].includes(rit.status)) return;
  const o = await organisatie(rit.organisatie_id);
  const inst = o.instellingen;
  const stops = await q(`SELECT * FROM werkorders WHERE rit_id=$1 AND volgorde IS NOT NULL AND status <> 'geannuleerd' ORDER BY volgorde`, [ritId]);
  const [pos] = await q(`SELECT * FROM posities WHERE monteur_id=$1 AND tijdstip > now() - interval '10 minutes'`, [rit.monteur_id]);
  const klaar = stops.filter(s => ['afgerond', 'niet_gelukt'].includes(s.status));
  const laatste = klaar.sort((a, b) => (b.vertrek_min ?? 0) - (a.vertrek_min ?? 0))[0];
  let hier = rit.status === 'onderweg' && pos ? { lat: pos.lat, lon: pos.lon } : laatste || depot(o);
  let t = rit.status === 'onderweg' ? n.min : Math.max(n.min, vertrek(rit, o.instellingen));
  // De pauze telt mee zolang hij nog moet komen: bij de eerste stop die na de geplande pauze valt.
  let pauzeOpen = rit.pauze_min > 0 && rit.pauze_start_min != null && n.min < rit.pauze_start_min + rit.pauze_min / 2;
  for (const s of stops) {
    if (['afgerond', 'niet_gelukt'].includes(s.status)) continue;
    if (s.status === 'aangekomen') {
      t = Math.max(n.min, (s.aankomst_min ?? n.min) + s.duur_min);
      hier = s;
      continue;
    }
    if (pauzeOpen && s.gepland_aankomst_min > rit.pauze_start_min) {
      t = Math.max(t, rit.pauze_start_min) + rit.pauze_min;
      pauzeOpen = false;
    }
    const eta = Math.round(Math.max(t + reisMin(hier, s, inst), s.venster_van));
    if (eta !== s.eta_min) await q('UPDATE werkorders SET eta_min=$2 WHERE id=$1', [s.id, eta]);
    // Loopt de monteur duidelijk uit op het uur dat de klant heeft gekregen, dan krijgt de klant daar bericht van.
    // Eén keer, en opnieuw als het daarna nog eens twintig minuten later wordt.
    if (inst.vertraging_min > 0 && s.gepland_aankomst_min != null) {
      const gemeld = klantVenster({ ...s, eta_min: null }, inst);
      const alGemeld = s.vertraging_gemeld_min;
      if (eta > gemeld.tot + inst.vertraging_min && (alGemeld == null || eta > alGemeld + 20)) {
        await q('UPDATE werkorders SET vertraging_gemeld_min=$2 WHERE id=$1', [s.id, eta]);
        await stuurKlantbericht({ ...s, eta_min: eta }, 'vertraging', { datum: rit.datum });
        await log(s.id, `Vertragingsbericht gestuurd: verwacht rond ${minTekst(eta)}`);
        meldPortaal(s.id); // het uur dat de klant nu verwacht, ook voor de statuspagina van het portaal
      }
    }
    t = eta + s.duur_min;
    hier = s;
  }
}

/**
 * Verdeelt alle werkorders van één dag opnieuw over de ritten van die dag (monteurs) en bepaalt per rit de volgorde.
 * Regio, vaardigheden en het gekozen tijdvak blijven gelden. Alleen ritten die nog niet zijn vastgezet doen mee.
 */
export async function verdeelDag(datum, orgId = 1) {
  const o = await organisatie(orgId);
  const inst = o.instellingen;
  const ritten = await q(
    `SELECT r.*, (SELECT string_agg(x.postcodes, ',') FROM regios x WHERE x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AS postcodes, (SELECT jsonb_agg(x.grens) FROM regios x WHERE (x.id = r.regio_id OR x.id = ANY(r.extra_regio_ids)) AND x.grens IS NOT NULL) AS grenzen, m.vaardigheden AS monteur_vaardigheden FROM ritten r JOIN monteurs m ON m.id = r.monteur_id
      WHERE r.organisatie_id=$1 AND r.datum=$2 AND r.status IN ('open','gesloten') ORDER BY r.id`, [orgId, datum]);
  if (ritten.length < 2) throw new Fout(409, 'Verdelen kan alleen als er op deze dag minstens twee ritten zijn die nog niet zijn vastgezet.');
  const stops = await q(`SELECT w.*, COALESCE(s.soort, 'stop') AS soort FROM werkorders w LEFT JOIN werksoorten s ON s.id = w.werksoort_id WHERE w.rit_id = ANY($1) AND w.status='dag_gekozen' ORDER BY w.id`, [ritten.map(r => r.id)]);
  if (!stops.length) throw new Fout(409, 'Er staan nog geen werkorders op deze dag.');
  const M = await matrix([depot(o), ...stops], inst);
  const vroegste = Math.min(...ritten.map(r => vertrek(r, inst)));
  const jobs = stops.map(s => ({ van: Math.max(s.venster_van, vroegste), tot: s.venster_tot, duur: s.duur_min, prioriteit: s.prioriteit || 0 }));
  const alsRitten = max => ritten.map(r => ({ ...alsRit(r, inst, i => ritGeschikt(r, stops[i])), max }));
  // Eerst gelijk verdelen: geen monteur krijgt veel meer stops dan een ander. Een rekenmotor kiest uit zichzelf
  // de minste reistijd en laat dan gerust een monteur thuis. Past het zo niet (regio's, vaardigheden), dan vrij.
  let gelijk = true;
  let uit = await losOp({ jobs, M, ritten: alsRitten(Math.ceil(stops.length / ritten.length) + 1) });
  if (uit.nietToegewezen.length) { gelijk = false; uit = await losOp({ jobs, M, ritten: alsRitten(undefined) }); }
  let verplaatst = 0;
  for (let r = 0; r < ritten.length; r++) {
    const eigen = uit.routes[r].volgorde.map(i => stops[i]);
    for (const s of eigen) if (s.rit_id !== ritten[r].id) { verplaatst++; await q('UPDATE werkorders SET rit_id=$2 WHERE id=$1', [s.id, ritten[r].id]); }
    await schrijfVolgorde(ritten[r], eigen, eigen.map((_, k) => k), uit.routes[r]);
  }
  // Wat nergens past blijft op zijn oude rit staan, zonder plek in de route.
  for (const i of uit.nietToegewezen) await q('UPDATE werkorders SET volgorde=NULL, gepland_aankomst_min=NULL WHERE id=$1', [stops[i].id]);
  return { motor: uit.motor, gelijk, verplaatst, nietToegewezen: uit.nietToegewezen.map(i => stops[i].id), per_rit: uit.routes.map(x => x.volgorde.length) };
}

/** Zet een werkorder over naar een andere rit op dezelfde dag; het gekozen tijdvak blijft staan. */
export async function verplaats(woId, ritId) {
  const [wo] = await q('SELECT w.*, r.datum, r.status AS rit_status FROM werkorders w JOIN ritten r ON r.id=w.rit_id WHERE w.id=$1', [woId]);
  const [doel] = await q('SELECT * FROM ritten WHERE id=$1', [ritId]);
  if (!wo || !doel) throw new Fout(404, 'Werkorder of rit niet gevonden');
  if (wo.status !== 'dag_gekozen' || !['open', 'gesloten'].includes(wo.rit_status) || !['open', 'gesloten'].includes(doel.status)) throw new Fout(409, 'Verplaatsen kan alleen tussen ritten die nog niet zijn vastgezet.');
  if (doel.datum !== wo.datum) throw new Fout(409, 'Verplaatsen kan alleen binnen dezelfde dag.');
  await q('UPDATE werkorders SET rit_id=$2, volgorde=NULL, gepland_aankomst_min=NULL, eta_min=NULL WHERE id=$1', [woId, ritId]);
}

/**
 * Loopt elke minuut: ritten waarvan het sluitmoment voorbij is worden één keer automatisch geoptimaliseerd
 * en, als dat is ingesteld en alles past, vastgezet. Geeft terug wat er gedaan is.
 */
export async function sluitRitten(orgId = 1) {
  const o = await organisatie(orgId);
  const inst = o.instellingen;
  if (!inst.auto_optimaliseer) return [];
  const n = nu();
  const ritten = await q(
    `SELECT * FROM ritten WHERE organisatie_id=$1 AND status='open' AND NOT auto_verwerkt AND datum BETWEEN $2 AND $3 ORDER BY datum, id`,
    [orgId, n.datum, datumPlus(n.datum, 1)]);
  const soorten = await q('SELECT * FROM werksoorten WHERE organisatie_id=$1', [orgId]);
  const alleRegels = [{ soort: 'stop', regels: regelsVoor(inst) }, ...soorten.map(s => ({ soort: s.soort, regels: regelsVoor(inst, s) }))];
  const gedaan = [];
  for (const rit of ritten) {
    const voorbij = rit.datum === n.datum || !alleRegels.filter(x => pastOpRit(rit.werk, x.soort)).some(x => rit.datum >= x.regels.eersteDag(n));
    if (!voorbij) continue;
    await q('UPDATE ritten SET auto_verwerkt=true WHERE id=$1', [rit.id]);
    const [{ aantal }] = await q(`SELECT count(*)::int AS aantal FROM werkorders WHERE rit_id=$1 AND status='dag_gekozen'`, [rit.id]);
    if (!aantal) continue;
    try {
      const uit = await optimaliseerRit(rit.id);
      let vast = false;
      if (inst.auto_vastzetten && !uit.nietToegewezen.length) { await zetVast(rit.id); vast = true; }
      gedaan.push({ rit_id: rit.id, datum: rit.datum, stops: aantal, niet_toegewezen: uit.nietToegewezen.length, vastgezet: vast });
    } catch (e) { console.error(`Automatisch sluiten van rit ${rit.id} mislukt:`, e.message); }
  }
  return gedaan;
}

/** Houdt de verwachte aankomsttijden van lopende ritten bij, ook als niemand naar een scherm kijkt. */
export async function werkLopendeRittenBij(orgId = 1) {
  const ritten = await q(`SELECT id FROM ritten WHERE organisatie_id=$1 AND datum=$2 AND status='onderweg'`, [orgId, nu().datum]);
  for (const r of ritten) await berekenEta(r.id);
}

/**
 * Bewaartermijn: van werkorders die langer dan het ingestelde aantal maanden geleden zijn afgehandeld
 * worden de klantgegevens gewist. Datum, postcodegebied, tijden en status blijven voor de rapportage.
 */
export async function ruimOp(orgId = 1) {
  const o = await organisatie(orgId);
  const maanden = o.instellingen.bewaar_maanden;
  if (!(maanden > 0)) return 0;
  const grens = datumPlus(nu().datum, -Math.round(maanden * 30.44));
  const oud = await q(
    `SELECT w.id FROM werkorders w LEFT JOIN ritten r ON r.id = w.rit_id
      WHERE w.organisatie_id=$1 AND w.geanonimiseerd_op IS NULL AND w.status IN ('afgerond','niet_gelukt','geannuleerd')
        AND coalesce(r.datum, w.aangemaakt_op::date) < $2::date`, [orgId, grens]);
  // Berichten tussen kantoor en monteur kunnen over klanten gaan; ook die blijven niet langer dan de bewaartermijn.
  await q('DELETE FROM monteurberichten WHERE organisatie_id=$1 AND aangemaakt_op::date < $2::date', [orgId, grens]);
  if (!oud.length) return 0;
  const ids = oud.map(w => w.id);
  await q('DELETE FROM fotos WHERE werkorder_id = ANY($1)', [ids]);
  await q('DELETE FROM berichten WHERE werkorder_id = ANY($1)', [ids]);
  await q('DELETE FROM gebeurtenissen WHERE werkorder_id = ANY($1)', [ids]);
  await q(
    `UPDATE werkorders SET klant_naam='(gewist)', email=NULL, telefoon=NULL, straat=NULL, huisnummer=NULL, postcode=left(postcode, 4), lat=NULL, lon=NULL,
            omschrijving=NULL, monteur_notitie=NULL, beoordeling_tekst=NULL, afmeld_reden=NULL, klant_opmerking=NULL, geanonimiseerd_op=now(),
            akkoord = CASE WHEN akkoord IS NULL THEN NULL ELSE (akkoord - 'handtekening' - 'toelichting') || '{"naam":"(gewist)"}'::jsonb END WHERE id = ANY($1)`, [ids]);
  return ids.length;
}

/**
 * Spoed: voegt een werkorder in op een rit die al vastgezet of onderweg is.
 * De stop komt op de plek waar hij de minste omweg kost, na alles wat al gedaan is of waar de monteur naartoe rijdt.
 * De nieuwe klant krijgt direct zijn tijdvak; klanten erna krijgen een vertragingsbericht als ze er last van hebben.
 */
export async function voegInOpRit(woId, ritId, door = 'systeem') {
  const [wo] = await q('SELECT * FROM werkorders WHERE id=$1', [woId]);
  const [rit] = await q('SELECT * FROM ritten WHERE id=$1', [ritId]);
  if (!wo || !rit) throw new Fout(404, 'Werkorder of rit niet gevonden');
  if (wo.status !== 'planbaar' || wo.lat == null) throw new Fout(409, 'Alleen een werkorder met een gevonden adres die nog niet is ingepland kan worden ingevoegd.');
  if (!['vastgezet', 'onderweg'].includes(rit.status)) throw new Fout(409, 'Invoegen is voor ritten die al vastgezet of onderweg zijn. Zet de werkorder anders gewoon op de rit.');
  const n = nu();
  if (rit.datum < n.datum) throw new Fout(409, 'Deze rit is al voorbij.');
  const o = await organisatie(rit.organisatie_id);
  const inst = o.instellingen;
  const stops = await q(`SELECT * FROM werkorders WHERE rit_id=$1 AND volgorde IS NOT NULL AND status <> 'geannuleerd' ORDER BY volgorde`, [ritId]);
  // Eerste plek waar nog ingevoegd mag worden: na de laatste stop die klaar is of waar de monteur al mee bezig is.
  let vanaf = 0;
  stops.forEach((s, i) => { if (s.status !== 'ingepland') vanaf = i + 1; });
  let beste = null;
  for (let p = vanaf; p <= stops.length; p++) {
    const voor = stops[p - 1] || depot(o), na = stops[p] || depot(o);
    const omweg = reisMin(voor, wo, inst) + reisMin(wo, na, inst) - reisMin(voor, na, inst);
    if (!beste || omweg < beste.omweg) beste = { p, omweg };
  }
  const volgorde = stops[beste.p] ? stops[beste.p].volgorde : (stops.at(-1)?.volgorde ?? 0) + 1;
  await q('UPDATE werkorders SET volgorde = volgorde + 1 WHERE rit_id=$1 AND volgorde >= $2', [ritId, volgorde]);
  // Geplande aankomst: doorrekenen vanaf nu (rit van vandaag) of vanaf de starttijd van de rit.
  const rij = [...stops.slice(0, beste.p), wo, ...stops.slice(beste.p)];
  const start = vertrek(rit, inst);
  let t = rit.datum === n.datum ? Math.max(n.min, start) : start, hier = depot(o), gepland = t;
  for (const s of rij) {
    if (s !== wo && s.status !== 'ingepland') { hier = s; continue; }
    t = Math.max(t + reisMin(hier, s, inst), s === wo ? start : s.venster_van);
    if (s === wo) { gepland = Math.round(t); break; }
    t += s.duur_min;
    hier = s;
  }
  const [nieuw] = await q(
    `UPDATE werkorders SET rit_id=$2, volgorde=$3, status='ingepland', spoed=true, tijdvak_code=NULL, venster_van=$4, venster_tot=1439,
            gepland_aankomst_min=$5, eta_min=NULL, wachtlijst_sinds=NULL WHERE id=$1 RETURNING *`, [woId, ritId, volgorde, start, gepland]);
  await log(woId, `Met spoed ingevoegd op de rit van ${rit.datum}, stop ${volgorde}`, door);
  await q('UPDATE werkorders SET gemeld=$2 WHERE id=$1', [woId, `${rit.datum} ${klantVenster(nieuw, inst).van}`]);
  await stuurKlantbericht(nieuw, 'tijdvak', { datum: rit.datum });
  meldPortaal(woId);
  await berekenEta(ritId);
  return { volgorde, gepland: minTekst(gepland), omweg_min: Math.round(beste.omweg) };
}
