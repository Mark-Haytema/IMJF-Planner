// v2: het gedeelde deel van alle koppelingen naar buiten (docs/v2-ontwerp.md, hoofdstuk 5).
//
// Elke dienst heeft één bestand in deze map met een vaste set functies. Welke uitvoering erachter zit, kiest een
// omgevingsvariabele per dienst: INTEGRATIE_WILMAR, INTEGRATIE_MONEYBIRD, INTEGRATIE_PAYNL, INTEGRATIE_PLUGANDPAY,
// INTEGRATIE_AIRCALL, INTEGRATIE_GA4, elk met een van de drie standen:
//   uit         (standaard) er gebeurt niets; elke functie geeft null terug en er wordt niets gelogd
//   nagebootst  doet alsof: een geloofwaardig antwoord, en een regel in integratie_log, zonder één aanroep naar buiten
//   echt        de echte dienst. Nog niet gebouwd: gooit een duidelijke fout "nog niet gebouwd"
// De rest van v2 weet niet welke stand er draait; behandel null als "deze koppeling staat uit".
// Sinds de koppelingen in het scherm staan (src/koppelingen.js) kiest kantoor de stand ook daar; dat gaat vóór de omgeving.
// 'echt' is in het scherm alleen te kiezen voor een dienst waarvan de echte functies er zijn (beschrijvingen.js: echt_gebouwd).
//
//   stand(dienst)                                      -> 'uit' | 'nagebootst' | 'echt'
//   koppeling(dienst, { functie: { nagebootst, echt } }) -> een object met die functies, die de stand volgen en loggen
//   logAanroep({ dienst, wat, stand, uitkomst, duur_ms, referentie, fout })  -> schrijft één regel (zonder geheimen of persoonsgegevens)
import { q } from '../db.js';

export const STANDEN = ['uit', 'nagebootst', 'echt'];
export const DIENSTEN = ['wilmar', 'moneybird', 'paynl', 'plugandpay', 'aircall', 'ga4'];

// De stand die kantoor bij Instellingen > Koppelingen kiest, gaat vóór de omgeving. src/koppelingen.js meldt zich hier aan
// (zo hoeft deze module die niet te importeren); zonder die module, of zonder keuze in het scherm, geldt de omgeving.
let standBron = null;
export const zetStandBron = fn => { standBron = fn; };

export function stand(dienst) {
  const gekozen = standBron?.(dienst);
  if (STANDEN.includes(gekozen)) return gekozen;
  const s = String(process.env[`INTEGRATIE_${dienst.toUpperCase()}`] || 'uit').trim().toLowerCase();
  return STANDEN.includes(s) ? s : 'uit';
}

/** Haalt wat op een e-mailadres, telefoonnummer, token of sleutel lijkt uit een tekst, voordat die in het log komt. */
export function zonderGeheimen(tekst) {
  return String(tekst ?? '')
    .replace(/[^\s@<>"']+@[^\s@<>"']+/g, '[e-mail]')
    .replace(/(bearer|token|key|sleutel|secret|wachtwoord|password)([\s:="']+)\S+/gi, '$1$2[weg]')
    .replace(/\+?\d[\d\s-]{7,}\d/g, '[nummer]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[weg]')
    .slice(0, 300);
}

/** `referentie` mag alleen een eigen nummer zijn (aanvraag A-10001, werkorder, factuurnummer): geen vrije tekst. */
const schoonReferentie = r => (r == null ? null : /^[A-Za-z0-9._-]{1,40}$/.test(String(r)) ? String(r) : null);

export async function logAanroep({ dienst, wat, stand: s, uitkomst, duur_ms = null, referentie = null, fout = null }) {
  try {
    await q('INSERT INTO integratie_log (dienst, wat, stand, uitkomst, duur_ms, referentie, fout) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [dienst, wat, s, uitkomst, duur_ms, schoonReferentie(referentie), fout ? zonderGeheimen(fout) : null]);
  } catch (e) { console.error('integratie_log mislukt:', e.message); }
}

export class NogNietGebouwd extends Error {
  constructor(dienst, wat) { super(`De koppeling met ${dienst} (${wat}) is nog niet gebouwd. Zet de stand bij Instellingen > Koppelingen (of INTEGRATIE_${dienst.toUpperCase()}) op uit of nagebootst.`); this.status = 501; }
}

/**
 * Bouwt de functies van één dienst. `functies` = { naam: { nagebootst: async (...args) => antwoord, echt?: async (...) => antwoord,
 * referentie?: (...args) => eigen nummer voor het log } }.
 */
export function koppeling(dienst, functies) {
  if (!DIENSTEN.includes(dienst)) throw new Error(`Onbekende dienst: ${dienst}`);
  const uit = {};
  for (const [naam, def] of Object.entries(functies)) {
    uit[naam] = async (...args) => {
      const s = stand(dienst);
      if (s === 'uit') return null;
      const begin = performance.now();
      const referentie = def.referentie ? def.referentie(...args) : null;
      try {
        if (s === 'echt' && !def.echt) throw new NogNietGebouwd(dienst, naam);
        const antwoord = await (s === 'echt' ? def.echt : def.nagebootst)(...args);
        await logAanroep({ dienst, wat: naam, stand: s, uitkomst: 'gelukt', duur_ms: Math.round(performance.now() - begin), referentie });
        return antwoord;
      } catch (e) {
        await logAanroep({ dienst, wat: naam, stand: s, uitkomst: 'mislukt', duur_ms: Math.round(performance.now() - begin), referentie, fout: e.message });
        throw e;
      }
    };
  }
  return uit;
}

/** Een kort nep-id voor nagebootste antwoorden, bv. nepId('WM') -> 'WM-NB-4F2A9C'. */
export const nepId = voorvoegsel => `${voorvoegsel}-NB-${Math.random().toString(16).slice(2, 8).toUpperCase()}`;
