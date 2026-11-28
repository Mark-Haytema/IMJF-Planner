import test from 'node:test';
import assert from 'node:assert/strict';
import { naarVroom, vanVroom, losOp } from '../src/rekenmotor.js';
import { matrixSnel } from '../src/reistijd.js';

const inst = { snelheid_kmh: 28, omrijfactor: 1.35, parkeer_min: 4 };
const depot = { lat: 52.30398, lon: 4.94085 };
const punten = Array.from({ length: 4 }, (_, i) => ({ lat: 52.305 + i * 0.003, lon: 4.94 }));
const M = matrixSnel([depot, ...punten], inst);
const jobs = [{ van: 540, tot: 840, duur: 45 }, { van: 540, tot: 840, duur: 45 }, { van: 720, tot: 1080, duur: 30 }, { van: 720, tot: 1080, duur: 60 }];
const pauze = { van: 690, tot: 810, duur: 30 };

test('vertaling naar VROOM: seconden, matrix, pauze en wie-mag-waar als vaardigheden', () => {
  const ritten = [{ start: 510, eind: 1110, pauze, mag: i => i !== 3 }, { start: 510, eind: 1110, pauze: null, mag: () => true }];
  const { invoer, overgeslagen } = naarVroom({ jobs, M, ritten });
  assert.deepEqual(overgeslagen, []);
  assert.deepEqual(invoer.jobs[0], { id: 0, location_index: 1, service: 2700, time_windows: [[32400, 50400]] });
  assert.deepEqual(invoer.jobs[3].skills, [1], 'job 3 mag niet overal en krijgt dus een vaardigheid');
  assert.deepEqual(invoer.vehicles[0].skills, [], 'rit 0 mag job 3 niet doen');
  assert.deepEqual(invoer.vehicles[1].skills, [1]);
  assert.deepEqual(invoer.vehicles[0].time_window, [30600, 66600]);
  assert.deepEqual(invoer.vehicles[0].breaks, [{ id: 1, time_windows: [[41400, 48600]], service: 1800 }]);
  assert.equal(invoer.vehicles[1].breaks, undefined);
  assert.equal(invoer.matrices.car.durations.length, 5);
  assert.equal(invoer.matrices.car.durations[0][0], 0);
  assert.ok(Number.isInteger(invoer.matrices.car.durations[0][1]));
  // een venster dat buiten de werktijd valt gaat niet naar VROOM maar komt terug als niet toegewezen
  const laat = naarVroom({ jobs: [{ van: 900, tot: 840, duur: 30 }], M, ritten: [ritten[1]] });
  assert.deepEqual(laat.overgeslagen, [0]);
  assert.deepEqual(laat.invoer.jobs, []);
});

test('vertaling terug: volgorde, aankomst na wachten, pauze en niet-toegewezen werkorders', () => {
  const oplossing = {
    code: 0, unassigned: [{ id: 3 }],
    routes: [{ vehicle: 0, duration: 1500, steps: [
      { type: 'start', arrival: 30600 },
      { type: 'job', id: 1, arrival: 31000, waiting_time: 1400, service: 2700 },
      { type: 'job', id: 0, arrival: 35400, waiting_time: 0, service: 2700 },
      { type: 'break', id: 1, arrival: 38100, waiting_time: 3300, service: 1800 },
      { type: 'job', id: 2, arrival: 43500, waiting_time: 0, service: 1800 },
      { type: 'end', arrival: 45900 },
    ] }],
  };
  const uit = vanVroom(oplossing, { jobs, M, ritten: [{ start: 510, eind: 1110, pauze }] });
  assert.deepEqual(uit.nietToegewezen, [3]);
  assert.deepEqual(uit.routes[0].volgorde, [1, 0, 2]);
  assert.equal(uit.routes[0].tijden[0].aankomst, 540, 'wachttijd telt mee: de klus begint om 09:00');
  assert.equal(uit.routes[0].tijden[0].vertrek, 585);
  assert.equal(uit.routes[0].pauzeStart, 690);
  assert.equal(uit.routes[0].einde, 765);
  assert.equal(uit.routes[0].reis, 25);
  assert.throws(() => vanVroom({ code: 2, error: 'Invalid input' }, { jobs, M, ritten: [] }), /Invalid input/);
});

test('pauze na de laatste stop van een korte ochtendrit wordt weggelaten', () => {
  const oplossing = { code: 0, unassigned: [], routes: [{ vehicle: 0, duration: 600, steps: [
    { type: 'start', arrival: 30600 }, { type: 'job', id: 0, arrival: 32400, waiting_time: 0, service: 2700 },
    { type: 'break', id: 1, arrival: 35100, waiting_time: 6300, service: 1800 }, { type: 'end', arrival: 43500 }] }] };
  const uit = vanVroom(oplossing, { jobs, M, ritten: [{ start: 510, eind: 1110, pauze }] });
  assert.equal(uit.routes[0].pauzeStart, null);
  assert.ok(uit.routes[0].einde < 600, 'de monteur is voor 10:00 terug');
});

test('VROOM niet bereikbaar: de ingebouwde rekenmotor neemt het over', async () => {
  const oud = process.env.VROOM_URL;
  process.env.VROOM_URL = 'http://127.0.0.1:9'; // hier luistert niets
  try {
    const uit = await losOp({ jobs, M, ritten: [{ start: 510, eind: 1110, pauze }] });
    assert.equal(uit.motor, 'ingebouwd (VROOM niet bereikbaar)');
    assert.deepEqual(uit.nietToegewezen, []);
    assert.equal(uit.routes[0].volgorde.length, 4);
  } finally {
    if (oud === undefined) delete process.env.VROOM_URL; else process.env.VROOM_URL = oud;
  }
});

test('echte VROOM (alleen als VROOM_URL is gezet): tijdvakken, pauze en verdeling kloppen', { skip: !process.env.VROOM_URL && 'VROOM_URL niet gezet' }, async () => {
  const een = await losOp({ jobs, M, ritten: [{ start: 510, eind: 1110, pauze }] });
  assert.equal(een.motor, 'VROOM');
  assert.deepEqual(een.nietToegewezen, []);
  const r = een.routes[0];
  r.volgorde.forEach((j, k) => assert.ok(r.tijden[k].aankomst >= jobs[j].van && r.tijden[k].aankomst <= jobs[j].tot));
  assert.ok(r.pauzeStart >= 690 && r.pauzeStart <= 810);
  for (const t of r.tijden) assert.ok(t.vertrek <= r.pauzeStart + 0.02 || t.aankomst >= r.pauzeStart + 30 - 0.02, 'geen klus tijdens de pauze');
  const twee = await losOp({ jobs, M, ritten: [{ start: 510, eind: 1110, pauze: null, mag: i => i < 2 }, { start: 510, eind: 1110, pauze: null, mag: i => i >= 2 }] });
  assert.deepEqual(twee.routes[0].volgorde.slice().sort(), [0, 1]);
  assert.deepEqual(twee.routes[1].volgorde.slice().sort(), [2, 3]);
  // te veel werk voor één ochtend: VROOM geeft terug wat niet past
  const vol = await losOp({ jobs: Array.from({ length: 8 }, () => ({ van: 540, tot: 840, duur: 60 })), M: matrixSnel([depot, ...Array.from({ length: 8 }, (_, i) => ({ lat: 52.31 + i * 0.004, lon: 4.95 }))], inst), ritten: [{ start: 510, eind: 1110, pauze: null }] });
  assert.ok(vol.nietToegewezen.length >= 2);
});

test('gelijk verdelen: met een maximum per rit krijgt geen monteur alles', async () => {
  const p8 = Array.from({ length: 8 }, (_, i) => ({ lat: 52.31 + i * 0.003, lon: 4.95 }));
  const M8 = matrixSnel([depot, ...p8], inst);
  const jobs8 = p8.map(() => ({ van: 540, tot: 1080, duur: 30 }));
  const rit = max => ({ start: 510, eind: 1110, pauze: null, mag: () => true, max });
  const uit = await losOp({ jobs: jobs8, M: M8, ritten: [rit(5), rit(5)] });
  assert.deepEqual(uit.nietToegewezen, []);
  assert.ok(uit.routes.every(r => r.volgorde.length >= 3 && r.volgorde.length <= 5), `verdeling ${uit.routes.map(r => r.volgorde.length)}`);
});
