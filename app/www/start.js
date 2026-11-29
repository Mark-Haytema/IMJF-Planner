// Startscherm van de app: adres van de planner vragen, controleren, bewaren en doorgaan naar <adres>/monteur.
//
// Deze pagina staat in de app zelf (capacitor://localhost). Na het doorgaan draait de monteur-pagina van de server
// in hetzelfde venster; de Capacitor-brug (window.Capacitor, de plug-ins) blijft daar beschikbaar omdat iOS die bij
// elke pagina in dit venster opnieuw inspuit. Zie LEESMIJ.md, "Hoe het werkt".
//
// In een gewone browser (zonder de app) werkt deze pagina ook, met localStorage en fetch; dat is alleen om te testen.
(function () {
  'use strict';

  const WACHT_MS = 2000;        // zo lang blijft bij het starten de knop "Ander adres" minstens in beeld
  const TIJDSLIMIET_MS = 8000;  // zo lang wachten we op antwoord van de planner
  const SLEUTEL = 'planner_adres';
  const PAD = '/monteur';

  const cap = window.Capacitor;
  const inApp = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() && typeof cap.nativePromise === 'function');
  const el = id => document.getElementById(id);

  // ---- Bewaren ---------------------------------------------------------------------------------------------------
  // In de app via de plug-in Preferences (de instellingen van iOS zelf, die blijven staan); in de browser localStorage.
  async function leesAdres() {
    if (inApp) {
      try { const r = await cap.nativePromise('Preferences', 'get', { key: SLEUTEL }); if (r && r.value) return r.value; }
      catch (e) { console.warn('Adres lezen uit de instellingen lukt niet:', e); }
    }
    try { return localStorage.getItem(SLEUTEL) || null; } catch { return null; }
  }
  async function bewaarAdres(adres) {
    try { localStorage.setItem(SLEUTEL, adres); } catch { /* geen opslag beschikbaar */ }
    if (inApp) {
      try { await cap.nativePromise('Preferences', 'set', { key: SLEUTEL, value: adres }); }
      catch (e) { console.warn('Adres bewaren in de instellingen lukt niet:', e); }
    }
  }

  // ---- Adres opschonen -------------------------------------------------------------------------------------------
  // Lokale adressen (alleen om te testen) mogen zonder https; al het andere gaat altijd over https.
  function isLokaal(host) {
    host = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
    return host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.localhost')
      || /^127\.\d+\.\d+\.\d+$/.test(host) || /^10\.\d+\.\d+\.\d+$/.test(host) || /^192\.168\.\d+\.\d+$/.test(host)
      || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host);
  }
  // Geeft { adres: 'https://plan.voorbeeld.nl' } of { fout: '...' }.
  function maakAdres(invoer) {
    let tekst = String(invoer || '').trim().replace(/\s+/g, '');
    if (!tekst) return { fout: 'Vul het adres van de planner in.' };
    const ongeldig = { fout: 'Dit is geen geldig adres. Vul bijvoorbeeld plan.ikmaakjefiets.nl in.' };
    const metSchema = /^[a-z][a-z0-9+.-]*:\/\//i.test(tekst);
    let url;
    try { url = new URL(metSchema ? tekst : 'https://' + tekst); } catch { return ongeldig; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ongeldig;
    if (url.username || url.password) return ongeldig;
    const lokaal = isLokaal(url.hostname);
    if (!lokaal && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return ongeldig;
    // Zonder "http(s)://" ervoor: lokaal wordt http, de rest https. Een niet-lokaal http-adres wordt https.
    if (lokaal && !metSchema) url.protocol = 'http:';
    if (!lokaal) url.protocol = 'https:';
    return { adres: url.origin };
  }
  const hostVan = adres => { try { return new URL(adres).host; } catch { return adres; } };

  // ---- Controleren -----------------------------------------------------------------------------------------------
  // Haalt JSON op. In de app via CapacitorHttp (iOS doet de aanvraag, dus de server hoeft geen CORS-kop te sturen);
  // in de browser met fetch. Geeft { status, data } of gooit bij geen verbinding.
  function metTijdslimiet(belofte, ms) {
    return Promise.race([belofte, new Promise((_, nee) => setTimeout(() => nee(new Error('tijdslimiet')), ms))]);
  }
  async function haalJson(url) {
    if (inApp) {
      const r = await metTijdslimiet(cap.nativePromise('CapacitorHttp', 'request', {
        url, method: 'GET', headers: { Accept: 'application/json' }, responseType: 'json',
        connectTimeout: TIJDSLIMIET_MS, readTimeout: TIJDSLIMIET_MS,
      }), TIJDSLIMIET_MS + 2000);
      let data = r ? r.data : null;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
      return { status: r ? r.status : 0, data };
    }
    const stop = new AbortController();
    const klok = setTimeout(() => stop.abort(), TIJDSLIMIET_MS);
    try {
      const r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: stop.signal, headers: { Accept: 'application/json' } });
      let data = null;
      try { data = await r.json(); } catch { /* geen JSON: dan is dit geen planner */ }
      return { status: r.status, data };
    } finally { clearTimeout(klok); }
  }
  // Uitkomst: 'ok', 'geen-verbinding' of 'geen-planner'. Met grondig=true wordt ook /api/merk gevraagd (bij het instellen).
  async function controleer(adres, grondig) {
    let gezond;
    try { gezond = await haalJson(adres + '/gezond'); } catch { return 'geen-verbinding'; }
    if (gezond.status >= 500 && !(gezond.data && typeof gezond.data === 'object')) return 'geen-verbinding';
    if (gezond.status !== 200 || !gezond.data || gezond.data.ok !== true) return 'geen-planner';
    if (grondig) {
      let merk;
      try { merk = await haalJson(adres + '/api/merk'); } catch { return 'geen-verbinding'; }
      if (merk.status !== 200 || !merk.data || typeof merk.data !== 'object' || !('naam' in merk.data)) return 'geen-planner';
    }
    return 'ok';
  }

  // ---- Schermen --------------------------------------------------------------------------------------------------
  let adres = null;      // het bewaarde adres
  let beurt = 0;         // elke nieuwe poging krijgt een nummer, zodat een afgebroken poging niets meer doet
  function toon(naam) {
    for (const s of ['laden', 'adres', 'geen']) el('scherm-' + s).hidden = s !== naam;
    window.scrollTo(0, 0);
  }
  function gaDoor() {
    // replace: de terugknop of een veeg terug komt niet weer op dit startscherm uit
    location.replace(adres + PAD);
  }

  // Starten met een bewaard adres. Met wachten=true blijft "Ander adres" minstens WACHT_MS in beeld.
  async function verbind(wachten) {
    const mijnBeurt = ++beurt;
    el('laden-host').textContent = hostVan(adres);
    toon('laden');
    const begin = Date.now();
    const uitkomst = await controleer(adres, false);
    if (mijnBeurt !== beurt) return;
    if (uitkomst === 'ok') {
      const rest = wachten ? WACHT_MS - (Date.now() - begin) : 0;
      if (rest > 0) await new Promise(ok => setTimeout(ok, rest));
      if (mijnBeurt !== beurt) return;
      gaDoor();
      return;
    }
    toonGeenVerbinding(uitkomst);
  }
  function toonGeenVerbinding(uitkomst) {
    beurt++;
    el('geen-tekst').textContent = uitkomst === 'geen-planner'
      ? `Op ${hostVan(adres)} reageert de planner niet zoals verwacht. Probeer het zo nog eens, of vraag kantoor of het adres nog klopt.`
      : `De planner op ${hostVan(adres)} is nu niet bereikbaar. Controleer je bereik en probeer het opnieuw.`;
    toon('geen');
    el('knop-opnieuw').focus({ preventScroll: true });
  }
  function toonAdres() {
    beurt++;
    const veld = el('adres-veld');
    veld.value = adres ? hostVan(adres) : '';
    el('adres-fout').hidden = true;
    el('knop-terug').hidden = !adres;
    toon('adres');
    // Bij de eerste start meteen het toetsenbord klaarzetten; iOS staat dat alleen toe als de app dat toelaat.
    if (!adres) setTimeout(() => { try { veld.focus({ preventScroll: true }); } catch { /* mag niet, dan niet */ } }, 300);
  }
  function meldFout(tekst) {
    const vak = el('adres-fout');
    vak.textContent = tekst;
    vak.hidden = false;
  }

  el('adres-formulier').addEventListener('submit', async e => {
    e.preventDefault();
    const knop = el('knop-verbinden');
    if (knop.disabled) return;
    const gemaakt = maakAdres(el('adres-veld').value);
    if (gemaakt.fout) { meldFout(gemaakt.fout); return; }
    const mijnBeurt = ++beurt;
    el('adres-fout').hidden = true;
    knop.disabled = true;
    knop.textContent = 'Controleren…';
    const uitkomst = await controleer(gemaakt.adres, true);
    knop.disabled = false;
    knop.textContent = 'Verbinden';
    if (mijnBeurt !== beurt) return;
    if (uitkomst === 'geen-verbinding') { meldFout(`Geen verbinding met ${hostVan(gemaakt.adres)}. Controleer het adres en je bereik.`); return; }
    if (uitkomst === 'geen-planner') { meldFout(`Op ${hostVan(gemaakt.adres)} is geen planner gevonden. Controleer het adres.`); return; }
    adres = gemaakt.adres;
    await bewaarAdres(adres);
    el('laden-host').textContent = hostVan(adres);
    toon('laden');
    gaDoor();
  });
  el('knop-terug').addEventListener('click', () => verbind(false));
  el('knop-ander-1').addEventListener('click', toonAdres);
  el('knop-ander-2').addEventListener('click', toonAdres);
  el('knop-opnieuw').addEventListener('click', () => verbind(false));

  // ---- Begin -----------------------------------------------------------------------------------------------------
  // Via #geen-verbinding komt de app hier als een pagina van de planner niet laadde (zie geen-verbinding.html).
  // Dan proberen we het meteen opnieuw; lukt dat een paar keer achter elkaar niet, dan blijft de melding staan.
  function teVaakMislukt() {
    try {
      const nu = Date.now();
      const eerder = JSON.parse(sessionStorage.getItem('mislukt') || '[]').filter(t => nu - t < 30000);
      eerder.push(nu);
      sessionStorage.setItem('mislukt', JSON.stringify(eerder));
      return eerder.length > 2;
    } catch { return true; }
  }
  async function begin() {
    adres = await leesAdres();
    const doel = location.hash;
    if (doel) { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* niet erg */ } }
    if (!adres || doel === '#adres') { toonAdres(); return; }
    if (doel === '#geen-verbinding') {
      if (teVaakMislukt()) { toonGeenVerbinding('geen-verbinding'); return; }
      verbind(false);
      return;
    }
    verbind(true);
  }
  // Komt de pagina uit het geheugen van de browser terug (bijvoorbeeld na "vorige"), begin dan opnieuw.
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  // Zodra er weer bereik is en de melding "geen verbinding" staat er nog: zelf opnieuw proberen.
  window.addEventListener('online', () => { if (adres && !el('scherm-geen').hidden) verbind(false); });

  // Voor de controle in de browser (app/controle/): de zuivere functies zijn van buitenaf aan te roepen.
  window.imjfStart = { maakAdres, isLokaal };
  begin();
})();
