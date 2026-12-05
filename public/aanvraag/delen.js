// Kleine bouwstenen die het aanvraagformulier (/aanvraag/app.js) en de statuspagina (/aanvraag/status.js) delen:
// de kop op het zwarte podium, een veld met vertaalde "(niet verplicht)", een vinkvak en het uploaden van bestanden
// met teksten in de taal van de bezoeker. (De versies in /gedeeld.js hebben alleen Nederlandse teksten; zie het verslag.)
import { h, icoon, veld, logoVan } from '/gedeeld.js';

/** De kop op het zwarte podium: het lichte logo links, rechts de taalknop en wie er is ingelogd. */
export function podiumKop({ huisstijl, rechts = [] }) {
  // Op zwart altijd het lichte logo; een eigen logo uit Instellingen staat op een wit plaatje (kan donker zijn).
  const logo = huisstijl?.logo
    ? h('span', { class: 'aanv-logo-plaat' }, h('img', { src: logoVan(huisstijl), alt: huisstijl?.naam || 'IkMaakJeFiets' }))
    : h('img', { src: logoVan(huisstijl, true), alt: huisstijl?.naam || 'IkMaakJeFiets' });
  return h('div', { class: 'aanv-podium-kop' }, h('a', { class: 'aanv-logo', href: '/' }, logo), h('div', { class: 'aanv-podium-rechts' }, rechts));
}

/** veld() uit /gedeeld.js, met "(niet verplicht)" in de taal van de bezoeker. */
export function taalVeld(T, opties) {
  const v = veld(opties);
  v.querySelector('.v2-optioneel')?.replaceChildren(` ${T('optioneel')}`);
  return v;
}

/** Een vinkvak met label (zakelijk, Fast Lane, toestemmingen). el.zetFout(tekst) zet een melding eronder. */
export function vinkvak({ tekst, aan, opWissel, naam, extra = null, klasse = '' }) {
  const foutId = `aanv-vink-${naam}-fout`;
  const invoer = h('input', { type: 'checkbox', name: naam, checked: aan, 'aria-describedby': foutId, onchange: e => opWissel(e.target.checked) });
  const fout = h('p', { class: 'v2-veld-fout', role: 'alert', id: foutId });
  const el = h('div', { class: `aanv-vink ${klasse}`.trim() }, h('label', {}, invoer, h('span', { class: 'aanv-vink-tekst' }, tekst), extra), fout);
  el.invoer = invoer;
  el.zetFout = t => { fout.textContent = t || ''; el.classList.toggle('met-fout', !!t); invoer.setAttribute('aria-invalid', t ? 'true' : 'false'); };
  return el;
}

/**
 * Een knop om bestanden te kiezen die meteen worden geüpload, met voortgang. Wat gelukt is gaat naar opGeupload(bijlage)
 * (het scherm toont het zelf); hier blijft alleen staan wat nog loopt of mislukte. De server controleert alles opnieuw.
 */
export function uploadKnop({ T, uploadUrl, tekst, max = 12, maxMb = 100, opGeupload = null,
  accept = 'image/jpeg,image/png,image/webp,image/heic,.heic,video/mp4,video/quicktime,application/pdf' }) {
  const lijst = h('ul', { class: 'v2-bestanden aanv-upload-lijst' });
  let gedaan = 0;
  const invoer = h('input', { type: 'file', multiple: true, accept, class: 'alleen-lezer', onchange: () => { [...invoer.files].forEach(stuur); invoer.value = ''; } });
  const knop = h('label', { class: 'v2-bestand-knop aanv-upload-knop' }, invoer, icoon('foto'), h('span', {}, tekst));
  const el = h('div', { class: 'v2-bestandskiezer aanv-upload' }, knop, lijst);
  el.bezig = () => !!lijst.querySelector('.bezig');

  function stuur(bestand) {
    const balk = h('progress', { max: 100, value: 0 });
    const status = h('span', { class: 'v2-bestand-status' }, T('upload_bezig'));
    const beeld = bestand.type.startsWith('image/') && !/heic/i.test(bestand.type) ? h('img', { src: URL.createObjectURL(bestand), alt: '' })
      : icoon(bestand.type.startsWith('video/') ? 'video' : bestand.type === 'application/pdf' ? 'document' : 'foto');
    const rij = h('li', { class: 'v2-bestand bezig' }, h('span', { class: 'v2-bestand-beeld' }, beeld), h('span', { class: 'v2-bestand-naam' }, bestand.name, status), balk);
    lijst.append(rij);
    const mislukt = reden => {
      rij.classList.remove('bezig'); rij.classList.add('mislukt'); balk.remove(); status.textContent = reden;
      rij.append(h('button', { type: 'button', class: 'mini v2-bestand-weg', 'aria-label': `${T('weghalen')}: ${bestand.name}`, onclick: () => rij.remove() }, icoon('kruis')));
    };
    if (gedaan + lijst.querySelectorAll('.bezig').length > max) return mislukt(T('upload_max', max));
    if (bestand.size > maxMb * 1024 * 1024) return mislukt(T('upload_te_groot', maxMb));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl);
    xhr.setRequestHeader('Content-Type', bestand.type || 'application/octet-stream');
    xhr.setRequestHeader('X-Bestandsnaam', encodeURIComponent(bestand.name).slice(0, 200));
    xhr.upload.onprogress = e => { if (e.lengthComputable) balk.value = Math.round((e.loaded / e.total) * 100); };
    xhr.onerror = () => mislukt(T('upload_geen_verbinding'));
    xhr.onload = () => {
      let data = null; try { data = JSON.parse(xhr.responseText); } catch { /* geen json */ }
      if (xhr.status === 429) return mislukt(T('te_veel'));
      if (xhr.status < 200 || xhr.status >= 300) return mislukt(data?.fout || T('fout_algemeen'));
      gedaan++;
      rij.remove();
      opGeupload?.(data);
    };
    xhr.send(bestand);
  }
  return el;
}
