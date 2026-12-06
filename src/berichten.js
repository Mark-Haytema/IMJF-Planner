import crypto from 'node:crypto';
import { watiAan, stuurWati } from './wati.js';
import { q, organisatie } from './db.js';
import { datumTekst, minTekst } from './tijd.js';

export function basisUrl() {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
  if (process.env.REPLIT_DEV_DOMAIN) return `https://${process.env.REPLIT_DEV_DOMAIN}`;
  return `http://localhost:${process.env.PORT || 3000}`;
}
/**
 * De voornaam voor de aanhef ("Hoi Nina,"), zoals in alle mails van IkMaakJeFiets. Een aanspreekvorm vooraan
 * ("Dhr. Jansen", "Fam. de Vries") geeft geen voornaam: dan de hele naam, zodat er nooit "Hoi Dhr.," staat.
 */
export function voornaam(naam) {
  const n = String(naam || '').trim().replace(/\s+/g, ' ');
  if (!n) return '';
  if (/^(dhr|mevr|mw|mr|mrs|ms|fam|familie|de heer|mevrouw|heer|ir|dr|drs|prof)\b\.?/i.test(n)) return n;
  return n.split(' ')[0];
}
export const planUrl = wo => `${basisUrl()}/plan/${wo.token}`;
export const volgUrl = wo => `${basisUrl()}/volg/${wo.token}`;

/** Het tijdvak van een uur dat de klant in track & trace ziet; schuift mee met de verwachte aankomst. */
export function klantVenster(wo, inst) {
  const midden = wo.eta_min ?? wo.gepland_aankomst_min;
  if (midden == null) return null;
  // Afgerond op kwartieren, en nooit eerder dan het begin van het tijdvak dat de klant koos.
  const van = Math.max(Math.floor((midden - 20) / 15) * 15, wo.venster_van ?? 0);
  return { van, tot: van + inst.venster_min };
}

/** Zwart of wit, wat het best leesbaar is op de gegeven achtergrondkleur. */
export function tekstOp(kleur) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(kleur.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#1F1F1F' : '#FFFFFF';
}

// Bij ophalen en terugbrengen volgt de klant de bus, niet de monteur: stuurKlantbericht geeft dan soort 'volg_bus' mee.
const KNOP_EN = { volg_bus: 'Follow our van',  aanvraag: 'View your request', account: 'Continue', afgerond: 'Leave a rating', herinnering: 'Schedule appointment', gewijzigd: 'Follow the mechanic', vertraging: 'Follow the mechanic', afgezegd: 'Pick a new moment', planlink: 'Schedule appointment', plek: 'Pick a day', wacht: 'View your appointment', bevestiging: 'View or reschedule', tijdvak: 'Follow the mechanic', onderweg: 'Follow the mechanic' };
const KNOP = { volg_bus: 'Volg onze bus', partner: 'Werkorder bekijken', aanvraag: 'Aanvraag bekijken', account: 'Verder gaan', afgerond: 'Beoordeling geven', herinnering: 'Afspraak plannen', gewijzigd: 'Monteur volgen', plek: 'Dag kiezen', wacht: 'Afspraak bekijken', vertraging: 'Monteur volgen', afgezegd: 'Nieuw moment kiezen', planlink: 'Afspraak plannen', bevestiging: 'Afspraak bekijken of verzetten', tijdvak: 'Monteur volgen', onderweg: 'Monteur volgen' };

/** Dezelfde tekst als opgemaakte e-mail in de huisstijl van de schermen: een zwart blok met het logo en het
 *  onderwerp in kapitalen, de tekst in een witte kaart, en de link als oranje pilknop.
 *  Alles met inline-stijlen en een tabel, omdat mailprogramma's weinig anders begrijpen. Webletters laden daar
 *  meestal niet; de kop valt dan terug op een smalle, vette systeemletter. */
export function alsHtml(soort, onderwerp, tekst, o, taal = 'nl') {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const kleur = o.instellingen.merkkleur, op = tekstOp(kleur);
  const letter = "'Plus Jakarta Sans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const kopletter = "'Archivo','Arial Narrow','Helvetica Neue',Helvetica,Arial,sans-serif";
  // Alleen een link naar onze eigen site wordt de knop. Een ander adres dat in de tekst terecht is gekomen (bijvoorbeeld
  // via een veld dat een buitenstaander invult) blijft gewone tekst en krijgt nooit onze knop.
  const link = (tekst.match(/https?:\/\/\S+/g) || []).find(l => l.startsWith(`${basisUrl()}/`));
  const alineas = tekst.split(/\n{2,}/).map(a => a.trim()).filter(Boolean).map(a => {
    const zonder = link ? a.replace(link, '').trim() : a;
    const p = zonder ? `<p style="margin:0 0 16px">${esc(zonder).replace(/\n/g, '<br>')}</p>` : '';
    const knop = link && a.includes(link) ? `<p style="margin:4px 0 22px"><a href="${esc(link)}" style="display:inline-block;background:${kleur};color:${op};font-weight:700;font-size:16px;text-decoration:none;padding:14px 28px;border-radius:999px">${(taal === 'en' ? KNOP_EN : KNOP)[soort] || (taal === 'en' ? 'Open' : 'Openen')}</a></p>` : '';
    return p + knop;
  }).join('');
  // Het logo staat op zwart: het eigen logo uit Instellingen als dat er is, anders het meegeleverde lichte logo (PNG, want SVG werkt in veel mailprogramma's niet).
  const logo = o.instellingen.logo_url || `${basisUrl()}/logo-donker.png`;
  const kop = `<img src="${esc(logo)}" alt="${esc(o.naam)}" height="40" style="display:block;border:0;height:40px;width:auto;color:#FFFFFF;font-family:${letter};font-size:18px;font-weight:800">`;
  return `<!doctype html><html lang="${taal === 'en' ? 'en' : 'nl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#F6F5F3;font-family:${letter};color:#141414;font-size:16px;line-height:1.55">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F5F3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#141414;border-radius:24px 24px 0 0;padding:28px 28px 26px">${kop}
<div style="height:3px;width:44px;background:${kleur};border-radius:2px;margin:22px 0 14px;font-size:0;line-height:0">&nbsp;</div>
<h1 style="margin:0;color:#FFFFFF;font-family:${kopletter};font-stretch:78%;font-size:30px;line-height:1.05;font-weight:900;text-transform:uppercase">${esc(onderwerp)}</h1></td></tr>
<tr><td style="background:#FFFFFF;border:1px solid #E6E3DE;border-top:0;border-radius:0 0 24px 24px;padding:26px 28px 10px">${alineas}</td></tr>
<tr><td style="padding:16px 8px 0;font-size:13px;line-height:1.5;color:#66635E">${soort === 'partner' ? `Je krijgt dit bericht vanwege een werkorder van je organisatie bij ${esc(o.naam)}.` : soort === 'aanvraag' ? (taal === 'en' ? `You are receiving this message because of a repair request with ${esc(o.naam)}.` : `Je krijgt dit bericht vanwege een reparatieaanvraag bij ${esc(o.naam)}.`) : taal === 'en' ? `You are receiving this message because you have an appointment with ${esc(o.naam)}.` : `Je krijgt dit bericht omdat je een afspraak hebt bij ${esc(o.naam)}.`}</td></tr>
</table></td></tr></table></body></html>`;
}

let transport;
export async function mailer() {
  if (!process.env.SMTP_URL) return null;
  if (!transport) transport = (await import('nodemailer')).default.createTransport(process.env.SMTP_URL);
  return transport;
}

/** De berichten in het Engels, voor klanten die hun pagina op Engels hebben gezet. */
// Hoe we het bezoek in het Engels noemen, per soort werk (zoals WAT hieronder voor het Nederlands).
const WAT_EN = {
  stop: { bezoek: "our mechanic's visit", komt: 'Our mechanic will arrive', loopt: 'Our mechanic is running behind schedule', onderweg: 'Our mechanic is now on the way to you', volg: 'Follow the mechanic live', klaar: 'The job is done' },
  ophalen: { bezoek: 'collecting your bike', komt: 'We will collect your bike', loopt: 'We are running a little late collecting your bike', onderweg: 'We are on our way to collect your bike', volg: 'Follow our van live', klaar: 'We have collected your bike' },
  afleveren: { bezoek: 'bringing your bike back', komt: 'We will bring your bike back', loopt: 'We are running a little late bringing your bike back', onderweg: 'We are on our way with your bike', volg: 'Follow our van live', klaar: 'Your bike is back home' },
};

function tekstVoorEn(soort, wo, o, extra) {
  const w = WAT_EN[wo.soort] || WAT_EN.stop, bezoek = w.bezoek, monteur = w === WAT_EN.stop;
  const groet = `Hi ${voornaam(wo.klant_naam) || 'there'},`;
  const slot = `\n\nKind regards,\n${o.naam}`;
  const tv = o.instellingen.tijdvakken.find(t => t.code === wo.tijdvak_code);
  const dag = extra.datum ? datumTekst(extra.datum, 'en') : '';
  const rond = () => minTekst(Math.ceil(wo.eta_min / 5) * 5);
  switch (soort) {
    case 'planlink':
      if (wo.soort === 'afleveren' && wo.aanvraag_id) return ['Your bike is ready: choose when we bring it back', `${groet}\n\nGood news: your bike is ready. Pick a day and time slot for ${bezoek}:\n${planUrl(wo)}${slot}`];
      return ['Schedule your appointment', `${groet}\n\nYour repair request has been approved. Pick a day and time slot for ${bezoek}:\n${planUrl(wo)}${slot}`];
    case 'herinnering':
      return ['Reminder: schedule your appointment', `${groet}\n\nYou have not yet picked a moment for ${bezoek}. It only takes a minute:\n${planUrl(wo)}\n\nNo longer needed? Then there is nothing you need to do.${slot}`];
    case 'gewijzigd': {
      const v = klantVenster(wo, o.instellingen);
      return [`New time window: ${w.komt.charAt(0).toLowerCase()}${w.komt.slice(1)} on ${dag} between ${minTekst(v.van)} and ${minTekst(v.tot)}`, `${groet}\n\nThe schedule has changed. ${w.komt} on ${dag} between ${minTekst(v.van)} and ${minTekst(v.tot)}. Apologies for the inconvenience.\n\n${w.volg}:\n${volgUrl(wo)}${slot}`];
    }
    case 'plek':
      return ['A time slot has opened up', `${groet}\n\nGood news: we now have room in your area. Pick a day and time slot for ${bezoek}:\n${planUrl(wo)}${slot}`];
    case 'wacht':
      // The planner opens a route per neighbourhood (src/dynamisch.js): nothing to choose yet.
      if (wo.soort === 'afleveren' && wo.aanvraag_id) return ['Your bike is ready', `${groet}\n\nGood news: your bike is ready. We plan our routes per neighbourhood. As soon as a route opens in your area you will get a message from us, and you can pick a day and time slot yourself. There is nothing you need to do right now.${slot}`];
      return ['Your request has been approved', `${groet}\n\nYour repair request has been approved. We plan our routes per neighbourhood. As soon as a route opens in your area you will get a message from us, and you can pick a day and time slot for ${bezoek} yourself. There is nothing you need to do right now.${slot}`];
    case 'bevestiging':
      return [`Appointment confirmed: ${dag}`, `${groet}\n\nYour appointment for ${bezoek} is scheduled for ${dag}, between ${tv?.label}.\nThe day before the visit you will receive a more precise one-hour window.\n\nView or reschedule your appointment:\n${planUrl(wo)}${slot}`];
    case 'tijdvak': {
      const v = klantVenster(wo, o.instellingen);
      return [`${w.komt} on ${dag} between ${minTekst(v.van)} and ${minTekst(v.tot)}`, `${groet}\n\n${w.komt} on ${dag} between ${minTekst(v.van)} and ${minTekst(v.tot)}. This window may still shift a little on the day itself.\n\n${w.volg}:\n${volgUrl(wo)}${slot}`];
    }
    case 'vertraging':
      return [`${monteur ? 'Our mechanic is' : 'We are'} running a little late: around ${rond()}`, `${groet}\n\n${w.loopt}. We now expect to arrive around ${rond()}. Apologies for the inconvenience.\n\n${w.volg}:\n${volgUrl(wo)}${slot}`];
    case 'afgezegd':
      return ['Your appointment has been cancelled', `${groet}\n\nYour appointment on ${dag} has been cancelled. You can pick a new moment whenever it suits you:\n${planUrl(wo)}${slot}`];
    case 'afgerond':
      return [`Thank you for choosing ${o.naam}`, `${groet}\n\n${w.klaar}. Thank you for choosing us!\n\nWe would love to hear how it went. Leaving a rating takes half a minute:\n${volgUrl(wo)}${slot}`];
    case 'onderweg':
      return [monteur ? 'Our mechanic is on the way' : 'We are on our way', `${groet}\n\n${w.onderweg}. ${w.volg}:\n${volgUrl(wo)}${slot}`];
    default:
      return [soort, ''];
  }
}

// Hoe we het bezoek noemen, per soort werk. De berichten zijn in de je-vorm, zoals de rest van IkMaakJeFiets.
const WAT = {
  stop: { bezoek: 'het bezoek van onze monteur', komt: 'Onze monteur komt', loopt: 'Onze monteur loopt wat uit', onderweg: 'Onze monteur is onderweg', volg: 'Volg de monteur live', klaar: 'Je fiets is weer klaar' },
  ophalen: { bezoek: 'het ophalen van je fiets', komt: 'We halen je fiets op', loopt: 'We lopen wat uit met het ophalen van je fiets', onderweg: 'We zijn onderweg om je fiets op te halen', volg: 'Volg onze bus live', klaar: 'Je fiets is opgehaald' },
  afleveren: { bezoek: 'het bezorgen van je fiets', komt: 'We brengen je fiets', loopt: 'We lopen wat uit met het bezorgen van je fiets', onderweg: 'We zijn onderweg met je fiets', volg: 'Volg onze bus live', klaar: 'Je fiets is weer thuis' },
};

function tekstVoor(soort, wo, o, extra) {
  if (wo.taal === 'en') return tekstVoorEn(soort, wo, o, extra);
  const groet = `Hoi ${voornaam(wo.klant_naam) || 'daar'},`;
  const slot = `\n\nGroet,\n${o.naam}`;
  const tv = o.instellingen.tijdvakken.find(t => t.code === wo.tijdvak_code);
  const w = WAT[wo.soort] || WAT.stop;
  const dag = extra.datum ? datumTekst(extra.datum) : '';
  const rond = () => minTekst(Math.ceil(wo.eta_min / 5) * 5);
  switch (soort) {
    case 'planlink':
      // Terugbrengen na een reparatie in de werkplaats: dit is ook het bericht dat de fiets klaar is (een aparte mail "klaar" komt er dan niet).
      if (wo.soort === 'afleveren' && wo.aanvraag_id) return ['Je fiets is klaar: kies wanneer we hem terugbrengen', `${groet}\n\nGoed nieuws: je fiets is klaar. Je kunt nu zelf een dag en tijdvak kiezen voor ${w.bezoek}:\n${planUrl(wo)}${slot}`];
      return ['Plan jouw afspraak eenvoudig in!', `${groet}\n\nJe kunt nu zelf een dag en tijdvak kiezen voor ${w.bezoek}:\n${planUrl(wo)}${slot}`];
    case 'herinnering':
      return ['Herinnering: plan nu je afspraak!', `${groet}\n\nJe hebt nog geen moment gekozen voor ${w.bezoek}. Kiezen kan in een minuut:\n${planUrl(wo)}\n\nKomt het niet meer uit? Dan hoef je niets te doen.${slot}`];
    case 'plek':
      return ['Er is plek vrijgekomen', `${groet}\n\nGoed nieuws: er is bij jou in de buurt plek. Je kunt nu zelf een dag en tijdvak kiezen voor ${w.bezoek}:\n${planUrl(wo)}${slot}`];
    case 'wacht':
      // De planner zet per buurt een rit open (src/dynamisch.js): er valt nu nog niets te kiezen.
      if (wo.soort === 'afleveren' && wo.aanvraag_id) return ['Je fiets is klaar', `${groet}\n\nGoed nieuws: je fiets is klaar. We plannen onze ritten per buurt. Zodra er bij jou in de buurt een rit open gaat, krijg je een bericht van ons en kies je zelf een dag en tijdvak. Je hoeft nu niets te doen.${slot}`];
      return ['Je aanvraag is goedgekeurd', `${groet}\n\nJe aanvraag is goedgekeurd. We plannen onze ritten per buurt. Zodra er bij jou in de buurt een rit open gaat, krijg je een bericht van ons en kies je zelf een dag en tijdvak voor ${w.bezoek}. Je hoeft nu niets te doen.${slot}`];
    case 'bevestiging':
      return [`Bevestiging van jouw afspraak: ${dag}`, `${groet}\n\nJe afspraak voor ${w.bezoek} staat gepland op ${dag}, tussen ${tv?.label}.\nDe dag ervoor krijg je een nauwkeuriger tijdvak van een uur.\n\nAfspraak bekijken of verzetten:\n${planUrl(wo)}${slot}`];
    case 'tijdvak': {
      const v = klantVenster(wo, o.instellingen);
      return [`${w.komt} ${dag} tussen ${minTekst(v.van)} en ${minTekst(v.tot)}`, `${groet}\n\n${w.komt} ${dag} tussen ${minTekst(v.van)} en ${minTekst(v.tot)}. Dit tijdvak kan op de dag zelf nog iets verschuiven.\n\n${w.volg}:\n${volgUrl(wo)}${slot}`];
    }
    case 'gewijzigd': {
      const v = klantVenster(wo, o.instellingen);
      return [`Nieuw tijdvak: ${dag} tussen ${minTekst(v.van)} en ${minTekst(v.tot)}`, `${groet}\n\nOnze planning is aangepast. ${w.komt} nu naar verwachting ${dag} tussen ${minTekst(v.van)} en ${minTekst(v.tot)}. Sorry voor het ongemak.\n\n${w.volg}:\n${volgUrl(wo)}${slot}`];
    }
    case 'vertraging':
      return [`We komen iets later: rond ${rond()}`, `${groet}\n\n${w.loopt}. We verwachten nu rond ${rond()} bij je te zijn. Sorry voor het ongemak.\n\n${w.volg}:\n${volgUrl(wo)}${slot}`];
    case 'afgezegd':
      return ['Je afspraak is afgezegd', `${groet}\n\nJe afspraak op ${dag} is afgezegd. Je kunt wanneer het je uitkomt een nieuw moment kiezen:\n${planUrl(wo)}${slot}`];
    case 'onderweg':
      return [wo.soort === 'stop' || !wo.soort ? 'De monteur komt eraan!' : 'We komen eraan!', `${groet}\n\n${w.onderweg} naar jou. ${w.volg}:\n${volgUrl(wo)}${slot}`];
    case 'afgerond':
      return [`Bedankt voor je vertrouwen in ${o.naam}`, `${groet}\n\n${w.klaar}. Bedankt dat je voor ons hebt gekozen!\n\nWe horen graag hoe het ging. Een beoordeling geven kost een halve minuut:\n${volgUrl(wo)}${slot}`];
    default:
      return [soort, ''];
  }
}

const VOLG_KNOP = ['gewijzigd', 'vertraging', 'tijdvak', 'onderweg'];

/**
 * Slaat het bericht altijd op en verstuurt het als SMTP is ingesteld. Gooit nooit een fout.
 * Een 'planlink' wordt 'wacht' als de klant nu niets kan kiezen en de planner zelf ritten openzet (src/dynamisch.js).
 */
export async function stuurKlantbericht(wo, soort, extra = {}) {
  try {
    if (soort === 'planlink') {
      // Pas hier geladen: dynamisch.js gebruikt zelf (via de wachtlijst) deze module.
      soort = await (await import('./dynamisch.js')).planlinkOfWacht(wo).catch(e => { console.error('Planlink of wachten:', e.message); return 'planlink'; });
      if (!soort) return;
    }
    const o = await organisatie(wo.organisatie_id);
    wo = await metSoort(wo);
    const [onderwerp, tekst] = tekstVoor(soort, wo, o, extra);
    let status = 'niet verzonden (geen SMTP ingesteld)';
    if (!wo.email) status = 'niet verzonden (geen e-mailadres)';
    else {
      const t = await mailer();
      if (t) {
        try {
          await t.sendMail({ from: process.env.MAIL_FROM || o.naam, to: wo.email, subject: onderwerp, text: tekst, html: alsHtml(VOLG_KNOP.includes(soort) && wo.soort && wo.soort !== 'stop' ? 'volg_bus' : soort, onderwerp, tekst, o, wo.taal) });
          status = 'verzonden';
        } catch (e) { status = `mislukt: ${e.message}`.slice(0, 200); }
      }
    }
    await q('INSERT INTO berichten (werkorder_id, soort, aan, onderwerp, tekst, status) VALUES ($1,$2,$3,$4,$5,$6)', [wo.id, soort, wo.email, onderwerp, tekst, status]);
    await stuurWhatsapp(wo, soort, onderwerp, tekst, o, extra);
  } catch (e) {
    // Een bericht dat niet gemaakt kon worden mag de planning niet stilleggen, maar moet wel zichtbaar zijn voor een beheerder.
    console.error('Bericht mislukt:', e.message);
    await q('INSERT INTO fouten (plek, tekst, detail) VALUES ($1,$2,$3)', [`bericht ${soort} voor werkorder ${wo?.id}`, String(e.message).slice(0, 500), String(e.stack || '').slice(0, 4000)]).catch(() => {});
  }
}

/** Meldt de actuele status van een werkorder aan het portaal (als PORTAL_WEBHOOK_URL is gezet). */
export async function meldPortaal(woId, poging = 1) {
  const url = process.env.PORTAL_WEBHOOK_URL;
  if (!url) return;
  try {
    const [wo] = await q('SELECT w.*, r.datum FROM werkorders w LEFT JOIN ritten r ON r.id = w.rit_id WHERE w.id = $1', [woId]);
    if (!wo) return;
    const o = await organisatie(wo.organisatie_id);
    const v = klantVenster(wo, o.instellingen);
    const body = JSON.stringify({
      referentie: wo.extern_ref, status: wo.status, datum: wo.datum, tijdvak: wo.tijdvak_code,
      // Het tijdvak dat de klant koos als tijden, zodat het portaal het kan tonen zonder de codes van de planner te kennen.
      tijdvak_van: wo.rit_id && wo.venster_van != null ? minTekst(wo.venster_van) : null, tijdvak_tot: wo.rit_id && wo.venster_tot != null ? minTekst(wo.venster_tot) : null,
      verwacht_van: v ? minTekst(v.van) : null, verwacht_tot: v ? minTekst(v.tot) : null,
      reden: wo.afmeld_reden, notitie: wo.monteur_notitie, beoordeling: wo.beoordeling, beoordeling_tekst: wo.beoordeling_tekst, volg_url: volgUrl(wo), plan_url: planUrl(wo),
    });
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.PORTAL_WEBHOOK_SECRET) headers['X-Planner-Signature'] = crypto.createHmac('sha256', process.env.PORTAL_WEBHOOK_SECRET).update(body).digest('hex');
    let uitkomst;
    try {
      const res = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(5000) });
      uitkomst = res.ok ? 'verzonden' : `mislukt: HTTP ${res.status}`;
    } catch (e) { uitkomst = `mislukt: ${e.message}`.slice(0, 200); }
    // Elke melding aan het portaal is terug te zien onder Berichten, ook als hij mislukt.
    await q('INSERT INTO berichten (werkorder_id, soort, aan, onderwerp, tekst, status) VALUES ($1,$2,$3,$4,$5,$6)', [wo.id, 'webhook', url, `Status naar portaal: ${wo.status}${poging > 1 ? ` (poging ${poging})` : ''}`, body, uitkomst]);
    // Mislukt? Nog twee keer proberen, na een halve minuut en na vijf minuten, telkens met de stand van dat moment.
    if (uitkomst !== 'verzonden' && poging < 3) setTimeout(() => meldPortaal(woId, poging + 1), poging === 1 ? 30_000 : 300_000).unref();
  } catch (e) { console.warn('Webhook naar portaal mislukt:', e.message); }
}

/** Bericht aan kantoor (instelling kantoor_email); terug te zien onder Berichten. Zonder adres gebeurt er niets. */
export async function meldKantoor(onderwerp, tekst, orgId = 1) {
  try {
    const o = await organisatie(orgId);
    const aan = String(o.instellingen.kantoor_email || '').trim();
    if (!aan) return false;
    let status = 'niet verzonden (geen SMTP ingesteld)';
    const t = await mailer();
    if (t) {
      try { await t.sendMail({ from: process.env.MAIL_FROM || o.naam, to: aan, subject: `[Planner] ${onderwerp}`, text: `${tekst}\n\n${basisUrl()}/beheer` }); status = 'verzonden'; }
      catch (e) { status = `mislukt: ${e.message}`.slice(0, 200); }
    }
    await q('INSERT INTO berichten (werkorder_id, soort, aan, onderwerp, tekst, status) VALUES (NULL,$1,$2,$3,$4,$5)', ['kantoor', aan, onderwerp, tekst, status]);
    return true;
  } catch (e) { console.error('Bericht aan kantoor mislukt:', e.message); return false; }
}

/** Vult het soort werk (stop, ophalen, afleveren) aan, zodat de tekst klopt met wat we komen doen. */
async function metSoort(wo) {
  if (wo.soort || !wo.werksoort_id) return wo;
  const [s] = await q('SELECT soort FROM werksoorten WHERE id=$1', [wo.werksoort_id]);
  return { ...wo, soort: s?.soort || 'stop' };
}

/** Telefoonnummer in de vorm die WhatsApp verwacht: alleen cijfers, met landcode (Nederlandse nummers krijgen 31). */
export function waNummer(nummer) {
  let n = String(nummer || '').replace(/[^\d+]/g, '');
  if (n.startsWith('+')) n = n.slice(1);
  else if (n.startsWith('00')) n = n.slice(2);
  else if (n.startsWith('0')) n = `31${n.slice(1)}`;
  return /^\d{9,15}$/.test(n) ? n : null;
}
/** Link die WhatsApp opent met dit nummer en een vooringevuld bericht; versturen doet de mens zelf. */
export function waLink(nummer, tekst = '') {
  const n = waNummer(nummer);
  return n ? `https://wa.me/${n}${tekst ? `?text=${encodeURIComponent(tekst)}` : ''}` : null;
}
/** Het bericht dat bij de huidige stand van de werkorder hoort, als WhatsApp-link naar de klant. */
export async function waLinkVoorStand(wo, datum) {
  const soort = { planbaar: 'planlink', dag_gekozen: 'bevestiging', ingepland: 'tijdvak', onderweg: 'onderweg', afgerond: 'afgerond' }[wo.status];
  if (!soort || !waNummer(wo.telefoon) || !(await magWhatsapp(wo))) return null;
  const o = await organisatie(wo.organisatie_id);
  try { return waLink(wo.telefoon, tekstVoor(soort, await metSoort(wo), o, { datum })[1]); } catch { return null; }
}

/**
 * Automatisch via WhatsApp: de planner stuurt elk klantbericht ook naar WHATSAPP_WEBHOOK_URL, als die is ingesteld.
 * Daarachter hangt jullie WhatsApp Business-dienst (of een koppeltool), die het bericht als goedgekeurd sjabloon verstuurt.
 * De planner praat dus niet zelf met WhatsApp; zo zit je niet vast aan één aanbieder.
 */
/** De waarden voor de variabelen in een WhatsApp-sjabloon. Elk sjabloon gebruikt alleen de variabelen die het nodig heeft. */
export function sjabloonVariabelen(soort, wo, o, extra = {}) {
  const tv = o.instellingen.tijdvakken.find(t => t.code === wo.tijdvak_code), w = WAT[wo.soort] || WAT.stop;
  const v = wo.gepland_aankomst_min != null ? klantVenster(wo, o.instellingen) : null;
  return {
    naam: voornaam(wo.klant_naam) || 'daar', bedrijf: o.naam, wat: w.bezoek, referentie: wo.extern_ref,
    link: ['planlink', 'herinnering', 'plek', 'wacht', 'bevestiging', 'afgezegd'].includes(soort) ? planUrl(wo) : volgUrl(wo),
    datum: extra.datum ? datumTekst(extra.datum, wo.taal) : '', tijdvak: tv?.label || '',
    van: v ? minTekst(v.van) : '', tot: v ? minTekst(v.tot) : '', tijd: wo.eta_min != null ? minTekst(Math.ceil(wo.eta_min / 5) * 5) : '',
  };
}

/**
 * Mag de planner deze klant voor deze werkorder via WhatsApp benaderen? Het portaal geeft de toestemming van de klant mee
 * (kolom whatsapp_toestemming, sinds 0.16); zonder die informatie geldt wat altijd gold: ja.
 * Er wordt op de referentie gekeken en niet alleen op deze rij: wordt een bezoek opnieuw gepland, dan krijgt de oude
 * werkorder een volgnummer achter de referentie ("4821~1") en komt er een nieuwe rij; ook die mag dan niet.
 */
export async function magWhatsapp(wo) {
  if (wo?.whatsapp_toestemming === false) return false;
  if (!wo?.extern_ref) return true;
  const [r] = await q(`SELECT 1 AS nee FROM werkorders WHERE organisatie_id=$1 AND split_part(extern_ref, '~', 1) = $2 AND NOT whatsapp_toestemming LIMIT 1`,
    [wo.organisatie_id ?? 1, String(wo.extern_ref).split('~')[0]]);
  return !r;
}

async function stuurWhatsapp(wo, soort, onderwerp, tekst, o, extra) {
  // Rechtstreeks via WATI, als dat is ingesteld en er voor dit soort bericht een sjabloon is gekozen.
  const sjabloon = o?.instellingen.whatsapp_sjablonen?.[wo.taal === 'en' ? `${soort}_en` : soort] || o?.instellingen.whatsapp_sjablonen?.[soort];
  const viaWati = !process.env.WHATSAPP_WEBHOOK_URL && watiAan() && sjabloon && waNummer(wo.telefoon);
  // Zou er een bericht uitgaan, maar gaf de klant in het portaal geen toestemming voor WhatsApp? Dan niet; wel terug te zien onder Klantberichten.
  if ((viaWati || (process.env.WHATSAPP_WEBHOOK_URL && waNummer(wo.telefoon))) && !(await magWhatsapp(wo))) {
    await q('INSERT INTO berichten (werkorder_id, soort, aan, onderwerp, tekst, status) VALUES ($1,$2,$3,$4,$5,$6)', [wo.id, 'whatsapp', waNummer(wo.telefoon), `${soort}: ${onderwerp}`, tekst, 'niet verzonden (geen toestemming voor WhatsApp)']);
    return;
  }
  if (viaWati) {
    const uit = await stuurWati(waNummer(wo.telefoon), sjabloon, sjabloonVariabelen(soort, wo, o, extra), `planner_${soort}`);
    await q('INSERT INTO berichten (werkorder_id, soort, aan, onderwerp, tekst, status) VALUES ($1,$2,$3,$4,$5,$6)', [wo.id, 'whatsapp', waNummer(wo.telefoon), `${soort}: sjabloon ${sjabloon}`, tekst, uit.status]);
    return;
  }
  const url = process.env.WHATSAPP_WEBHOOK_URL, naar = waNummer(wo.telefoon);
  if (!url || !naar) return;
  const link = ['planlink', 'herinnering', 'plek', 'wacht', 'bevestiging', 'afgezegd'].includes(soort) ? planUrl(wo) : volgUrl(wo);
  const body = JSON.stringify({ kanaal: 'whatsapp', naar, soort, taal: wo.taal || 'nl', referentie: wo.extern_ref, klant_naam: wo.klant_naam, onderwerp, tekst, link });
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.WHATSAPP_WEBHOOK_SECRET) headers['X-Planner-Signature'] = crypto.createHmac('sha256', process.env.WHATSAPP_WEBHOOK_SECRET).update(body).digest('hex');
  let status;
  try { const r = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(8000) }); status = r.ok ? 'verzonden' : `mislukt: antwoord ${r.status}`; }
  catch (e) { status = `mislukt: ${e.message}`.slice(0, 200); }
  await q('INSERT INTO berichten (werkorder_id, soort, aan, onderwerp, tekst, status) VALUES ($1,$2,$3,$4,$5,$6)', [wo.id, 'whatsapp', naar, `${soort}: ${onderwerp}`, tekst, status]);
}
