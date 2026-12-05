// Maakt het app-icoon en het startscherm (de afbeelding die iOS toont terwijl de app opstart).
//
//   node beeld/maak-beelden.cjs          (vanuit de map app/)
//
// Wat het doet:
//   1. haalt het beeldmerk (het fietsertje) uit ../public/logo.svg en zet het in beeld/beeldmerk.svg;
//   2. rendert beeld/icoon.html (1024x1024) en beeld/startscherm.html (2732x2732) met Chromium naar PNG;
//   3. haalt de doorzichtigheid uit de PNG's (Apple weigert een icoon met een alfakanaal);
//   4. zet ze in ios/App/App/Assets.xcassets/ en een kopie in beeld/ om te bekijken.
//
// Nodig: Playwright met Chromium. Staat dat er niet:  npm install --no-save playwright && npx playwright install chromium
// De vormgeving aanpassen doe je in icoon.html en startscherm.html; daarna dit script opnieuw draaien.
const fs = require('fs');
const path = require('path');

const hier = __dirname;
const app = path.resolve(hier, '..');
const beelden = path.join(app, 'ios', 'App', 'App', 'Assets.xcassets');

// De paden in public/logo.svg die samen het fietsertje vormen: twee wielen, het frame, de vaartstreepjes en de fietser.
// (De hand eronder hoort bij de letter J van het woordmerk en doet niet mee.)
const ORANJE = ['path38', 'path44', 'path48', 'path82', 'path98', 'path100'];
const FIETSER = ['path32', 'path46'];

function laadPlaywright() {
  try { return require('playwright'); } catch { /* verder zoeken */ }
  try { return require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright'); } catch { /* niet gevonden */ }
  console.error('Playwright ontbreekt. Draai:  npm install --no-save playwright && npx playwright install chromium');
  process.exit(1);
}

function leesPaden() {
  const logo = fs.readFileSync(path.join(app, '..', 'public', 'logo.svg'), 'utf8');
  const pad = id => {
    const m = logo.match(new RegExp(`<path[^>]*\\bid="${id}"[^>]*>`));
    if (!m) throw new Error(`Pad ${id} staat niet (meer) in public/logo.svg; pas de lijsten bovenin dit script aan.`);
    const d = m[0].match(/\bd="([^"]+)"/);
    return d[1];
  };
  return { oranje: ORANJE.map(pad), fietser: FIETSER.map(pad) };
}

// Zelfde omzetting als in het logo zelf (het logo is getekend met de y-as omhoog, op tienvoudige schaal).
const OMZETTING = 'matrix(1.3333333,0,0,-1.3333333,0,132.33333) scale(0.1)';
function beeldmerkSvg(paden, kader) {
  const [x, y, b, h] = kader;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Het beeldmerk van IkMaakJeFiets, uit public/logo.svg gehaald door app/beeld/maak-beelden.cjs. Niet met de hand aanpassen. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${b} ${h}" width="${b}" height="${h}">
<g id="alles" transform="${OMZETTING}">
<g fill="#F18C25">${paden.oranje.map(d => `<path d="${d}"/>`).join('')}</g>
<g fill="#FFFFFF">${paden.fietser.map(d => `<path d="${d}"/>`).join('')}</g>
</g>
</svg>
`;
}

// PNG zonder alfakanaal wegschrijven (kleurtype 2: alleen rood, groen en blauw).
function zonderAlfa(buffer) {
  const { PNG } = require('pngjs');
  const png = PNG.sync.read(buffer);
  for (let i = 3; i < png.data.length; i += 4) {
    if (png.data[i] !== 255) throw new Error('De afbeelding heeft doorzichtige punten; geef de pagina een dekkende achtergrond.');
  }
  return PNG.sync.write(png, { colorType: 2, inputColorType: 6, inputHasAlpha: true });
}

(async () => {
  const { chromium } = laadPlaywright();
  const browser = await chromium.launch();
  const pagina = await browser.newPage({ deviceScaleFactor: 1 });

  // 1. Beeldmerk: eerst ruim tekenen, de werkelijke omtrek meten, dan strak wegschrijven.
  const paden = leesPaden();
  await pagina.setContent(beeldmerkSvg(paden, [0, 0, 512, 133]));
  const o = await pagina.evaluate(() => { const r = document.getElementById('alles').getBBox ? document.querySelector('svg').getBBox() : null; return [r.x, r.y, r.width, r.height]; });
  const rond = n => Math.round(n * 100) / 100;
  fs.writeFileSync(path.join(hier, 'beeldmerk.svg'), beeldmerkSvg(paden, o.map(rond)));
  console.log('beeld/beeldmerk.svg', o.map(rond).join(' '));

  // 2 en 3. Renderen en de doorzichtigheid eruit.
  async function render(bron, zijde) {
    await pagina.setViewportSize({ width: zijde, height: zijde });
    await pagina.goto('file://' + path.join(hier, bron));
    await pagina.waitForLoadState('load');
    return zonderAlfa(await pagina.screenshot({ type: 'png', clip: { x: 0, y: 0, width: zijde, height: zijde } }));
  }
  const icoon = await render('icoon.html', 1024);
  const start = await render('startscherm.html', 2732);
  await browser.close();

  // 4. Op de plek zetten waar Xcode ze verwacht.
  fs.writeFileSync(path.join(hier, 'icoon-1024.png'), icoon);
  console.log('beeld/icoon-1024.png');
  const iconenmap = path.join(beelden, 'AppIcon.appiconset');
  const startmap = path.join(beelden, 'Splash.imageset');
  if (!fs.existsSync(iconenmap) || !fs.existsSync(startmap)) {
    fs.writeFileSync(path.join(hier, 'startscherm-2732.png'), start);
    console.log('Het iOS-project staat er nog niet (ios/App/App/Assets.xcassets). De beelden staan in beeld/; draai dit script opnieuw na "npx cap add ios".');
    return;
  }
  fs.writeFileSync(path.join(iconenmap, 'AppIcon-512@2x.png'), icoon);
  for (const naam of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) fs.writeFileSync(path.join(startmap, naam), start);
  console.log('ios/App/App/Assets.xcassets: AppIcon-512@2x.png en drie keer splash-2732x2732*.png');
})().catch(e => { console.error(e.message || e); process.exit(1); });
