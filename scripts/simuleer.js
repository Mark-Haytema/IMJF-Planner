// Laat een monteur gesimuleerd zijn rit van vandaag rijden, via dezelfde API die de iPhone gebruikt.
// Handig om track & trace te testen zonder zelf de weg op te gaan:
//   npm run simuleer                         (na `npm run testdag`)
//   node scripts/simuleer.js --monteur "Testmonteur" --pin 1111 --rit 40 --klus 12 --url http://localhost:3000
// --rit  = seconden per rit tussen twee adressen (standaard 40)
// --klus = seconden per klus op het adres (standaard 12)
// De derde stop wordt afgemeld als "niet gelukt", zodat je ook dat pad ziet.
const arg = (naam, standaard) => { const i = process.argv.indexOf(`--${naam}`); return i > 0 ? process.argv[i + 1] : standaard; };
const BASIS = arg('url', `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
const NAAM = arg('monteur', 'Testmonteur'), PIN = arg('pin', '1111');
const RIT = Number(arg('rit', 40)), KLUS = Number(arg('klus', 12));
const wacht = s => new Promise(r => setTimeout(r, s * 1000));
let cookie = '';

async function roep(pad, body) {
  const res = await fetch(`${BASIS}/api/monteur${pad}`, {
    method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined,
  });
  const zet = res.headers.get('set-cookie');
  if (zet) cookie = zet.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${pad}: ${data.fout || res.status}`);
  return data;
}

const lijst = await roep('/lijst');
const ik = lijst.find(m => m.naam === NAAM);
if (!ik) { console.error(`Monteur "${NAAM}" bestaat niet. Draai eerst: npm run testdag`); process.exit(1); }
await roep('/login', { monteur_id: ik.id, pincode: PIN });
let v = await roep('/vandaag');
if (!v.rit) { console.error('Deze monteur heeft vandaag geen rit. Draai eerst: npm run testdag'); process.exit(1); }
if (v.rit.status === 'vastgezet') { await roep('/rit/start', {}); console.log('Dienst gestart.'); }
else if (v.rit.status !== 'onderweg') { console.error(`De rit is "${v.rit.status}"; hij moet vastgezet zijn om te kunnen rijden.`); process.exit(1); }

let hier = { lat: v.depot.lat, lon: v.depot.lon };
await roep('/positie', { ...hier, nauwkeurigheid: 10 });
const open = v.stops.filter(s => ['ingepland', 'onderweg', 'aangekomen'].includes(s.status));
for (const [i, s] of open.entries()) {
  if (s.status === 'ingepland') await roep(`/stop/${s.id}/onderweg`, {});
  console.log(`Onderweg naar ${s.volgorde}. ${s.klant_naam} ...`);
  if (s.status !== 'aangekomen') {
    const stappen = Math.max(2, Math.round(RIT / 3));
    for (let k = 1; k <= stappen; k++) {
      await wacht(RIT / stappen);
      const f = k / stappen;
      await roep('/positie', { lat: hier.lat + (s.lat - hier.lat) * f, lon: hier.lon + (s.lon - hier.lon) * f, nauwkeurigheid: 10 });
    }
    await roep(`/stop/${s.id}/aangekomen`, {});
  }
  hier = { lat: s.lat, lon: s.lon };
  console.log('  aangekomen');
  await wacht(KLUS);
  if (i === 2) { await roep(`/stop/${s.id}/niet_gelukt`, { reden: 'Test: klant niet thuis' }); console.log('  afgemeld als niet gelukt'); }
  else { await roep(`/stop/${s.id}/klaar`, { notitie: 'Gesimuleerd bezoek' }); console.log('  klaar'); }
}
await roep('/rit/einde', {});
console.log('Dienst beëindigd. Kijk onder Rapportage voor het resultaat.');
