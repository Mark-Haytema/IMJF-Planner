// 0.22: kantoor, het scherm Dynamisch plannen (public/beheer/dynamisch.js). Gemount op /api/beheer (src/server.js).
// De logica staat in src/dynamisch.js; dit bestand roept alleen aan en controleert de invoer.
//
//   GET  /dynamisch                                  het overzicht (overzichtDynamisch): stand, tellers, vraag per regio,
//                                                    vrije werkdagen, open ritten, wat de planner deed en open voorstellen
//   POST /dynamisch/ronde                            "Nu bekijken": één ronde met de hand. Met Claude kan dit tot een minuut duren.
//   POST /dynamisch/voorstel/:ronde/:index/openzetten  een voorstel uit de laatste ronde goedkeuren (als de planner niet zelf
//                                                    mag openzetten); 409 met een leesbare melding als het niet meer kan
//   PUT  /dynamisch/instellingen                     de negen instellingen dynamisch_* (binnen vaste grenzen)
//
// TOEGANG: bekijken, een ronde draaien en een voorstel openzetten mag kantoor met de rol beheerder of planner (eisBeheer);
// de instellingen wijzigen alleen een beheerder (eisBeheerder). Een rem op alles wat schrijft, een ruimere op lezen.
import { Router } from 'express';
import { q, organisatie } from '../db.js';
import { eisBeheer, eisBeheerder, veilig, Fout, beperk } from '../auth.js';
import { overzichtDynamisch, draaiRonde, keurVoorstelGoed, naWijziging } from '../dynamisch.js';
import { meldWachtlijst } from '../automaat.js';

const ORG = 1;
const leesRem = beperk(600);
const rondeRem = beperk(30, 10 * 60_000);     // elke ronde kan een vraag aan Claude zijn: niet eindeloos op de knop
const voorstelRem = beperk(120, 10 * 60_000);
const instRem = beperk(60, 10 * 60_000);
const wie = req => req.gebruiker?.naam || 'kantoor';

/** De instellingen die dit scherm mag wijzigen, met hun grenzen. Andere sleutels worden genegeerd. */
export const GRENZEN = {
  dynamisch_aan: { schakelaar: true, naam: 'Dynamisch plannen aan' },
  dynamisch_zelf: { schakelaar: true, naam: 'Zelf openzetten' },
  dynamisch_tel_nieuw: { schakelaar: true, naam: 'Aanvragen in beoordeling tellen mee' },
  dynamisch_min_per_rit: { min: 1, max: 30, heel: true, naam: 'Minimaal aantal werkorders per rit' },
  dynamisch_dagen_vooraf: { min: 0, max: 14, heel: true, naam: 'Op zijn vroegst dagen vooruit' },
  dynamisch_dagen_vooruit: { min: 1, max: 60, heel: true, naam: 'Op zijn laatst dagen vooruit' },
  dynamisch_max_wacht_dagen: { min: 1, max: 60, heel: true, naam: 'Hoogstens dagen wachten' },
  dynamisch_combineer_km: { min: 0, max: 50, heel: false, naam: "Regio's combineren binnen (km)" },
  dynamisch_reis_min: { min: 0, max: 60, heel: true, naam: 'Reistijd per stop (min)' },
};

/** Controleert de invoer; geeft alleen de bekende sleutels terug, of gooit een Fout(400) met een leesbare zin. */
export function schoonDynamiek(invoer, huidig = {}) {
  const uit = {};
  if (!invoer || typeof invoer !== 'object' || Array.isArray(invoer)) throw new Fout(400, 'Geef de instellingen als lijst van namen en waarden.');
  for (const [k, g] of Object.entries(GRENZEN)) {
    if (!Object.hasOwn(invoer, k) || invoer[k] === undefined) continue;
    const v = invoer[k];
    if (g.schakelaar) {
      if (![true, false, 0, 1, '0', '1'].includes(v)) throw new Fout(400, `${g.naam}: kies aan of uit.`);
      uit[k] = v === true || v === 1 || v === '1' ? 1 : 0;
      continue;
    }
    const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
    if (!Number.isFinite(n) || (g.heel && !Number.isInteger(n))) throw new Fout(400, `${g.naam}: vul ${g.heel ? 'een heel getal' : 'een getal'} in.`);
    if (n < g.min || n > g.max) throw new Fout(400, `${g.naam}: kies een waarde van ${g.min} tot en met ${g.max}.`);
    uit[k] = g.heel ? n : Math.round(n * 10) / 10;
  }
  const vooraf = uit.dynamisch_dagen_vooraf ?? Number(huidig.dynamisch_dagen_vooraf), vooruit = uit.dynamisch_dagen_vooruit ?? Number(huidig.dynamisch_dagen_vooruit);
  if (Number.isFinite(vooraf) && Number.isFinite(vooruit) && !(vooruit > vooraf)) throw new Fout(400, 'Op zijn laatst moet verder vooruit liggen dan op zijn vroegst.');
  return uit;
}

export const kantoorDynamisch = Router();

kantoorDynamisch.get('/dynamisch', eisBeheer, leesRem, veilig(async (_req, res) => {
  res.json(await overzichtDynamisch(ORG));
}));

kantoorDynamisch.post('/dynamisch/ronde', eisBeheer, rondeRem, veilig(async (req, res) => {
  const uit = await draaiRonde(ORG, { aanleiding: 'hand', door: wie(req) });
  // Kwam er een rit bij, dan krijgen wachtende klanten nu hun bericht dat ze kunnen kiezen.
  if (uit.opengezet) uit.seintjes = await meldWachtlijst(ORG);
  res.json({ uitslag: uit, ...(await overzichtDynamisch(ORG)) });
}));

kantoorDynamisch.post('/dynamisch/voorstel/:ronde/:index/openzetten', eisBeheer, voorstelRem, veilig(async (req, res) => {
  const ronde = Number(req.params.ronde), index = Number(req.params.index);
  if (!Number.isInteger(ronde) || ronde < 1 || !Number.isInteger(index) || index < 0 || index > 100) throw new Fout(400, 'Onbekend voorstel.');
  const rit = await keurVoorstelGoed(ORG, ronde, index, wie(req));
  const seintjes = await meldWachtlijst(ORG);
  res.json({ rit, seintjes, ...(await overzichtDynamisch(ORG)) });
}));

kantoorDynamisch.put('/dynamisch/instellingen', eisBeheer, eisBeheerder, instRem, veilig(async (req, res) => {
  const o = await organisatie(ORG);
  const nieuw = schoonDynamiek(req.body?.instellingen ?? req.body, o.instellingen);
  if (Object.keys(nieuw).length) {
    // Alleen de eigen sleutels samenvoegen in wat er staat (net als PUT /instellingen in src/routes/beheer.js).
    const [rij] = await q('SELECT instellingen FROM organisaties WHERE id=$1', [ORG]);
    await q('UPDATE organisaties SET instellingen=$2 WHERE id=$1', [ORG, { ...(rij?.instellingen || {}), ...nieuw }]);
    // Met andere regels kan er nu iets open (of juist niet): meteen opnieuw kijken. Met Claude loopt dat op de achtergrond.
    await naWijziging(ORG).catch(e => console.error('Dynamisch na het opslaan van de instellingen:', e.message));
  }
  res.json({ opgeslagen: Object.keys(nieuw), ...(await overzichtDynamisch(ORG)) });
}));
