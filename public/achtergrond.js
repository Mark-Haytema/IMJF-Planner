// De gedeelde achtergrond achter het aanvraagformulier en de inlogschermen (klant, partner, kantoor, werkplaats,
// monteur): een foto als stilstaand beeld en, als er een is en het mag, dezelfde foto als rustige videolus.
// De opmaak staat in stijl.css bij ".achter".
//
// Welke achtergrond bij welk scherm hoort kiest kantoor bij Instellingen > Bedrijf en huisstijl; de server geeft dat
// mee met de huisstijl (GET /api/merk, veld achtergronden: per scherm { foto, video, plek, waas } of null voor geen).
// Om het scherm niet te laten verspringen onthoudt de browser de laatste keuze (localStorage) en toont die meteen; komt
// er van de server iets anders terug, dan wisselt het beeld. Bij een eerste bezoek geldt de meegeleverde verdeling.
//
// De video wordt pas opgehaald als het scherm al bruikbaar is, en niet bij "minder beweging" of databesparing: dan
// blijft de foto stilstaan. Lukt er iets niet, dan is de achtergrond gewoon donker.
// Proberen hoe een meegeleverde foto staat: zet ?achtergrond=monteur, fietsenrij of standaard achter het adres.
const VAST = {
  monteur: { foto: '/achtergrond/monteur.jpg', video: '/achtergrond/monteur.mp4', plek: 52, waas: 1 },
  fietsenrij: { foto: '/achtergrond/fietsenrij.jpg', video: '/achtergrond/fietsenrij.mp4', plek: 49, waas: 2 },
  standaard: { foto: '/achtergrond/standaard.jpg', video: '/achtergrond/standaard.mp4', plek: 47, waas: 1 },
};
// Dezelfde verdeling als de standaard op de server (src/db.js); alleen voor het allereerste bezoek.
const EERSTE = { aanvraag: 'monteur', klant: 'monteur', partner: 'fietsenrij', kantoor: 'standaard', werkplaats: 'standaard', monteur: 'standaard' };
const OPSLAG = 'achtergronden';
let beurt = 0, belofte = null;

// Alleen een adres op onze eigen site (één schuine streep vooraan); al het andere telt als "geen".
const eigenPad = p => typeof p === 'string' && /^\/(?!\/)[^\s"'<>\\]*$/.test(p);
function schoon(a) {
  if (!a || !eigenPad(a.foto)) return null;
  const plek = Number(a.plek), waas = Number(a.waas);
  return { foto: a.foto, video: eigenPad(a.video) ? a.video : null, plek: plek >= 0 && plek <= 100 ? plek : 50, waas: [1, 2, 3].includes(waas) ? waas : 1 };
}
function onthouden() {
  try { const d = JSON.parse(localStorage.getItem(OPSLAG) || 'null'); return d && typeof d === 'object' ? d : null; } catch { return null; }
}
function haal(vers = false) {
  return belofte ??= fetch('/api/merk', vers ? { cache: 'reload' } : undefined).then(r => (r.ok ? r.json() : null)).then(m => {
    const a = m?.achtergronden;
    if (!a || typeof a !== 'object') return null;
    try { localStorage.setItem(OPSLAG, JSON.stringify(a)); } catch { /* geen opslag: volgende keer weer de meegeleverde eerst */ }
    return a;
  }).catch(() => null);
}

/** Zet de achtergrond van een scherm ('aanvraag', 'klant', 'partner', 'kantoor', 'werkplaats' of 'monteur').
 *  Met { inlog: true } krijgt de pagina ook de donkere opmaak van een inlogscherm (body.inlog-achter). Heeft kantoor
 *  voor dit scherm "geen achtergrond" gekozen, dan gebeurt er niets en ziet het scherm eruit zoals zonder. */
export function zetAchtergrond(scherm, { inlog = false } = {}) {
  const mijn = ++beurt;
  const proef = new URLSearchParams(location.search).get('achtergrond');
  if (proef && Object.hasOwn(VAST, proef)) return teken(VAST[proef], inlog);
  const vorige = onthouden();
  teken(schoon(vorige && Object.hasOwn(vorige, scherm) ? vorige[scherm] : VAST[EERSTE[scherm]]), inlog);
  haal().then(a => { if (a && mijn === beurt) teken(schoon(a[scherm]), inlog); });
}

/** Haal de achtergrond weg (na het inloggen): de video stopt en de pagina krijgt haar gewone opmaak terug. */
export function wisAchtergrond() {
  beurt++;
  weg();
}

/** Na een wijziging in Instellingen: vergeet wat deze browser had onthouden, zodat de nieuwe keuze meteen geldt. */
export function vergeetAchtergronden() {
  belofte = null;
  try { localStorage.removeItem(OPSLAG); } catch { /* geen opslag */ }
  haal(true);   // haalt de huisstijl opnieuw op, voorbij wat de browser nog vijf minuten zou bewaren
}

function weg() {
  const vak = document.querySelector('body > .achter');
  if (vak) { vak.querySelector('video')?.pause(); vak.remove(); }
  document.body.classList.remove('inlog-achter');
}

function teken(a, inlog) {
  if (!a) return weg();
  document.body.classList.toggle('inlog-achter', inlog);
  let vak = document.querySelector('body > .achter');
  const stel = () => { vak.style.setProperty('--plek', `${a.plek}%`); vak.dataset.waas = String(a.waas); };
  if (vak && vak.dataset.foto === a.foto && (vak.dataset.video || '') === (a.video || '')) return stel();
  vak?.remove();
  vak = document.createElement('div');
  vak.className = 'achter'; vak.dataset.foto = a.foto; vak.dataset.video = a.video || ''; vak.setAttribute('aria-hidden', 'true');
  stel();
  const foto = document.createElement('img');
  foto.alt = ''; foto.decoding = 'async'; foto.draggable = false;
  foto.addEventListener('error', () => foto.remove(), { once: true });
  foto.src = a.foto;
  vak.append(foto);
  document.body.prepend(vak);
  if (!a.video || matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) return;
  const doel = vak;
  const haalVideo = () => {
    if (!doel.isConnected) return;      // intussen ingelogd of gewisseld: deze achtergrond is al weg
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.tabIndex = -1;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.disablePictureInPicture = true;
    v.addEventListener('playing', () => doel.classList.add('speelt'), { once: true });
    v.addEventListener('error', () => v.remove(), { once: true });
    v.src = a.video;
    doel.append(v);
    v.play().catch(() => v.remove());   // autoplay geweigerd (bv. energiebesparing): het stilstaande beeld blijft
  };
  if (window.requestIdleCallback) requestIdleCallback(haalVideo, { timeout: 2500 }); else setTimeout(haalVideo, 800);
}
