import test from 'node:test';
import assert from 'node:assert/strict';
import { optimaliseer, plan, verdeel } from '../src/optimizer.js';
import { matrixSnel } from '../src/reistijd.js';
import { postcodeInRegio, ritBoekbaar } from '../src/planning.js';
import { datumPlus, weekdag, minTekst } from '../src/tijd.js';

const inst = { snelheid_kmh: 28, omrijfactor: 1.35, parkeer_min: 4, sluit_uur: 17, min_dagen_vooruit: 1, max_dagen_vooruit: 28 };
const depot = { lat: 52.3015, lon: 4.9372 };

test('punten op een lijn worden op volgorde van afstand bezocht', () => {
  const punten = [0.04, 0.01, 0.03, 0.02].map(d => ({ lat: depot.lat + d, lon: depot.lon }));
  const M = matrixSnel([depot, ...punten], inst);
  const jobs = punten.map(() => ({ van: 540, tot: 1080, duur: 30 }));
  const uit = optimaliseer({ jobs, M, start: 510, eind: 1110 });
  assert.deepEqual(uit.nietToegewezen, []);
  assert.ok(['1,3,2,0', '0,2,3,1'].includes(uit.volgorde.join(',')), `onverwachte volgorde ${uit.volgorde}`);
});

test('tijdvensters worden gerespecteerd: een middagklant komt nooit voor 12:00', () => {
  const punten = [{ lat: 52.31, lon: 4.95 }, { lat: 52.32, lon: 4.96 }, { lat: 52.33, lon: 4.94 }];
  const M = matrixSnel([depot, ...punten], inst);
  const jobs = [{ van: 720, tot: 1080, duur: 45 }, { van: 540, tot: 840, duur: 45 }, { van: 540, tot: 840, duur: 45 }];
  const uit = optimaliseer({ jobs, M, start: 510, eind: 1110 });
  assert.deepEqual(uit.nietToegewezen, []);
  uit.volgorde.forEach((j, k) => {
    assert.ok(uit.tijden[k].aankomst >= jobs[j].van, 'niet te vroeg');
    assert.ok(uit.tijden[k].aankomst <= jobs[j].tot, 'niet te laat');
  });
});

test('een overvolle ochtend geeft werkorders terug als niet toegewezen', () => {
  const punten = Array.from({ length: 8 }, (_, i) => ({ lat: 52.31 + i * 0.004, lon: 4.95 }));
  const M = matrixSnel([depot, ...punten], inst);
  const jobs = punten.map(() => ({ van: 540, tot: 840, duur: 60 })); // 8 uur werk in een venster van 5 uur
  const uit = optimaliseer({ jobs, M, start: 510, eind: 1110 });
  assert.ok(uit.nietToegewezen.length >= 2);
  assert.equal(uit.volgorde.length + uit.nietToegewezen.length, 8);
  assert.ok(plan(uit.volgorde, jobs, M, 510, 1110).ok);
});

test('dertig stops worden binnen een seconde gepland', () => {
  let zaad = 7;
  const willekeurig = () => (zaad = (zaad * 16807) % 2147483647) / 2147483647;
  const punten = Array.from({ length: 30 }, () => ({ lat: 52.30 + willekeurig() * 0.04, lon: 4.90 + willekeurig() * 0.06 }));
  const M = matrixSnel([depot, ...punten], inst);
  const jobs = punten.map((_, i) => ({ van: i % 2 ? 720 : 540, tot: i % 2 ? 1080 : 840, duur: 10 }));
  const t0 = Date.now();
  const uit = optimaliseer({ jobs, M, start: 510, eind: 1110 });
  assert.ok(Date.now() - t0 < 1000, `duurde ${Date.now() - t0} ms`);
  assert.deepEqual(uit.nietToegewezen, []);
});

test('postcodes: losse nummers en reeksen', () => {
  assert.equal(postcodeInRegio('1101 AM', '1100-1109, 1011'), true);
  assert.equal(postcodeInRegio('1011AB', '1100-1109, 1011'), true);
  assert.equal(postcodeInRegio('1012AB', '1100-1109, 1011'), false);
  assert.equal(postcodeInRegio('1101AM', ''), false);
});

test('sluitmoment: de dag ervoor om 17:00 gaat de rit dicht', () => {
  const rit = { status: 'open', datum: '2026-11-18' };
  assert.equal(ritBoekbaar(rit, inst, { datum: '2026-11-17', min: 16 * 60 + 59 }), true);
  assert.equal(ritBoekbaar(rit, inst, { datum: '2026-11-17', min: 17 * 60 }), false);
  assert.equal(ritBoekbaar(rit, inst, { datum: '2026-11-18', min: 8 * 60 }), false);
  assert.equal(ritBoekbaar({ ...rit, status: 'gesloten' }, inst, { datum: '2026-11-10', min: 600 }), false);
  assert.equal(ritBoekbaar({ ...rit, datum: '2027-01-10' }, inst, { datum: '2026-11-10', min: 600 }), false);
});

test('datumhulpjes', () => {
  assert.equal(datumPlus('2026-12-31', 1), '2027-01-01');
  assert.equal(weekdag('2026-11-16'), 1); // maandag
  assert.equal(minTekst(545), '09:05');
});

test('pauze: wordt tussen twee stops gepland binnen het pauzevenster en schuift de rest op', () => {
  const punten = Array.from({ length: 6 }, (_, i) => ({ lat: 52.305 + i * 0.003, lon: 4.94 }));
  const M = matrixSnel([depot, ...punten], inst);
  const jobs = punten.map(() => ({ van: 540, tot: 1080, duur: 60 }));
  const pauze = { van: 690, tot: 810, duur: 30 };
  const zonder = optimaliseer({ jobs, M, start: 510, eind: 1110 });
  const met = optimaliseer({ jobs, M, start: 510, eind: 1110, pauze });
  assert.deepEqual(met.nietToegewezen, []);
  assert.ok(met.pauzeStart >= 690 && met.pauzeStart <= 810, `pauze om ${met.pauzeStart}`);
  assert.ok(met.einde >= zonder.einde + 29, 'de dag wordt een pauze langer');
  for (const t of met.tijden) assert.ok(t.vertrek <= met.pauzeStart + 1e-6 || t.aankomst >= met.pauzeStart + 30 - 1e-6, 'geen klus tijdens de pauze');
  // een korte ochtendrit die voor het pauzevenster klaar is krijgt geen pauze
  const kort = optimaliseer({ jobs: jobs.slice(0, 2), M, start: 510, eind: 1110, pauze });
  assert.equal(kort.pauzeStart, null);
});

test('verdelen over twee monteurs: alles krijgt een plek en beperkingen blijven gelden', () => {
  const punten = Array.from({ length: 10 }, (_, i) => ({ lat: 52.31 + (i % 5) * 0.004, lon: i < 5 ? 4.93 : 4.99 }));
  const M = matrixSnel([depot, ...punten], inst);
  const jobs = punten.map(() => ({ van: 540, tot: 840, duur: 50 })); // 10 x 50 min in een ochtend: past niet bij één monteur
  const een = optimaliseer({ jobs, M, start: 510, eind: 1110 });
  assert.ok(een.nietToegewezen.length > 0, 'één monteur redt het niet');
  const ritten = [
    { start: 510, eind: 1110, pauze: null, mag: () => true },
    { start: 510, eind: 1110, pauze: null, mag: i => i !== 0 }, // job 0 mag alleen bij de eerste monteur
  ];
  const uit = verdeel({ jobs, M, ritten });
  assert.deepEqual(uit.nietToegewezen, []);
  assert.deepEqual([...uit.routes[0], ...uit.routes[1]].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(uit.routes[0].includes(0));
  uit.routes.forEach(r => assert.ok(plan(r, jobs, M, 510, 1110).ok));
});

test('feestdagen: vaste dagen en de dagen die met Pasen meeschuiven', async () => {
  const { feestdag } = await import('../src/tijd.js');
  assert.equal(feestdag('2026-04-05'), 'Eerste Paasdag');
  assert.equal(feestdag('2026-04-06'), 'Tweede Paasdag');
  assert.equal(feestdag('2027-03-28'), 'Eerste Paasdag');
  assert.equal(feestdag('2026-05-14'), 'Hemelvaartsdag');
  assert.equal(feestdag('2026-05-25'), 'Tweede Pinksterdag');
  assert.equal(feestdag('2026-04-27'), 'Koningsdag');
  assert.equal(feestdag('2025-04-26'), 'Koningsdag', 'valt 27 april op zondag, dan is het de 26e');
  assert.equal(feestdag('2025-04-27'), null);
  assert.equal(feestdag('2026-12-25'), 'Eerste Kerstdag');
  assert.equal(feestdag('2026-05-05'), null, 'Bevrijdingsdag telt niet mee');
  assert.equal(feestdag('2026-11-17'), null);
});

test('Bumbal-activiteit wordt vertaald naar een werkorder', async () => {
  const { vanBumbalActiviteit } = await import('../src/routes/portaal.js');
  const uit = vanBumbalActiviteit({
    nr: 'B-77', reference: 'anders', duration: 40, description: 'Lekke band', remarks: 'Bel aan bij de buren',
    address: { full_name: 'J. Jansen', street_1: 'Teststraat', house_nr: '7', house_nr_addendum: 'A', zipcode: '1102 AB', city: 'Amsterdam' },
    communication: { email: 'j@example.com', phone_nr: '0612345678' }, tags: [{ name: 'E-bike' }, { name: 'onbekend' }],
    date_time_from: '2026-11-20T09:00:00', activity_type_name: 'pickup',
  }, ['e-bike']);
  assert.deepEqual(uit, {
    referentie: 'B-77', soort: 'ophalen', klant: { naam: 'J. Jansen', email: 'j@example.com', telefoon: '0612345678' },
    adres: { straat: 'Teststraat', huisnummer: '7A', postcode: '1102 AB', plaats: 'Amsterdam', lat: undefined, lon: undefined },
    duur_min: 40, omschrijving: 'Lekke band - Bel aan bij de buren', vaardigheden: ['e-bike'],
  });
  assert.equal(vanBumbalActiviteit({ reference: 'R-1' }).referentie, 'R-1');
});
