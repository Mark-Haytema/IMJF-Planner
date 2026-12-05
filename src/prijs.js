// v2: de prijsindicatie in het aanvraagformulier. Een indicatie, geen factuur: de echte rekening komt uit Wilmar.
//
//   servicegebied({ postcode, lat, lon })   -> { in_gebied, regio: { id, naam, voorrijkosten_cent, fast_lane } | null }
//   berekenIndicatie({ soort, postcode, lat, lon, fast_lane, kortingscode })
//        -> { in_gebied, uitkomst: 'indicatie' | 'buiten_gebied', regio, regels: [{ code, omschrijving, bedrag_cent }],
//             subtotaal_cent, korting_cent, totaal_cent, fast_lane_mogelijk, kortingscode: { code, geldig, reden } | null, melding }
//   controleerKortingscode(code, { vraag })  -> { geldig, reden, rij }
//   boekKortingscode(code, vraag)            -> true als hij (nog) mocht worden gebruikt; telt `gebruikt` op (bij indienen)
//
// De regio's van de planner zijn ook het servicegebied (één bron): een regio met zichtbaar_voor_klant hoort erbij.
// Zijn er nog geen regio's, dan is er geen grens (zoals in Nieuw binnen). Werkplaats: altijd mogelijk, geen voorrijkosten.
// Bedragen uit de instellingen (src/db.js): voorrijkosten_cent (als de regio geen eigen bedrag heeft), ophalen_brengen_cent
// (bovenop de voorrijkosten) en fast_lane_cent. Alles in hele centen.
import { q, organisatie } from './db.js';
import { postcodeInRegio, inGrens } from './planning.js';
import { nu } from './tijd.js';
import { Fout } from './auth.js';

export const SOORTEN = ['op_locatie', 'ophalen_brengen', 'werkplaats'];
export const schoonCode = c => String(c || '').trim().toUpperCase().replace(/\s/g, '');

export async function servicegebied({ postcode, lat, lon } = {}, vraag = q) {
  const regios = await vraag('SELECT id, naam, postcodes, grens, voorrijkosten_cent, fast_lane FROM regios WHERE organisatie_id=1 AND zichtbaar_voor_klant ORDER BY id');
  const punt = lat != null && lon != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) ? { lat: Number(lat), lon: Number(lon) } : null;
  const pc = String(postcode || '').replace(/\s/g, '').toUpperCase();
  const r = regios.find(x => (pc && postcodeInRegio(pc, x.postcodes)) || (punt && x.grens && inGrens(punt, x.grens)));
  if (!regios.length) return { in_gebied: true, regio: null };
  return { in_gebied: !!r, regio: r ? { id: r.id, naam: r.naam, voorrijkosten_cent: r.voorrijkosten_cent, fast_lane: r.fast_lane } : null };
}

export async function controleerKortingscode(code, { vraag = q } = {}) {
  const c = schoonCode(code);
  if (!c) return { geldig: false, reden: 'Geen code ingevuld.', rij: null };
  const [rij] = await vraag('SELECT * FROM kortingscodes WHERE organisatie_id=1 AND code=$1', [c]);
  const vandaag = nu().datum;
  const reden = !rij || !rij.actief ? 'Deze kortingscode bestaat niet.'
    : rij.geldig_van && vandaag < rij.geldig_van ? 'Deze kortingscode is nog niet geldig.'
    : rij.geldig_tot && vandaag > rij.geldig_tot ? 'Deze kortingscode is verlopen.'
    : rij.maximum != null && rij.gebruikt >= rij.maximum ? 'Deze kortingscode is al te vaak gebruikt.'
    : null;
  return { geldig: !reden, reden, rij: rij || null };
}

/** Telt het gebruik op, alleen als de code op dat moment nog geldig is (ook bij twee aanvragen tegelijk). */
export async function boekKortingscode(code, vraag = q) {
  const vandaag = nu().datum;
  const [rij] = await vraag(
    `UPDATE kortingscodes SET gebruikt = gebruikt + 1
      WHERE organisatie_id=1 AND code=$1 AND actief AND (geldig_van IS NULL OR geldig_van <= $2) AND (geldig_tot IS NULL OR geldig_tot >= $2)
        AND (maximum IS NULL OR gebruikt < maximum) RETURNING id`, [schoonCode(code), vandaag]);
  return !!rij;
}

/** De korting op een bedrag: procent (naar beneden afgerond op hele centen) of een vast bedrag, nooit meer dan het bedrag. */
export const kortingOp = (rij, bedrag) => Math.min(bedrag, rij.soort === 'procent' ? Math.floor((bedrag * rij.waarde) / 100) : rij.waarde);

/**
 * De laagste vaste kosten per soort, voor het prijskaartje op de keuzekaarten van het aanvraagformulier (nog zonder adres):
 * { op_locatie: cent, ophalen_brengen: cent, werkplaats: 0 }. Per regio kunnen de voorrijkosten afwijken; dit is het laagste bedrag.
 */
export async function vanafPrijzen(vraag = q) {
  const inst = (await organisatie(1)).instellingen;
  const regios = await vraag('SELECT voorrijkosten_cent FROM regios WHERE organisatie_id=1 AND zichtbaar_voor_klant');
  const bedragen = regios.length ? regios.map(r => r.voorrijkosten_cent ?? inst.voorrijkosten_cent) : [inst.voorrijkosten_cent];
  const voorrij = Math.round(Math.min(...bedragen.map(Number).filter(Number.isFinite)));
  const veilig = Number.isFinite(voorrij) ? voorrij : null;
  return { op_locatie: veilig, ophalen_brengen: veilig == null ? null : veilig + Math.round(inst.ophalen_brengen_cent), werkplaats: 0 };
}

export async function berekenIndicatie({ soort, postcode, lat, lon, fast_lane = false, kortingscode = null } = {}, vraag = q) {
  if (!SOORTEN.includes(soort)) throw new Fout(400, 'Kies wat voor reparatie het is: op locatie, ophalen en brengen, of in de werkplaats.');
  const inst = (await organisatie(1)).instellingen;
  const gebied = soort === 'werkplaats' ? { in_gebied: true, regio: null } : await servicegebied({ postcode, lat, lon }, vraag);
  if (!gebied.in_gebied) {
    return { in_gebied: false, uitkomst: 'buiten_gebied', regio: null, regels: [], subtotaal_cent: null, korting_cent: 0, totaal_cent: null,
      fast_lane_mogelijk: false, kortingscode: null,
      melding: { nl: 'Op dit adres komen we (nog) niet. Je kunt je fiets wel naar onze werkplaats brengen.', en: "We don't cover this address (yet). You can bring your bike to our workshop." } };
  }
  const regels = [];
  if (soort !== 'werkplaats') {
    const voorrij = gebied.regio?.voorrijkosten_cent ?? inst.voorrijkosten_cent;
    regels.push({ code: 'voorrijkosten', omschrijving: 'Voorrijkosten', bedrag_cent: Math.round(voorrij) });
    if (soort === 'ophalen_brengen') regels.push({ code: 'ophalen_brengen', omschrijving: 'Ophalen en terugbrengen', bedrag_cent: Math.round(inst.ophalen_brengen_cent) });
  }
  const fastLaneMogelijk = soort === 'werkplaats' || gebied.regio?.fast_lane !== false;
  if (fast_lane && fastLaneMogelijk) regels.push({ code: 'fast_lane', omschrijving: 'Fast Lane', bedrag_cent: Math.round(inst.fast_lane_cent) });
  const subtotaal = regels.reduce((s, r) => s + r.bedrag_cent, 0);
  let korting = 0, code = null;
  if (schoonCode(kortingscode)) {
    const k = await controleerKortingscode(kortingscode, { vraag });
    code = { code: schoonCode(kortingscode), geldig: k.geldig, reden: k.reden };
    if (k.geldig) {
      korting = kortingOp(k.rij, subtotaal);
      regels.push({ code: 'korting', omschrijving: `Kortingscode ${k.rij.code}`, bedrag_cent: -korting });
    }
  }
  return {
    in_gebied: true, uitkomst: 'indicatie', regio: gebied.regio ? { id: gebied.regio.id, naam: gebied.regio.naam } : null, regels,
    subtotaal_cent: subtotaal, korting_cent: korting, totaal_cent: subtotaal - korting, fast_lane_mogelijk: fastLaneMogelijk, kortingscode: code,
    melding: fast_lane && !fastLaneMogelijk ? { nl: 'Fast Lane is in deze regio niet mogelijk.', en: 'Fast Lane is not available in this area.' } : null,
  };
}
