// De gedeelde achtergrond achter het aanvraagformulier en de inlogschermen (klant, partner, kantoor, werkplaats,
// monteur): een eigen foto van IkMaakJeFiets als stilstaand beeld en, als het mag, dezelfde foto als rustige lus.
// De bestanden staan in /achtergrond/<naam>.jpg en .mp4; de opmaak staat in stijl.css bij ".achter".
//
//   monteur     een monteur bij het brandende achterlicht, in het donker (met akkoord van Mark herkenbaar in beeld)
//   fietsenrij  een rij e-bikes in de donkere werkplaats, één koplamp aan (concept)
//   standaard   een fiets in de montagestandaard
//
// De video wordt pas opgehaald als het scherm al bruikbaar is, en niet bij "minder beweging" of databesparing: dan
// blijft de foto stilstaan. Lukt er iets niet, dan is de achtergrond gewoon donker.
// Proberen hoe een andere foto staat: zet ?achtergrond=<naam> achter het adres.
const NAMEN = ['monteur', 'fietsenrij', 'standaard'];

/** Zet de achtergrond. Met { inlog: true } krijgt de pagina ook de donkere opmaak van een inlogscherm (body.inlog-achter). */
export function zetAchtergrond(naam, { inlog = false } = {}) {
  const proef = new URLSearchParams(location.search).get('achtergrond');
  if (NAMEN.includes(proef)) naam = proef;
  if (!NAMEN.includes(naam)) return;
  document.body.classList.toggle('inlog-achter', inlog);
  let vak = document.querySelector('body > .achter');
  if (vak?.dataset.naam === naam) return;
  vak?.remove();
  vak = document.createElement('div');
  vak.className = 'achter'; vak.dataset.naam = naam; vak.setAttribute('aria-hidden', 'true');
  document.body.prepend(vak);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) return;
  const haal = () => {
    if (!vak.isConnected) return;       // intussen ingelogd: de achtergrond is al weg
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.tabIndex = -1;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.disablePictureInPicture = true;
    v.addEventListener('playing', () => vak.classList.add('speelt'), { once: true });
    v.addEventListener('error', () => v.remove(), { once: true });
    v.src = `/achtergrond/${naam}.mp4`;
    vak.append(v);
    v.play().catch(() => v.remove());   // autoplay geweigerd (bv. energiebesparing): het stilstaande beeld blijft
  };
  if (window.requestIdleCallback) requestIdleCallback(haal, { timeout: 2500 }); else setTimeout(haal, 800);
}

/** Haal de achtergrond weg (na het inloggen): de video stopt en de pagina krijgt haar gewone opmaak terug. */
export function wisAchtergrond() {
  const vak = document.querySelector('body > .achter');
  if (vak) { vak.querySelector('video')?.pause(); vak.remove(); }
  document.body.classList.remove('inlog-achter');
}
