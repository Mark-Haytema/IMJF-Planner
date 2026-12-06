// Instellingen > Bedrijf en huisstijl > Achtergronden (alleen een beheerder). Twee kaarten:
//   1. per scherm (aanvraagformulier en de vijf inlogschermen) kiezen welke achtergrond erachter staat, of geen;
//   2. de beschikbare achtergronden: de meegeleverde en de eigen, met een formulier om er een toe te voegen
//      (een foto, eventueel met een korte video die als lus speelt).
// Een wijziging wordt meteen bewaard (los van de knop Opslaan van de andere instellingen); de server is
// src/routes/kantoor-achtergronden.js. De foto wordt hier in de browser verkleind vóór het versturen: dat scheelt
// megabytes en haalt de gegevens uit de camera (plaats, tijd) eruit.
//
//   const a = await laadAchtergronden();   // vóór het opbouwen van Instellingen (de zoekfunctie leest de kaarten meteen)
//   a.kaarten
import { h, toast, bevestig } from '/gedeeld.js';
import { vergeetAchtergronden } from '/achtergrond.js';

const LANGSTE_ZIJDE = 1920;   // groter heeft achter een formulier geen zin
const PLEKKEN = [[20, 'Links'], [50, 'Midden'], [80, 'Rechts']];
const WAZEN = [[1, 'Licht (standaard)'], [2, 'Donkerder'], [3, 'Donkerst']];
let nr = 0;

async function roep(pad, { method = 'GET', body, bestand } = {}) {
  const headers = bestand ? { 'Content-Type': bestand.type || 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : undefined;
  const res = await fetch('/api/beheer/achtergronden' + pad, { method, credentials: 'same-origin', headers, body: bestand || (body ? JSON.stringify(body) : undefined) });
  let d = null;
  try { d = await res.json(); } catch { /* geen inhoud */ }
  if (!res.ok) throw Object.assign(new Error(d?.fout || `Fout ${res.status}`), { status: res.status });
  return d;
}

/** Grootte in gewone woorden: '0,4 MB', en bij een klein bestand '80 kB'. */
const mb = bytes => (bytes < 104858 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / 1048576).toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`);

/** Verkleint een foto tot hooguit LANGSTE_ZIJDE en maakt er een jpg van (zonder de gegevens uit de camera). */
async function verklein(bestand, maxBytes) {
  let beeld;
  try { beeld = await createImageBitmap(bestand, { imageOrientation: 'from-image' }); } catch { throw new Error('Deze foto kan hier niet worden gelezen. Gebruik een jpg, png of webp.'); }
  const schaal = Math.min(1, LANGSTE_ZIJDE / Math.max(beeld.width, beeld.height));
  const doek = document.createElement('canvas');
  doek.width = Math.round(beeld.width * schaal); doek.height = Math.round(beeld.height * schaal);
  doek.getContext('2d').drawImage(beeld, 0, 0, doek.width, doek.height);
  beeld.close?.();
  for (const kwaliteit of [0.84, 0.72, 0.6]) {
    const blob = await new Promise(klaar => doek.toBlob(klaar, 'image/jpeg', kwaliteit));
    if (blob && blob.size <= maxBytes) return blob;
  }
  throw new Error('Deze foto blijft te groot. Kies een andere foto.');
}

export async function laadAchtergronden({ uitgelogd } = {}) {
  const keuzeKaart = h('section', { class: 'kaart inst-kaart', tabindex: '-1' });
  const lijstKaart = h('section', { class: 'kaart inst-kaart', tabindex: '-1' });
  let d;
  try { d = await roep(''); } catch (e) {
    if (e.status === 401) uitgelogd?.();
    return { kaarten: [h('section', { class: 'kaart inst-kaart' }, h('h3', {}, 'Achtergronden'), h('p', { class: 'inst-stand let-op', role: 'alert' }, `De achtergronden konden niet worden geladen: ${e.message}`))] };
  }

  /** Een aanroep die bewaart: daarna opnieuw tekenen, de browser laten vergeten wat hij had onthouden, en een melding. */
  async function doe(werk, klaarTekst, { focus = null } = {}) {
    try {
      d = await werk();
      vergeetAchtergronden();
      teken();
      if (klaarTekst) toast(klaarTekst);
      if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
      return true;
    } catch (e) {
      if (e.status === 401) uitgelogd?.();
      toast(e.message, { soort: 'fout', ms: 7000 });
      return false;
    }
  }

  const naamVan = code => d.achtergronden.find(a => a.code === code)?.naam || null;
  const gebruik = code => d.schermen.filter(s => s.achtergrond === code).map(s => s.naam);

  function tekenKeuze() {
    const rijen = d.schermen.map(s => {
      const id = `ag-scherm-${s.code}`;
      const gekozen = d.achtergronden.find(a => a.code === s.achtergrond);
      const kies = h('select', { id, onchange: e => doe(() => roep('/keuze', { method: 'PUT', body: { scherm: s.code, achtergrond: e.target.value } }),
        `${s.naam}: ${naamVan(e.target.value) || 'geen achtergrond'}.`, { focus: id }) },
        h('option', { value: '', selected: !gekozen }, 'Geen achtergrond'),
        d.achtergronden.map(a => h('option', { value: a.code, selected: a.code === s.achtergrond }, a.naam)));
      return h('div', { class: 'inst-veld ag-rij' },
        gekozen ? h('img', { class: 'ag-duim klein', src: gekozen.foto, alt: '', loading: 'lazy' }) : h('span', { class: 'ag-duim klein leeg', 'aria-hidden': 'true' }),
        h('div', { class: 'ag-rij-veld' }, h('label', { for: id }, s.naam), kies));
    });
    keuzeKaart.replaceChildren(h('h3', {}, 'Achtergrond per scherm'),
      h('p', { class: 'inst-uitleg' }, 'De foto (met of zonder bewegende lus) achter het aanvraagformulier en achter elk inlogscherm. Een keuze wordt meteen bewaard; bezoekers zien hem binnen vijf minuten. Met "Geen achtergrond" ziet een inlogscherm eruit zoals voorheen, en is het formulier effen donker.'),
      h('div', { class: 'ag-rijen' }, rijen));
  }

  function tegel(a) {
    const waar = gebruik(a.code);
    const delen = [a.eigen ? 'Eigen' : 'Meegeleverd', a.video ? 'foto met video' : 'alleen een foto'];
    if (a.eigen) delen.push(mb((a.foto_grootte || 0) + (a.video_grootte || 0)));
    const kop = h('div', { class: 'ag-tegel-kop' }, h('strong', {}, a.naam), h('span', { class: 'ag-soort' }, delen.join(' · ')),
      h('span', { class: 'ag-waar' }, waar.length ? `Staat achter: ${waar.join(', ')}.` : 'Staat nu achter geen enkel scherm.'));
    if (!a.eigen) return h('article', { class: 'ag-tegel' }, h('img', { class: 'ag-duim', src: a.foto, alt: '', loading: 'lazy' }), kop);

    const basis = `ag-${a.id}-${++nr}`;
    const pad = `/${a.id}`;
    const naam = h('input', { id: `${basis}-naam`, value: a.naam, maxlength: 60, onchange: e => doe(() => roep(pad, { method: 'PUT', body: { naam: e.target.value } }), 'Naam bewaard.') });
    const plekken = PLEKKEN.some(([p]) => p === a.plek) ? PLEKKEN : [...PLEKKEN, [a.plek, `Eigen plek (${a.plek}%)`]];
    const plek = h('select', { id: `${basis}-plek`, onchange: e => doe(() => roep(pad, { method: 'PUT', body: { plek: Number(e.target.value) } }), 'Bewaard.') },
      plekken.map(([p, t]) => h('option', { value: p, selected: p === a.plek }, t)));
    const waas = h('select', { id: `${basis}-waas`, onchange: e => doe(() => roep(pad, { method: 'PUT', body: { waas: Number(e.target.value) } }), 'Bewaard.') },
      WAZEN.map(([w, t]) => h('option', { value: w, selected: w === a.waas }, t)));
    const videoKies = h('input', { type: 'file', accept: 'video/mp4', hidden: true, onchange: async e => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > d.grenzen.video_mb * 1048576) return toast(`Deze video is te groot (${mb(f.size)}): hooguit ${d.grenzen.video_mb} MB.`, { soort: 'fout', ms: 7000 });
      await doe(() => roep(`${pad}/video`, { method: 'PUT', bestand: f }), 'Video bewaard.');
    } });
    return h('article', { class: 'ag-tegel eigen' }, h('img', { class: 'ag-duim', src: a.foto, alt: '', loading: 'lazy' }), h('div', { class: 'ag-tegel-rest' }, kop,
      h('div', { class: 'inst-velden ag-velden' },
        h('div', { class: 'inst-veld' }, h('label', { for: naam.id }, 'Naam'), naam),
        h('div', { class: 'inst-veld' }, h('label', { for: plek.id }, 'In beeld op een telefoon'), plek),
        h('div', { class: 'inst-veld' }, h('label', { for: waas.id }, 'Donkere waas'), waas)),
      h('div', { class: 'ag-knoppen' }, videoKies,
        h('button', { type: 'button', class: 'mini', onclick: () => videoKies.click() }, a.video ? 'Video vervangen' : 'Video toevoegen'),
        a.video ? h('button', { type: 'button', class: 'mini', onclick: () => doe(() => roep(`${pad}/video`, { method: 'DELETE' }), 'Video weggehaald; de foto blijft.') }, 'Video weghalen') : null,
        h('button', { type: 'button', class: 'mini gevaar', onclick: async () => {
          const ja = await bevestig({ titel: `"${a.naam}" verwijderen?`, gevaarlijk: true, ja: 'Verwijderen',
            tekst: waar.length ? `Hij staat nu achter: ${waar.join(', ')}. Die schermen hebben daarna geen achtergrond, tot je een andere kiest.` : 'De foto en de video worden gewist.' });
          if (ja) doe(() => roep(pad, { method: 'DELETE' }), 'Achtergrond verwijderd.');
        } }, 'Verwijderen'))));
  }

  function nieuwFormulier() {
    const aantalEigen = d.achtergronden.filter(a => a.eigen).length;
    if (aantalEigen >= d.grenzen.max_eigen) return h('p', { class: 'inst-hulp' }, `Er zijn ${d.grenzen.max_eigen} eigen achtergronden; meer kan niet. Verwijder er een om een nieuwe toe te voegen.`);
    const naam = h('input', { id: 'ag-nieuw-naam', maxlength: 60, placeholder: 'bv. De bus voor de deur' });
    const foto = h('input', { id: 'ag-nieuw-foto', type: 'file', accept: 'image/jpeg,image/png,image/webp' });
    const video = h('input', { id: 'ag-nieuw-video', type: 'file', accept: 'video/mp4' });
    const fout = h('p', { class: 'ag-fout', role: 'alert', hidden: true });
    const knop = h('button', { type: 'submit', class: 'primair' }, 'Toevoegen');
    const meld = (tekst, el) => { fout.textContent = tekst; fout.hidden = false; el?.focus(); };
    return h('form', { class: 'ag-nieuw', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      fout.hidden = true;
      const f = foto.files?.[0], v = video.files?.[0];
      if (!naam.value.trim()) return meld('Geef de achtergrond een naam.', naam);
      if (!f) return meld('Kies een foto.', foto);
      if (v && v.size > d.grenzen.video_mb * 1048576) return meld(`Deze video is te groot (${mb(v.size)}): hooguit ${d.grenzen.video_mb} MB.`, video);
      knop.disabled = true; knop.textContent = 'Bezig...';
      try {
        const klein = await verklein(f, d.grenzen.foto_mb * 1048576);
        let uit = await roep(`?naam=${encodeURIComponent(naam.value.trim())}`, { method: 'POST', bestand: klein });
        let metVideo = true;
        if (v) {
          try { uit = await roep(`/${uit.nieuw.id}/video`, { method: 'PUT', bestand: v }); } catch (err) { metVideo = false; toast(`De foto is toegevoegd, maar de video niet: ${err.message}`, { soort: 'fout', ms: 9000 }); d = await roep(''); }
        }
        if (metVideo) d = uit;
        vergeetAchtergronden();
        teken();
        if (metVideo) toast('Achtergrond toegevoegd. Kies hierboven achter welk scherm hij komt.');
      } catch (err) {
        if (err.status === 401) uitgelogd?.();
        knop.disabled = false; knop.textContent = 'Toevoegen';
        meld(err.message);
      }
    } },
      h('h4', {}, 'Eigen achtergrond toevoegen'),
      h('div', { class: 'inst-velden' },
        h('div', { class: 'inst-veld' }, h('label', { for: naam.id }, 'Naam'), naam, h('p', { class: 'inst-hulp' }, 'Alleen voor jullie zelf, om hem terug te vinden.')),
        h('div', { class: 'inst-veld' }, h('label', { for: foto.id }, 'Foto'), foto, h('p', { class: 'inst-hulp' }, 'Een jpg, png of webp, liggend. Hij wordt hier vanzelf verkleind. Donkere, rustige foto\'s werken het best: de tekst staat eroverheen.')),
        h('div', { class: 'inst-veld' }, h('label', { for: video.id }, 'Video ', h('span', { class: 'kop-optioneel' }, '(optioneel)')), video,
          h('p', { class: 'inst-hulp' }, `Een mp4 zonder geluid van dezelfde foto, hooguit ${d.grenzen.video_mb} MB (liever onder 1 MB: hij speelt ook op een telefoon). Hij wordt herhaald, dus laat begin en eind op elkaar aansluiten.`))),
      h('p', { class: 'inst-hulp' }, 'De achtergrond is voor iedereen te zien. Gebruik alleen eigen beeld, zonder klantgegevens (een scherm, een reparatiekaart, een adres), en met iemand herkenbaar in beeld alleen als die persoon dat goed vindt.'),
      fout, h('div', { class: 'ag-knoppen' }, knop));
  }

  function tekenLijst() {
    lijstKaart.replaceChildren(h('h3', {}, 'Beschikbare achtergronden'),
      h('p', { class: 'inst-uitleg' }, 'De meegeleverde achtergronden en die jullie zelf hebben toegevoegd. Bij een eigen achtergrond stel je in welk deel van de foto op een staand scherm in beeld blijft en hoe donker de waas eroverheen is.'),
      h('div', { class: 'ag-lijst' }, d.achtergronden.map(tegel)),
      nieuwFormulier());
  }

  function teken() { tekenKeuze(); tekenLijst(); }
  // Een fout hier mag de rest van Instellingen niet meenemen.
  try { teken(); } catch (e) {
    console.error(e);
    return { kaarten: [h('section', { class: 'kaart inst-kaart' }, h('h3', {}, 'Achtergronden'), h('p', { class: 'inst-stand let-op', role: 'alert' }, 'De achtergronden konden niet worden getoond. Herlaad de pagina.'))] };
  }
  return { kaarten: [keuzeKaart, lijstKaart] };
}
