// v2: berichten aan de klant (of de partner) rond een aanvraag. Eén functie, zes momenten:
//
//   ingediend    de aanvraag is binnen                        (bron klant of kantoor; een partner ziet het in zijn portaal)
//   afwachting   kantoor heeft nog iets nodig                 (met de reden en de toelichting)
//   afgewezen    kantoor neemt de aanvraag niet aan           (met de reden)
//   goedgekeurd  alleen bij de soort werkplaats: je kunt je fiets brengen. Op locatie en ophalen/brengen krijgt de
//                klant de planlink van de planner (maakWerkorderVoorAanvraag); een tweede mail zou dubbel zijn.
//   klaar        alleen bij de soort werkplaats, als alle fietsen klaar zijn: je kunt je fiets ophalen. Bij ophalen en
//                brengen komt de link om een moment voor het terugbrengen te kiezen van de planner.
//   geannuleerd  de aanvraag is geannuleerd (door de klant zelf of door kantoor)
//
// Wie het krijgt: bij een aanvraag van een partner de contactpersoon van de partner die hem indiende, anders het
// e-mailadres van de aanvraag. Geen adres: geen bericht (de functie geeft dan null).
// Hoe: per e-mail in de huisstijl (alsHtml uit berichten.js), in de taal van de aanvraag. Elk bericht komt in de tabel
// `berichten` met aanvraag_id, zodat kantoor ziet wat er is verstuurd, ook als er geen mailserver is ingesteld
// (status 'niet verzonden (geen SMTP ingesteld)'). WhatsApp volgt in stap 3, als de sjablonen bij WATI zijn goedgekeurd.
// Uitzetten: instelling aanvraag_berichten = 0.
// De functie gooit nooit: een bericht dat niet lukt mag een aanvraag of een besluit niet tegenhouden.
import { q, organisatie } from './db.js';
import { mailer, alsHtml, basisUrl, voornaam } from './berichten.js';

export const AANVRAAG_BERICHTEN = ['ingediend', 'afwachting', 'afgewezen', 'goedgekeurd', 'klaar', 'geannuleerd'];

const fietsTekst = (fietsen, taal) => {
  const namen = fietsen.map(f => [f.merk, f.model].filter(Boolean).join(' ') || f.type || (taal === 'en' ? 'bike' : 'fiets'));
  if (namen.length <= 1) return namen[0] || (taal === 'en' ? 'your bike' : 'je fiets');
  return `${namen.slice(0, -1).join(', ')} ${taal === 'en' ? 'and' : 'en'} ${namen.at(-1)}`;
};

/** Waar we op wachten, in klanttaal. De lijst in aanvragen.js ("Wacht op betaling") is voor kantoor geschreven en leest
 *  in een mail aan de klant als een interne aantekening. Onbekend of "anders": de algemene zin. */
const WACHT_OP = {
  akkoord_klant: ['je akkoord', 'your approval'],
  betaling: ['je betaling', 'your payment'],
  informatie: ['wat meer informatie', 'a little more information'],
};

/** De teksten. Elke functie krijgt { a, o, link, fietsen, werkplaats, redenTekst } en geeft [onderwerp, alinea's]. */
const TEKST = {
  nl: {
    ingediend: ({ a }) => ['We hebben je aanvraag ontvangen', [
      `Bedankt voor je aanvraag. Je nummer is ${a.nummer}.`,
      a.soort === 'werkplaats'
        ? 'We kijken je aanvraag na. Daarna hoor je van ons wanneer je je fiets kunt brengen.'
        : a.soort === 'ophalen_brengen'
          ? 'We kijken je aanvraag na. Daarna krijg je een link om zelf te kiezen wanneer we je fiets ophalen.'
          : 'We kijken je aanvraag na. Daarna krijg je een link om zelf een dag en tijdvak te kiezen.',
      'Je kunt je aanvraag hier volgen:']],
    // Wachten op onderdelen is geen vraag aan de klant: dan een eigen onderwerp en "je hoeft niets te doen".
    afwachting: ({ a }) => (a.afwachting_reden === 'onderdelen' ? ['Je aanvraag wacht op onderdelen', [
      `We zijn bezig met je aanvraag ${a.nummer}, maar we wachten nog op onderdelen. Je hoeft niets te doen: zodra ze binnen zijn, gaan we verder en hoor je van ons.`,
      a.reden || null,
      'Je kunt je aanvraag hier volgen:']] : ['We hebben nog een vraag over je aanvraag', [
      `We zijn bezig met je aanvraag ${a.nummer}, maar we hebben eerst ${WACHT_OP[a.afwachting_reden]?.[0] || 'nog iets'} van je nodig.`,
      a.reden || null,
      'Via de link hieronder kun je een opmerking of een foto toevoegen. Daarna gaan we verder.']]),
    afgewezen: ({ a }) => ['We kunnen je aanvraag helaas niet aannemen', [
      `We hebben je aanvraag ${a.nummer} bekeken en kunnen hem helaas niet aannemen.`,
      a.reden ? `De reden: ${a.reden}` : null,
      'Heb je vragen, of denk je dat er iets niet klopt? Neem dan gerust contact met ons op.']],
    goedgekeurd: ({ a, werkplaats }) => ['Je kunt je fiets brengen', [
      `Je aanvraag ${a.nummer} is goedgekeurd. Je kunt je fiets naar onze werkplaats brengen.`,
      werkplaats.adres ? `Het adres: ${werkplaats.adres}` : null,
      werkplaats.open ? `We zijn open: ${werkplaats.open}` : null,
      'Noem bij het brengen je aanvraagnummer. Hier zie je hoe het met je fiets staat:']],
    klaar: ({ a, fietsen, werkplaats }) => [fietsen.length > 1 ? 'Je fietsen staan klaar' : 'Je fiets staat klaar', [
      `Goed nieuws: ${fietsTekst(fietsen, 'nl')} ${fietsen.length > 1 ? 'zijn' : 'is'} klaar (aanvraag ${a.nummer}). Je kunt ${fietsen.length > 1 ? 'ze' : 'hem'} ophalen bij onze werkplaats.`,
      werkplaats.adres ? `Het adres: ${werkplaats.adres}` : null,
      werkplaats.open ? `We zijn open: ${werkplaats.open}` : null,
      'Noem bij het ophalen je aanvraagnummer.']],
    geannuleerd: ({ a }) => ['Je aanvraag is geannuleerd', [
      `Je aanvraag ${a.nummer} is geannuleerd. Er komt geen afspraak meer en je hoeft niets te doen.`,
      'Was dit niet de bedoeling? Neem dan contact met ons op, of doe een nieuwe aanvraag.']],
    hoi: n => (n ? `Hoi ${n},` : 'Hoi,'), groet: o => `Groet,\n${o.naam}`,
  },
  en: {
    ingediend: ({ a }) => ['We have received your request', [
      `Thank you for your request. Your number is ${a.nummer}.`,
      a.soort === 'werkplaats'
        ? 'We will review your request and let you know when you can bring your bike.'
        : a.soort === 'ophalen_brengen'
          ? 'We will review your request. After that you will get a link to choose when we collect your bike.'
          : 'We will review your request. After that you will get a link to choose a day and time slot.',
      'You can follow your request here:']],
    afwachting: ({ a }) => (a.afwachting_reden === 'onderdelen' ? ['Your request is waiting for parts', [
      `We are working on your request ${a.nummer}, but we are still waiting for parts. You do not need to do anything: as soon as they arrive we will continue and let you know.`,
      a.reden || null,
      'You can follow your request here:']] : ['We have a question about your request', [
      `We are working on your request ${a.nummer}, but we need ${WACHT_OP[a.afwachting_reden]?.[1] || 'something'} from you first.`,
      a.reden || null,
      'Use the link below to add a note or a photo. We will then continue.']]),
    afgewezen: ({ a }) => ['Unfortunately we cannot accept your request', [
      `We have looked at your request ${a.nummer} and unfortunately we cannot accept it.`,
      a.reden ? `The reason: ${a.reden}` : null,
      'Do you have questions, or do you think something is wrong? Please get in touch with us.']],
    goedgekeurd: ({ a, werkplaats }) => ['You can bring your bike', [
      `Your request ${a.nummer} has been approved. You can bring your bike to our workshop.`,
      werkplaats.adres ? `The address: ${werkplaats.adres}` : null,
      werkplaats.open ? `Opening hours: ${werkplaats.open}` : null,
      'Please mention your request number when you drop it off. Here you can see how your bike is doing:']],
    klaar: ({ a, fietsen, werkplaats }) => [fietsen.length > 1 ? 'Your bikes are ready' : 'Your bike is ready', [
      `Good news: ${fietsTekst(fietsen, 'en')} ${fietsen.length > 1 ? 'are' : 'is'} ready (request ${a.nummer}). You can collect ${fietsen.length > 1 ? 'them' : 'it'} at our workshop.`,
      werkplaats.adres ? `The address: ${werkplaats.adres}` : null,
      werkplaats.open ? `Opening hours: ${werkplaats.open}` : null,
      'Please mention your request number when you collect it.']],
    geannuleerd: ({ a }) => ['Your request has been cancelled', [
      `Your request ${a.nummer} has been cancelled. There will be no appointment and you do not need to do anything.`,
      'Was this not what you intended? Please get in touch with us, or submit a new request.']],
    hoi: n => (n ? `Hi ${n},` : 'Hi,'), groet: o => `Kind regards,\n${o.naam}`,
  },
};

/** Voor een partner: korter en zakelijk, altijd in het Nederlands, met een link naar de werkorder in het partnerportaal
 *  (/partner/werkorders/<id>; wie niet is ingelogd komt daar na het inloggen vanzelf uit). */
const PARTNER = {
  afwachting: ({ a, redenTekst }) => [`Werkorder ${a.nummer}: we hebben nog iets nodig`, [
    `We kunnen werkorder ${a.nummer}${a.naam ? ` (${a.naam})` : ''} nog niet inplannen${redenTekst ? `: ${redenTekst.charAt(0).toLowerCase()}${redenTekst.slice(1)}.` : '.'}`, a.reden || null,
    'In het partnerportaal kun je de werkorder aanvullen:']],
  afgewezen: ({ a }) => [`Werkorder ${a.nummer} is afgewezen`, [
    `We kunnen werkorder ${a.nummer}${a.naam ? ` (${a.naam})` : ''} helaas niet aannemen.`, a.reden ? `De reden: ${a.reden}` : null,
    'De werkorder staat in het partnerportaal:']],
  goedgekeurd: ({ a, werkplaats }) => [`Werkorder ${a.nummer} is goedgekeurd`, [
    `Werkorder ${a.nummer}${a.naam ? ` (${a.naam})` : ''} is goedgekeurd. De fiets kan naar onze werkplaats worden gebracht.`,
    werkplaats.adres ? `Het adres: ${werkplaats.adres}` : null, werkplaats.open ? `We zijn open: ${werkplaats.open}` : null,
    'De werkorder staat in het partnerportaal:']],
  klaar: ({ a, fietsen, werkplaats }) => [`Werkorder ${a.nummer} is klaar`, [
    `${fietsTekst(fietsen, 'nl')} van werkorder ${a.nummer}${a.naam ? ` (${a.naam})` : ''} ${fietsen.length > 1 ? 'zijn' : 'is'} klaar en ${fietsen.length > 1 ? 'kunnen' : 'kan'} worden opgehaald bij onze werkplaats.`,
    werkplaats.adres ? `Het adres: ${werkplaats.adres}` : null, werkplaats.open ? `We zijn open: ${werkplaats.open}` : null,
    'De werkorder staat in het partnerportaal:']],
  geannuleerd: ({ a }) => [`Werkorder ${a.nummer} is geannuleerd`, [
    `Werkorder ${a.nummer}${a.naam ? ` (${a.naam})` : ''} is geannuleerd.`, 'De werkorder staat in het partnerportaal:']],
};

/** Stelt het bericht samen zonder iets te versturen. Geeft null als dit moment voor deze aanvraag geen bericht heeft. */
export async function maakAanvraagbericht(a, soort, { redenTekst = null } = {}) {
  if (!a || !AANVRAAG_BERICHTEN.includes(soort)) return null;
  if (['goedgekeurd', 'klaar'].includes(soort) && a.soort !== 'werkplaats') return null;
  const o = await organisatie(a.organisatie_id || 1);
  if (!Number(o.instellingen.aanvraag_berichten ?? 1)) return null;
  const fietsen = await q('SELECT merk, model, type FROM aanvraag_fietsen WHERE aanvraag_id=$1 ORDER BY volgorde, id', [a.id]);
  const werkplaats = { adres: String(o.instellingen.werkplaats_adres || o.depot_adres || '').trim(), open: String(o.instellingen.werkplaats_open || '').trim() };
  const gegevens = { a, o, fietsen, werkplaats, redenTekst };

  if (a.bron === 'partner') {
    if (!PARTNER[soort] || !a.partner_gebruiker_id) return null;
    const [g] = await q('SELECT naam, email FROM partner_gebruikers WHERE id=$1 AND actief', [a.partner_gebruiker_id]);
    if (!g?.email) return null;
    const [onderwerp, alineas] = PARTNER[soort](gegevens);
    const tekst = [TEKST.nl.hoi(voornaam(g.naam)), ...alineas.filter(Boolean), `${basisUrl()}/partner/werkorders/${a.id}`, TEKST.nl.groet(o)].join('\n\n');
    return { aan: g.email, onderwerp, tekst, taal: 'nl', o, partner: true };
  }
  if (!a.email) return null;
  const taal = a.taal === 'en' ? 'en' : 'nl';
  const [onderwerp, alineas] = TEKST[taal][soort](gegevens);
  // De link naar de statuspagina staat bij elk bericht, behalve waar er niets meer te volgen is.
  const link = ['afgewezen', 'geannuleerd', 'klaar'].includes(soort) ? null : `${basisUrl()}/status/${a.token}`;
  const tekst = [TEKST[taal].hoi(voornaam(a.naam)), ...alineas.filter(Boolean), link, TEKST[taal].groet(o)].filter(Boolean).join('\n\n');
  return { aan: a.email, onderwerp, tekst, taal, o };
}

/**
 * Verstuurt het bericht bij dit moment en legt het vast in `berichten`. Geeft de status terug ('verzonden',
 * 'niet verzonden (geen SMTP ingesteld)', 'mislukt: ...') of null als er niets te versturen was.
 */
export async function stuurAanvraagbericht(aanvraagId, soort, extra = {}) {
  try {
    const [a] = await q('SELECT * FROM aanvragen WHERE id=$1', [Number(aanvraagId)]);
    const b = await maakAanvraagbericht(a, soort, extra);
    if (!b) return null;
    let status = 'niet verzonden (geen SMTP ingesteld)';
    const t = await mailer();
    if (t) {
      try {
        await t.sendMail({ from: process.env.MAIL_FROM || b.o.naam, to: b.aan, subject: b.onderwerp, text: b.tekst, html: alsHtml(b.partner ? 'partner' : 'aanvraag', b.onderwerp, b.tekst, b.o, b.taal) });
        status = 'verzonden';
      } catch (e) { status = `mislukt: ${e.message}`.slice(0, 200); }
    }
    await q('INSERT INTO berichten (werkorder_id, aanvraag_id, soort, aan, onderwerp, tekst, status) VALUES (NULL,$1,$2,$3,$4,$5,$6)',
      [a.id, `aanvraag_${soort}`, b.aan, b.onderwerp, b.tekst, status]);
    return status;
  } catch (e) {
    console.error('Aanvraagbericht mislukt:', e.message);
    return null;
  }
}

/** Wat er bij een aanvraag is verstuurd, nieuwste eerst (voor kantoor): de berichten van hier en die van de planner over
 *  de werkorders van deze aanvraag (planlink, bevestiging, onderweg ...). Meldingen aan het portaal tellen niet mee. */
export const berichtenVanAanvraag = aanvraagId =>
  q(`SELECT b.id, b.soort, b.aan, b.onderwerp, b.tekst, b.status, b.aangemaakt_op, w.extern_ref AS werkorder
       FROM berichten b LEFT JOIN werkorders w ON w.id=b.werkorder_id
      WHERE (b.aanvraag_id=$1 OR w.aanvraag_id=$1) AND b.soort <> 'webhook' ORDER BY b.id DESC`, [Number(aanvraagId)]);
