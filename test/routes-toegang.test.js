// De bewaker voor routes (docs/v2-ontwerp.md, hoofdstuk 6): elke route heeft een toegangscontrole, of staat bewust open.
//
// Hoe: de test bouwt de echte app (maakApp) en loopt de routerstapel van Express na, met de koppelpaden en de middleware
// die vóór elke route draait. Dat is betrouwbaarder dan de bronbestanden lezen: het ziet precies wat er draait, in de
// volgorde waarin het draait, ook als een controle via router.use() voor een hele groep routes geldt.
// Een toegangscontrole is een functie met het merk TOEGANG uit src/auth.js (eisKantoor, eisBeheer, eisRol, eisBeheerder,
// eisMonteur, eisPortaal, eisKlant, eisPartner, en de sleutelcontrole van /api/bumbal).
//
// Openbaar mag op twee manieren, allebei met een reden:
//   1. de lijst OPENBAAR hieronder (de bestaande routes van de planner, nagelopen in v2-stap 1);
//   2. openbaar('reden') uit src/auth.js op de route zelf (voor de schermbouwers van v2, zodat zij dit bestand niet
//      hoeven te wijzigen). Niet toegestaan onder /api/beheer, /api/werkplaats en /api/monteur.
// De test faalt ook op een regel in OPENBAAR die niet (meer) bestaat, zodat de lijst niet stilletjes groeit.
// Statische bestanden uit public/ zijn geen route en voor iedereen; daar staat niets geheims in.
// Draait tegen een echte PostgreSQL-database (maakApp maakt de tabellen aan); zonder DATABASE_URL overgeslagen.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const heeftDb = !!process.env.DATABASE_URL;
process.env.TESTONTVANGER = '1'; // zodat ook die route er staat en wordt nagelopen
let app, db, TOEGANG, OPENBAAR_MERK;

/** Bewust openbaar: 'METHODE pad' -> reden. */
const OPENBAAR = {
  'GET /gezond': 'gezondheidscontrole voor Docker en bewaking; geeft alleen ok en of de database antwoordt',
  'POST /api/testontvanger': 'alleen met TESTONTVANGER=1 (lokaal testen); neemt meldingen aan en doet er niets mee',
  'POST /api/beheer/login': 'inloggen kantoor; met een rem op pogingen (beperk)',
  'POST /api/beheer/uitloggen': 'wist alleen het eigen cookie',
  'POST /api/beheer/login/code': 'tweede stap bij inloggen; alleen met een geldig tussenbewijs van vijf minuten, met een rem',
  'GET /api/monteur/lijst': 'voornamen van actieve monteurs voor het inlogscherm van de monteur-app (bewust; geen andere gegevens)',
  'POST /api/monteur/login': 'inloggen monteur met pincode; met een rem op pogingen',
  'POST /api/monteur/uitloggen': 'wist alleen het eigen cookie',
  'GET /api/plan/:token': 'planportaal van de klant; het geheime token in de link is de toegang',
  'POST /api/plan/:token/afzeggen': 'planportaal: token in de link',
  'POST /api/plan/:token/kies': 'planportaal: token in de link',
  'GET /api/plan/:token/afspraak.ics': 'planportaal: token in de link',
  'POST /api/plan/:token/taal': 'planportaal: token in de link',
  'POST /api/plan/:token/opmerking': 'planportaal: token in de link',
  'POST /api/plan/:token/wachtlijst': 'planportaal: token in de link',
  'GET /api/volg/:token': 'track & trace: token in de link',
  'POST /api/volg/:token/beoordeling': 'track & trace: token in de link',
  'GET /api/merk': 'huisstijl (naam, kleur, logo, WhatsApp-nummer van het bedrijf); niets vertrouwelijks',
  'GET /': 'v2: het aanvraagformulier (alleen de pagina; gegevens via de API)',
  'GET /status/:token': 'v2: statuspagina (alleen de pagina; gegevens via de API met het token)',
  'GET /^\\/account(\\/[^.]*)?$/': 'v2: pagina van het klantaccount (de API eist de sessie)',
  'GET /^\\/partner(\\/[^.]*)?$/': 'v2: pagina van het partnerportaal (de API eist de sessie)',
  'GET /^\\/werkplaats(\\/[^.]*)?$/': 'v2: pagina van het werkplaatsbord (de API eist de sessie)',
  'GET /beheer': 'pagina van kantoor met het inlogscherm (de API eist de sessie)',
  'GET /beheer/afdruk': 'afdrukpagina (de API eist de sessie)',
  'GET /monteur': 'pagina van de monteur met het inlogscherm (de API eist de sessie)',
  'GET /plan/:token': 'pagina van het planportaal (gegevens via de API met het token)',
  'GET /volg/:token': 'pagina van track & trace (gegevens via de API met het token)',
};
// Onder deze paden mag openbaar() op de route niet: daar hoort altijd een sessie bij (behalve wat in OPENBAAR staat).
const NOOIT_OPENBAAR = ['/api/beheer', '/api/werkplaats', '/api/monteur', '/api/v1', '/api/bumbal'];

/** Het koppelpad van een router uit zijn reguliere expressie (Express 4: /^\/api\/beheer\/?(?=\/|$)/i). */
function koppelpad(laag) {
  if (laag.regexp.fast_slash) return '';
  return laag.regexp.source.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\//g, '/');
}

/** Alle routes met het volledige pad, de methoden, de controles die ervoor draaien en een eventuele openbaar-reden. */
function routes(stapel, voor = '', controles = []) {
  const uit = [];
  const actief = [...controles];
  for (const laag of stapel) {
    if (laag.route) {
      const eigen = laag.route.stack.map(l => l.handle);
      const alle = [...actief, ...eigen.filter(f => f[TOEGANG]).map(f => f[TOEGANG])];
      const reden = eigen.find(f => f[OPENBAAR_MERK])?.[OPENBAAR_MERK] ?? null;
      const pad = laag.route.path instanceof RegExp ? String(laag.route.path) : voor + laag.route.path;
      for (const m of Object.keys(laag.route.methods).filter(m => m !== '_all')) uit.push({ sleutel: `${m.toUpperCase()} ${pad}`, pad, controles: alle, reden });
    } else if (laag.name === 'router') {
      uit.push(...routes(laag.handle.stack, voor + koppelpad(laag), actief));
    } else if (laag.handle[TOEGANG] && laag.regexp.fast_slash) {
      // router.use(controle) zonder pad: geldt voor alles wat daarna in deze router komt.
      actief.push(laag.handle[TOEGANG]);
    }
  }
  return uit;
}

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  ({ TOEGANG, OPENBAAR: OPENBAAR_MERK } = await import('../src/auth.js'));
  const { maakApp } = await import('../src/server.js');
  app = await maakApp();
});
after(async () => { if (heeftDb) await db.sluit(); });

test('elke route heeft een toegangscontrole of staat met reden op de lijst van openbare routes', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, () => {
  const alle = routes(app._router.stack);
  assert.ok(alle.length > 100, `te weinig routes gevonden (${alle.length}): leest de bewaker de app nog goed?`);
  const open = alle.filter(r => !r.controles.length);
  const fout = [];
  for (const r of open) {
    if (OPENBAAR[r.sleutel]) continue;
    if (r.reden && !NOOIT_OPENBAAR.some(p => r.pad === p || r.pad.startsWith(`${p}/`))) continue;
    fout.push(r.reden ? `${r.sleutel}: openbaar() mag niet onder ${NOOIT_OPENBAAR.join(', ')}` : `${r.sleutel}: geen toegangscontrole en niet openbaar met een reden`);
  }
  assert.deepEqual(fout, [], `Routes zonder toegangscontrole:\n  ${fout.join('\n  ')}`);
  const bestaand = new Set(alle.map(r => r.sleutel));
  const weg = Object.keys(OPENBAAR).filter(k => !bestaand.has(k));
  assert.deepEqual(weg, [], `Op de lijst van openbare routes, maar ze bestaan niet (meer): ${weg.join(', ')}`);
  const nuOpen = Object.keys(OPENBAAR).filter(k => alle.find(r => r.sleutel === k)?.controles.length);
  assert.deepEqual(nuOpen, [], `Op de lijst van openbare routes, maar ze hebben wel een controle (haal ze van de lijst): ${nuOpen.join(', ')}`);
  // Voor wie meekijkt: wat er openbaar is, met de reden.
  console.log(`${alle.length} routes, waarvan ${open.length} openbaar:\n${open.map(r => `  ${r.sleutel}  -  ${OPENBAAR[r.sleutel] || r.reden}`).join('\n')}`);
});

test('de bewaker zelf: hij herkent een route zonder controle, een controle via router.use en openbaar() met reden', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async () => {
  const { Router } = await import('express');
  const { eisBeheer, eisKlant, openbaar } = { ...(await import('../src/auth.js')), ...(await import('../src/accounts.js')) };
  const r = Router();
  r.get('/open', (_q, s) => s.end());
  r.get('/met-reden', openbaar('test'), (_q, s) => s.end());
  r.get('/eigen', eisKlant, (_q, s) => s.end());
  r.use(eisBeheer);
  r.get('/na-use', (_q, s) => s.end());
  const proef = (await import('express')).default();
  proef.use('/api/proef', r);
  const uit = Object.fromEntries(routes(proef._router.stack).map(x => [x.sleutel, [x.controles, x.reden]]));
  assert.deepEqual(uit, {
    'GET /api/proef/open': [[], null], 'GET /api/proef/met-reden': [[], 'test'],
    'GET /api/proef/eigen': [['klant'], null], 'GET /api/proef/na-use': [['beheer'], null],
  });
  assert.throws(() => openbaar(''), /reden/);
});
