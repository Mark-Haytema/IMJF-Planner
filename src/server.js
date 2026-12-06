import express from 'express';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { init, q } from './db.js';
import { cookies, Fout, eigenHerkomst } from './auth.js';
import { portaal, bumbal } from './routes/portaal.js';
import { klant } from './routes/klant.js';
import { monteur } from './routes/monteur.js';
import { beheer } from './routes/beheer.js';
import { beheer2 } from './routes/beheer2.js';
import { beheer3 } from './routes/beheer3.js';
import { beheer4 } from './routes/beheer4.js';
import { beheer5 } from './routes/beheer5.js';
// v2 (docs/v2-ontwerp.md): de nieuwe onderdelen. Elk routebestand zegt bovenaan wat erin komt en welke toegang erbij hoort.
import { kantoorTweestap } from './routes/kantoor-tweestap.js';
import { kantoorAanvragen } from './routes/kantoor-aanvragen.js';
import { kantoorKlanten } from './routes/kantoor-klanten.js';
import { kantoorPartners } from './routes/kantoor-partners.js';
import { kantoorInstellingen } from './routes/kantoor-instellingen.js';
import { kantoorKoppelingen } from './routes/kantoor-koppelingen.js';
import { kantoorAchtergronden, achtergrondOpenbaar } from './routes/kantoor-achtergronden.js';
import { kantoorDynamisch } from './routes/kantoor-dynamisch.js';
import { laadKoppelingen } from './koppelingen.js';
import { aanvraag } from './routes/aanvraag.js';
import { account } from './routes/account.js';
import { partner } from './routes/partner.js';
import { werkplaats } from './routes/werkplaats.js';
import { ruimConceptenOp } from './opslag.js';
import { stuurHerinneringen, dagoverzicht, legFoutVast } from './operatie.js';
import { motorStatus } from './rekenmotor.js';
import { werkPlanningBij } from './automaat.js';
import { basisUrl } from './berichten.js';
import { sluitRitten, werkLopendeRittenBij, ruimOp } from './planning.js';

const PUBLIEK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export async function maakApp() {
  await init();
  // v3: de koppelingen uit Instellingen (sleutels versleuteld in de database) in het geheugen, vóór het eerste verzoek.
  await laadKoppelingen().catch(e => console.error('Koppelingen laden mislukt:', e.message));
  const app = express();
  // Achter Caddy staat één tussenstation; alleen dat vertrouwen we voor het adres van de bezoeker (rem op inlogpogingen).
  app.set('trust proxy', process.env.TRUST_PROXY === undefined ? 1 : Number(process.env.TRUST_PROXY) || false);
  app.disable('x-powered-by');
  // Beveiligingskoppen. Geen verwijzer meesturen: de persoonlijke links van klanten bevatten een geheim token,
  // en dat mag niet uitlekken naar de kaart- of lettertypeserver.
  app.use((_req, res, next) => {
    res.set({ 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'geolocation=(self), camera=(self)' });
    if (_req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  // Wijzigende verzoeken uit een browser moeten van onze eigen pagina's komen (zie eigenHerkomst in auth.js).
  app.use('/api', eigenHerkomst);
  // Foto's zijn groter dan gewone aanroepen; alleen daar is de grens ruimer.
  app.use('/api/monteur/stop/:id/foto', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookies);

  // Voor bewaking en de Docker-gezondheidscontrole.
  app.get('/gezond', async (_req, res) => {
    try { await q('SELECT 1'); } catch { return res.status(503).json({ ok: false, database: false }); }
    // ?alles=1 kijkt ook naar de rekenmotor; valt die uit, dan rekent de planner zelf verder (dus geen storing, wel een signaal).
    if (_req.query.alles) { const m = await motorStatus(); return res.json({ ok: true, database: true, rekenmotor: m.motor, vroom_bereikbaar: m.bereikbaar }); }
    res.json({ ok: true });
  });

  // Alleen voor lokaal testen: een ontvanger die de statusmeldingen aanneemt die anders naar het portaal gaan.
  if (process.env.TESTONTVANGER === '1') app.post('/api/testontvanger', (_req, res) => res.json({ ontvangen: true }));

  app.use('/api/v1', portaal);          // voor het bestaande portaal (API-sleutel)
  app.use('/api/bumbal', bumbal);       // dezelfde invoer als de Bumbal-API, voor een overstap met weinig wijzigingen
  // v2: de tweede stap bij het inloggen van kantoor. Vóór `beheer`, want daar houdt eisBeheer alles zonder sessie tegen.
  app.use('/api/beheer', kantoorTweestap);
  app.use('/api/beheer', beheer);       // planbord en beheer (wachtwoord)
  app.use('/api/beheer', beheer2);
  app.use('/api/beheer', beheer3);      // uitval, aandachtslijst, meldingen, systeem      // gebruikers, weekindeling, afwezigheid, details
  app.use('/api/beheer', beheer4);      // 0.15: berichten met monteurs, tellers voor het menu, zoeken overal
  app.use('/api/beheer', beheer5);      // 0.16 (proef): Nieuw binnen, tickets uit het portaal beoordelen en inplannen (PORTAAL_BRON)
  app.use('/api/beheer', kantoorAanvragen);     // v2: kantoor (eisBeheer)
  app.use('/api/beheer', kantoorKlanten);
  app.use('/api/beheer', kantoorPartners);
  app.use('/api/beheer', kantoorInstellingen);
  app.use('/api/beheer', kantoorKoppelingen);    // v3: Instellingen > Koppelingen (alleen een beheerder)
  app.use('/api/beheer', kantoorAchtergronden);  // Instellingen > Achtergronden (wijzigen: alleen een beheerder)
  app.use('/api/beheer', kantoorDynamisch);     // 0.22: Dynamisch plannen (instellingen wijzigen: alleen een beheerder)
  app.use('/api/achtergrond', achtergrondOpenbaar); // de bestanden van eigen achtergronden (openbaar)
  app.use('/api/aanvraag', aanvraag);   // v2: aanvraagformulier en statuspagina (openbaar, met openbaar('reden') per route)
  app.use('/api/account', account);     // v2: klantaccount (cookie `klant`)
  app.use('/api/partner', partner);     // v2: partnerportaal (cookie `partner`)
  app.use('/api/werkplaats', werkplaats); // v2: werkplaatsbord (kantoor met de rol beheerder, planner of werkplaats)
  app.use('/api/monteur', monteur);     // monteur-pagina (pincode)
  app.use('/api', klant);               // planportaal en track & trace (token in de link)

  const pagina = naam => (_req, res) => res.sendFile(path.join(PUBLIEK, naam));
  // v2: `/` is het aanvraagformulier (kantoor blijft op /beheer). De pagina's van v2 laden elk een module uit hun eigen map;
  // alles onder /account, /partner en /werkplaats zonder punt in het pad is dezelfde pagina (de module leest het pad),
  // zodat /account/app.js en dergelijke gewoon als bestand uit public/ komen.
  app.get('/', pagina('aanvraag.html'));
  app.get('/status/:token', pagina('status.html'));
  app.get(/^\/account(\/[^.]*)?$/, pagina('account.html'));
  app.get(/^\/partner(\/[^.]*)?$/, pagina('partner.html'));
  app.get(/^\/werkplaats(\/[^.]*)?$/, pagina('werkplaats.html'));
  app.get('/beheer', pagina('beheer.html'));
  app.get('/beheer/afdruk', pagina('afdruk.html'));
  app.get('/monteur', pagina('monteur.html'));
  app.get('/plan/:token', pagina('plan.html'));
  app.get('/volg/:token', pagina('volg.html'));
  // Pagina's en scripts altijd eerst navragen bij de server (dat is goedkoop: zonder wijziging komt er alleen "niet gewijzigd" terug).
  // Zo lopen een pagina en haar losse modules (public/monteur/, public/beheer/) na een uitrol nooit uit de pas. Beeld en letters mogen 5 minuten blijven.
  app.use(express.static(PUBLIEK, { maxAge: '5m', setHeaders: (res, pad) => { if (/\.(html|js|css|webmanifest)$/.test(pad)) res.setHeader('Cache-Control', 'no-cache'); } }));

  app.use('/api', (_req, _res, next) => next(new Fout(404, 'Onbekend adres')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500) { console.error(err); legFoutVast(`${_req.method} ${_req.path}`, err); }
    res.status(status).json({ fout: status >= 500 ? 'Er ging iets mis. Probeer het opnieuw.' : err.message });
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const poort = Number(process.env.PORT) || 3000;
  // In productie niet starten met ontbrekende of standaard geheimen: liever een duidelijke fout dan een open deur.
  if (process.env.NODE_ENV === 'production') {
    const mist = ['SESSION_SECRET', 'ADMIN_PASSWORD', 'PORTAL_API_KEY'].filter(k => !process.env[k] || /vervang|changeme|wijzig|^kies-een|lange-willekeurige-tekst|sleutel-die-het/i.test(process.env[k]));
    if (mist.length) { console.error(`Niet gestart: stel eerst ${mist.join(', ')} in (zie deploy/.env.voorbeeld).`); process.exit(1); }
  }
  process.on('unhandledRejection', e => { console.error('Onverwachte fout:', e); legFoutVast('achtergrond', e); });
  const app = await maakApp();
  app.listen(poort, '0.0.0.0', () => console.log(`IMJF planner draait op ${basisUrl()} (poort ${poort})`));
  // Elke minuut: ritten waarvan het sluitmoment voorbij is automatisch optimaliseren (en eventueel vastzetten).
  const ronde = () => sluitRitten().then(g => g.forEach(x => console.log('Automatisch gesloten:', JSON.stringify(x))))
    .then(() => werkLopendeRittenBij()).then(() => dagoverzicht()).catch(e => { console.error('Minuutronde mislukt:', e.message); legFoutVast('minuutronde', e); });
  ronde();
  setInterval(ronde, 60_000);
  // Elk uur: klantgegevens wissen waarvan de bewaartermijn voorbij is.
  const opruimen = () => ruimOp().then(n => { if (n) console.log(`Bewaartermijn: klantgegevens van ${n} werkorders gewist.`); })
    .then(() => werkPlanningBij()).then(u => { if (u.ritten || u.seintjes) console.log(`Weekindeling: ${u.ritten} ritten opengezet, ${u.seintjes} seintjes verstuurd.`); })
    .then(() => stuurHerinneringen()).then(n => { if (n) console.log(`${n} herinneringen verstuurd.`); })
    .then(() => ruimConceptenOp()).then(n => { if (n) console.log(`${n} bijlagen van niet ingediende formulieren opgeruimd.`); })
    .catch(e => { console.error('Uurronde mislukt:', e.message); legFoutVast('uurronde', e); });
  opruimen();
  setInterval(opruimen, 3_600_000);
}
