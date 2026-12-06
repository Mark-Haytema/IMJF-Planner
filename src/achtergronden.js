// Achtergronden: de foto (met of zonder rustige videolus) achter het aanvraagformulier en de inlogschermen.
//
// Er zijn meegeleverde achtergronden (bestanden in public/achtergrond/, zie VASTE) en eigen achtergronden die een
// beheerder bij Instellingen > Bedrijf en huisstijl toevoegt (tabel `achtergronden`, bestanden op de opslagplek).
// Per scherm (SCHERMEN) staat in organisaties.instellingen.achtergronden welke erachter staat: de code van een
// meegeleverde ('monteur'), 'eigen:<id>' of '' (geen achtergrond: het scherm ziet er dan uit zoals zonder).
//
//   lijstAchtergronden()                    -> alle achtergronden, meegeleverd en eigen, zoals kantoor ze ziet
//   keuzeVan(instellingen)                  -> { aanvraag: 'monteur', klant: ..., ... }
//   achtergrondenVoorSchermen(instellingen) -> per scherm { foto, video, plek, waas } of null (voor GET /api/merk)
//   zetKeuze(scherm, code)                  -> kiest de achtergrond van één scherm
//   voegToe({ naam, data, door })           -> een eigen achtergrond (de foto); zetVideo(id, data) hangt er een lus aan
//   wijzig(id, { naam, plek, waas }), wisVideo(id), verwijder(id), haalDeel(id, 'foto' | 'video')
//
// De bestanden komen van een beheerder, maar worden aan iedereen getoond: het soort bestand wordt aan de eerste bytes
// herkend (nooit aan de naam), de grootte is begrensd en de route die ze uitdeelt zegt zelf wat het is (nosniff).
import { q, tx, organisatie, STANDAARD_INSTELLINGEN } from './db.js';
import { Fout } from './auth.js';
import { herkenSoort, schrijfLos, leesLos, wisLos } from './opslag.js';
import { nuMoment } from './tijd.js';

const MB = 1024 * 1024;
const ORG = 1;
export const MAX_FOTO = 3 * MB;      // het scherm verkleint een foto vóór het versturen; dit is ruim
export const MAX_VIDEO = 6 * MB;     // een lus hoort klein te zijn: hij speelt ook op een telefoon
export const MAX_EIGEN = 12;
const FOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];

/** De schermen die een achtergrond kunnen hebben, in de volgorde van het instellingenscherm. */
export const SCHERMEN = {
  aanvraag: 'Aanvraagformulier',
  klant: 'Inloggen klantaccount',
  partner: 'Inloggen partnerportaal',
  kantoor: 'Inloggen kantoor',
  werkplaats: 'Inloggen werkplaats',
  monteur: 'Inloggen monteur',
};

/** De meegeleverde achtergronden: /achtergrond/<code>.jpg en .mp4 in public/. */
export const VASTE = {
  monteur: { naam: 'Monteur bij het achterlicht', plek: 52, waas: 1 },
  fietsenrij: { naam: 'Rij e-bikes met één koplamp (concept)', plek: 49, waas: 2 },
  standaard: { naam: 'Fiets in de montagestandaard', plek: 47, waas: 1 },
};

const KOLOMMEN = 'id, naam, foto_mime, foto_grootte, video_sleutel IS NOT NULL AS heeft_video, video_grootte, plek, waas, versie';
const isId = v => /^\d{1,9}$/.test(String(v ?? ''));
const vastUit = code => ({ code, naam: VASTE[code].naam, eigen: false, foto: `/achtergrond/${code}.jpg`, video: `/achtergrond/${code}.mp4`, plek: VASTE[code].plek, waas: VASTE[code].waas });
const eigenUit = r => ({
  code: `eigen:${r.id}`, id: r.id, naam: r.naam, eigen: true,
  foto: `/api/achtergrond/${r.id}/foto?v=${r.versie}`, video: r.heeft_video ? `/api/achtergrond/${r.id}/video?v=${r.versie}` : null,
  plek: r.plek, waas: r.waas, foto_grootte: r.foto_grootte, video_grootte: r.heeft_video ? r.video_grootte : null,
});

/** Alle achtergronden: eerst de meegeleverde, dan de eigen (oudste eerst). */
export async function lijstAchtergronden() {
  const eigen = await q(`SELECT ${KOLOMMEN} FROM achtergronden ORDER BY id`);
  return [...Object.keys(VASTE).map(vastUit), ...eigen.map(eigenUit)];
}

/** De keuze per scherm; wat niet (goed) is opgeslagen krijgt de standaard uit src/db.js. */
export function keuzeVan(instellingen) {
  const bewaard = instellingen?.achtergronden && typeof instellingen.achtergronden === 'object' ? instellingen.achtergronden : {};
  return Object.fromEntries(Object.keys(SCHERMEN).map(s => {
    const c = Object.hasOwn(bewaard, s) ? bewaard[s] : STANDAARD_INSTELLINGEN.achtergronden[s];
    return [s, typeof c === 'string' ? c : ''];
  }));
}

/** Per scherm wat de browser nodig heeft: { foto, video, plek, waas }, of null als er geen achtergrond is gekozen. */
export async function achtergrondenVoorSchermen(instellingen) {
  const keuze = keuzeVan(instellingen);
  const ids = [...new Set(Object.values(keuze).map(c => /^eigen:(\d{1,9})$/.exec(c)?.[1]).filter(Boolean).map(Number))];
  const eigen = ids.length ? (await q(`SELECT ${KOLOMMEN} FROM achtergronden WHERE id = ANY($1)`, [ids])).map(eigenUit) : [];
  return Object.fromEntries(Object.entries(keuze).map(([scherm, code]) => {
    const a = Object.hasOwn(VASTE, code) ? vastUit(code) : eigen.find(e => e.code === code);
    return [scherm, a ? { foto: a.foto, video: a.video, plek: a.plek, waas: a.waas } : null];
  }));
}

/** Kiest de achtergrond van één scherm: de code van een meegeleverde, 'eigen:<id>' of '' (geen). */
export async function zetKeuze(scherm, code) {
  if (!Object.hasOwn(SCHERMEN, String(scherm))) throw new Fout(400, 'Dit scherm heeft geen achtergrond.');
  code = String(code ?? '');
  const eigenId = /^eigen:(\d{1,9})$/.exec(code)?.[1];
  if (code !== '' && !Object.hasOwn(VASTE, code)) {
    if (!eigenId || !(await q('SELECT 1 FROM achtergronden WHERE id=$1', [Number(eigenId)])).length) throw new Fout(400, 'Deze achtergrond bestaat niet (meer).');
  }
  // Samenvoegen in de jsonb-kolom, zodat andere instellingen die tegelijk worden opgeslagen blijven staan.
  await q(`UPDATE organisaties SET instellingen = jsonb_set(coalesce(instellingen, '{}'::jsonb), '{achtergronden}',
             coalesce(instellingen->'achtergronden', '{}'::jsonb) || $2::jsonb) WHERE id=$1`, [ORG, JSON.stringify({ [scherm]: code })]);
  return keuzeVan((await organisatie(ORG)).instellingen);
}

function schoonNaam(naam) {
  const n = String(naam ?? '').replace(/\s+/g, ' ').trim();
  if (!n) throw new Fout(400, 'Geef de achtergrond een naam.');
  if (n.length > 60) throw new Fout(400, 'De naam mag hooguit 60 tekens lang zijn.');
  return n;
}

/** Een eigen achtergrond toevoegen: de foto (jpg, png of webp). */
export async function voegToe({ naam, data, door = null }) {
  naam = schoonNaam(naam);
  if (!Buffer.isBuffer(data) || !data.length) throw new Fout(400, 'Er is geen foto ontvangen.');
  const mime = herkenSoort(data);
  if (!FOTO_MIME.includes(mime)) throw new Fout(415, 'Dit is geen foto die als achtergrond kan: gebruik een jpg, png of webp.');
  if (data.length > MAX_FOTO) throw new Fout(413, `Deze foto is te groot: hooguit ${MAX_FOTO / MB} MB.`);
  return tx(async vraag => {
    await vraag('SELECT pg_advisory_xact_lock(hashtext($1))', ['achtergronden']);
    const [{ n }] = await vraag('SELECT count(*)::int AS n FROM achtergronden');
    if (n >= MAX_EIGEN) throw new Fout(409, `Er kunnen hooguit ${MAX_EIGEN} eigen achtergronden zijn. Verwijder er eerst een.`);
    const sleutel = await schrijfLos(data);
    try {
      const [r] = await vraag(`INSERT INTO achtergronden (naam, foto_sleutel, foto_mime, foto_grootte, door, aangemaakt_op) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${KOLOMMEN}`,
        [naam, sleutel, mime, data.length, door ? String(door).slice(0, 120) : null, nuMoment()]);
      return eigenUit(r);
    } catch (e) { await wisLos(sleutel).catch(() => {}); throw e; }
  });
}

/** Hangt een video (mp4) als lus aan een eigen achtergrond, of vervangt de vorige. */
export async function zetVideo(id, data) {
  if (!isId(id)) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
  if (!Buffer.isBuffer(data) || !data.length) throw new Fout(400, 'Er is geen video ontvangen.');
  if (herkenSoort(data) !== 'video/mp4') throw new Fout(415, 'Dit is geen video die als achtergrond kan: gebruik een mp4.');
  if (data.length > MAX_VIDEO) throw new Fout(413, `Deze video is te groot: hooguit ${MAX_VIDEO / MB} MB.`);
  const [oud] = await q('SELECT video_sleutel FROM achtergronden WHERE id=$1', [Number(id)]);
  if (!oud) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
  const sleutel = await schrijfLos(data);
  let r;
  try {
    [r] = await q(`UPDATE achtergronden SET video_sleutel=$2, video_grootte=$3, versie=versie+1 WHERE id=$1 RETURNING ${KOLOMMEN}`, [Number(id), sleutel, data.length]);
  } catch (e) { await wisLos(sleutel).catch(() => {}); throw e; }
  if (!r) { await wisLos(sleutel).catch(() => {}); throw new Fout(404, 'Deze achtergrond bestaat niet (meer).'); }
  if (oud.video_sleutel) await wisLos(oud.video_sleutel).catch(() => {});
  return eigenUit(r);
}

/** Haalt de video weg; de foto blijft. */
export async function wisVideo(id) {
  if (!isId(id)) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
  const [oud] = await q('SELECT video_sleutel FROM achtergronden WHERE id=$1', [Number(id)]);
  if (!oud) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
  const [r] = await q(`UPDATE achtergronden SET video_sleutel=NULL, video_grootte=NULL, versie=versie+1 WHERE id=$1 RETURNING ${KOLOMMEN}`, [Number(id)]);
  if (oud.video_sleutel) await wisLos(oud.video_sleutel).catch(() => {});
  return eigenUit(r);
}

/** Naam, plek (welk deel op een staand scherm in beeld blijft, 0-100) en waas (1-3) van een eigen achtergrond. */
export async function wijzig(id, { naam, plek, waas } = {}) {
  if (!isId(id)) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
  const zet = [], waarden = [Number(id)];
  if (naam !== undefined) { waarden.push(schoonNaam(naam)); zet.push(`naam=$${waarden.length}`); }
  if (plek !== undefined) {
    const p = Number(plek);
    if (!Number.isInteger(p) || p < 0 || p > 100) throw new Fout(400, 'Kies welk deel van de foto in beeld blijft.');
    waarden.push(p); zet.push(`plek=$${waarden.length}`);
  }
  if (waas !== undefined) {
    const w = Number(waas);
    if (![1, 2, 3].includes(w)) throw new Fout(400, 'Kies hoe donker de waas is.');
    waarden.push(w); zet.push(`waas=$${waarden.length}`);
  }
  const [r] = zet.length ? await q(`UPDATE achtergronden SET ${zet.join(', ')} WHERE id=$1 RETURNING ${KOLOMMEN}`, waarden)
    : await q(`SELECT ${KOLOMMEN} FROM achtergronden WHERE id=$1`, waarden);
  if (!r) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
  return eigenUit(r);
}

/** Verwijdert een eigen achtergrond met zijn bestanden. Schermen die hem gebruikten hebben daarna geen achtergrond. */
export async function verwijder(id) {
  if (!isId(id)) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
  const [r] = await q('DELETE FROM achtergronden WHERE id=$1 RETURNING foto_sleutel, video_sleutel', [Number(id)]);
  if (!r) throw new Fout(404, 'Deze achtergrond bestaat niet (meer).');
  const keuze = keuzeVan((await organisatie(ORG)).instellingen);
  const leeg = Object.fromEntries(Object.entries(keuze).filter(([, c]) => c === `eigen:${Number(id)}`).map(([s]) => [s, '']));
  if (Object.keys(leeg).length) {
    await q(`UPDATE organisaties SET instellingen = jsonb_set(coalesce(instellingen, '{}'::jsonb), '{achtergronden}',
               coalesce(instellingen->'achtergronden', '{}'::jsonb) || $2::jsonb) WHERE id=$1`, [ORG, JSON.stringify(leeg)]);
  }
  await wisLos(r.foto_sleutel).catch(() => {});
  if (r.video_sleutel) await wisLos(r.video_sleutel).catch(() => {});
  return { verwijderd: true, leeggemaakt: Object.keys(leeg) };
}

/** De foto of de video van een eigen achtergrond: { mime, data } of null. */
export async function haalDeel(id, deel) {
  if (!isId(id) || !['foto', 'video'].includes(deel)) return null;
  const [r] = await q('SELECT foto_sleutel, foto_mime, video_sleutel FROM achtergronden WHERE id=$1', [Number(id)]);
  const sleutel = deel === 'foto' ? r?.foto_sleutel : r?.video_sleutel;
  if (!sleutel) return null;
  const data = await leesLos(sleutel);
  return data ? { mime: deel === 'foto' ? r.foto_mime : 'video/mp4', data } : null;
}
