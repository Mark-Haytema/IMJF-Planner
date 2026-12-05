// Geheimen (API-sleutels van koppelingen) versleuteld bewaren in de database.
//
//   versleutel(waarde, context)   -> 'v1.<nonce>.<tag>.<versleuteld>'   (tekst, veilig om op te slaan)
//   ontsleutel(opgeslagen, context) -> de waarde, of null als het niet lukt (andere sleutel, kapot, andere context)
//   sleutelBron()                 -> 'GEHEIMEN_SLEUTEL' | 'SESSION_SECRET' | 'ontwikkel'  (voor de uitleg, nooit de sleutel zelf)
//
// Hoe: AES-256-GCM. De sleutel wordt met scrypt afgeleid uit de omgevingsvariabele GEHEIMEN_SLEUTEL; ontbreekt die, dan
// uit SESSION_SECRET (zie deploy/KOPPELINGEN.md). Elke waarde krijgt een eigen willekeurige nonce van 12 bytes. De
// `context` (bv. 'koppeling:moneybird:token') gaat mee als aanvullende gegevens (AAD): een versleutelde waarde die naar
// een andere dienst of een ander veld wordt gekopieerd, is daar niet te ontsleutelen.
// Een back-up van alleen de database geeft zo de sleutels niet prijs; de sleutel staat in .env op de server.
// Wordt GEHEIMEN_SLEUTEL (of SESSION_SECRET zonder GEHEIMEN_SLEUTEL) gewijzigd, dan zijn de bewaarde geheimen niet meer te
// lezen: ze tellen dan als "niet ingesteld" en moeten opnieuw worden ingevuld. Er gaat niets kapot.
import crypto from 'node:crypto';

const ZOUT = 'imjf-planner/koppelingen/v1';
let afgeleid = { bron: null, sleutel: null };

export function sleutelBron() {
  if (String(process.env.GEHEIMEN_SLEUTEL || '').trim()) return 'GEHEIMEN_SLEUTEL';
  if (String(process.env.SESSION_SECRET || '').trim()) return 'SESSION_SECRET';
  return 'ontwikkel';
}

function sleutel() {
  const bron = String(process.env.GEHEIMEN_SLEUTEL || '').trim() || String(process.env.SESSION_SECRET || '').trim() || 'ontwikkel-geheim-vervang-mij';
  // scrypt kost bewust wat tijd; één keer per bron is genoeg (de omgeving wijzigt niet terwijl de planner draait, behalve in tests).
  if (afgeleid.bron !== bron) afgeleid = { bron, sleutel: crypto.scryptSync(bron, ZOUT, 32, { N: 16384, r: 8, p: 1 }) };
  return afgeleid.sleutel;
}

const b64 = b => Buffer.from(b).toString('base64url');

export function versleutel(waarde, context) {
  if (!context) throw new Error('versleutel: context ontbreekt');
  const nonce = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', sleutel(), nonce, { authTagLength: 16 });
  c.setAAD(Buffer.from(String(context), 'utf8'));
  const inhoud = Buffer.concat([c.update(String(waarde), 'utf8'), c.final()]);
  return `v1.${b64(nonce)}.${b64(c.getAuthTag())}.${b64(inhoud)}`;
}

export function ontsleutel(opgeslagen, context) {
  try {
    const [versie, nonce, tag, inhoud] = String(opgeslagen || '').split('.');
    if (versie !== 'v1' || !nonce || !tag || inhoud == null) return null;
    // Het controlegetal moet volledig zijn (16 bytes): een ingekort getal is makkelijker te raden.
    const d = crypto.createDecipheriv('aes-256-gcm', sleutel(), Buffer.from(nonce, 'base64url'), { authTagLength: 16 });
    d.setAAD(Buffer.from(String(context), 'utf8'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(inhoud, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null; // andere sleutel, aangepast of kapot: niet te lezen (nooit een fout met inhoud naar buiten)
  }
}
