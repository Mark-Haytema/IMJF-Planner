// v2 kantoor: Partners. Lijst met stand (aangemeld, actief, geblokkeerd) en een teller voor nieuwe aanmeldingen; de
// partnerkaart met bedrijfsgegevens, contactpersonen (toevoegen, uitnodigen, blokkeren), afspraken en notities, en de
// aanvragen van de partner. Besluiten (goedkeuren, afwijzen, blokkeren, deblokkeren) mailen de partner.
// Routes: src/routes/kantoor-partners.js. Contract met beheer.js: zie public/beheer/klanten.js.
import { h, veld, leeg, toast, bevestig, icoon } from '/gedeeld.js';
import { vraag, datum, datumTijd, pil, meervoud, initialen, adresRegel, statusPil, SOORT_TEKST, schermKop, kaart, laden, foutBlok, formulierVenster, vink, vertraag, mailStatus } from './klanten.js';

const STAND = { aangevraagd: ['Aangemeld', 'let-op'], actief: ['Actief', 'goed'], geblokkeerd: ['Geblokkeerd', 'fout'] };
const standPil = s => pil(STAND[s]?.[0] || s, STAND[s]?.[1] || '');
const st = { open: null, filter: '', zoek: '', lijst: null };

/** Voor een teller in het menu (deel A): het aantal partners dat wacht op een besluit. */
export async function teller() { try { return (await vraag('/beheer/partners/teller')).aangemeld; } catch { return 0; } }

export async function scherm(ctx) {
  if (ctx.partnerId != null && ctx.partnerId !== st.gevraagd) { st.gevraagd = ctx.partnerId; st.open = Number(ctx.partnerId); }
  const wortel = h('div', { class: 'kant-rel' });
  const teken = async () => {
    wortel.replaceChildren(laden());
    try { wortel.replaceChildren(...(st.open ? await partnerkaart(ctx, teken) : await lijst(ctx, teken)).flat().filter(x => x != null)); }
    catch (e) {
      if (e.status === 404 && st.open) { st.open = null; return teken(); }
      wortel.replaceChildren(foutBlok(e, teken));
    }
  };
  await teken();
  return [wortel];
}

// ==== Lijst ===============================================================================================
async function lijst(ctx, teken) {
  const beheerder = ctx.ik?.rol === 'beheerder';
  const lijstEl = h('div', { class: 'kant-rel-lijstvak' });
  const filtersEl = h('div', { class: 'kant-rel-filters', role: 'group', 'aria-label': 'Stand' });
  let nr = 0;
  async function haal() {
    const mijn = ++nr;
    const p = new URLSearchParams();
    if (st.filter) p.set('status', st.filter);
    if (st.zoek) p.set('zoek', st.zoek);
    try { const d = await vraag(`/beheer/partners?${p}`); if (mijn === nr) { st.lijst = d; vul(d); } }
    catch (e) { if (mijn === nr) lijstEl.replaceChildren(foutBlok(e, haal)); }
  }
  function vul(d) {
    const t = d.tellers;
    filtersEl.replaceChildren(...[['', 'Alle', t.aangevraagd + t.actief + t.geblokkeerd], ['aangevraagd', 'Aangemeld', t.aangevraagd], ['actief', 'Actief', t.actief], ['geblokkeerd', 'Geblokkeerd', t.geblokkeerd]].map(([w, tekst, n]) =>
      h('button', { type: 'button', class: `kant-rel-filter${w === 'aangevraagd' && n ? ' let-op' : ''}`, 'aria-pressed': String(st.filter === w), onclick: () => { st.filter = w; haal(); } },
        tekst, ' ', h('span', { class: 'kant-rel-aantal' }, String(n)))));
    if (!d.partners.length) {
      lijstEl.replaceChildren(leeg({ icoon: 'werkplaats', titel: st.zoek ? `Geen partner gevonden voor "${st.zoek}"` : st.filter === 'aangevraagd' ? 'Geen nieuwe aanmeldingen' : 'Geen partners',
        tekst: st.filter === 'aangevraagd' ? 'Alles is beoordeeld.' : null }));
      return;
    }
    lijstEl.replaceChildren(h('ul', { class: 'kant-rel-rijen', role: 'list' }, d.partners.map(p => h('li', {},
      h('button', { type: 'button', class: `kant-rel-rij${p.status === 'aangevraagd' ? ' aandacht' : ''}`, onclick: () => { st.open = p.id; teken(); } },
        h('span', { class: 'kant-rel-avatar vierkant', 'aria-hidden': 'true' }, initialen(p.naam)),
        h('span', { class: 'kant-rel-rij-hoofd' }, h('strong', {}, p.naam), h('span', { class: 'zacht' }, [p.contact_naam, p.contact_email].filter(Boolean).join(' · ') || 'Geen contact')),
        h('span', { class: 'kant-rel-rij-mid zacht' }, p.kvk ? `KvK ${p.kvk}` : 'Geen KvK', h('br'), meervoud(p.gebruikers, 'contactpersoon', 'contactpersonen')),
        h('span', { class: 'kant-rel-rij-pillen' }, standPil(p.status)),
        h('span', { class: 'kant-rel-rij-eind' },
          p.status === 'aangevraagd' ? [h('strong', {}, 'Beoordelen'), h('span', { class: 'zacht' }, `aangemeld ${datum(p.aangemaakt_op)}`)]
            : [h('strong', {}, meervoud(p.aanvragen, 'aanvraag', 'aanvragen')), h('span', { class: 'zacht' }, p.lopend ? `${p.lopend} lopend` : p.laatste_aanvraag ? `laatst ${datum(p.laatste_aanvraag)}` : 'nog geen')]))))));
  }
  const zoek = h('input', { type: 'search', value: st.zoek, placeholder: 'Zoek op bedrijf, contactpersoon, e-mail of KvK', 'aria-label': 'Partners zoeken', autocomplete: 'off', maxlength: 100,
    oninput: vertraag(() => { st.zoek = zoek.value.trim(); haal(); }) });
  if (st.lijst) vul(st.lijst);
  await haal();
  const t = st.lijst?.tellers;
  return [
    schermKop({ titel: 'Partners', sub: t ? `${meervoud(t.actief, 'actieve partner', 'actieve partners')}${t.aangevraagd ? ` · ${meervoud(t.aangevraagd, 'nieuwe aanmelding', 'nieuwe aanmeldingen')}` : ''}` : null,
      knoppen: [h('button', { type: 'button', class: 'primair', disabled: !beheerder, title: beheerder ? null : 'Alleen een beheerder kan partners toevoegen', onclick: () => nieuwePartner(teken) }, '+ Partner toevoegen')] }),
    h('div', { class: 'kaart kant-rel-zoekbalk' }, h('div', { class: 'kant-rel-zoekveld' }, icoon('werkplaats'), zoek), h('div', { class: 'kant-rel-zoekrij' }, filtersEl)),
    lijstEl,
  ];
}

// ==== Formulier bedrijfsgegevens ==========================================================================
function partnerVelden(p = {}) {
  const v = {
    naam: veld({ label: 'Bedrijfsnaam', naam: 'naam', waarde: p.naam || '', verplicht: true, autocomplete: 'off', maxlength: 200 }),
    kvk: veld({ label: 'KvK-nummer', naam: 'kvk', waarde: p.kvk || '', inputmode: 'numeric', autocomplete: 'off', maxlength: 10 }),
    contact_naam: veld({ label: 'Contactpersoon', naam: 'contact_naam', waarde: p.contact_naam || '', autocomplete: 'off', maxlength: 200 }),
    contact_email: veld({ label: 'E-mailadres', naam: 'contact_email', type: 'email', inputmode: 'email', waarde: p.contact_email || '', autocomplete: 'off', maxlength: 200 }),
    contact_telefoon: veld({ label: 'Telefoon', naam: 'contact_telefoon', type: 'tel', inputmode: 'tel', waarde: p.contact_telefoon || '', autocomplete: 'off', maxlength: 40 }),
    straat: veld({ label: 'Straat', naam: 'straat', waarde: p.straat || '', autocomplete: 'off' }),
    huisnummer: veld({ label: 'Huisnummer', naam: 'huisnummer', waarde: p.huisnummer || '', autocomplete: 'off', maxlength: 20 }),
    postcode: veld({ label: 'Postcode', naam: 'postcode', waarde: p.postcode || '', autocomplete: 'off', maxlength: 7 }),
    plaats: veld({ label: 'Plaats', naam: 'plaats', waarde: p.plaats || '', autocomplete: 'off' }),
  };
  const inhoud = h('div', { class: 'kant-rel-form' },
    h('div', { class: 'kant-rel-form2' }, v.naam, v.kvk),
    h('fieldset', { class: 'kant-rel-groep' }, h('legend', {}, 'Algemeen contact'), h('div', { class: 'kant-rel-form2' }, v.contact_naam, v.contact_email, v.contact_telefoon)),
    h('fieldset', { class: 'kant-rel-groep' }, h('legend', {}, 'Adres'), h('div', { class: 'kant-rel-form-adres' }, v.straat, v.huisnummer, v.postcode, v.plaats)));
  const waarden = () => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.invoer.value]));
  return { v, inhoud, waarden };
}

async function nieuwePartner(teken) {
  const f = partnerVelden();
  const gNaam = veld({ label: 'Naam', naam: 'gebruiker_naam', autocomplete: 'off', maxlength: 200 });
  const gEmail = veld({ label: 'E-mailadres (om in te loggen)', naam: 'gebruiker_email', type: 'email', inputmode: 'email', autocomplete: 'off', maxlength: 200 });
  const uitnodigen = vink('Stuur meteen een uitnodiging om een wachtwoord te kiezen', true);
  const uit = await formulierVenster({ titel: 'Partner toevoegen', breed: true, knop: 'Partner aanmaken',
    intro: 'Een partner die kantoor zelf toevoegt is meteen actief.',
    inhoud: [f.inhoud, h('fieldset', { class: 'kant-rel-groep' }, h('legend', {}, 'Eerste contactpersoon voor het partnerportaal (niet verplicht)'), h('div', { class: 'kant-rel-form2' }, gNaam, gEmail), uitnodigen)],
    velden: { ...f.v, gebruiker_naam: gNaam, gebruiker_email: gEmail },
    opslaan: () => vraag('/beheer/partners', { body: { ...f.waarden(), gebruiker: { naam: gNaam.invoer.value, email: gEmail.invoer.value, uitnodigen: uitnodigen.invoer.checked } } }) });
  if (!uit) return;
  toast('Partner aangemaakt.');
  if (uit.mail) { const [t, s] = mailStatus(uit.mail); if (s !== 'goed') toast(t, { soort: s, ms: 7000 }); }
  st.open = uit.partner.id; st.lijst = null; teken();
}

// ==== Partnerkaart ========================================================================================
async function partnerkaart(ctx, teken) {
  const d = await vraag(`/beheer/partners/${st.open}`);
  const p = d.partner;
  const beheerder = ctx.ik?.rol === 'beheerder';
  const alleenBeheer = beheerder ? null : 'Alleen een beheerder kan dit';
  const besluitKnop = (besluit, tekst, klasse = '') => h('button', { type: 'button', class: klasse, disabled: !beheerder, title: alleenBeheer, onclick: () => neemBesluit(teken, p, besluit) }, tekst);
  const knoppen = p.status === 'aangevraagd' ? [besluitKnop('goedkeuren', 'Goedkeuren', 'primair'), besluitKnop('afwijzen', 'Afwijzen', 'gevaar')]
    : p.status === 'actief' ? [besluitKnop('blokkeren', 'Blokkeren', 'gevaar')] : [besluitKnop('deblokkeren', 'Deblokkeren', 'primair')];

  const kop = schermKop({
    kruimel: [h('button', { type: 'button', class: 'kant-rel-link', onclick: () => { st.open = null; teken(); } }, 'Partners'), h('span', { 'aria-hidden': 'true' }, ' › '), h('span', { 'aria-current': 'page' }, p.naam)],
    titel: p.naam, pillen: [standPil(p.status), p.kvk ? pil(`KvK ${p.kvk}`) : null], knoppen,
  });
  const aanmelding = p.status === 'aangevraagd' ? h('div', { class: 'melding let-op kant-rel-aanmelding' },
    h('strong', {}, 'Nieuwe aanmelding'), h('p', {}, `Aangemeld op ${datum(p.aangemaakt_op)}. Na goedkeuren kunnen de contactpersonen inloggen in het partnerportaal en reparaties aanmelden. De partner krijgt een mail van je besluit.`)) : null;

  const regel = (ic, inhoud) => inhoud ? h('li', {}, icoon(ic), h('span', {}, inhoud)) : null;
  const bedrijf = kaart('Bedrijf', h('div', { class: 'kant-rel-klant' },
    h('ul', { class: 'kant-rel-gegevens', role: 'list' },
      regel('persoon', p.contact_naam || h('span', { class: 'zacht' }, 'Geen contactpersoon')),
      regel('document', p.contact_email ? h('a', { href: `mailto:${p.contact_email}` }, p.contact_email) : null),
      regel('info', p.contact_telefoon ? h('a', { href: `tel:${p.contact_telefoon.replace(/[^\d+]/g, '')}` }, p.contact_telefoon) : null),
      regel('locatie', adresRegel(p) || h('span', { class: 'zacht' }, 'Geen adres'))),
    h('dl', { class: 'kant-rel-dl' }, h('dt', {}, 'KvK'), h('dd', {}, p.kvk || '—'), h('dt', {}, 'Partner sinds'), h('dd', {}, datum(p.aangemaakt_op)),
      h('dt', {}, 'Aanvragen'), h('dd', {}, `${d.cijfers.totaal} (${d.cijfers.lopend} lopend, ${d.cijfers.afgerond} afgerond)`))),
  { extra: h('button', { type: 'button', class: 'mini', onclick: () => wijzig(teken, p) }, 'Wijzig') });

  const mensen = kaart('Contactpersonen', [
    d.gebruikers.length ? h('ul', { class: 'kant-rel-mensen', role: 'list' }, d.gebruikers.map(g => h('li', { class: g.actief ? '' : 'uit' },
      h('span', { class: 'kant-rel-avatar', 'aria-hidden': 'true' }, initialen(g.naam)),
      h('span', { class: 'kant-rel-rij-hoofd' }, h('strong', {}, g.naam), h('span', { class: 'zacht' }, g.email),
        h('span', { class: 'klein zacht' }, !g.actief ? 'Geblokkeerd' : g.heeft_wachtwoord ? (g.laatst_ingelogd ? `Laatst ingelogd ${datumTijd(g.laatst_ingelogd)}` : 'Wachtwoord gekozen, nog niet ingelogd') : 'Nog geen wachtwoord: stuur een uitnodiging')),
      h('span', { class: 'kant-rel-fiets-knoppen' },
        g.actief ? h('button', { type: 'button', class: 'mini', disabled: !beheerder, title: alleenBeheer, onclick: () => nodigUit(p, g) }, g.heeft_wachtwoord ? 'Nieuw wachtwoord' : 'Uitnodigen') : null,
        h('button', { type: 'button', class: `mini${g.actief ? ' gevaar' : ''}`, disabled: !beheerder, title: alleenBeheer, onclick: () => zetGebruiker(teken, p, g, !g.actief) }, g.actief ? 'Blokkeren' : 'Deblokkeren')))))
      : leeg({ icoon: 'persoon', titel: 'Nog geen contactpersonen', tekst: 'Zonder contactpersoon kan niemand van deze partner inloggen.' }),
    p.status !== 'actief' && d.gebruikers.some(g => g.actief) ? h('p', { class: 'klein zacht' }, 'Inloggen lukt pas als de partner actief is.') : null,
  ], { extra: h('button', { type: 'button', class: 'mini', disabled: !beheerder, title: alleenBeheer, onclick: () => nieuweGebruiker(teken, p) }, '+ Contactpersoon') });

  // Afspraken: het model heeft (nog) alleen een interne notitie; daar staan ook de besluiten met datum en naam.
  const notitie = h('textarea', { rows: 6, maxlength: 4000, 'aria-label': 'Afspraken en notities', placeholder: 'Bijvoorbeeld: factuur naar de partner, eigen kenmerk verplicht, vaste contactpersoon...' }, p.notitie || '');
  const bewaar = h('button', { type: 'button', class: 'mini', onclick: async () => {
    bewaar.disabled = true;
    try { await vraag(`/beheer/partners/${p.id}`, { method: 'PUT', body: { notitie: notitie.value } }); toast('Notitie opgeslagen.'); p.notitie = notitie.value; }
    catch (e) { toast(e.message, { soort: 'fout' }); } finally { bewaar.disabled = false; }
  } }, 'Opslaan');
  const afspraken = kaart('Afspraken en notities', [h('p', { class: 'klein zacht' }, 'Intern: de partner ziet dit niet. Besluiten over de aanmelding komen er met datum en naam bovenaan bij.'), notitie, h('div', { class: 'rij', style: 'justify-content:flex-end;margin-top:.5rem' }, bewaar)], { klasse: 'kant-rel-memo' });

  const aanvragen = kaart('Aanvragen van deze partner', d.aanvragen.length
    ? h('ul', { class: 'kant-rel-aanvragen', role: 'list' }, d.aanvragen.map(a => h('li', {},
      h('button', { type: 'button', class: 'kant-rel-aanvraag', onclick: () => ctx.openAanvraag?.(a.id) },
        h('span', { class: 'kant-rel-nummer' }, a.nummer),
        h('span', { class: 'kant-rel-aanvraag-mid' }, h('strong', {}, a.naam || 'Zonder naam'), h('span', { class: 'zacht' }, `${SOORT_TEKST[a.soort] || a.soort} · ${datum(a.aangemaakt_op)}`)),
        h('span', { class: 'kant-rel-aanvraag-eind' }, statusPil(a.status), h('span', { class: 'zacht klein' }, a.klant_status?.tekst || ''))))))
    : leeg({ icoon: 'document', titel: 'Nog geen aanvragen', tekst: p.status === 'actief' ? 'Aanvragen die de partner in het portaal aanmeldt, komen hier.' : null }),
  { extra: d.cijfers.totaal > d.aanvragen.length ? h('span', { class: 'zacht klein' }, `laatste ${d.aanvragen.length} van ${d.cijfers.totaal}`) : null });

  return [kop, aanmelding, h('div', { class: 'kant-rel-raster' }, h('div', { class: 'kant-rel-kolom' }, mensen, aanvragen), h('div', { class: 'kant-rel-kolom' }, bedrijf, afspraken))];
}

async function wijzig(teken, p) {
  const f = partnerVelden(p);
  if (await formulierVenster({ titel: 'Bedrijfsgegevens wijzigen', breed: true, inhoud: f.inhoud, velden: f.v, opslaan: () => vraag(`/beheer/partners/${p.id}`, { method: 'PUT', body: f.waarden() }) })) { toast('Opgeslagen.'); teken(); }
}

const BESLUIT = {
  goedkeuren: { titel: 'Aanmelding goedkeuren', knop: 'Goedkeuren', tekst: 'De partner wordt actief: de contactpersonen kunnen inloggen en reparaties aanmelden. Ze krijgen een welkomstmail.', label: 'Persoonlijk bericht in de mail (niet verplicht)' },
  afwijzen: { titel: 'Aanmelding afwijzen', knop: 'Afwijzen', gevaarlijk: true, tekst: 'De partner krijgt geen toegang en een mail met jouw uitleg.', label: 'Waarom niet? (de partner leest dit)', verplicht: true },
  blokkeren: { titel: 'Partner blokkeren', knop: 'Blokkeren', gevaarlijk: true, tekst: 'Niemand van deze partner kan nog inloggen. Lopende aanvragen blijven gewoon staan.', label: 'Reden (komt in de notitie, en in de mail als je die stuurt)', verplicht: true, mailUit: true },
  deblokkeren: { titel: 'Partner deblokkeren', knop: 'Deblokkeren', tekst: 'De contactpersonen kunnen weer inloggen.', label: 'Bericht (niet verplicht)', mailUit: true },
};
async function neemBesluit(teken, p, besluit) {
  const b = BESLUIT[besluit];
  const bericht = veld({ label: b.label, naam: 'bericht', type: 'textarea', verplicht: !!b.verplicht, maxlength: 2000, rows: 4 });
  const mailen = vink('Stuur de partner een mail', !b.mailUit);
  const uit = await formulierVenster({ titel: `${b.titel}: ${p.naam}`, intro: b.tekst, knop: b.knop, gevaarlijk: !!b.gevaarlijk, inhoud: [bericht, mailen], velden: { bericht },
    opslaan: () => vraag(`/beheer/partners/${p.id}/besluit`, { body: { besluit, bericht: bericht.invoer.value, mailen: mailen.invoer.checked } }) });
  if (!uit) return;
  toast({ goedkeuren: 'Partner goedgekeurd.', afwijzen: 'Aanmelding afgewezen.', blokkeren: 'Partner geblokkeerd.', deblokkeren: 'Partner gedeblokkeerd.' }[besluit]);
  if (uit.mail.length) { const [t, s] = mailStatus(uit.mail[0].status); toast(uit.mail.length > 1 && s === 'goed' ? `${uit.mail.length} mails verstuurd.` : t, { soort: s, ms: 7000 }); }
  st.lijst = null; teken();
}

async function nieuweGebruiker(teken, p) {
  const naam = veld({ label: 'Naam', naam: 'gebruiker_naam', verplicht: true, autocomplete: 'off', maxlength: 200 });
  const email = veld({ label: 'E-mailadres', naam: 'gebruiker_email', type: 'email', inputmode: 'email', verplicht: true, autocomplete: 'off', maxlength: 200, hulp: 'Hiermee logt de contactpersoon in.' });
  const uitnodigen = vink('Stuur een uitnodiging om een wachtwoord te kiezen', true);
  const uit = await formulierVenster({ titel: 'Contactpersoon toevoegen', inhoud: [naam, email, uitnodigen], velden: { gebruiker_naam: naam, gebruiker_email: email }, knop: 'Toevoegen',
    opslaan: () => vraag(`/beheer/partners/${p.id}/gebruikers`, { body: { naam: naam.invoer.value, email: email.invoer.value, uitnodigen: uitnodigen.invoer.checked } }) });
  if (!uit) return;
  toast('Contactpersoon toegevoegd.');
  if (uit.mail) { const [t, s] = mailStatus(uit.mail); toast(t, { soort: s, ms: 7000 }); }
  teken();
}
async function nodigUit(p, g) {
  if (!await bevestig({ titel: `${g.heeft_wachtwoord ? 'Link voor een nieuw wachtwoord' : 'Uitnodiging'} sturen?`, tekst: `${g.email} krijgt een link om ${g.heeft_wachtwoord ? 'een nieuw' : 'een'} wachtwoord te kiezen. De link werkt één keer en is drie dagen geldig.`, ja: 'Sturen' })) return;
  try { const u = await vraag(`/beheer/partners/${p.id}/gebruikers/${g.id}/uitnodigen`, { body: {} }); const [t, s] = mailStatus(u.status); toast(t, { soort: s, ms: 7000 }); }
  catch (e) { toast(e.message, { soort: 'fout' }); }
}
async function zetGebruiker(teken, p, g, actief) {
  if (!actief && !await bevestig({ titel: `${g.naam} blokkeren?`, tekst: 'Deze contactpersoon kan dan niet meer inloggen. De rest van de partner blijft werken.', ja: 'Blokkeren', gevaarlijk: true })) return;
  try { await vraag(`/beheer/partners/${p.id}/gebruikers/${g.id}`, { method: 'PUT', body: { actief } }); toast(actief ? 'Contactpersoon gedeblokkeerd.' : 'Contactpersoon geblokkeerd.'); teken(); }
  catch (e) { toast(e.message, { soort: 'fout' }); }
}
