// Controle van het startscherm van de app (app/www) in Chromium op telefoonformaat, tegen een draaiende planner.
//
//   node controle/startscherm.cjs [adres van de planner] [map voor schermafbeeldingen]
//   standaard: http://localhost:3000 en controle/uitvoer/
//
// Let op wat dit wel en niet test. Wel: de webkant van het startscherm (adres invullen, controleren, bewaren,
// doorgaan naar /monteur, fout adres, geen verbinding, ander adres). Niet: de app zelf. Er is hier geen iPhone en
// geen Capacitor; in ronde 2 wordt de brug nagebootst (een namaak-window.Capacitor waarvan de aanroepen door dit
// script worden beantwoord). Of de echte brug op de pagina van de server werkt, blijkt pas op een iPhone.
//
// Nodig: Playwright met Chromium (npm install --no-save playwright && npx playwright install chromium).
const http = require('http');
const fs = require('fs');
const path = require('path');

const PLANNER = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const UIT = path.resolve(process.argv[3] || path.join(__dirname, 'uitvoer'));
const WWW = path.resolve(__dirname, '..', 'www');
const DOOD = 'http://localhost:3998';   // hier luistert niets: staat voor "geen verbinding"

function laadPlaywright() {
  try { return require('playwright'); } catch { /* verder zoeken */ }
  try { return require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright'); } catch { /* niet gevonden */ }
  console.error('Playwright ontbreekt. Draai:  npm install --no-save playwright && npx playwright install chromium');
  process.exit(1);
}

const soorten = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };
function serveer() {
  return new Promise(klaar => {
    const server = http.createServer((req, res) => {
      const pad = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const bestand = path.join(WWW, pad === '/' ? 'index.html' : pad);
      if (!bestand.startsWith(WWW) || !fs.existsSync(bestand) || fs.statSync(bestand).isDirectory()) { res.writeHead(404, { 'Content-Type': 'text/html' }); res.end('<h1>404</h1>'); return; }
      res.writeHead(200, { 'Content-Type': soorten[path.extname(bestand)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(bestand));
    });
    server.listen(0, '127.0.0.1', () => klaar(server));
  });
}

let goed = 0, fout = 0;
function check(wat, klopt, extra) {
  if (klopt) { goed++; console.log('  goed  ' + wat); }
  else { fout++; console.log('  FOUT  ' + wat + (extra ? '  -> ' + extra : '')); }
}

(async () => {
  fs.mkdirSync(UIT, { recursive: true });
  const { chromium } = laadPlaywright();
  const server = await serveer();
  const APP = `http://localhost:${server.address().port}`;   // staat voor capacitor://localhost
  const browser = await chromium.launch();
  const telefoon = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'nl-NL',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 IMJFMonteurApp' };
  const zichtbaar = async (p, id) => p.evaluate(i => !document.getElementById(i).hidden, id);
  const foto = (p, naam) => p.screenshot({ path: path.join(UIT, naam) });

  // ================= Ronde 1: gewone browser (fetch en localStorage) =================
  // De browser staat een aanvraag van het startscherm naar de planner alleen toe met een CORS-kop. De planner stuurt die
  // niet (en dat hoeft in de app ook niet). Daarom zet deze ronde de kop er onderweg bij; de aanvraag zelf gaat echt
  // naar de planner.
  console.log('\nRonde 1: startscherm in de browser');
  {
    const ctx = await browser.newContext(telefoon);
    await ctx.route(u => u.origin === PLANNER && (u.pathname === '/gezond' || u.pathname === '/api/merk'), async route => {
      if (route.request().resourceType() === 'document') return route.continue();
      const antwoord = await route.fetch();
      await route.fulfill({ response: antwoord, headers: { ...antwoord.headers(), 'access-control-allow-origin': '*' } });
    });
    const p = await ctx.newPage();
    await p.goto(APP + '/index.html');
    await p.waitForSelector('#scherm-adres:not([hidden])');
    check('eerste start toont het adresscherm', true);
    check('knop "Terug" is er nog niet', await p.evaluate(() => document.getElementById('knop-terug').hidden));
    await p.waitForTimeout(400);
    await foto(p, '1-eerste-start.png');

    // De zuivere functie die het adres opschoont
    const gevallen = [
      ['plan.ikmaakjefiets.nl', 'https://plan.ikmaakjefiets.nl'], [' Plan.IkMaakJeFiets.nl/monteur ', 'https://plan.ikmaakjefiets.nl'],
      ['https://plan.ikmaakjefiets.nl/', 'https://plan.ikmaakjefiets.nl'], ['http://plan.ikmaakjefiets.nl', 'https://plan.ikmaakjefiets.nl'],
      ['plan.ikmaakjefiets.nl:8443', 'https://plan.ikmaakjefiets.nl:8443'], ['localhost:3000', 'http://localhost:3000'],
      ['192.168.1.20:3000', 'http://192.168.1.20:3000'], ['https://192.168.1.20', 'https://192.168.1.20'], ['mac-van-mark.local:3000', 'http://mac-van-mark.local:3000'],
      ['', null], ['geen adres', null], ['planner', null], ['ftp://plan.ikmaakjefiets.nl', null], ['javascript:alert(1)', null], ['mark:geheim@plan.ikmaakjefiets.nl', null], ['8.8.8.8', 'https://8.8.8.8'],
    ];
    for (const [invoer, verwacht] of gevallen) {
      const uit = await p.evaluate(i => window.imjfStart.maakAdres(i), invoer);
      check(`adres "${invoer}" wordt ${verwacht || 'geweigerd'}`, (uit.adres || null) === verwacht, JSON.stringify(uit));
    }

    // Ongeldige invoer
    await p.fill('#adres-veld', 'dit is geen adres');
    await p.click('#knop-verbinden');
    await p.waitForSelector('#adres-fout:not([hidden])');
    check('ongeldige invoer geeft een melding', (await p.textContent('#adres-fout')).includes('geen geldig adres'));

    // Adres waar niets luistert
    await p.fill('#adres-veld', DOOD.replace('http://', ''));
    await p.click('#knop-verbinden');
    await p.waitForFunction(() => /Geen verbinding/.test(document.getElementById('adres-fout').textContent));
    check('adres waar niets draait: "Geen verbinding met ..."', true);
    await foto(p, '2-fout-adres-geen-verbinding.png');

    // Adres waar wel iets draait, maar geen planner (de proefserver van dit script zelf)
    await p.fill('#adres-veld', APP.replace('http://', ''));
    await p.click('#knop-verbinden');
    await p.waitForFunction(() => /geen planner gevonden/.test(document.getElementById('adres-fout').textContent));
    check('adres zonder planner: "geen planner gevonden"', true);
    await foto(p, '3-fout-adres-geen-planner.png');

    // Het goede adres
    await p.fill('#adres-veld', PLANNER.replace('http://', ''));
    await Promise.all([p.waitForURL(PLANNER + '/monteur'), p.click('#knop-verbinden')]);
    await p.waitForSelector('#app h1, #app .kaart');
    check('goed adres: door naar ' + PLANNER + '/monteur', p.url() === PLANNER + '/monteur');
    await p.waitForTimeout(800);
    await foto(p, '4-monteur-pagina-na-doorgaan.png');

    // Volgende start: kort het laadscherm met "Ander adres", daarna vanzelf door
    const begin = Date.now();
    await p.goto(APP + '/index.html');
    await p.waitForSelector('#scherm-laden:not([hidden])');
    check('volgende start: laadscherm met het adres', (await p.textContent('#laden-host')) === new URL(PLANNER).host);
    await p.waitForTimeout(500);
    await foto(p, '5-volgende-start-verbinden.png');
    await p.waitForURL(PLANNER + '/monteur');
    const duur = Date.now() - begin;
    check(`volgende start: na ongeveer twee seconden vanzelf door (${duur} ms)`, duur >= 1900 && duur < 5000);

    // "Ander adres" binnen die twee seconden
    await p.goto(APP + '/index.html');
    await p.click('#knop-ander-1');
    check('"Ander adres" opent het adresscherm', await zichtbaar(p, 'scherm-adres'));
    check('het veld is vooringevuld met het huidige adres', (await p.inputValue('#adres-veld')) === new URL(PLANNER).host);
    check('knop "Terug" is er nu wel', !(await p.evaluate(() => document.getElementById('knop-terug').hidden)));
    await p.waitForTimeout(2500);
    check('na "Ander adres" gaat de app niet alsnog vanzelf door', p.url().startsWith(APP));
    await foto(p, '6-ander-adres.png');
    await Promise.all([p.waitForURL(PLANNER + '/monteur'), p.click('#knop-terug')]);
    check('"Terug" gaat met het oude adres verder', true);

    // Geen verbinding bij het starten: het bewaarde adres is onbereikbaar
    await p.goto(APP + '/index.html#adres');
    await p.evaluate(a => localStorage.setItem('planner_adres', a), DOOD);
    await p.goto(APP + '/index.html');
    await p.waitForSelector('#scherm-geen:not([hidden])');
    check('geen verbinding bij het starten: melding met "Opnieuw proberen"', (await p.textContent('#knop-opnieuw')).trim() === 'Opnieuw proberen');
    await p.waitForTimeout(300);
    await foto(p, '7-geen-verbinding.png');
    await p.click('#knop-opnieuw');
    await p.waitForSelector('#scherm-geen:not([hidden])');
    check('"Opnieuw proberen" zonder verbinding: de melding blijft', true);
    await p.evaluate(a => localStorage.setItem('planner_adres', a), PLANNER);
    await p.evaluate(() => location.reload());
    await p.waitForURL(PLANNER + '/monteur');
    check('is de planner er weer, dan gaat de app door', true);

    // De pagina die Capacitor laadt als een pagina van de planner niet laadt
    const t = Date.now();
    await p.goto(APP + '/geen-verbinding.html');
    await p.waitForURL(PLANNER + '/monteur');
    check(`geen-verbinding.html probeert het meteen opnieuw, zonder twee seconden wachten (${Date.now() - t} ms)`, Date.now() - t < 1900);
    await p.goto(APP + '/index.html#adres');
    await p.evaluate(a => localStorage.setItem('planner_adres', a), DOOD);
    await p.goto(APP + '/geen-verbinding.html');
    await p.waitForSelector('#scherm-geen:not([hidden])');
    check('geen-verbinding.html zonder verbinding: de melding', true);
    await ctx.close();
  }

  // ================= Ronde 2: nagebootste app (window.Capacitor) =================
  // Bootst na wat iOS doet: op elke pagina in het venster staat window.Capacitor. Preferences en CapacitorHttp worden
  // door dit script beantwoord (de http-aanvraag gaat vanuit Node naar de planner, dus zonder CORS, zoals iOS dat doet).
  console.log('\nRonde 2: startscherm met een nagebootste Capacitor-brug');
  {
    const ctx = await browser.newContext(telefoon);
    const voorkeuren = {};
    const aanroepen = [];
    await ctx.exposeFunction('__namaakBrug', async (plugin, methode, opties) => {
      aanroepen.push(plugin + '.' + methode);
      if (plugin === 'Preferences' && methode === 'get') return { value: voorkeuren[opties.key] ?? null };
      if (plugin === 'Preferences' && methode === 'set') { voorkeuren[opties.key] = opties.value; return {}; }
      if (plugin === 'CapacitorHttp' && methode === 'request') {
        const r = await fetch(opties.url, { headers: opties.headers, signal: AbortSignal.timeout(opties.readTimeout || 8000) });
        const tekst = await r.text();
        let data = tekst;
        if ((r.headers.get('content-type') || '').includes('json')) { try { data = JSON.parse(tekst); } catch { /* laat de tekst staan */ } }
        return { status: r.status, data, headers: {}, url: opties.url };
      }
      throw new Error('niet nagebootst: ' + plugin + '.' + methode);
    });
    await ctx.addInitScript(() => {
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', nativePromise: (p, m, o) => window.__namaakBrug(p, m, o) };
      try { localStorage.removeItem('planner_adres'); } catch { /* geen opslag */ }   // alleen de "instellingen van iOS" tellen in deze ronde
    });
    const p = await ctx.newPage();
    const geblokkeerd = [];
    p.on('requestfailed', r => { if (/gezond|api\/merk/.test(r.url())) geblokkeerd.push(r.url()); });
    await p.goto(APP + '/index.html');
    await p.waitForSelector('#scherm-adres:not([hidden])');
    check('in de app, eerste start: adresscherm', aanroepen.includes('Preferences.get'));

    await p.fill('#adres-veld', DOOD.replace('http://', ''));
    await p.click('#knop-verbinden');
    await p.waitForFunction(() => /Geen verbinding/.test(document.getElementById('adres-fout').textContent));
    check('in de app, adres waar niets draait: "Geen verbinding met ..."', true);

    await p.fill('#adres-veld', APP.replace('http://', ''));
    await p.click('#knop-verbinden');
    await p.waitForFunction(() => /geen planner gevonden/.test(document.getElementById('adres-fout').textContent));
    check('in de app, adres zonder planner: "geen planner gevonden"', true);

    await p.fill('#adres-veld', PLANNER.replace('http://', ''));
    await Promise.all([p.waitForURL(PLANNER + '/monteur'), p.click('#knop-verbinden')]);
    check('in de app, goed adres: bewaard in de instellingen en door naar /monteur', voorkeuren.planner_adres === PLANNER, JSON.stringify(voorkeuren));
    check('de controle liep via CapacitorHttp, niet via de browser', aanroepen.includes('CapacitorHttp.request') && geblokkeerd.length === 0, geblokkeerd.join(' '));
    await p.waitForSelector('#app h1, #app .kaart');
    check('op de monteur-pagina is window.Capacitor er (nagebootst; zegt niets over de echte brug)', await p.evaluate(() => !!window.Capacitor && window.Capacitor.isNativePlatform()));

    await p.goto(APP + '/index.html');
    await p.waitForURL(PLANNER + '/monteur');
    check('in de app, volgende start: leest het adres uit de instellingen en gaat door', true);
    await ctx.close();
  }

  await browser.close();
  server.close();
  console.log(`\n${goed} goed, ${fout} fout. Schermafbeeldingen in ${UIT}`);
  process.exit(fout ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
