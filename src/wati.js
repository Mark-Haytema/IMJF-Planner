// WhatsApp via WATI: de planner stuurt een goedgekeurd sjabloon (template message) met ingevulde variabelen.
// De gegevens komen uit Instellingen > Koppelingen (src/koppelingen.js, versleuteld bewaard); als vangnet uit de omgeving:
// WATI_API_URL en WATI_TOKEN (WATI: Connector > API), en WATI_CHANNEL_NUMBER. Twee smaken van de WATI-API:
//  - met een kanaalnummer (jullie WhatsApp-nummer, alleen cijfers met landcode): de v3-aanroep, nummer van de klant in de body;
//  - zonder: de v2-aanroep op het adres met jullie tenant-id erin, bv. https://live-mt-server.wati.io/123456.
// Welke sjabloonnaam bij welk bericht hoort, staat in het beheerscherm onder Instellingen > WhatsApp.
// Stand (in het scherm te kiezen): uit = niets via WhatsApp; nagebootst = doen alsof (niets verstuurd, wel gelogd);
// echt = versturen. Zonder keuze in het scherm: echt zodra er gegevens zijn, zoals het altijd was.
import { waardenVan, standUitScherm, wisGeheimen, controleerBestemming, veiligVerzoek } from './koppelingen.js';
import { logAanroep } from './integraties/gedeeld.js';

const gegevens = () => waardenVan('wati');
const basis = () => String(gegevens().waarden.adres || '').trim().replace(/\/+$/, '');
const token = () => String(gegevens().waarden.token || '').trim().replace(/^Bearer\s+/i, '');
const kanaal = () => String(gegevens().waarden.kanaal || '').replace(/\D/g, '');

export const watiStand = () => standUitScherm('wati') || 'echt';
export const watiAan = () => { const s = watiStand(); return s === 'nagebootst' || (s === 'echt' && !!(basis() && token())); };

/** Verstuurt één sjabloon. Geeft { ok, status } terug; gooit nooit. `variabelen` is een object naam -> waarde. */
export async function stuurWati(naar, sjabloon, variabelen = {}, campagne = 'planner') {
  if (!watiAan()) return { ok: false, status: 'niet verzonden (WATI niet ingesteld)' };
  if (watiStand() === 'nagebootst') {
    await logAanroep({ dienst: 'wati', wat: 'stuurSjabloon', stand: 'nagebootst', uitkomst: 'gelukt', duur_ms: 0 });
    return { ok: true, status: 'nagebootst (niet echt verstuurd)' };
  }
  const parameters = Object.entries(variabelen).filter(([, v]) => v != null && v !== '').map(([name, value]) => ({ name, value: String(value) }));
  const v3 = !!kanaal();
  const url = v3 ? `${basis()}/api/ext/v3/messageTemplates/send` : `${basis()}/api/v2/sendTemplateMessage?whatsappNumber=${encodeURIComponent(naar)}`;
  const body = v3 ? { template_name: sjabloon, broadcast_name: campagne, channel_number: kanaal(), target: naar, parameters } : { template_name: sjabloon, broadcast_name: campagne, parameters };
  const uitScherm = gegevens().bron.adres === 'scherm';
  // Een melding van WATI kan van alles bevatten; nooit het token (en wat erop lijkt) in de status of het log.
  const schoon = t => wisGeheimen(t, 'wati', { patronen: false }).slice(0, 200);
  try {
    const verzoek = { method: 'POST', headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) };
    let r, tekst;
    if (uitScherm) {
      // Een adres uit het scherm: nagaan dat het niet naar het eigen netwerk wijst, en versturen naar precies het adres
      // dat is gecontroleerd (geen doorsturen, de naam wordt in dezelfde stap opgezocht).
      await controleerBestemming(url);
      r = await veiligVerzoek(url, verzoek);
      tekst = r.tekst;
    } else {
      r = await fetch(url, verzoek);
      tekst = await r.text();
    }
    let d = {};
    try { d = JSON.parse(tekst); } catch { /* geen JSON: de statuscode zegt genoeg */ }
    if (!r.ok) return { ok: false, status: schoon(`mislukt: WATI antwoordt ${r.status} ${String(d.info || d.message || d.error || tekst).slice(0, 120)}`.trim()) };
    // Een 200 betekent "aangenomen", niet "afgeleverd"; WATI meldt een onbekend nummer of sjabloon in het antwoord zelf.
    const ontvanger = Array.isArray(d.receivers) ? d.receivers[0] : null;
    const fout = d.result === false ? (d.info || d.error || 'geweigerd') : d.validWhatsAppNumber === false || ontvanger?.isValidWhatsAppNumber === false ? 'geen geldig WhatsApp-nummer' : ontvanger?.errors?.length ? JSON.stringify(ontvanger.errors).slice(0, 120) : null;
    return fout ? { ok: false, status: schoon(`mislukt: ${fout}`) } : { ok: true, status: 'verzonden' };
  } catch (e) {
    return { ok: false, status: schoon(`mislukt: ${e.message}`) };
  }
}
