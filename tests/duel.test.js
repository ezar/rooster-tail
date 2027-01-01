import assert from 'node:assert/strict';
import test from 'node:test';
import { COURSES } from '../src/sim/courses.js';
import { cleanName, Duel, encode, peek } from '../src/sim/duel.js';
import { Ghosts } from '../src/sim/ghost.js';
import { Race } from '../src/sim/race.js';
import { Track } from '../src/sim/track.js';

const none = { load: () => null, save() {} };
function run(track, seed, duel = null, model = 'agil') {
  const race = new Race({ seed, track, model, autopilot: true }), G = new Ghosts(none), trail = [], gaps = [], done = [];
  G.start({ autopilot: false }, track.course.id, model, duel);
  while (race.phase !== 'finished' && race.clock < 260) {
    race.step({});
    const s = race.player.ski, d = G.step(race);
    if (d) done.push(d);
    if (race.phase === 'race' && race.ticks % 24 === 0) trail.push({ t: race.clock, x: s.x, z: s.z, up: s.y - race.world.height(s.x, s.z), yaw: s.yaw });
    if (G.delta !== null) gaps.push(G.delta);
  }
  return { race, G, trail, gaps, done };
}

for (const id of Object.keys(COURSES)) test(`reto en ${id}: cabe en un enlace y repite la carrera entera`, () => {
  const track = new Track(COURSES[id]), a = run(track, 11), code = encode(a.G.whole, track);
  assert.match(code, /^[\w-]+$/);
  assert.ok(code.length < 2000, `${code.length} caracteres`);
  const head = peek(code), duel = new Duel(head, track, 'Ana');
  assert.deepEqual([head.course, head.model], [id, 'agil']);
  assert.ok(Math.abs(duel.time - a.race.player.finish) < 0.002);
  const off = a.trail.map((q) => { const g = duel.at(q.t); return Math.hypot(g.x - q.x, g.z - q.z); }).sort((x, y) => x - y);
  const high = a.trail.map((q) => Math.abs(duel.at(q.t).up - q.up)).sort((x, y) => x - y), at = (l, k) => l[Math.floor(l.length * k)];
  assert.ok(at(off, 0.99) < 1 && at(high, 0.99) < 0.6);
  const b = run(track, 11, duel);
  assert.ok(b.gaps.length > 100 && b.gaps.every((d) => Math.abs(d) < 0.12), 'la misma carrera empata en cada boya');
  assert.ok(b.done.length === 2 && b.done.every((d) => Math.abs(d.delta) < 0.002));
});

test('reto: un enlace cortado, alterado o de otra versión se rechaza', () => {
  const track = new Track(), code = encode(run(track, 5).G.whole, track);
  assert.ok(peek(code));
  for (const bad of ['', 'hola', '%%%', null, undefined, code.slice(0, -1), code.slice(0, 200), code.slice(0, 50) + (code[50] === 'A' ? 'B' : 'A') + code.slice(51), 'A'.repeat(900)]) assert.equal(peek(bad), null);
});

test('reto: el nombre se limpia', () => {
  assert.equal(cleanName('  Ana \n  López '), 'Ana López');
  assert.equal(cleanName('<b>x</b>\u202e\u0000'), 'bx/b');
  assert.equal([...cleanName('🏁'.repeat(40))].length, 14);
  assert.equal(cleanName(null), '');
});
