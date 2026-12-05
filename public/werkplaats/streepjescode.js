// Een streepjescode (Code 128, set B) als SVG, voor het fietskaartje van de werkplaats. Een losse handscanner leest hem en
// typt de tekst in het zoekveld van het bord. Set B dekt alle gewone tekens (spatie tot ~), dus ook de sticker-codes
// (A-Z, a-z, 0-9, - en _) en aanvraagnummers. Geen bibliotheek nodig: het zijn 107 vaste patronen.
const PATRONEN = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
  '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 ' +
  '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 ' +
  '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 ' +
  '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 ' +
  '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
const START_B = 104, STOP = 106;

/** De streepjes als lijst van breedtes (afwisselend streep en ruimte, beginnend met een streep). */
export function code128(tekst) {
  const waarden = [...String(tekst)].map(t => {
    const c = t.charCodeAt(0);
    if (c < 32 || c > 126) throw new Error('Teken past niet in Code 128 B');
    return c - 32;
  });
  const controle = waarden.reduce((som, w, i) => som + w * (i + 1), START_B) % 103;
  return [START_B, ...waarden, controle, STOP].flatMap(w => [...PATRONEN[w]].map(Number));
}

/** SVG-element met de streepjescode; `hoogte` in modules. De stille zone links en rechts zit erin. */
export function streepjescodeSvg(tekst, { hoogte = 40 } = {}) {
  const breedtes = code128(tekst);
  const stil = 10;
  const totaal = breedtes.reduce((a, b) => a + b, 0) + 2 * stil;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${totaal} ${hoogte}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Streepjescode ${tekst}`);
  const wit = document.createElementNS(ns, 'rect');
  Object.entries({ x: 0, y: 0, width: totaal, height: hoogte, fill: '#fff' }).forEach(([k, v]) => wit.setAttribute(k, v));
  svg.append(wit);
  let x = stil;
  breedtes.forEach((b, i) => {
    if (i % 2 === 0) {
      const r = document.createElementNS(ns, 'rect');
      Object.entries({ x, y: 0, width: b, height: hoogte, fill: '#000' }).forEach(([k, v]) => r.setAttribute(k, v));
      svg.append(r);
    }
    x += b;
  });
  return svg;
}

export const _PATRONEN = PATRONEN; // voor de controle in de test
