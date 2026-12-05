// De 3D-fiets op het podium van het aanvraagformulier: een eigen, kleine WebGL-weergave (WebGL 1, geen bibliotheek).
// Wordt pas geladen als het formulier al bruikbaar is (dynamische import vanuit /aanvraag/podium.js), en alleen als
// WebGL er is, de bezoeker geen beperkte beweging vraagt en de verbinding geen databesparing vraagt.
// De fiets komt uit /aanvraag/fiets-vorm.js (dezelfde maten als het stilstaande beeld): buizen, ringen en spaken uit code.
//
//   const scene = await start(canvas, { stand: 'geheel', opOpgeven: reden => ... })
//   scene.zetStand('geheel' | 'frame' | 'rust' | 'achter' | 'klaar')   ander camerastandpunt (zacht ernaartoe)
//   scene.duw()        de wielen draaien even harder (bij "Volgende")
//   scene.feest()      de fiets rijdt weg en komt terug, met snippers in huiskleuren (na het indienen)
//   scene.stop()       alles opruimen
//
// Zuinig: tekent niet als het tabblad verborgen is of het podium uit beeld; in de stand 'rust' (gegevens intikken) staat
// alles stil zodra de camera er is; pixelverhouding hooguit 2. Wordt het te traag, dan eerst een lagere pixelverhouding,
// daarna geeft de scène het op (opOpgeven) en neemt het stilstaande beeld het weer over.
import { R, AS_ACHTER, AS_VOOR, TRAPAS, BUIZEN, puntenVan, tandwielPunten } from '/aanvraag/fiets-vorm.js';

const ORANJE = [0.945, 0.549, 0.145];

// ---- Rekenen met vectoren en matrices (kolom voor kolom, zoals WebGL ze wil) -------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function mmul(a, b) {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[i + k * 4] * b[k + j * 4];
    o[i + j * 4] = s;
  }
  return o;
}
const eenheid = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const verschuif = (x, y, z) => { const m = eenheid(); m[12] = x; m[13] = y; m[14] = z; return m; };
const schaal = s => { const m = eenheid(); m[0] = m[5] = m[10] = s; return m; };
function draai(as, a) {
  const c = Math.cos(a), s = Math.sin(a), m = eenheid();
  if (as === 'x') { m[5] = c; m[6] = s; m[9] = -s; m[10] = c; }
  if (as === 'y') { m[0] = c; m[2] = -s; m[8] = s; m[10] = c; }
  if (as === 'z') { m[0] = c; m[1] = s; m[4] = -s; m[5] = c; }
  return m;
}
const keten = (...ms) => ms.reduce((a, b) => mmul(a, b));
function perspectief(fov, aspect, dichtbij, ver) {
  const f = 1 / Math.tan(fov / 2), m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f; m[10] = (ver + dichtbij) / (dichtbij - ver); m[11] = -1; m[14] = (2 * ver * dichtbij) / (dichtbij - ver);
  return m;
}
function kijkNaar(oog, doel) {
  const z = norm(sub(oog, doel)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, oog), -dot(y, oog), -dot(z, oog), 1]);
}

// ---- Vormen maken: { p (posities), n (normalen), i (driehoeken) } --------------------------------------------------------
function vorm() { return { p: [], n: [], i: [] }; }
function voegToe(doel, bron) {
  const basis = doel.p.length / 3;
  doel.p.push(...bron.p); doel.n.push(...bron.n); doel.i.push(...bron.i.map(x => x + basis));
  return doel;
}
/** Een buis langs een lijn van punten; r is één straal of een straal per punt; zijden = aantal kanten rondom. */
function buis(punten, r, { zijden = 12, breed = 1, dicht = true } = {}) {
  const v = vorm(), n = punten.length;
  const straal = k => {
    if (!Array.isArray(r)) return r;
    const x = (k / (n - 1)) * (r.length - 1), i = Math.min(r.length - 2, Math.floor(x));
    return r[i] + (r[i + 1] - r[i]) * (x - i);
  };
  let normaal = null;
  const ringen = [];
  for (let k = 0; k < n; k++) {
    const t = norm(sub(punten[Math.min(n - 1, k + 1)], punten[Math.max(0, k - 1)]));
    if (!normaal) normaal = norm(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    normaal = norm(sub(normaal, mul(t, dot(normaal, t))));   // meeschuiven langs de buis (geen draaiing)
    const bi = cross(t, normaal);
    ringen.push({ t, a: normaal, b: bi });
    for (let j = 0; j < zijden; j++) {
      const hoek = (j / zijden) * Math.PI * 2;
      let d = add(mul(normaal, Math.cos(hoek)), mul(bi, Math.sin(hoek)));
      d = [d[0], d[1], d[2] * breed];
      v.p.push(...add(punten[k], mul(d, straal(k))));
      v.n.push(...norm(d));
    }
  }
  for (let k = 0; k < n - 1; k++) for (let j = 0; j < zijden; j++) {
    const a = k * zijden + j, b = k * zijden + ((j + 1) % zijden), c = a + zijden, d = b + zijden;
    v.i.push(a, c, b, b, c, d);
  }
  if (dicht) for (const [k, teken] of [[0, -1], [n - 1, 1]]) {   // doppen op de uiteinden
    const midden = v.p.length / 3, t = ringen[k].t;
    v.p.push(...punten[k]); v.n.push(...mul(t, teken));
    for (let j = 0; j < zijden; j++) {
      const hoek = (j / zijden) * Math.PI * 2;
      let d = add(mul(ringen[k].a, Math.cos(hoek)), mul(ringen[k].b, Math.sin(hoek)));
      d = [d[0], d[1], d[2] * breed];
      v.p.push(...add(punten[k], mul(d, straal(k)))); v.n.push(...mul(t, teken));
    }
    for (let j = 0; j < zijden; j++) v.i.push(midden, midden + 1 + j, midden + 1 + ((j + 1) % zijden));
  }
  return v;
}
/** Een ring (torus) om de z-as in het xy-vlak, rond (0,0,z). */
function ring(Rg, r, { stappen = 64, zijden = 10, z = 0 } = {}) {
  const v = vorm();
  for (let i = 0; i <= stappen; i++) {
    const u = (i / stappen) * Math.PI * 2;
    for (let j = 0; j < zijden; j++) {
      const w = (j / zijden) * Math.PI * 2;
      const nn = [Math.cos(u) * Math.cos(w), Math.sin(u) * Math.cos(w), Math.sin(w)];
      v.p.push((Rg + r * Math.cos(w)) * Math.cos(u), (Rg + r * Math.cos(w)) * Math.sin(u), z + r * Math.sin(w));
      v.n.push(...nn);
    }
  }
  for (let i = 0; i < stappen; i++) for (let j = 0; j < zijden; j++) {
    const a = i * zijden + j, b = i * zijden + ((j + 1) % zijden), c = a + zijden, d = b + zijden;
    v.i.push(a, c, b, b, c, d);
  }
  return v;
}
/** Een plat profiel (buitenrand en binnenrand, even veel punten) uitgetrokken tot een plaat met dikte d (om de z-as). */
function plaat(buiten, binnen, d) {
  const v = vorm(), n = buiten.length;
  const zet = (x, y, z, nn) => { v.p.push(x, y, z); v.n.push(...nn); return v.p.length / 3 - 1; };
  for (const z of [d / 2, -d / 2]) {           // voor- en achterkant
    const nz = [0, 0, Math.sign(z)];
    const s = v.p.length / 3;
    for (let k = 0; k < n; k++) { zet(buiten[k][0], buiten[k][1], z, nz); zet(binnen[k][0], binnen[k][1], z, nz); }
    for (let k = 0; k < n; k++) {
      const a = s + k * 2, b = s + ((k + 1) % n) * 2;
      if (z > 0) v.i.push(a, a + 1, b, b, a + 1, b + 1); else v.i.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  for (const [lijst, naarBuiten] of [[buiten, 1], [binnen, -1]]) {   // de randen
    for (let k = 0; k < n; k++) {
      const p = lijst[k], q = lijst[(k + 1) % n];
      const nn = norm([(q[1] - p[1]) * naarBuiten, -(q[0] - p[0]) * naarBuiten, 0]);
      const a = zet(p[0], p[1], d / 2, nn), b = zet(p[0], p[1], -d / 2, nn), c = zet(q[0], q[1], d / 2, nn), e = zet(q[0], q[1], -d / 2, nn);
      v.i.push(a, b, c, c, b, e);
    }
  }
  return v;
}
const cirkel = (r, n) => Array.from({ length: n }, (_, k) => [Math.cos((k / n) * Math.PI * 2) * r, Math.sin((k / n) * Math.PI * 2) * r]);
function tandwiel(ro, ri, tanden, d) {
  const buiten = tandwielPunten(ro, ri, tanden);
  return plaat(buiten, cirkel(ri * 0.42, buiten.length), d);
}
function moer(r, d) { return plaat(cirkel(r, 6), cirkel(r * 0.5, 6).map(([x, y]) => [x, y]), d); }
function bout() {
  const v = buis([[0, 0, 0], [0, 0.045, 0]], 0.038, { zijden: 6 });
  voegToe(v, buis([[0, 0.045, 0], [0, 0.2, 0]], 0.017, { zijden: 12 }));
  for (let k = 0; k < 7; k++) voegToe(v, draaiVorm(ring(0.018, 0.004, { stappen: 16, zijden: 6 }), 0.065 + k * 0.019));   // schroefdraad
  return v;
}
/** Een ring om de z-as rechtop zetten (om de y-as) op hoogte y. */
function draaiVorm(v, y) {
  const p = [], n = [];
  for (let k = 0; k < v.p.length; k += 3) { p.push(v.p[k], v.p[k + 2] + y, v.p[k + 1]); n.push(v.n[k], v.n[k + 2], v.n[k + 1]); }
  return { p, n, i: v.i };
}
/** Een stukje ketting: schakels als platte lusjes. */
function ketting(schakels) {
  const v = vorm();
  for (let k = 0; k < schakels; k++) {
    const x0 = k * 0.05, lus = [];
    for (let s = 0; s <= 24; s++) {
      const a = (s / 24) * Math.PI * 2, rechts = Math.cos(a) > 0;
      lus.push([x0 + (rechts ? 0.032 : 0) + Math.cos(a) * 0.016, Math.sin(a) * 0.016, (k % 2) * 0.008]);
    }
    voegToe(v, buis(lus, 0.0042, { zijden: 6, dicht: false }));
  }
  return v;
}
/** Een wiel rond (0,0,0): band, velg, naaf en (los) de spaken als lijnen. */
function wiel() {
  const band = ring(R - 0.016, 0.022, { stappen: 72, zijden: 12 });
  const velg = ring(0.305, 0.009, { stappen: 72, zijden: 8 });
  const naaf = buis([[0, 0, -0.05], [0, 0, 0.05]], 0.018, { zijden: 12 });
  const spaken = [];
  for (let k = 0; k < 28; k++) {
    const kant = k % 2 ? 1 : -1, a = (k / 28) * Math.PI * 2, b = a + kant * 0.35;
    spaken.push(Math.cos(a) * 0.022, Math.sin(a) * 0.022, kant * 0.036, Math.cos(b) * 0.3, Math.sin(b) * 0.3, kant * 0.004);
  }
  return { band, velg, naaf, spaken };
}

// ---- Shaders ------------------------------------------------------------------------------------------------------
const VS = `attribute vec3 p; attribute vec3 n; uniform mat4 uM, uVP; uniform float uOpzet; varying vec3 vN; varying vec3 vW;
void main(){ vec4 w = uM * vec4(p + n * uOpzet, 1.0); vW = w.xyz; vN = mat3(uM) * n; gl_Position = uVP * w; }`;
const FS = `precision mediump float; varying vec3 vN; varying vec3 vW;
uniform vec3 uKleur, uGloed, uRand, uOog; uniform float uGlans, uVlak, uHalo, uDoorzicht;
void main(){
  vec3 V = normalize(uOog - vW);
  if (uVlak > 0.5) { gl_FragColor = vec4(uKleur * uDoorzicht, uDoorzicht); return; }
  vec3 N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
  float nv = max(dot(N, V), 0.0);
  if (uHalo > 0.0) { float a = pow(nv, 2.0) * uHalo; gl_FragColor = vec4(uGloed * a, a); return; }
  vec3 L = normalize(vec3(0.35, 0.9, 0.55));
  float d = max(dot(N, L), 0.0);
  float s = pow(max(dot(N, normalize(L + V)), 0.0), 48.0) * uGlans;
  vec3 c = uKleur * (0.16 + 0.84 * d) + vec3(s) + uGloed + uRand * pow(1.0 - nv, 2.4);
  c += vec3(0.95, 0.5, 0.14) * max(-N.y, 0.0) * 0.16;            // oranje licht van het podium
  float ver = length(uOog - vW);
  c *= mix(1.0, 0.4, smoothstep(2.4, 5.0, ver));                  // wat verder weg is, is donkerder
  gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
}`;
const VS_VLOER = `attribute vec3 p; uniform mat4 uVP; varying vec2 vU; void main(){ vU = p.xz; gl_Position = uVP * vec4(p, 1.0); }`;
const FS_VLOER = `precision mediump float; varying vec2 vU; uniform vec3 uKleur; uniform float uSterk;
void main(){ vec2 u = vU * vec2(0.62, 1.0); float d = length(u);
  float g = exp(-d * d * 5.0) * 0.55 * uSterk;
  gl_FragColor = vec4(uKleur * g, g); }`;
const VS_SNIP = `attribute vec3 p; attribute vec3 k; attribute float g; uniform mat4 uVP; uniform float uSchaal; varying vec3 vK; varying float vD;
void main(){ vK = k; vD = g; vec4 c = uVP * vec4(p, 1.0); gl_Position = c; gl_PointSize = uSchaal * 0.06 / c.w; }`;
const FS_SNIP = `precision mediump float; varying vec3 vK; varying float vD;
void main(){ vec2 q = gl_PointCoord - 0.5; float c = cos(vD), s = sin(vD); vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  if (abs(r.y) > 0.18 || abs(r.x) > 0.48) discard; gl_FragColor = vec4(vK, 1.0); }`;

const MATERIAAL = {
  frame:  { kleur: [0.07, 0.07, 0.075], gloed: mul(ORANJE, 0.42), rand: mul(ORANJE, 1.5), glans: 0.55, halo: 0.33 },
  oranje: { kleur: ORANJE, gloed: mul(ORANJE, 0.55), rand: [1, 0.85, 0.6], glans: 0.4, halo: 0.3 },
  donker: { kleur: [0.05, 0.05, 0.05], gloed: [0, 0, 0], rand: mul(ORANJE, 0.55), glans: 0.18 },
  accu:   { kleur: [0.09, 0.09, 0.1], gloed: [0, 0, 0], rand: mul(ORANJE, 0.9), glans: 0.5 },
  metaal: { kleur: [0.42, 0.42, 0.44], gloed: [0, 0, 0], rand: mul(ORANJE, 0.5), glans: 0.9 },
  stuk:   { kleur: [0.2, 0.2, 0.22], gloed: [0, 0, 0], rand: mul(ORANJE, 1.2), glans: 0.8 },
  podium: { kleur: [0.035, 0.035, 0.04], gloed: [0, 0, 0], rand: mul(ORANJE, 0.25), glans: 0.25 },
};

/** De camerastandpunten per stap: doel, afstand, hoek om de fiets (0 = van opzij), hoogte (hoek omhoog), beeldhoek. */
const STANDEN = {
  geheel: { doel: [0, 0.16, 0], afstand: 2.7, hoek: 0.42, hoogte: 0.13, passend: 1.12 },
  frame:  { doel: [0.27, 0.4, 0], afstand: 1.2, hoek: 0.62, hoogte: 0.1, passend: 0 },
  rust:   { doel: [0, 0.16, 0], afstand: 2.9, hoek: 0.18, hoogte: 0.08, passend: 1.1 },
  achter: { doel: [-0.05, 0.14, 0], afstand: 2.6, hoek: -0.62, hoogte: 0.2, passend: 1.08 },
  klaar:  { doel: [0, 0.16, 0], afstand: 2.8, hoek: 0.3, hoogte: 0.12, passend: 1.12 },
  opzij:  { doel: [0, 0.16, 0], afstand: 2.7, hoek: 0, hoogte: 0.02, passend: 1.12 },
};

export async function start(doek, { stand = 'geheel', opOpgeven = () => {} } = {}) {
  const gl = doek.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('WebGL is er niet');

  function programma(vs, fs) {
    const maak = (soort, bron) => { const s = gl.createShader(soort); gl.shaderSource(s, bron); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, maak(gl.VERTEX_SHADER, vs)); gl.attachShader(p, maak(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    for (let k = 0; k < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); k++) { const naam = gl.getActiveUniform(p, k).name; u[naam] = gl.getUniformLocation(p, naam); }
    return { p, u, a: { p: gl.getAttribLocation(p, 'p'), n: gl.getAttribLocation(p, 'n'), k: gl.getAttribLocation(p, 'k'), g: gl.getAttribLocation(p, 'g') } };
  }
  const prog = programma(VS, FS), progVloer = programma(VS_VLOER, FS_VLOER), progSnip = programma(VS_SNIP, FS_SNIP);

  function buffer(v) {
    const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v.p), gl.STATIC_DRAW);
    const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v.n), gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(v.i), gl.STATIC_DRAW);
    return { pb, nb, ib, aantal: v.i.length };
  }

  // ---- De scène opbouwen ----
  const frameVormen = {};
  for (const b of BUIZEN) {
    const punten = puntenVan(b);
    const opties = { zijden: b.r > 0.02 || Array.isArray(b.r) ? 16 : 10, breed: b.breed || 1 };
    const v = buis(punten, b.r, opties);
    if (b.spiegel) voegToe(v, buis(punten.map(([x, y, z]) => [x, y, -z]), b.r, opties));
    voegToe(frameVormen[b.mat] ||= vorm(), v);
  }
  const blad = voegToe(ring(0.1, 0.008, { stappen: 48, zijden: 8, z: 0.045 }), tandwiel(0.1, 0.088, 36, 0.006));
  const crank = voegToe(buis([[0, 0, 0.052], [0, -0.17, 0.068]], 0.011, { zijden: 8 }), buis([[0, 0, -0.052], [0, 0.17, -0.068]], 0.011, { zijden: 8 }));
  voegToe(crank, buis([[0, -0.17, 0.07], [0, -0.17, 0.13]], 0.013, { zijden: 6 }));
  voegToe(crank, buis([[0, 0.17, -0.07], [0, 0.17, -0.13]], 0.013, { zijden: 6 }));
  const cassette = ring(0.045, 0.006, { stappen: 32, zijden: 6, z: 0.045 });
  const w = wiel();
  const podiumSchijf = buis([[0, -R - 0.05, 0], [0, -R - 0.012, 0]].map(([x, y, z]) => [x, y, z]), 0.98, { zijden: 72 });
  const podiumRand = draaiVorm(ring(0.98, 0.008, { stappen: 96, zijden: 6 }), -R - 0.01);

  const M = {
    frame: buffer(frameVormen.frame), metaal: buffer(frameVormen.metaal), donker: buffer(frameVormen.donker), accu: buffer(frameVormen.accu),
    blad: buffer(blad), crank: buffer(crank), cassette: buffer(cassette), band: buffer(w.band), velg: buffer(w.velg), naaf: buffer(w.naaf),
    schijf: buffer(podiumSchijf), rand: buffer(podiumRand),
  };
  const spaken = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, spaken); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(w.spaken), gl.STATIC_DRAW);
  const nulNormalen = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nulNormalen); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(w.spaken.length), gl.STATIC_DRAW);
  const vloer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vloer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1.8, -R - 0.004, -1.2, 1.8, -R - 0.004, -1.2, -1.8, -R - 0.004, 1.2, 1.8, -R - 0.004, 1.2]), gl.STATIC_DRAW);

  // De zwevende onderdelen: plek, as waarom ze draaien, snelheid, materiaal.
  const ONDERDELEN = [
    { b: buffer(tandwiel(0.13, 0.108, 20, 0.02)), plek: [0.78, 0.86, -0.55], as: [0.4, 1, 0.2], snel: 0.35, mat: 'oranje', fase: 0 },
    { b: buffer(tandwiel(0.075, 0.06, 13, 0.016)), plek: [-0.92, 0.72, 0.25], as: [1, 0.3, 0.5], snel: -0.5, mat: 'stuk', fase: 1.7 },
    { b: buffer(ketting(5)), plek: [-0.98, -0.08, 0.55], as: [0.2, 0.6, 1], snel: 0.28, mat: 'stuk', fase: 3.1 },
    { b: buffer(bout()), plek: [-0.42, 1.02, -0.35], as: [1, 0.2, 0.6], snel: 0.45, mat: 'stuk', fase: 4.4 },
    { b: buffer(moer(0.038, 0.026)), plek: [1.02, 0.18, 0.5], as: [0.6, 1, 0.3], snel: -0.6, mat: 'stuk', fase: 2.2 },
  ];

  // Snippers voor het feestje.
  const SNIPPERS = 150;
  const snipPos = new Float32Array(SNIPPERS * 3), snipKleur = new Float32Array(SNIPPERS * 3), snipDraai = new Float32Array(SNIPPERS);
  const snipSnel = new Float32Array(SNIPPERS * 3);
  const KLEUREN = [ORANJE, [1, 1, 1], [1, 0.72, 0.42], [0.16, 0.16, 0.16], ORANJE];
  const snipPB = gl.createBuffer(), snipKB = gl.createBuffer(), snipGB = gl.createBuffer();
  let snipTijd = -1;

  // ---- Toestand ----
  let huidig = { ...STANDEN.opzij }, doelStand = STANDEN[stand] || STANDEN.geheel, standNaam = stand;
  let wielHoek = 0, wielSnel = 1.1, fietsX = 0, feestTijd = -1;
  const muis = { x: 0, y: 0, sx: 0, sy: 0 };
  let scroll = 0, dpr = Math.min(window.devicePixelRatio || 1, 2), verlaagd = false;
  let loopt = false, zichtbaar = !document.hidden, inBeeld = true, opgegeven = false, vorige = 0, tijd = 0;
  const duren = [];

  function maat() {
    const b = doek.clientWidth, h = doek.clientHeight;
    if (!b || !h) return;
    const nb = Math.round(b * dpr), nh = Math.round(h * dpr);
    if (doek.width !== nb || doek.height !== nh) { doek.width = nb; doek.height = nh; }
  }
  const ro = new ResizeObserver(() => { maat(); teken(); });
  ro.observe(doek);
  const io = new IntersectionObserver(e => { inBeeld = e[0].isIntersecting; wek(); }, { threshold: 0.02 });
  io.observe(doek);
  const opZicht = () => { zichtbaar = !document.hidden; vorige = 0; wek(); };
  document.addEventListener('visibilitychange', opZicht);
  const opMuis = e => { muis.x = (e.clientX / innerWidth) * 2 - 1; muis.y = (e.clientY / innerHeight) * 2 - 1; wek(); };
  addEventListener('pointermove', opMuis, { passive: true });
  const opScroll = () => { scroll = Math.min(1, scrollY / 600); wek(); };
  addEventListener('scroll', opScroll, { passive: true });
  // Kantelen van de telefoon: alleen als de browser dat zonder toestemmingsvraag geeft (iOS vraagt erom: dan niet).
  const magKantelen = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission !== 'function';
  const opKantel = e => { if (e.gamma == null) return; muis.x = Math.max(-1, Math.min(1, e.gamma / 30)); muis.y = Math.max(-1, Math.min(1, (e.beta - 45) / 40)); wek(); };
  if (magKantelen) addEventListener('deviceorientation', opKantel, { passive: true });
  const opVerlies = e => { e.preventDefault(); geefOp('context kwijt'); };
  doek.addEventListener('webglcontextlost', opVerlies);

  const rustig = () => standNaam === 'rust' && Math.abs(huidig.hoek - doelStand.hoek) < 0.002 && Math.abs(huidig.afstand - doelStand.afstand) < 0.002
    && Math.abs(muis.sx - muis.x) < 0.002 && Math.abs(muis.sy - muis.y) < 0.002 && feestTijd < 0;
  function wek() {
    if (opgegeven || loopt || !zichtbaar || !inBeeld) return;
    loopt = true; vorige = 0;
    requestAnimationFrame(stap);
  }
  function stap(nu) {
    if (opgegeven) return;
    if (!zichtbaar || !inBeeld) { loopt = false; return; }
    const dt = vorige ? Math.min(0.05, (nu - vorige) / 1000) : 1 / 60;
    if (vorige) meet(nu - vorige);
    vorige = nu; tijd += dt;
    beweeg(dt);
    teken();
    if (rustig()) { loopt = false; return; }       // stilstaand beeld bij het intikken van gegevens
    requestAnimationFrame(stap);
  }
  /** Te traag? Eerst minder pixels, dan opgeven. Gemeten over 90 beelden, na het opstarten. */
  function meet(ms) {
    if (tijd < 1.2) return;
    duren.push(ms);
    if (duren.length < 90) return;
    const mediaan = [...duren].sort((a, b) => a - b)[45];
    duren.length = 0;
    if (mediaan <= 45) return;
    if (!verlaagd && dpr > 1) { verlaagd = true; dpr = 1; maat(); return; }
    geefOp('te traag');
  }
  function geefOp(reden) {
    if (opgegeven) return;
    opgegeven = true;
    opruimen();
    opOpgeven(reden);
  }

  const volg = (a, b, k) => a + (b - a) * k;
  function beweeg(dt) {
    const k = 1 - Math.exp(-dt * 3.2);
    for (const s of ['afstand', 'hoek', 'hoogte', 'passend']) huidig[s] = volg(huidig[s], doelStand[s], k);
    huidig.doel = (huidig.doel || doelStand.doel).map((v, i) => volg(v, doelStand.doel[i], k));
    const km = 1 - Math.exp(-dt * 4);
    muis.sx = volg(muis.sx, muis.x, km); muis.sy = volg(muis.sy, muis.y, km);
    const basis = standNaam === 'rust' ? 0 : 1.1;
    wielSnel = volg(wielSnel, basis, 1 - Math.exp(-dt * 1.4));
    if (feestTijd >= 0) {
      feestTijd += dt;
      // Wegrijden naar rechts, en van links weer terug het podium op.
      if (feestTijd < 1.6) fietsX += dt * (0.6 + feestTijd * 4.2);
      else if (fietsX > 0) fietsX = -5.2;
      if (feestTijd >= 1.6) { fietsX = volg(fietsX, 0, 1 - Math.exp(-dt * 2.2)); if (Math.abs(fietsX) < 0.003) { fietsX = 0; feestTijd = -1; } }
      wielSnel = feestTijd < 0 ? basis : feestTijd < 1.6 ? (0.6 + feestTijd * 4.2) / R : Math.max(1.1, Math.abs(fietsX) * 2.2 / R);
    }
    wielHoek -= wielSnel * dt;
    if (snipTijd >= 0) {
      snipTijd += dt;
      for (let k = 0; k < SNIPPERS; k++) {
        snipSnel[k * 3 + 1] -= 2.2 * dt;                     // zwaartekracht
        for (let a = 0; a < 3; a++) { snipSnel[k * 3 + a] *= 1 - dt * 0.9; snipPos[k * 3 + a] += snipSnel[k * 3 + a] * dt; }
        snipDraai[k] += dt * (3 + (k % 5));
      }
      if (snipTijd > 2.6) snipTijd = -1;
    }
  }

  function zetMateriaal(m, extra = {}) {
    const x = { ...MATERIAAL[m], ...extra };
    gl.uniform3fv(prog.u.uKleur, x.kleur); gl.uniform3fv(prog.u.uGloed, x.gloed); gl.uniform3fv(prog.u.uRand, x.rand);
    gl.uniform1f(prog.u.uGlans, x.glans); gl.uniform1f(prog.u.uVlak, 0); gl.uniform1f(prog.u.uHalo, 0); gl.uniform1f(prog.u.uOpzet, 0);
  }
  function tekenVorm(b, model, m, { halo = true } = {}) {
    gl.uniformMatrix4fv(prog.u.uM, false, model);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pb); gl.vertexAttribPointer(prog.a.p, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.nb); gl.vertexAttribPointer(prog.a.n, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ib);
    zetMateriaal(m);
    gl.drawElements(gl.TRIANGLES, b.aantal, gl.UNSIGNED_SHORT, 0);
    const h = MATERIAAL[m].halo;
    if (halo && h) halos.push([b, model, h]);
  }
  let halos = [];

  function teken() {
    if (opgegeven || !doek.width || !doek.height) return;
    const aspect = doek.width / doek.height;
    const s = huidig;
    const fov = 0.62;
    // Past de hele fiets (breedte `passend` naar weerszijden) in een smal beeld? Anders verder weg.
    const nodig = s.passend ? s.passend / (Math.tan(fov / 2) * aspect) : 0;
    const afstand = Math.max(s.afstand, nodig);
    const hoek = s.hoek + muis.sx * 0.16, hoogte = s.hoogte - muis.sy * 0.06 + scroll * 0.12;
    const doel = [s.doel[0], s.doel[1] - scroll * 0.08, s.doel[2]];
    const oog = add(doel, [Math.sin(hoek) * Math.cos(hoogte) * afstand, Math.sin(hoogte) * afstand, Math.cos(hoek) * Math.cos(hoogte) * afstand]);
    const vp = mmul(perspectief(fov, aspect, 0.05, 20), kijkNaar(oog, doel));

    gl.viewport(0, 0, doek.width, doek.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);

    gl.useProgram(prog.p);
    gl.enableVertexAttribArray(prog.a.p); gl.enableVertexAttribArray(prog.a.n);
    gl.uniformMatrix4fv(prog.u.uVP, false, vp);
    gl.uniform3fv(prog.u.uOog, oog);
    gl.uniform1f(prog.u.uDoorzicht, 1);
    halos = [];

    // Het podium (staat stil), de fiets (rijdt bij het feestje), de wielen (draaien).
    gl.disable(gl.CULL_FACE);
    tekenVorm(M.schijf, eenheid(), 'podium', { halo: false });
    tekenVorm(M.rand, eenheid(), 'oranje');
    const fiets = verschuif(fietsX, 0, 0);
    tekenVorm(M.frame, fiets, 'frame');
    tekenVorm(M.metaal, fiets, 'metaal');
    tekenVorm(M.donker, fiets, 'donker');
    tekenVorm(M.accu, fiets, 'accu');
    const trap = keten(fiets, verschuif(...TRAPAS), draai('z', wielHoek * 0.55));
    tekenVorm(M.blad, keten(fiets, verschuif(...TRAPAS)), 'oranje');
    tekenVorm(M.crank, trap, 'metaal', { halo: false });
    tekenVorm(M.cassette, keten(fiets, verschuif(...AS_ACHTER)), 'metaal', { halo: false });
    const wielen = [AS_ACHTER, AS_VOOR].map(as => keten(fiets, verschuif(...as), draai('z', wielHoek)));
    for (const wm of wielen) {
      tekenVorm(M.band, wm, 'donker');
      tekenVorm(M.velg, wm, 'oranje');
      tekenVorm(M.naaf, wm, 'metaal', { halo: false });
    }
    // De zwevende onderdelen: draaien langzaam en deinen op en neer.
    for (const o of ONDERDELEN) {
      const t = tijd * o.snel + o.fase;
      const m = keten(verschuif(o.plek[0], o.plek[1] + Math.sin(tijd * 0.8 + o.fase) * 0.035, o.plek[2]), draai('y', t * o.as[1]), draai('x', t * o.as[0] + o.fase), draai('z', t * o.as[2]));
      tekenVorm(o.b, m, o.mat);
    }
    // De spaken als dunne lijnen.
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(prog.u.uVlak, 1); gl.uniform3fv(prog.u.uKleur, [0.75, 0.7, 0.65]); gl.uniform1f(prog.u.uDoorzicht, 0.75);
    gl.bindBuffer(gl.ARRAY_BUFFER, spaken); gl.vertexAttribPointer(prog.a.p, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, nulNormalen); gl.vertexAttribPointer(prog.a.n, 3, gl.FLOAT, false, 0, 0);
    for (const wm of wielen) { gl.uniformMatrix4fv(prog.u.uM, false, wm); gl.drawArrays(gl.LINES, 0, w.spaken.length / 3); }
    gl.uniform1f(prog.u.uDoorzicht, 1);

    // De gloed: dezelfde vormen iets dikker, alleen licht erbij (geen diepte schrijven).
    gl.depthMask(false); gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.uniform1f(prog.u.uVlak, 0);
    for (const [b, model, sterkte] of halos) {
      gl.uniformMatrix4fv(prog.u.uM, false, model);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.pb); gl.vertexAttribPointer(prog.a.p, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.nb); gl.vertexAttribPointer(prog.a.n, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ib);
      gl.uniform3fv(prog.u.uGloed, ORANJE); gl.uniform1f(prog.u.uHalo, sterkte);
      for (const opzet of [0.012, 0.028]) { gl.uniform1f(prog.u.uOpzet, opzet); gl.uniform1f(prog.u.uHalo, sterkte * (opzet > 0.02 ? 0.45 : 1)); gl.drawElements(gl.TRIANGLES, b.aantal, gl.UNSIGNED_SHORT, 0); }
    }
    gl.uniform1f(prog.u.uHalo, 0); gl.uniform1f(prog.u.uOpzet, 0);
    gl.disableVertexAttribArray(prog.a.n);

    // De gloed op de vloer van het podium.
    gl.disable(gl.CULL_FACE);
    gl.useProgram(progVloer.p);
    gl.uniformMatrix4fv(progVloer.u.uVP, false, vp);
    gl.uniform3fv(progVloer.u.uKleur, ORANJE);
    gl.uniform1f(progVloer.u.uSterk, Math.max(0.25, 1 - Math.abs(fietsX) * 0.5));
    gl.bindBuffer(gl.ARRAY_BUFFER, vloer); gl.enableVertexAttribArray(progVloer.a.p); gl.vertexAttribPointer(progVloer.a.p, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // De snippers.
    if (snipTijd >= 0) {
      gl.depthMask(true); gl.disable(gl.BLEND);
      gl.useProgram(progSnip.p);
      gl.uniformMatrix4fv(progSnip.u.uVP, false, vp);
      gl.uniform1f(progSnip.u.uSchaal, doek.height);
      for (const [buf, data, attr, n] of [[snipPB, snipPos, progSnip.a.p, 3], [snipKB, snipKleur, progSnip.a.k, 3], [snipGB, snipDraai, progSnip.a.g, 1]]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(attr); gl.vertexAttribPointer(attr, n, gl.FLOAT, false, 0, 0);
      }
      gl.drawArrays(gl.POINTS, 0, SNIPPERS);
      for (const attr of [progSnip.a.k, progSnip.a.g]) gl.disableVertexAttribArray(attr);
    }
    gl.depthMask(true);
  }

  function opruimen() {
    loopt = false;
    ro.disconnect(); io.disconnect();
    document.removeEventListener('visibilitychange', opZicht);
    removeEventListener('pointermove', opMuis); removeEventListener('scroll', opScroll);
    if (magKantelen) removeEventListener('deviceorientation', opKantel);
    doek.removeEventListener('webglcontextlost', opVerlies);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  maat();
  teken();
  wek();

  return {
    zetStand(naam) {
      if (!STANDEN[naam]) return;
      standNaam = naam; doelStand = STANDEN[naam];
      wek();
    },
    duw() { wielSnel = Math.max(wielSnel, 9); wek(); },
    feest() {
      feestTijd = 0; fietsX = 0;
      for (let k = 0; k < SNIPPERS; k++) {
        const a = Math.random() * Math.PI * 2, v = 1.4 + Math.random() * 2.2;
        snipPos.set([(Math.random() - 0.5) * 0.4, 0.45 + Math.random() * 0.2, (Math.random() - 0.5) * 0.4], k * 3);
        snipSnel.set([Math.cos(a) * v * 0.8, 2.2 + Math.random() * 2.2, Math.sin(a) * v * 0.6], k * 3);
        snipKleur.set(KLEUREN[k % KLEUREN.length], k * 3);
        snipDraai[k] = Math.random() * 6;
      }
      snipTijd = 0;
      wek();
    },
    stop: () => geefOp('gestopt'),
    get dpr() { return dpr; },
  };
}
