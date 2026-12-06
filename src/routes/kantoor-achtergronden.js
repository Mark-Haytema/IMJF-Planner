// Instellingen > Bedrijf en huisstijl > Achtergronden. Twee routers:
//
// kantoorAchtergronden, gemount op /api/beheer (src/server.js):
//   GET    /achtergronden                 de schermen met hun keuze, alle achtergronden en de grenzen
//   PUT    /achtergronden/keuze           { scherm, achtergrond }   welke achtergrond achter welk scherm ('' = geen)
//   POST   /achtergronden?naam=...        een eigen achtergrond toevoegen; de foto als ruw bestand (jpg, png, webp)
//   PUT    /achtergronden/:id             { naam, plek, waas }
//   PUT    /achtergronden/:id/video       een video (mp4) als lus, als ruw bestand; vervangt de vorige
//   DELETE /achtergronden/:id/video       alleen de video weg
//   DELETE /achtergronden/:id             de eigen achtergrond weg (schermen die hem gebruikten: geen achtergrond)
//
// achtergrondOpenbaar, gemount op /api/achtergrond:
//   GET    /:id/foto, /:id/video          het bestand van een eigen achtergrond, voor iedereen (het staat achter het
//                                         openbare formulier en de inlogschermen)
//
// TOEGANG: bekijken mag kantoor met de rol beheerder of planner (eisBeheer); wijzigen alleen een beheerder (eisBeheerder).
import { Router } from 'express';
import { organisatie } from '../db.js';
import { eisBeheer, eisBeheerder, openbaar, veilig, Fout, beperk } from '../auth.js';
import { ontvangUpload } from '../opslag.js';
import { SCHERMEN, MAX_FOTO, MAX_VIDEO, MAX_EIGEN, lijstAchtergronden, keuzeVan, zetKeuze, voegToe, zetVideo, wisVideo, wijzig, verwijder, haalDeel } from '../achtergronden.js';

const MB = 1024 * 1024;
const leesRem = beperk(600);
const schrijfRem = beperk(200);
const uploadRem = beperk(40);
const wie = req => req.gebruiker?.naam || req.gebruiker?.email || 'kantoor';
const bestandUit = req => (Buffer.isBuffer(req.body) ? req.body : null);

export const kantoorAchtergronden = Router();
kantoorAchtergronden.use(eisBeheer);

async function overzicht() {
  const keuze = keuzeVan((await organisatie(1)).instellingen);
  return {
    schermen: Object.entries(SCHERMEN).map(([code, naam]) => ({ code, naam, achtergrond: keuze[code] })),
    achtergronden: await lijstAchtergronden(),
    grenzen: { foto_mb: MAX_FOTO / MB, video_mb: MAX_VIDEO / MB, max_eigen: MAX_EIGEN },
  };
}

kantoorAchtergronden.get('/achtergronden', leesRem, veilig(async (_req, res) => { res.json(await overzicht()); }));

kantoorAchtergronden.put('/achtergronden/keuze', eisBeheerder, schrijfRem, veilig(async (req, res) => {
  await zetKeuze(req.body?.scherm, req.body?.achtergrond);
  res.json(await overzicht());
}));

kantoorAchtergronden.post('/achtergronden', eisBeheerder, uploadRem, ontvangUpload(MAX_FOTO), veilig(async (req, res) => {
  const nieuw = await voegToe({ naam: req.query.naam, data: bestandUit(req), door: wie(req) });
  res.status(201).json({ nieuw, ...(await overzicht()) });
}));

kantoorAchtergronden.put('/achtergronden/:id/video', eisBeheerder, uploadRem, ontvangUpload(MAX_VIDEO), veilig(async (req, res) => {
  await zetVideo(req.params.id, bestandUit(req));
  res.json(await overzicht());
}));

kantoorAchtergronden.delete('/achtergronden/:id/video', eisBeheerder, schrijfRem, veilig(async (req, res) => {
  await wisVideo(req.params.id);
  res.json(await overzicht());
}));

kantoorAchtergronden.put('/achtergronden/:id', eisBeheerder, schrijfRem, veilig(async (req, res) => {
  await wijzig(req.params.id, { naam: req.body?.naam, plek: req.body?.plek, waas: req.body?.waas });
  res.json(await overzicht());
}));

kantoorAchtergronden.delete('/achtergronden/:id', eisBeheerder, schrijfRem, veilig(async (req, res) => {
  const uit = await verwijder(req.params.id);
  res.json({ ...uit, ...(await overzicht()) });
}));

// ---- Voor iedereen: het bestand zelf -------------------------------------------------------------------------
export const achtergrondOpenbaar = Router();

/** Stuurt het bestand, ook in stukken (Range): Safari speelt een video alleen af als de server dat kan. */
function stuurMetBereik(req, res, { mime, data }) {
  res.set({
    'Content-Type': mime, 'Cache-Control': 'public, max-age=86400', 'Accept-Ranges': 'bytes', 'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.get('range') || '').trim());
  if (m && (m[1] || m[2])) {
    const totaal = data.length;
    const van = m[1] ? Number(m[1]) : Math.max(0, totaal - Number(m[2]));
    const tot = m[1] && m[2] ? Math.min(Number(m[2]), totaal - 1) : totaal - 1;
    if (!Number.isFinite(van) || van >= totaal || van > tot) return res.status(416).set('Content-Range', `bytes */${totaal}`).end();
    res.status(206).set({ 'Content-Range': `bytes ${van}-${tot}/${totaal}`, 'Content-Length': tot - van + 1 });
    return res.end(data.subarray(van, tot + 1));
  }
  res.set('Content-Length', data.length);
  res.end(data);
}

achtergrondOpenbaar.get('/:id/:deel',
  openbaar('de foto of video van een achtergrond die een beheerder zelf heeft toegevoegd; hij staat achter het openbare formulier en de inlogschermen en bevat niets vertrouwelijks'),
  beperk(600, 60_000), veilig(async (req, res) => {
    const b = await haalDeel(req.params.id, req.params.deel);
    if (!b) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
    stuurMetBereik(req, res, b);
  }));
