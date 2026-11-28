// WhatsApp via WATI: de planner stuurt een goedgekeurd sjabloon (template message) met ingevulde variabelen.
// Instellen met WATI_API_URL en WATI_TOKEN (WATI: Connector > API). Twee smaken van de WATI-API worden ondersteund:
//  - met WATI_CHANNEL_NUMBER (jullie WhatsApp-nummer, alleen cijfers met landcode): de v3-aanroep, nummer van de klant in de body;
//  - zonder: de v2-aanroep op het adres met jullie tenant-id erin, bv. https://live-mt-server.wati.io/123456.
// Welke sjabloonnaam bij welk bericht hoort, staat in het beheerscherm onder Instellingen.
const basis = () => String(process.env.WATI_API_URL || '').trim().replace(/\/+$/, '');
const token = () => String(process.env.WATI_TOKEN || '').trim().replace(/^Bearer\s+/i, '');
const kanaal = () => String(process.env.WATI_CHANNEL_NUMBER || '').replace(/\D/g, '');

export const watiAan = () => !!(basis() && token());

/** Verstuurt één sjabloon. Geeft { ok, status } terug; gooit nooit. `variabelen` is een object naam -> waarde. */
export async function stuurWati(naar, sjabloon, variabelen = {}, campagne = 'planner') {
  if (!watiAan()) return { ok: false, status: 'niet verzonden (WATI niet ingesteld)' };
  const parameters = Object.entries(variabelen).filter(([, v]) => v != null && v !== '').map(([name, value]) => ({ name, value: String(value) }));
  const v3 = !!kanaal();
  const url = v3 ? `${basis()}/api/ext/v3/messageTemplates/send` : `${basis()}/api/v2/sendTemplateMessage?whatsappNumber=${encodeURIComponent(naar)}`;
  const body = v3 ? { template_name: sjabloon, broadcast_name: campagne, channel_number: kanaal(), target: naar, parameters } : { template_name: sjabloon, broadcast_name: campagne, parameters };
  try {
    const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    const tekst = await r.text();
    let d = {};
    try { d = JSON.parse(tekst); } catch { /* geen JSON: de statuscode zegt genoeg */ }
    if (!r.ok) return { ok: false, status: `mislukt: WATI antwoordt ${r.status} ${String(d.info || d.message || d.error || tekst).slice(0, 120)}`.trim() };
    // Een 200 betekent "aangenomen", niet "afgeleverd"; WATI meldt een onbekend nummer of sjabloon in het antwoord zelf.
    const ontvanger = Array.isArray(d.receivers) ? d.receivers[0] : null;
    const fout = d.result === false ? (d.info || d.error || 'geweigerd') : d.validWhatsAppNumber === false || ontvanger?.isValidWhatsAppNumber === false ? 'geen geldig WhatsApp-nummer' : ontvanger?.errors?.length ? JSON.stringify(ontvanger.errors).slice(0, 120) : null;
    return fout ? { ok: false, status: `mislukt: ${fout}`.slice(0, 200) } : { ok: true, status: 'verzonden' };
  } catch (e) {
    return { ok: false, status: `mislukt: ${e.message}`.slice(0, 200) };
  }
}
