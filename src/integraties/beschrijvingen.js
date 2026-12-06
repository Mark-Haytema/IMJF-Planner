// De koppelingen die kantoor bij Instellingen > Koppelingen invult: per dienst één beschrijving.
//
// Een dienst toevoegen (later: Pay.nl, Plug&Pay, GA4) is één blok hieronder, zonder verbouwing elders:
//   dienst       vaste naam (ook de naam in INTEGRATIE_<DIENST> en in integraties/gedeeld.js)
//   naam, wat    voor het scherm: hoe de dienst heet en waarvoor IkMaakJeFiets hem gebruikt
//   nu_al        één regel: wat de koppeling nu al doet en wat nog niet (eerlijk)
//   echt_gebouwd of de stand 'echt' iets doet; zo niet, dan is 'echt' in het scherm niet te kiezen
//   velden       [{ naam, label, geheim, verplicht, soort ('adres' | 'tekst' | 'getal' | 'telefoon' | 'keuze'), vast, standaard,
//                   omgeving: naam van de omgevingsvariabele die als vangnet geldt, voorbeeld, hulp }]
//                geheim: versleuteld bewaard (src/geheimen.js) en nooit terug naar de browser.
//                na_test: hoeft niet ingevuld om te testen; de test geeft de keuzes (administratie, winkel).
//                vast: het adres staat vast (alleen in de testopstelling aan te passen, zie src/koppelingen.js).
//   test         async ({ waarden, haal }) -> { ok, melding, code?, extra? }  alleen leesverzoeken, geen klantgegevens.
//                `haal(url, opties)` (src/koppelingen.js) controleert het adres, houdt de tijdslimiet aan en gooit bij een
//                fout een melding in gewone taal. `code` 'geweigerd' betekent: de sleutel klopt niet.
//   test_uitleg  één zin onder de knop: wat de test doet
//
// Waar de gegevens vandaan komen (scherm, omgeving van de server), de opslag en de test zelf: src/koppelingen.js.

/** Een fout bij het testen met een melding die zo op het scherm kan. */
export class TestFout extends Error {
  constructor(melding, code = 'fout') { super(melding); this.code = code; }
}

const lijst = d => (Array.isArray(d) ? d : []);

export const BESCHRIJVINGEN = {
  wati: {
    naam: 'WhatsApp (WATI)',
    wat: 'Stuurt klanten automatisch een WhatsApp-bericht (uitnodiging, bevestiging, monteur onderweg) via een goedgekeurd sjabloon in WATI.',
    nu_al: 'Werkt: berichten versturen loopt via deze gegevens. Welk sjabloon bij welk bericht hoort, kies je bij WhatsApp.',
    echt_gebouwd: true,
    velden: [
      { naam: 'adres', label: 'API-adres', soort: 'adres', verplicht: true, omgeving: 'WATI_API_URL', voorbeeld: 'https://live-mt-server.wati.io/123456',
        hulp: 'Staat in WATI onder Connector > API, met jullie nummer (tenant) erachter. Wijzig je dit adres, vul dan ook het token opnieuw in.' },
      { naam: 'token', label: 'API-token', geheim: true, verplicht: true, omgeving: 'WATI_TOKEN', hulp: 'Het lange token uit WATI (Connector > API), zonder "Bearer" ervoor.' },
      { naam: 'kanaal', label: 'Jullie WhatsApp-nummer (kanaal)', soort: 'telefoon', omgeving: 'WATI_CHANNEL_NUMBER', voorbeeld: '31201234567',
        hulp: 'Alleen cijfers met landcode. Ingevuld: de nieuwe manier van versturen (v3). Leeg: de oude (v2).' },
    ],
    test_uitleg: 'Vraagt de lijst met sjablonen op. Er wordt niets verstuurd.',
    async test({ waarden, haal }) {
      const basis = waarden.adres.replace(/\/+$/, '');
      const kop = { Authorization: `Bearer ${waarden.token}`, Accept: 'application/json' };
      let r = await haal(`${basis}/api/ext/v3/messageTemplates?page_number=1&page_size=100`, { headers: kop, mag404: true });
      if (r.status === 404) r = await haal(`${basis}/api/v1/getMessageTemplates`, { headers: kop });
      const sjablonen = lijst(r.json?.messageTemplates ?? r.json?.message_templates ?? r.json?.templates ?? r.json?.data ?? r.json);
      const goed = sjablonen.filter(s => /approved|goedgekeurd/i.test(String(s?.status ?? 'approved')))
        .map(s => String(s?.elementName ?? s?.element_name ?? s?.name ?? s?.template_name ?? '')).filter(n => /^[a-z0-9_]{1,80}$/.test(n)); // het formaat van WATI; niets anders komt in het scherm of de database
      const namen = [...new Set(goed)].sort().slice(0, 100);
      return { ok: true, melding: namen.length ? `Werkt: ${namen.length} goedgekeurde ${namen.length === 1 ? 'sjabloon' : 'sjablonen'} gevonden.` : 'Werkt: de sleutel is goed, maar er zijn nog geen goedgekeurde sjablonen.', extra: { sjablonen: namen } };
    },
  },

  moneybird: {
    naam: 'Moneybird',
    wat: 'De boekhouding: contacten, facturen en betalingen.',
    nu_al: 'Nu: sleutel bewaren en de verbinding testen. Facturen vastleggen vanuit de planner volgt; tot dan doet het oude portaal dat.',
    echt_gebouwd: false,
    velden: [
      { naam: 'adres', label: 'API-adres', soort: 'adres', verplicht: true, vast: true, standaard: 'https://moneybird.com/api/v2' },
      { naam: 'token', label: 'API-token', geheim: true, verplicht: true, omgeving: 'MONEYBIRD_ACCESS_TOKEN',
        hulp: 'Maak in Moneybird een persoonlijk API-token (Instellingen > Ontwikkelaars). Alleen-lezen is voor de test genoeg.' },
      { naam: 'administratie_id', label: 'Administratie', soort: 'keuze', verplicht: true, na_test: true, omgeving: 'MONEYBIRD_ADMINISTRATION_ID',
        hulp: 'Na een geslaagde test kies je hier de administratie van IkMaakJeFiets.' },
    ],
    test_uitleg: 'Vraagt de lijst met administraties op. Er wordt niets gewijzigd.',
    async test({ waarden, haal }) {
      const r = await haal(`${waarden.adres.replace(/\/+$/, '')}/administrations.json`, { headers: { Authorization: `Bearer ${waarden.token}`, Accept: 'application/json' } });
      const administraties = lijst(r.json).map(a => ({ id: String(a?.id ?? '').slice(0, 40), naam: String(a?.name ?? a?.naam ?? '').slice(0, 120) })).filter(a => /^[A-Za-z0-9_-]{1,40}$/.test(a.id)).slice(0, 50);
      if (!administraties.length) return { ok: false, melding: 'De sleutel werkt, maar er is geen administratie bij gevonden.', extra: { administraties } };
      const gekozen = waarden.administratie_id ? administraties.find(a => a.id === waarden.administratie_id) : null;
      if (waarden.administratie_id && !gekozen) return { ok: false, code: 'keuze', melding: `De sleutel werkt, maar de gekozen administratie hoort er niet bij. Kies een van de ${administraties.length} gevonden administraties.`, extra: { administraties } };
      if (gekozen) return { ok: true, melding: `Werkt: administratie ${gekozen.naam || gekozen.id} gevonden.`, extra: { administraties } };
      return { ok: true, melding: `Werkt: ${administraties.length === 1 ? `administratie ${administraties[0].naam || administraties[0].id}` : `${administraties.length} administraties`} gevonden. Kies hieronder de administratie en sla op.`, extra: { administraties } };
    },
  },

  aircall: {
    naam: 'Aircall',
    wat: 'De telefooncentrale: wie belt er, en de klantgegevens bij een gesprek.',
    nu_al: 'Nu: sleutel bewaren en de verbinding testen. De beller herkennen in Aircall zelf volgt.',
    echt_gebouwd: false,
    velden: [
      { naam: 'adres', label: 'API-adres', soort: 'adres', verplicht: true, vast: true, standaard: 'https://api.aircall.io/v1' },
      { naam: 'api_id', label: 'API-id', geheim: true, verplicht: true, omgeving: 'AIRCALL_API_ID', hulp: 'In Aircall: Integrations > API Keys. Het id en het token horen bij elkaar.' },
      { naam: 'api_token', label: 'API-token', geheim: true, verplicht: true, omgeving: 'AIRCALL_API_TOKEN' },
    ],
    test_uitleg: 'Stuurt het ping-verzoek van Aircall. Er wordt niets gewijzigd.',
    async test({ waarden, haal }) {
      const basic = Buffer.from(`${waarden.api_id}:${waarden.api_token}`).toString('base64');
      const r = await haal(`${waarden.adres.replace(/\/+$/, '')}/ping`, { headers: { Authorization: `Basic ${basic}`, Accept: 'application/json' } });
      if (String(r.json?.ping ?? '').toLowerCase() !== 'pong') throw new TestFout('Onverwacht antwoord van Aircall (geen "pong").');
      return { ok: true, melding: 'Werkt: Aircall antwoordt.' };
    },
  },

  wilmar: {
    naam: 'Wilmar',
    wat: 'De werkplaatssoftware: werkorders, de status per fiets en de facturen.',
    nu_al: 'Nu: sleutel bewaren en de verbinding testen. Werkorders maken en de status ophalen volgt.',
    echt_gebouwd: false,
    // Wilmar Api v2 (OpenAPI 3.0.4, https://api.v2.wilmarinfo.nl/swagger/v1/swagger.json). Aanmelden: POST /api/v1/Account met
    // { apiKey, password } geeft { accessToken, accessTokenExpiresUtc, refreshToken, refreshTokenExpiresUtc }; daarna de kopregel
    // Authorization met dat token. Bijna elk verzoek vraagt OrganisationId en BranchId; /api/v1/Stores/all niet.
    // Voor later (nog niet gebouwd): POST /api/v1/Repairs/create, GET /api/v1/Repairs/{id}, PATCH /api/v1/Repairs/{id}/status,
    // GET /api/v1/RepairStatuses, GET/POST /api/v1/Customers, WebhookSubscriptions, POST /api/v1/Account/refresh.
    velden: [
      { naam: 'adres', label: 'API-adres', soort: 'adres', verplicht: true, vast: true, standaard: 'https://api.v2.wilmarinfo.nl' },
      { naam: 'api_key', label: 'API-sleutel', geheim: true, verplicht: true, omgeving: 'WILMAR_API_KEY', hulp: 'De API-sleutel die Wilmar voor de koppeling heeft gegeven.' },
      { naam: 'wachtwoord', label: 'API-wachtwoord', geheim: true, verplicht: true, omgeving: 'WILMAR_PASSWORD', hulp: 'Het wachtwoord dat bij de API-sleutel hoort.' },
      { naam: 'organisatie_id', label: 'Organisatie-id', soort: 'getal', verplicht: true, na_test: true, omgeving: 'WILMAR_ORG_ID', hulp: 'Na een geslaagde test kies je hieronder de winkel; dit vult zich dan vanzelf.' },
      { naam: 'filiaal_id', label: 'Filiaal-id', soort: 'getal', verplicht: true, na_test: true, omgeving: 'WILMAR_BRANCH_ID', hulp: 'Het filiaal (vestiging) in Wilmar.' },
    ],
    test_uitleg: 'Logt in bij Wilmar en vraagt de winkels op waar deze sleutel bij mag. Er wordt niets gewijzigd.',
    async test({ waarden, haal }) {
      const basis = waarden.adres.replace(/\/+$/, '');
      // Inloggen is een POST, maar wijzigt niets: het geeft alleen een toegangsbewijs. Dat bewijs blijft binnen deze test
      // (niet in de database, niet in het log).
      const login = await haal(`${basis}/api/v1/Account`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ apiKey: waarden.api_key, password: waarden.wachtwoord }) });
      const bewijs = login.json?.accessToken;
      if (!bewijs || typeof bewijs !== 'string') throw new TestFout('Wilmar gaf bij het inloggen geen toegangsbewijs terug.', 'geweigerd');
      const kop = { Authorization: `Bearer ${bewijs}`, Accept: 'application/json' };
      const r = await haal(`${basis}/api/v1/Stores/all`, { headers: kop, mag403: true });
      if (r.status === 403) {
        // De lijst vraagt een extra recht ("Multiple organisation databases"). Dan met de ingevulde organisatie en filiaal proberen.
        if (!waarden.organisatie_id || !waarden.filiaal_id) return { ok: false, code: 'keuze', melding: 'Inloggen werkt, maar deze sleutel mag de lijst met winkels niet opvragen. Vul organisatie-id en filiaal-id zelf in en test opnieuw.' };
        const p = new URLSearchParams({ OrganisationId: waarden.organisatie_id, BranchId: waarden.filiaal_id });
        await haal(`${basis}/api/v1/RepairStatuses?${p}`, { headers: kop });
        return { ok: true, melding: `Werkt: ingelogd bij Wilmar, organisatie ${waarden.organisatie_id} filiaal ${waarden.filiaal_id} gevonden.` };
      }
      const winkels = lijst(r.json).map(w => ({ organisatie_id: String(w?.organisationId ?? ''), filiaal_id: String(w?.branchId ?? ''), naam: String(w?.name ?? '').slice(0, 120), plaats: String(w?.city ?? '').slice(0, 80) }))
        .filter(w => /^\d{1,12}$/.test(w.organisatie_id) && /^\d{1,12}$/.test(w.filiaal_id)).slice(0, 100);
      if (!winkels.length) return { ok: false, melding: 'Inloggen werkt, maar er is geen winkel bij deze sleutel gevonden.', extra: { winkels } };
      const naam = w => [w.naam || `organisatie ${w.organisatie_id}`, w.plaats].filter(Boolean).join(', ');
      if (waarden.organisatie_id && waarden.filiaal_id) {
        const gekozen = winkels.find(w => w.organisatie_id === waarden.organisatie_id && w.filiaal_id === waarden.filiaal_id);
        if (!gekozen) return { ok: false, code: 'keuze', melding: `Inloggen werkt, maar de gekozen organisatie en filiaal horen niet bij deze sleutel. Kies een van de ${winkels.length} winkels.`, extra: { winkels } };
        return { ok: true, melding: `Werkt: ingelogd bij Wilmar, winkel ${naam(gekozen)} gevonden.`, extra: { winkels } };
      }
      return { ok: true, melding: `Werkt: ingelogd bij Wilmar, ${winkels.length === 1 ? `winkel ${naam(winkels[0])}` : `${winkels.length} winkels`} gevonden. Kies hieronder de winkel en sla op.`, extra: { winkels } };
    },
  },

  claude: {
    naam: 'Claude (Anthropic)',
    wat: 'Bepaalt welke regio op welke dag een rit krijgt, op basis van het aantal aanvragen per regio (dynamisch plannen).',
    nu_al: 'Werkt. Er gaan alleen aantallen per regio en de vrije dagen heen (monteurs als nummer), geen namen of adressen. Valt de dienst uit, dan beslist de planner zelf met ingebouwde regels.',
    echt_gebouwd: true,
    // De aanroep zelf staat in src/integraties/claude.js. De stand staat standaard op echt zodra er een sleutel is (src/koppelingen.js, standVan).
    velden: [
      { naam: 'adres', label: 'API-adres', soort: 'adres', verplicht: true, vast: true, standaard: 'https://api.anthropic.com' },
      { naam: 'sleutel', label: 'API-sleutel', geheim: true, verplicht: true, omgeving: 'ANTHROPIC_API_KEY',
        hulp: 'Maak een API-sleutel in de Claude Console (platform.claude.com, API keys) en plak hem hier.' },
      { naam: 'model', label: 'Model', soort: 'tekst', omgeving: 'CLAUDE_MODEL', voorbeeld: 'claude-opus-5-5',
        hulp: 'Leeg laten: claude-opus-5-5.' },
    ],
    test_uitleg: 'Vraagt bij Anthropic op of het gekozen model bestaat. Er wordt niets verstuurd dat geld kost.',
    async test({ waarden }) {
      // Dynamisch geladen: claude.js gebruikt koppelingen.js, en koppelingen.js laadt dit bestand.
      const { testVerbinding } = await import('./claude.js');
      return testVerbinding(waarden);
    },
  },
};

/** De diensten in de volgorde van het scherm. */
export const KOPPELBARE_DIENSTEN = Object.keys(BESCHRIJVINGEN);
