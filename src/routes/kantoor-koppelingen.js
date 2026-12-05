// v3: kantoor, Instellingen > Koppelingen: API-sleutels van WATI, Moneybird, Aircall en Wilmar invullen, bewaren en testen.
// Gemount op /api/beheer (src/server.js). De logica staat in src/koppelingen.js; de diensten in src/integraties/beschrijvingen.js.
//
//   GET    /koppelingen                    per dienst: velden (geheimen alleen als "ingesteld" + laatste 4 tekens), bron, stand,
//                                          toestand, laatste test, laatste wijzigingen
//   PUT    /koppelingen/:dienst            { stand?, velden?: { naam: waarde }, geheimen?: { naam: waarde } }; leeg geheim = ongewijzigd
//   DELETE /koppelingen/:dienst/sleutel    de in het scherm bewaarde geheimen van die dienst wissen
//   POST   /koppelingen/:dienst/test       verbindingstest: alleen leesverzoeken, zonder klantgegevens, hooguit 10 seconden
//
// TOEGANG: alleen een beheerder (eisBeheer + eisBeheerder), ook voor lezen. Een rem op opslaan, wissen en testen.
// Een antwoord bevat nooit een geheim; meldingen van de dienst gaan langs wisGeheimen.
import { Router } from 'express';
import { eisBeheer, eisBeheerder, veilig, beperk } from '../auth.js';
import { overzicht, bewaarKoppeling, verwijderGeheimen, testKoppeling } from '../koppelingen.js';

export const kantoorKoppelingen = Router();

const schrijfRem = beperk(60, 10 * 60_000);
const testRem = beperk(20, 10 * 60_000);

const metVeld = fn => veilig(async (req, res, next) => {
  try { await fn(req, res, next); } catch (e) { if (e.veld && e.status < 500) return res.status(e.status).json({ fout: e.message, veld: e.veld }); throw e; }
});
const dienstUit = req => String(req.params.dienst || '').toLowerCase().slice(0, 30);
const stuurOverzicht = async (res, dienst = null) => {
  const lijst = await overzicht();
  res.json(dienst ? lijst.find(d => d.dienst === dienst) : { koppelingen: lijst });
};

kantoorKoppelingen.get('/koppelingen', eisBeheer, eisBeheerder, veilig(async (_req, res) => stuurOverzicht(res)));

kantoorKoppelingen.put('/koppelingen/:dienst', eisBeheer, eisBeheerder, schrijfRem, metVeld(async (req, res) => {
  const b = req.body || {};
  const objectOfNiets = (v, naam) => { if (v != null && (typeof v !== 'object' || Array.isArray(v))) throw Object.assign(new Error(`${naam} klopt niet`), { status: 400 }); return v || {}; };
  await bewaarKoppeling(dienstUit(req), { stand: b.stand, velden: objectOfNiets(b.velden, 'velden'), geheimen: objectOfNiets(b.geheimen, 'geheimen') }, req.gebruiker.naam);
  await stuurOverzicht(res, dienstUit(req));
}));

kantoorKoppelingen.delete('/koppelingen/:dienst/sleutel', eisBeheer, eisBeheerder, schrijfRem, veilig(async (req, res) => {
  await verwijderGeheimen(dienstUit(req), req.gebruiker.naam);
  await stuurOverzicht(res, dienstUit(req));
}));

kantoorKoppelingen.post('/koppelingen/:dienst/test', eisBeheer, eisBeheerder, testRem, veilig(async (req, res) => {
  const uitslag = await testKoppeling(dienstUit(req), req.gebruiker.naam);
  const lijst = await overzicht();
  res.json({ uitslag, koppeling: lijst.find(d => d.dienst === dienstUit(req)) });
}));
