import assert from 'node:assert/strict';
import test from 'node:test';
import { GhostStore, Records } from '../src/storage.js';
import { Ghosts, Lap } from '../src/sim/ghost.js';
import { Race } from '../src/sim/race.js';
import { MODELS } from '../src/sim/ski.js';
import { Track } from '../src/sim/track.js';

const track = new Track(), memory = () => {
  const m = new Map();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};
const unpack = (t) => Lap.unpack(t, MODELS);
/** Carrera con el piloto automático al mando del jugador. `trail` guarda por dónde pasó de verdad. */
function run(ghosts, seed) {
  const race = new Race({ seed, track, autopilot: true }), trail = [], done = [], gaps = [];
  race.autopilot = false;
  ghosts.start(race, 'cala', 'equilibrada');
  race.autopilot = true;
  while (race.phase !== 'finished' && race.clock < 240) {
    race.step({});
    const s = race.player.ski, d = ghosts.step(race);
    if (d) done.push(d);
    if (race.phase === 'race' && race.ticks % 30 === 0) trail.push({ lap: race.player.laps.length, t: race.clock - race.player.lapStart, x: s.x, z: s.z, yaw: s.yaw });
    if (ghosts.delta !== null) gaps.push(ghosts.delta);
  }
  return { race, trail, done, gaps };
}

const disk = memory(), first = run(new Ghosts(new GhostStore(unpack, () => disk)), 7);

test('el fantasma repite cada vuelta tal como fue, también tras cerrar y volver a abrir', () => {
  assert.deepEqual(first.done.map((d) => [d.lap, d.delta, d.saved]), [[1, null, true], [2, null, true]]);
  const store = new GhostStore(unpack, () => disk), laps = [store.load('cala.1'), store.load('cala.2')];
  laps.forEach((g, i) => assert.equal(g.time, first.race.player.laps[i]));
  let worst = 0;
  for (const q of first.trail) {
    const g = laps[q.lap].at(q.t);
    worst = Math.max(worst, Math.hypot(g.x - q.x, g.z - q.z));
  }
  assert.ok(worst < 0.6, `se aparta ${worst.toFixed(2)} m`);
  assert.ok([...disk.m.values()].every((v) => v.length < 30000));
});

test('repetir la misma carrera empata con el fantasma en todas las boyas', () => {
  const again = run(new Ghosts(new GhostStore(unpack, () => disk)), 7);
  assert.ok(again.gaps.length > 100 && again.gaps.every((d) => Math.abs(d) < 0.12), `${Math.max(...again.gaps.map(Math.abs))}`);
  assert.deepEqual(again.done.map((d) => [Math.abs(d.delta) < 1e-9, d.saved]), [[true, false], [true, false]]);
});

test('solo una vuelta más rápida sustituye al fantasma, y una lenta marca la diferencia en contra', () => {
  const d = memory(), store = new GhostStore(unpack, () => d), g = unpack(disk.m.get('marejada.v1.fantasma.cala.1'));
  // La misma vuelta, 5 s más lenta: se queda parado antes de salir
  const slow = new Lap(g.model, g.time + 5, Int16Array.from([...Array.from({ length: 50 }, () => [...g.data.slice(0, 7)]).flat(), ...g.data]));
  store.save('cala.1', slow);
  const r = run(new Ghosts(store), 7);
  assert.ok(r.done[0].saved && Math.abs(r.done[0].delta + 5) < 1e-6);
  assert.equal(new GhostStore(unpack, () => d).load('cala.1').time, g.time);
});

test('sin sitio, bloqueado o corrupto: se corre sin fantasma y nada falla', () => {
  const full = new GhostStore(unpack, () => ({ getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } }));
  const g = unpack(disk.m.get('marejada.v1.fantasma.cala.1'));
  full.save('cala.1', g);
  assert.equal(full.load('cala.1'), g, 'dura hasta cerrar la página');
  const blocked = new GhostStore(unpack, () => { throw new Error('SecurityError'); });
  assert.equal(blocked.load('cala.1'), null);
  for (const raw of [null, '{{', '{}', '{"m":"agil","t":60,"d":"AAAA"}', '{"m":"toString","t":1,"d":""}', '{"m":"agil","t":60,"d":"%%"}']) assert.equal(unpack(raw), null);
  const r = new Records(() => memory());
  assert.equal(r.ghost, true);
  r.ghost = false;
  assert.equal(r.ghost, false);
});
