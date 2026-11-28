// Koppeling tussen het portaal en de IMJF planner. Kopieer dit bestand naar het portaal (Node 18 of hoger).
// Geen extra pakketten nodig.
//
// Secrets in Replit:
//   PLANNER_URL            bv. https://plan.ikmaakjefiets.nl
//   PLANNER_API_KEY        dezelfde waarde als PORTAL_API_KEY van de planner
//   PLANNER_WEBHOOK_SECRET dezelfde waarde als PORTAL_WEBHOOK_SECRET van de planner (voor statusmeldingen)
import crypto from 'node:crypto';

const basis = () => (process.env.PLANNER_URL || '').replace(/\/$/, '');

async function roep(pad, { method = 'GET', body } = {}) {
  const res = await fetch(`${basis()}${pad}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.PLANNER_API_KEY}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.fout || `Planner gaf ${res.status}`), { status: res.status });
  return data;
}

/**
 * Meldt een gevalideerde werkorder aan bij de planner. Nog eens aanroepen met dezelfde referentie werkt hem bij.
 * Geeft { referentie, status, plan_url, volg_url, adres_gevonden, ... } terug; plan_url is de link voor de klant.
 *
 * werkorder = {
 *   referentie: 'WO-2026-0123',                                   // verplicht, jullie eigen nummer
 *   klant: { naam, email, telefoon },
 *   adres: { straat, huisnummer, postcode, plaats },              // of lat/lon erbij als het portaal die al heeft
 *   werksoort: 'reparatie',                                       // 'reparatie', 'ophalen' of 'afleveren' (code uit Beheer > Soorten werk)
 *   prioriteit: 'hoog',                                           // optioneel: 'hoog', 'gewoon' of 'laag'
 *   duur_min: 45, omschrijving: '...', klanttype: 'particulier',  // optioneel
 *   stuur_planlink: false,                                        // false = het portaal toont of mailt de link zelf
 * }
 */
export const meldWerkorderAan = werkorder => roep('/api/v1/werkorders', { method: 'POST', body: werkorder });

/** Dezelfde aanmelding, maar met de velden van een Bumbal-activiteit (nr, duration, address, communication, ...). */
export const meldBumbalActiviteitAan = activiteit => roep('/api/bumbal/activity/set', { method: 'POST', body: activiteit });

/** Actuele status, datum, tijdvak en het verwachte uur. */
export const haalStatus = referentie => roep(`/api/v1/werkorders/${encodeURIComponent(referentie)}`);

/** Beschikbare dagen en tijdvakken, voor als het portaal de keuze zelf wil tonen. */
export const haalOpties = referentie => roep(`/api/v1/werkorders/${encodeURIComponent(referentie)}/opties`);

/** Annuleert de werkorder in de planner. */
export const annuleer = referentie => roep(`/api/v1/werkorders/${encodeURIComponent(referentie)}`, { method: 'DELETE' });

/**
 * Controleert of een statusmelding echt van de planner komt.
 * ruweBody = de onbewerkte tekst van de aanvraag, handtekening = de kop X-Planner-Signature.
 */
export function isEchteMelding(ruweBody, handtekening) {
  const geheim = process.env.PLANNER_WEBHOOK_SECRET;
  if (!geheim || !handtekening) return false;
  const verwacht = crypto.createHmac('sha256', geheim).update(ruweBody).digest('hex');
  return verwacht.length === handtekening.length && crypto.timingSafeEqual(Buffer.from(verwacht), Buffer.from(handtekening));
}

/**
 * Voor de proefperiode naast Bumbal: gaat deze werkorder naar de planner of nog naar Bumbal?
 * Secrets in Replit:
 *   PLANNER_PROEF            'uit' (alles naar Bumbal), 'postcodes' (alleen het proefgebied) of 'alles' (alles naar de planner)
 *   PLANNER_PROEF_POSTCODES  bv. '1101-1109, 1011' (viercijferige postcodes en reeksen), alleen bij 'postcodes'
 * Gebruik:
 *   if (hoortBijProef(werkorder.adres.postcode)) { const { plan_url } = await meldWerkorderAan(werkorder); ... }
 *   else { ...de bestaande aanroep naar Bumbal... }
 * Zo is terugschakelen een kwestie van PLANNER_PROEF op 'uit' zetten; lopende afspraken in de planner blijven daar.
 */
export function hoortBijProef(postcode) {
  const stand = (process.env.PLANNER_PROEF || 'uit').toLowerCase();
  if (stand === 'alles') return true;
  if (stand !== 'postcodes') return false;
  const pc = parseInt(String(postcode || '').replace(/\s/g, '').slice(0, 4), 10);
  if (!Number.isInteger(pc)) return false;
  return String(process.env.PLANNER_PROEF_POSTCODES || '').split(',').some(deel => {
    const [van, tot] = deel.trim().split('-').map(x => parseInt(x, 10));
    return Number.isInteger(van) && pc >= van && pc <= (Number.isInteger(tot) ? tot : van);
  });
}

/**
 * Maakt van een statusmelding van de planner de tekst voor de kolom "Fase / status" in het portaal,
 * in dezelfde vorm als "Goedgekeurd · inplanbaar". Gebruik in de webhook:
 *   await db.update(tickets).set({ planStatus: statusVoorPortaal(melding) }).where(eq(tickets.nummer, melding.referentie));
 */
export function statusVoorPortaal(m) {
  const dag = m.datum ? new Date(m.datum + 'T00:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '';
  switch (m.status) {
    case 'adres_onbekend': return 'Goedgekeurd · adres controleren';
    case 'planbaar': return 'Goedgekeurd · inplanbaar';
    case 'dag_gekozen': return `Dag gekozen · ${dag}${m.tijdvak ? `, ${m.tijdvak}` : ''}`;
    case 'ingepland': return `Ingepland · ${dag}${m.verwacht_van ? ` ${m.verwacht_van}-${m.verwacht_tot}` : ''}`;
    case 'onderweg': return 'Monteur onderweg';
    case 'aangekomen': return 'Monteur bij de klant';
    case 'afgerond': return `Afgerond${m.beoordeling ? ` · ${m.beoordeling} sterren` : ''}`;
    case 'niet_gelukt': return `Niet gelukt${m.reden ? ` · ${m.reden}` : ''}`;
    case 'geannuleerd': return 'Geannuleerd';
    default: return m.status;
  }
}
