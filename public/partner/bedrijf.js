// Partnerportaal: het bedrijf. Bedrijfsgegevens bekijken (wijzigen loopt via kantoor, behalve het telefoonnummer en het
// e-mailadres voor contact), de collega's van hetzelfde bedrijf zien (toevoegen via kantoor) en het eigen wachtwoord wijzigen.
import { h, icoon, veld, toast } from '/gedeeld.js';
import { vraag, zetVeldfouten, metKnop, titel, adresRegel, datum, kortMoment } from './hulp.js';

export async function bedrijf(ik) {
  titel('Bedrijf');
  const { bedrijf: b, collegas } = await vraag('/bedrijf');

  // Contact: telefoon en e-mail mag de partner zelf wijzigen.
  const tel = veld({ label: 'Telefoon voor contact', naam: 'contact_telefoon', type: 'tel', inputmode: 'tel', autocomplete: 'tel', verplicht: true, waarde: b.contact_telefoon || '', maxlength: 40 });
  const mail = veld({ label: 'E-mail voor contact', naam: 'contact_email', type: 'email', inputmode: 'email', autocomplete: 'email', autocapitalize: 'off', verplicht: true, waarde: b.contact_email || '', maxlength: 200,
    hulp: 'Hier mailt kantoor over werkorders en facturen. Inloggen blijft met je eigen e-mailadres.' });
  const opslaan = h('button', { type: 'submit', class: 'primair' }, 'Opslaan');
  const contact = h('form', { novalidate: true, class: 'prt-contact', onsubmit: async e => {
    e.preventDefault();
    const f = {};
    if (tel.invoer.value.replace(/\D/g, '').length < 9) f.contact_telefoon = 'Vul een geldig telefoonnummer in.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail.invoer.value.trim())) f.contact_email = 'Vul een geldig e-mailadres in.';
    if (zetVeldfouten({ contact_telefoon: tel, contact_email: mail }, f)) return;
    await metKnop(opslaan, async () => {
      try { await vraag('/bedrijf', { body: { contact_telefoon: tel.invoer.value.trim(), contact_email: mail.invoer.value.trim() } }); toast('Contactgegevens opgeslagen'); }
      catch (err) { if (!zetVeldfouten({ contact_telefoon: tel, contact_email: mail }, err.velden)) toast(err.message, { soort: 'fout' }); }
    }, 'Opslaan...');
  } }, h('div', { class: 'prt-twee' }, tel, mail), h('div', { class: 'rij' }, opslaan));

  // Wachtwoord wijzigen
  const huidig = veld({ label: 'Huidig wachtwoord', naam: 'huidig', type: 'password', autocomplete: 'current-password', verplicht: true });
  const nieuw = veld({ label: 'Nieuw wachtwoord', naam: 'nieuw', type: 'password', autocomplete: 'new-password', verplicht: true, hulp: 'Minstens 10 tekens. Andere apparaten worden daarna uitgelogd.', minlength: 10 });
  const wwKnop = h('button', { type: 'submit', class: 'primair' }, 'Wachtwoord wijzigen');
  const ww = h('form', { novalidate: true, onsubmit: async e => {
    e.preventDefault();
    const f = {};
    if (!huidig.invoer.value) f.huidig = 'Vul je huidige wachtwoord in.';
    if (nieuw.invoer.value.length < 10) f.nieuw = 'Kies een wachtwoord van minstens 10 tekens.';
    if (zetVeldfouten({ huidig, nieuw }, f)) return;
    await metKnop(wwKnop, async () => {
      try {
        await vraag('/wachtwoord', { body: { huidig: huidig.invoer.value, nieuw: nieuw.invoer.value } });
        huidig.invoer.value = ''; nieuw.invoer.value = '';
        toast('Je wachtwoord is gewijzigd');
      } catch (err) { if (!zetVeldfouten({ huidig, nieuw }, err.velden)) toast(err.message, { soort: 'fout' }); }
    }, 'Wijzigen...');
  } }, h('input', { type: 'text', name: 'username', autocomplete: 'username', value: ik.email, hidden: true, readonly: true }), huidig, nieuw, h('div', { class: 'rij' }, wwKnop));

  const rij = (t, w) => [h('dt', {}, t), h('dd', {}, w || h('span', { class: 'zacht' }, '–'))];
  // Niet 'prt-bedrijf': die klasse is het bedrijfslabel in de balk (inline-flex) en zette deze pagina naast elkaar.
  return h('div', { class: 'prt-scherm prt-bedrijfscherm' },
    h('div', { class: 'prt-paginakop' }, h('div', {}, h('h1', {}, b.naam), h('p', { class: 'zacht' }, `Partner sinds ${datum(b.aangemaakt_op)}`))),
    h('div', { class: 'prt-detail-raster' },
      h('div', { class: 'prt-kolom' },
        h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-b-gegevens' }, h('h2', { id: 'prt-b-gegevens' }, 'Bedrijfsgegevens'),
          h('dl', { class: 'prt-gegevens' }, rij('Naam', b.naam), rij('KvK-nummer', b.kvk), rij('Adres', adresRegel(b)), rij('Contactpersoon', b.contact_naam)),
          h('p', { class: 'zacht klein prt-noot' }, icoon('info'), 'Klopt er iets niet? Geef wijzigingen door aan kantoor; die passen we voor je aan.')),
        h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-b-contact' }, h('h2', { id: 'prt-b-contact' }, 'Contact'), contact)),
      h('div', { class: 'prt-kolom' },
        h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-b-collega' }, h('h2', { id: 'prt-b-collega' }, `Collega's (${collegas.length})`),
          h('ul', { class: 'prt-collegas' }, collegas.map(c => h('li', { class: c.actief ? '' : 'uit' }, icoon('persoon', { klasse: 'prt-collega-icoon' }),
            h('div', {}, h('strong', {}, c.naam, c.ik ? h('span', { class: 'zacht' }, ' (jij)') : null), h('span', { class: 'zacht klein' }, c.email)),
            h('span', { class: 'zacht klein prt-collega-stand' }, !c.actief ? 'uitgeschakeld' : !c.heeft_wachtwoord ? 'uitgenodigd' : c.laatst_ingelogd ? `laatst ${kortMoment(c.laatst_ingelogd)}` : 'nog niet ingelogd')))),
          h('p', { class: 'zacht klein prt-noot' }, icoon('info'), 'Een collega toevoegen of uitschakelen? Vraag het kantoor; je collega krijgt dan een mail met een link om een wachtwoord te kiezen.')),
        h('section', { class: 'kaart prt-blok', 'aria-labelledby': 'prt-b-ww' }, h('h2', { id: 'prt-b-ww' }, 'Wachtwoord'), h('p', { class: 'zacht klein' }, `Ingelogd als ${ik.email}`), ww))));
}
