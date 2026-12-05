// Het beeld op het zwarte podium van het aanvraagformulier en de statuspagina: eerst (en als vangnet) het stilstaande
// beeld uit /aanvraag/fiets-vorm.js, daarna, als het kan, de 3D-scène uit /aanvraag/podium3d.js eroverheen.
//
//   const beeld = maakBeeld({ stand: 'geheel' })    het element (aria-hidden, klikken gaat erdoorheen)
//   beeld.zetStand('frame'); beeld.duw(); beeld.feest();
//   beeld.laad3D()                                  pas aanroepen als het formulier bruikbaar is
//
// De 3D-scène komt alleen als WebGL er is, de bezoeker geen beperkte beweging vraagt (prefers-reduced-motion) en de
// verbinding geen databesparing vraagt (navigator.connection.saveData). Wordt ze te traag of valt WebGL weg, dan blijft
// het stilstaande beeld staan (en proberen we het deze sessie niet opnieuw).
import { h } from '/gedeeld.js';
import { fietsSvg } from '/aanvraag/fiets-vorm.js';

const TRAAG = 'imjf-3d-uit';
const stil = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Mag en kan de 3D-scène hier? (Zonder zelf al een WebGL-context te maken; dat doet de scène.) */
export function mag3D() {
  if (stil()) return false;
  if (navigator.connection?.saveData) return false;
  if (typeof WebGLRenderingContext === 'undefined') return false;
  try { if (sessionStorage.getItem(TRAAG)) return false; } catch { /* geen opslag: gewoon proberen */ }
  return true;
}

export function maakBeeld({ stand = 'geheel' } = {}) {
  const svg = h('div', { class: 'aanv-beeld-stil' });
  svg.innerHTML = fietsSvg();          // vaste tekenreeks uit fiets-vorm.js, geen invoer
  const el = h('div', { class: 'aanv-beeld', 'aria-hidden': 'true', 'data-stand': stand }, svg);
  let scene = null, laden = null;

  el.zetStand = naam => { stand = naam; el.dataset.stand = naam; scene?.zetStand(naam); };
  el.duw = () => scene?.duw();
  el.feest = () => scene?.feest();
  el.laad3D = () => {
    if (laden || !mag3D()) return laden;
    const wacht = window.requestIdleCallback ? k => requestIdleCallback(k, { timeout: 1200 }) : k => setTimeout(k, 250);
    laden = new Promise(klaar => wacht(klaar)).then(async () => {
      performance.mark?.('aanv-3d-laden');
      const { start } = await import('/aanvraag/podium3d.js');
      const doek = h('canvas', { class: 'aanv-beeld-3d' });
      el.append(doek);
      scene = await start(doek, {
        stand,
        opOpgeven: reden => {
          scene = null;
          el.classList.remove('met-3d');
          setTimeout(() => doek.remove(), 600);
          if (reden === 'te traag' || reden === 'context kwijt') try { sessionStorage.setItem(TRAAG, reden); } catch { /* geen opslag */ }
        },
      });
      performance.mark?.('aanv-3d-klaar');
      // Pas tonen als het eerste beeld er staat (dan schuift het stilstaande beeld er zacht onder weg).
      requestAnimationFrame(() => el.classList.add('met-3d'));
      return scene;
    }).catch(() => {
      // Geen WebGL (of het lukte niet): deze sessie niet opnieuw proberen, dan laadt de volgende pagina het script niet voor niets.
      try { sessionStorage.setItem(TRAAG, 'geen webgl'); } catch { /* geen opslag */ }
      scene = null; el.classList.remove('met-3d'); el.querySelector('canvas')?.remove(); return null; });
    return laden;
  };
  return el;
}
