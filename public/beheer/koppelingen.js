// v3: Instellingen > Koppelingen (alleen een beheerder). Per dienst een kaart: wat het is, de velden, de toestand, en de knoppen
// Opslaan, Verbinding testen en Sleutel verwijderen. De server (src/routes/kantoor-koppelingen.js) stuurt nooit een geheim terug:
// alleen "ingesteld" en de laatste 4 tekens. Een leeg sleutelveld bij opslaan betekent "ongewijzigd laten".
// Niets hiervan gaat in het adres of in localStorage.
//
//   const k = await laadKoppelingen();   // vóór het opbouwen van Instellingen (de zoekfunctie leest de kaarten meteen)
//   k.kaarten                           // de kaarten voor het tabblad (klassen inst-kaart en inst-veld, zodat zoeken ze vindt)
import { h, toast, bevestig } from '/gedeeld.js';

const STAND_TEKST = { uit: 'Uit', nagebootst: 'Nagebootst', echt: 'Echt' };
const STAND_UITLEG = { uit: 'er gebeurt niets', nagebootst: 'de planner doet alsof, er gaat niets naar buiten', echt: 'de echte dienst' };
const TOESTAND_SOORT = { niet_ingesteld: '', niet_getest: 'let-op', werkt: 'goed', geweigerd: 'fout', fout: 'fout' };
const BRON_TEKST = { omgeving: 'uit de omgeving van de server', standaard: 'standaardadres', scherm: null };
let nr = 0;

const moment = op => (op ? new Date(op).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' }) : '');

/** Een aanroep die bij een fout ook het veld meegeeft (de gedeelde api() doet dat niet). */
async function roep(pad, { method = 'GET', body } = {}) {
  const res = await fetch('/api/beheer' + pad, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  let d = null;
  try { d = await res.json(); } catch { /* geen inhoud */ }
  if (!res.ok) throw Object.assign(new Error(d?.fout || `Fout ${res.status}`), { status: res.status, veld: d?.veld || null });
  return d;
}

export async function laadKoppelingen({ uitgelogd } = {}) {
  let lijst;
  try { ({ koppelingen: lijst } = await roep('/koppelingen')); } catch (e) {
    if (e.status === 401) uitgelogd?.();
    return { kaarten: [h('section', { class: 'kaart inst-kaart' }, h('h3', {}, 'Koppelingen'), h('p', { class: 'inst-stand let-op', role: 'alert' }, `De koppelingen konden niet worden geladen: ${e.message}`))] };
  }
  return { kaarten: lijst.map(k => kaart(k, { uitgelogd })) };
}

/** De tekst bij de toestand, bv. "Werkt, getest op 5 dec. 14:03". */
function toestandTekst(k) {
  if (k.toestand === 'werkt') return `Werkt, getest op ${moment(k.laatste_test?.op)}`;
  if (k.toestand === 'geweigerd') return 'Sleutel geweigerd';
  if (k.toestand === 'fout') return 'Test mislukt';
  return k.tekst;
}

function kaart(k, opties) {
  const el = h('section', { class: 'kaart inst-kaart kop-kaart', tabindex: '-1', 'data-dienst': k.dienst });
  vul(el, k, opties);
  return el;
}

function vul(el, k, { uitgelogd }) {
  el.dataset.toestand = k.toestand;
  const velden = {}; // naam -> { invoer, fout }
  let bezig = false;
  const uitslag = h('div', { class: 'kop-uitslag', role: 'status', 'aria-live': 'polite' });
  const algemeen = h('p', { class: 'kop-fout', role: 'alert', hidden: true });

  // ---- Stand: drie pillen. 'echt' is alleen te kiezen als de echte functies er zijn.
  const naam = `kop-stand-${k.dienst}`;
  const standen = ['uit', 'nagebootst', 'echt'].map(s => {
    const kan = k.standen.includes(s);
    const invoer = h('input', { type: 'radio', name: naam, value: s, checked: k.stand === s, disabled: !kan });
    return h('label', { class: 'kop-pil' + (kan ? '' : ' uit') }, invoer, h('span', {}, STAND_TEKST[s], kan ? null : h('small', {}, ' (volgt)')));
  });
  const standFout = h('p', { class: 'kop-veldfout', hidden: true });
  const standBron = k.stand_bron === 'scherm' ? null : k.stand_bron === 'omgeving' ? 'Nu ingesteld in de omgeving van de server.' : 'Nog niet gekozen; dit is de standaard.';
  const standVeld = h('fieldset', { class: 'kop-standen' }, h('legend', {}, 'Stand'),
    h('div', { class: 'kop-pillen' }, standen),
    h('p', { class: 'inst-hulp' }, `${STAND_TEKST[k.stand]}: ${STAND_UITLEG[k.stand]}.`, standBron ? ` ${standBron}` : '', k.echt_gebouwd ? '' : ' Echt volgt zodra de uitwisseling is gebouwd.'), standFout);
  const gekozenStand = () => el.querySelector(`input[name="${naam}"]:checked`)?.value || k.stand;

  // ---- Velden
  const keuzes = k.laatste_test?.extra || {};
  const veldEls = k.velden.map(v => {
    const id = `kop-${k.dienst}-${v.naam}-${++nr}`;
    const fout = h('p', { class: 'kop-veldfout', id: `${id}-fout`, hidden: true });
    const regels = [];
    let invoer;
    if (v.geheim) {
      const plek = v.onleesbaar ? 'Niet te lezen: opnieuw invullen' : v.ingesteld ? (v.laatste4 ? `Ingesteld, eindigt op ${v.laatste4}` : 'Ingesteld') : 'Niet ingesteld';
      invoer = h('input', { id, type: 'password', autocomplete: 'new-password', autocapitalize: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true', placeholder: plek });
      if (v.onleesbaar) regels.push(h('span', { class: 'kop-let-op' }, 'De bewaarde sleutel is niet te lezen (opgeslagen met een andere geheime sleutel op de server). Vul hem opnieuw in.'));
      else if (v.ingesteld && v.bron === 'omgeving') regels.push(`Ingesteld ${BRON_TEKST.omgeving}${v.laatste4 ? `, eindigt op ${v.laatste4}` : ''}. Vul hier een sleutel in om die te vervangen.`);
      else if (v.ingesteld) regels.push(`${v.gewijzigd ? `Gewijzigd door ${v.gewijzigd.door} op ${moment(v.gewijzigd.op)}. ` : ''}Laat leeg om hem te houden.`);
    } else if (v.soort === 'adres' && v.vast) {
      invoer = h('input', { id, type: 'url', value: v.waarde || '', readonly: true, class: 'kop-vast' });
      regels.push('Vast adres van de dienst.');
    } else if (v.soort === 'keuze') {
      const lijst = keuzes.administraties || [];
      const opties = lijst.map(a => h('option', { value: a.id, selected: a.id === (v.in_scherm ?? v.waarde) }, a.naam ? `${a.naam} (${a.id})` : a.id));
      if ((v.in_scherm ?? v.waarde) && !lijst.some(a => a.id === (v.in_scherm ?? v.waarde))) opties.unshift(h('option', { value: v.in_scherm ?? v.waarde, selected: true }, v.in_scherm ?? v.waarde));
      invoer = h('select', { id, disabled: !opties.length }, opties.length ? [h('option', { value: '' }, 'Kies...'), opties] : h('option', { value: '' }, 'Test eerst de verbinding'));
    } else {
      const soort = v.soort === 'adres' ? 'url' : v.soort === 'telefoon' ? 'tel' : 'text';
      invoer = h('input', { id, type: soort, value: v.in_scherm ?? '', placeholder: v.bron && v.bron !== 'scherm' && v.waarde ? v.waarde : v.voorbeeld || '', autocomplete: 'off', spellcheck: 'false',
        inputmode: v.soort === 'getal' ? 'numeric' : v.soort === 'telefoon' ? 'tel' : v.soort === 'adres' ? 'url' : null });
      if (v.bron === 'omgeving' && !v.in_scherm) regels.push(`Nu ${BRON_TEKST.omgeving}.`);
      if (v.in_scherm && v.bron !== 'scherm') regels.push(h('span', { class: 'kop-let-op' }, 'Geldt pas als de sleutel hier is ingevuld; nu geldt wat op de server staat.'));
    }
    invoer.setAttribute('aria-describedby', `${id}-hulp ${id}-fout`);
    velden[v.naam] = { invoer, fout, v };
    return h('div', { class: 'inst-veld' + (v.geheim ? ' kop-geheim' : '') }, h('label', { for: id }, v.label, v.verplicht ? null : h('span', { class: 'kop-optioneel' }, ' (optioneel)')), invoer,
      h('p', { class: 'inst-hulp', id: `${id}-hulp` }, [v.hulp, ...regels].filter(Boolean).flatMap((r, i) => (i ? [' ', r] : [r]))), fout);
  });

  // Wilmar: na een geslaagde test de winkel kiezen; dat vult organisatie en filiaal.
  let winkelKeuze = null;
  if (k.dienst === 'wilmar' && keuzes.winkels?.length && velden.organisatie_id && velden.filiaal_id) {
    const o = velden.organisatie_id.invoer, f = velden.filiaal_id.invoer;
    const nu = () => `${o.value || o.placeholder}|${f.value || f.placeholder}`;
    const id = `kop-winkel-${++nr}`;
    const sel = h('select', { id, onchange: () => { const [a, b] = sel.value.split('|'); if (a) { o.value = a; f.value = b; } } },
      h('option', { value: '' }, 'Kies een winkel...'), keuzes.winkels.map(w => h('option', { value: `${w.organisatie_id}|${w.filiaal_id}`, selected: `${w.organisatie_id}|${w.filiaal_id}` === nu() }, `${[w.naam, w.plaats].filter(Boolean).join(', ') || 'Winkel'} (${w.organisatie_id}/${w.filiaal_id})`)));
    winkelKeuze = h('div', { class: 'inst-veld kop-breed' }, h('label', { for: id }, 'Winkel in Wilmar'), sel, h('p', { class: 'inst-hulp' }, `${keuzes.winkels.length} ${keuzes.winkels.length === 1 ? 'winkel' : 'winkels'} gevonden bij de laatste test.`));
  }

  // ---- De laatste test
  function toonUitslag() {
    const t = k.laatste_test;
    const delen = [];
    if (k.toestand === 'niet_ingesteld') delen.push(h('p', {}, `Nog in te vullen: ${(k.mist || []).join(', ').toLowerCase()}.`));
    if (t) {
      delen.push(h('p', { class: 'kop-melding ' + (t.ok ? 'goed' : 'fout') }, h('strong', {}, t.ok ? 'Laatste test: ' : 'Laatste test mislukt: '), t.melding, h('span', { class: 'kop-wie' }, ` (${moment(t.op)}, ${t.door})`)));
      if (t.extra?.sjablonen?.length) delen.push(h('div', { class: 'kop-sjablonen' }, h('p', {}, 'Goedgekeurde sjablonen in WATI (kies ze bij WhatsApp):'), h('ul', {}, t.extra.sjablonen.map(s => h('li', {}, s)))));
    } else if (k.toestand !== 'niet_ingesteld') delen.push(h('p', {}, 'Nog niet getest. Klik op Verbinding testen.'));
    uitslag.replaceChildren(...delen);
  }
  toonUitslag();

  // ---- Knoppen
  const opslaan = h('button', { type: 'button', class: 'primair', onclick: () => doe('opslaan') }, 'Opslaan');
  const testen = h('button', { type: 'button', onclick: () => doe('testen') }, 'Verbinding testen');
  const heeftSchermSleutel = k.velden.some(v => v.geheim && (v.in_scherm || v.onleesbaar));
  const wissen = heeftSchermSleutel ? h('button', { type: 'button', class: 'gevaar', onclick: () => doe('wissen') }, 'Sleutel verwijderen') : null;

  function invoer() {
    const uit = { velden: {}, geheimen: {} };
    const stand = gekozenStand();
    if (stand !== k.stand) uit.stand = stand;
    for (const { invoer: i, v } of Object.values(velden)) {
      if (v.geheim) { if (i.value.trim()) uit.geheimen[v.naam] = i.value.trim(); }
      else if (!(v.soort === 'adres' && v.vast) && !i.disabled) uit.velden[v.naam] = i.value.trim();
    }
    return uit;
  }
  const gewijzigd = () => {
    const i = invoer();
    return Object.keys(i.geheimen).length || i.stand !== undefined || Object.entries(i.velden).some(([n, w]) => w !== String(k.velden.find(v => v.naam === n)?.in_scherm ?? ''));
  };
  function wisFouten() {
    algemeen.hidden = true; standFout.hidden = true;
    for (const { fout, invoer: i } of Object.values(velden)) { fout.hidden = true; i.removeAttribute('aria-invalid'); }
  }
  function toonFout(e) {
    if (e.status === 401) return uitgelogd?.();
    const doel = e.veld === 'stand' ? { fout: standFout } : velden[e.veld];
    if (doel) { doel.fout.textContent = e.message; doel.fout.hidden = false; doel.invoer?.setAttribute('aria-invalid', 'true'); doel.invoer?.focus(); }
    else { algemeen.textContent = e.message; algemeen.hidden = false; }
  }
  function opnieuw(nieuw, focus) {
    const plek = el.getBoundingClientRect().top;
    el.replaceChildren();
    vul(el, nieuw, { uitgelogd });
    // De kaart blijft op dezelfde plek in beeld, en de focus op de knop waarmee je bezig was.
    window.scrollBy(0, el.getBoundingClientRect().top - plek);
    if (focus) el.querySelector(`[data-knop="${focus}"]`)?.focus({ preventScroll: true });
  }
  async function doe(wat) {
    if (bezig) return;
    wisFouten();
    if (wat === 'wissen' && !(await bevestig({ titel: `Sleutel van ${k.naam} verwijderen?`, tekst: 'De sleutel die hier is ingevuld wordt gewist. Staat er een sleutel in de omgeving van de server, dan geldt die weer. Dit is niet terug te draaien: je moet de sleutel daarna opnieuw invullen.', ja: 'Verwijderen', nee: 'Terug', gevaarlijk: true }))) return;
    bezig = true;
    for (const b of [opslaan, testen, wissen]) if (b) b.disabled = true;
    const was = { opslaan: 'Opslaan', testen: 'Verbinding testen', wissen: 'Sleutel verwijderen' }[wat];
    const knop = { opslaan, testen, wissen }[wat];
    knop.textContent = wat === 'testen' ? 'Bezig met testen...' : wat === 'wissen' ? 'Bezig...' : 'Bezig met opslaan...';
    el.setAttribute('aria-busy', 'true');
    let nieuw = null;
    try {
      if (wat === 'wissen') { nieuw = await roep(`/koppelingen/${k.dienst}/sleutel`, { method: 'DELETE' }); toast(`De sleutel van ${k.naam} is verwijderd.`); }
      else {
        // Testen met wijzigingen die nog niet zijn opgeslagen: eerst opslaan, dan testen wat er staat.
        if (wat === 'opslaan' || gewijzigd()) nieuw = await roep(`/koppelingen/${k.dienst}`, { method: 'PUT', body: invoer() });
        if (wat === 'testen') {
          const r = await roep(`/koppelingen/${k.dienst}/test`, { method: 'POST', body: {} });
          nieuw = r.koppeling;
          toast(r.uitslag.ok ? `${k.naam}: ${r.uitslag.melding}` : `${k.naam}: ${r.uitslag.melding}`, { soort: r.uitslag.ok ? 'goed' : 'fout', ms: 6000 });
        } else toast(`${k.naam} is opgeslagen.`);
      }
    } catch (e) {
      bezig = false; el.removeAttribute('aria-busy');
      for (const b of [opslaan, testen, wissen]) if (b) b.disabled = false;
      knop.textContent = was;
      // Wat er al was opgeslagen (bij opslaan-en-testen) staat er; de velden houden wat je had getypt.
      return toonFout(e);
    }
    opnieuw(nieuw, wat === 'wissen' ? 'opslaan' : wat);
  }
  opslaan.dataset.knop = 'opslaan'; testen.dataset.knop = 'testen';

  // ---- Laatste wijzigingen (wie, wanneer, welk veld; nooit een waarde)
  const labels = Object.fromEntries([...k.velden.map(v => [v.naam, v.label.toLowerCase()]), ['stand', 'stand']]);
  const wijzigingen = k.wijzigingen?.length ? h('details', { class: 'kop-wijzigingen' }, h('summary', {}, 'Laatste wijzigingen'),
    h('ul', {}, k.wijzigingen.map(w => h('li', {}, h('span', { class: 'kop-wie' }, moment(w.op)), ` ${w.door || 'onbekend'}: ${w.wat}${w.velden?.length ? ` (${w.velden.map(v => labels[v] || v).join(', ')})` : ''}`)))) : null;

  el.append(...[
    h('div', { class: 'kop-kop' }, h('h3', {}, k.naam), h('span', { class: `label ${TOESTAND_SOORT[k.toestand] || ''}` }, toestandTekst(k))),
    h('p', { class: 'inst-uitleg' }, k.wat),
    h('p', { class: 'kop-nu' }, k.nu_al),
    k.onleesbaar ? h('p', { class: 'inst-stand let-op' }, 'Een bewaarde sleutel is niet te lezen: hij is opgeslagen met een andere geheime sleutel op de server. Vul hem opnieuw in of verwijder hem.') : null,
    h('form', { class: 'kop-form', autocomplete: 'off', onsubmit: e => { e.preventDefault(); doe('opslaan'); } },
      // Een onzichtbaar gebruikersnaamveld: zo stellen wachtwoordbeheerders niet voor om de sleutel als inlog te bewaren.
      h('input', { type: 'text', name: 'gebruikersnaam', autocomplete: 'username', hidden: true, tabindex: '-1', 'aria-hidden': 'true', value: `koppeling-${k.dienst}` }),
      standVeld,
      winkelKeuze,
      h('div', { class: 'inst-velden kop-velden' }, veldEls)),
    uitslag, algemeen,
    h('div', { class: 'kop-knoppen' }, opslaan, testen, wissen),
    h('p', { class: 'inst-hulp kop-test-uitleg' }, k.test_uitleg),
    wijzigingen].filter(Boolean)); // append() zou null als de tekst "null" tonen
}
