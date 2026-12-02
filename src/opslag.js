// v2: bestanden bij aanvragen (foto's, video's, aankoopnota's). Vier functies voor de rest van het programma:
//
//   bewaarBijlage(data, { aanvraagId | concept | garantieaanvraagId, aanvraagFietsId?, naam?, door, rol }, vraag?)
//        -> { id, soort, mime, grootte, naam }   controleert soort (aan de eerste bytes, niet aan de naam), grootte en aantal
//   haalBijlage(id)          -> { mime, grootte, naam, data } of null
//   verwijderBijlage(id)     -> true/false (rij en bestand weg)
//   koppelConcept(concept, aanvraagId, vraag?)  -> aantal: bijlagen van een formulier dat nu is ingediend, aan de aanvraag hangen
//
// Plus: herkenSoort(data) (wat is dit bestand), ontvangUpload(max) (middleware die het ruwe bestand als req.body leest),
// ruimConceptenOp() (bijlagen van nooit ingediende formulieren, na een dag weg).
//
// WAAR de bestanden staan regelt één `opslagplek` met drie functies (schrijf, lees, wis) op een sleutel. Nu is dat een
// map op schijf (UPLOAD_MAP, standaard ./uploads, buiten public/ en in .gitignore). Voor S3/R2 komt er later een tweede
// opslagplek met dezelfde drie functies bij, gekozen met OPSLAG=r2; de aanroepers merken daar niets van.
// De sleutel maakt de server zelf (willekeurig, 48 hextekens); een pad of naam van buiten komt nooit in een bestandsnaam.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { q } from './db.js';
import { Fout } from './auth.js';
import { nuMoment } from './tijd.js';

const MB = 1024 * 1024;
/** Toegestane soorten, met de grens per bestand. */
export const SOORTEN = {
  'image/jpeg': { soort: 'foto', max: 15 * MB },
  'image/png': { soort: 'foto', max: 15 * MB },
  'image/webp': { soort: 'foto', max: 15 * MB },
  'image/heic': { soort: 'foto', max: 15 * MB },
  'video/mp4': { soort: 'video', max: 100 * MB },
  'video/quicktime': { soort: 'video', max: 100 * MB },
  'application/pdf': { soort: 'aankoopnota', max: 10 * MB },
};
/** Per aanvraag (of per formulier dat nog niet is ingediend): hooguit zoveel bestanden, waarvan zoveel video's. */
export const MAX_PER_AANVRAAG = 12;
export const MAX_VIDEO_PER_AANVRAAG = 2;
export const MAX_UPLOAD = 100 * MB;

/** Wat voor bestand is dit, aan de eerste bytes. Geeft het mime-type, of null als het geen toegestane soort is. */
export function herkenSoort(data) {
  if (!Buffer.isBuffer(data) || data.length < 12) return null;
  const ascii = (van, tot) => data.subarray(van, tot).toString('latin1');
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(4, 8) === 'ftyp') {
    const merk = ascii(8, 12);
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].includes(merk)) return 'image/heic';
    if (merk === 'qt  ') return 'video/quicktime';
    if (['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4VP', 'dash', 'mmp4', '3gp4', '3gp5'].includes(merk)) return 'video/mp4';
  }
  return null;
}

// ---- De opslagplek ------------------------------------------------------------------------------------
const STANDAARD_MAP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads');
const map = () => path.resolve(process.env.UPLOAD_MAP || STANDAARD_MAP);
const geldigeSleutel = s => /^[a-f0-9]{48}$/.test(String(s));
function bestand(sleutel) {
  if (!geldigeSleutel(sleutel)) throw new Error('Ongeldige sleutel voor de opslag');
  return path.join(map(), sleutel.slice(0, 2), sleutel);
}

const schijf = {
  async schrijf(sleutel, data) {
    const p = bestand(sleutel);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data, { flag: 'wx' }); // nooit iets overschrijven
  },
  async lees(sleutel) {
    try { return await fs.readFile(bestand(sleutel)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  },
  async wis(sleutel) {
    try { await fs.unlink(bestand(sleutel)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  },
};

function opslagplek() {
  const soort = String(process.env.OPSLAG || 'schijf').toLowerCase();
  if (soort === 'schijf') return schijf;
  throw new Error(`OPSLAG=${soort} is nog niet gebouwd; alleen 'schijf' bestaat`);
}

// ---- De vier functies ------------------------------------------------------------------------------------
// Alleen om te tonen: zonder map ervoor en zonder vreemde tekens. Hij komt nooit in een pad.
const schoonNaam = n => (n == null ? null : String(n).split(/[\\/]/).pop().replace(/[^\p{L}\p{N} ._()-]/gu, '').replace(/^\.+/, '').trim().slice(0, 120) || null);

export async function bewaarBijlage(data, { aanvraagId = null, concept = null, garantieaanvraagId = null, aanvraagFietsId = null, naam = null, door = 'klant', rol = 'klant' } = {}, vraag = q) {
  if (!Buffer.isBuffer(data) || !data.length) throw new Fout(400, 'Er is geen bestand ontvangen.');
  if ([aanvraagId, concept, garantieaanvraagId].filter(x => x != null).length !== 1) throw new Error('bewaarBijlage: geef precies één van aanvraagId, concept of garantieaanvraagId');
  if (concept != null && !/^[A-Za-z0-9_-]{16,64}$/.test(String(concept))) throw new Fout(400, 'Ongeldig formulier.');
  const mime = herkenSoort(data);
  if (!mime) throw new Fout(415, "Dit soort bestand kan niet mee. Stuur een foto (jpg, png, webp of heic), een video (mp4 of mov) of een pdf.");
  const { soort, max } = SOORTEN[mime];
  if (data.length > max) throw new Fout(413, `Dit bestand is te groot: hooguit ${Math.round(max / MB)} MB voor een ${soort}.`);
  // Hoeveel er al bij deze aanvraag (of dit formulier) zitten.
  const waar = aanvraagId != null ? ['aanvraag_id=$1', aanvraagId] : concept != null ? ['concept=$1 AND aanvraag_id IS NULL', concept] : ['garantieaanvraag_id=$1', garantieaanvraagId];
  const [{ n, video }] = await vraag(`SELECT count(*)::int AS n, count(*) FILTER (WHERE soort='video')::int AS video FROM bijlagen WHERE ${waar[0]}`, [waar[1]]);
  if (n >= MAX_PER_AANVRAAG) throw new Fout(409, `Er kunnen hooguit ${MAX_PER_AANVRAAG} bestanden bij één aanvraag.`);
  if (soort === 'video' && video >= MAX_VIDEO_PER_AANVRAAG) throw new Fout(409, `Er kunnen hooguit ${MAX_VIDEO_PER_AANVRAAG} video's bij één aanvraag.`);
  const sleutel = crypto.randomBytes(24).toString('hex');
  await opslagplek().schrijf(sleutel, data);
  try {
    const [rij] = await vraag(
      `INSERT INTO bijlagen (aanvraag_id, concept, garantieaanvraag_id, aanvraag_fiets_id, soort, mime, grootte, sleutel, naam, door, rol, aangemaakt_op)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, soort, mime, grootte, naam`,
      [aanvraagId, concept, garantieaanvraagId, aanvraagFietsId, soort, mime, data.length, sleutel, schoonNaam(naam), String(door).slice(0, 120), rol, nuMoment()]);
    return rij;
  } catch (e) { await opslagplek().wis(sleutel).catch(() => {}); throw e; }
}

export async function haalBijlage(id, vraag = q) {
  const [b] = /^\d{1,9}$/.test(String(id)) ? await vraag('SELECT mime, grootte, naam, sleutel FROM bijlagen WHERE id=$1', [Number(id)]) : [];
  if (!b) return null;
  const data = await opslagplek().lees(b.sleutel);
  return data ? { mime: b.mime, grootte: b.grootte, naam: b.naam, data } : null;
}

export async function verwijderBijlage(id, vraag = q) {
  const [b] = /^\d{1,9}$/.test(String(id)) ? await vraag('DELETE FROM bijlagen WHERE id=$1 RETURNING sleutel', [Number(id)]) : [];
  if (!b) return false;
  await opslagplek().wis(b.sleutel);
  return true;
}

export async function koppelConcept(concept, aanvraagId, vraag = q) {
  if (!concept) return 0;
  const rijen = await vraag('UPDATE bijlagen SET aanvraag_id=$2, concept=NULL WHERE concept=$1 AND aanvraag_id IS NULL RETURNING id', [String(concept), aanvraagId]);
  return rijen.length;
}

/** Bijlagen van formulieren die na een dag nog niet zijn ingediend: weg. Voor de uurronde in src/server.js. */
export async function ruimConceptenOp(uren = 24) {
  const grens = new Date(nuMoment().getTime() - uren * 3600_000);
  const rijen = await q('DELETE FROM bijlagen WHERE aanvraag_id IS NULL AND garantieaanvraag_id IS NULL AND aangemaakt_op < $1 RETURNING sleutel', [grens]);
  for (const r of rijen) await opslagplek().wis(r.sleutel).catch(() => {});
  return rijen.length;
}

/**
 * Middleware voor een uploadroute: leest het bestand als ruwe bytes in req.body (Buffer), ongeacht het Content-Type
 * (behalve JSON, dat de planner al zelf leest). Stuur het bestand als body van een POST, niet als multipart-formulier;
 * de bestandsnaam mag in de kop X-Bestandsnaam (alleen om te tonen). Te groot geeft 413.
 */
export const ontvangUpload = (max = MAX_UPLOAD) => express.raw({ type: req => !String(req.headers['content-type'] || '').includes('json'), limit: max });
