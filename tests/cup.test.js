import assert from 'node:assert/strict';
import test from 'node:test';
import { Cup, POINTS } from '../src/sim/cup.js';
import { COURSES } from '../src/sim/courses.js';
import { MODELS } from '../src/sim/ski.js';
import { Records } from '../src/storage.js';

const ids = Object.keys(COURSES), N = ['Nerea', 'Biel', 'Ximo', 'Iria', 'Unai', 'Tú'];
const order = (s) => s.split(' ').map((c) => N.find((n) => n[0] === c));

test('campeonato: suma puntos, avanza de circuito y termina tras el último', () => {
  const c = new Cup('agil', ids);
  assert.equal(c.course, 'cala');
  assert.deepEqual(c.standings(), []);
  c.add(order('T N B X I U'));
  assert.equal(c.course, ids[1]);
  c.add(order('N T B X I U'));
  c.add(order('N T B X I U'));
  assert.ok(c.done);
  assert.equal(c.course, ids.at(-1));
  assert.deepEqual(c.standings().slice(0, 2).map((r) => [r.name, r.points, r.gain]), [['Nerea', 27, 10], ['Tú', 24, 7]]);
  assert.equal(c.placeOf('Tú'), 2);
  c.add(order('T N B X I U'));
  assert.equal(c.races.length, 3, 'no admite carreras de más');
  assert.equal(c.standings().reduce((a, r) => a + r.points, 0), 3 * POINTS.reduce((a, b) => a + b));
});

test('campeonato: el empate lo deciden las victorias y luego la última carrera', () => {
  // Biel 10+1+1 = 12 con una victoria; Ximo 5+5+2 = 12 sin ninguna
  const c = new Cup('agil', ids, [order('B N X T I U'), order('N T X I U B'), order('N T I U X B')]);
  const s = c.standings();
  assert.deepEqual(s.filter((r) => r.points === 12).map((r) => r.name), ['Biel', 'Ximo']);
  const d = new Cup('agil', ids, [order('N T B X I U'), order('T N B X I U')]);
  assert.deepEqual(d.standings().slice(0, 2).map((r) => r.name), ['Tú', 'Nerea']);
});

test('campeonato: se guarda a medias y lo corrupto se descarta', () => {
  let raw = null;
  const box = () => ({ getItem: () => raw, setItem: (k, v) => (raw = v) }), r = new Records(box), c = new Cup('rapida', ids);
  const back = () => Cup.restore(new Records(box).cup, MODELS, ids, N);
  assert.equal(back(), null);
  c.add(order('T N B X I U'));
  r.cup = c.save();
  assert.deepEqual([back().model, back().course, back().placeOf('Tú')], ['rapida', ids[1], 1]);
  r.cup = null;
  assert.equal(back(), null);
  for (const d of [3, 'x', {}, { model: 'agil' }, { model: 'no', races: [N] }, { model: 'agil', races: [] }, { model: 'agil', races: [['Tú']] }, { model: 'agil', races: [['Tú', 'Tú', 'Tú', 'Tú', 'Tú', 'Tú']] }, { model: 'agil', races: [N, N, N, N] }]) assert.equal(Cup.restore(d, MODELS, ids, N), null);
});

test('campeonato: el mejor resultado es antes el puesto que los puntos', () => {
  const r = new Records(() => ({ getItem: () => null, setItem() {} }));
  assert.equal(r.cupBest, null);
  assert.ok(r.submitCup(2, 24));
  assert.ok(!r.submitCup(3, 25));
  assert.ok(r.submitCup(1, 20));
  assert.ok(!r.submitCup(1, 20));
  assert.ok(r.submitCup(1, 30));
  assert.deepEqual(r.cupBest, { place: 1, points: 30 });
});
