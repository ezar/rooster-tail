import assert from 'node:assert/strict';
import test from 'node:test';
import { placement } from '../src/gfx/placement.js';
import { COURSES } from '../src/sim/courses.js';
import { Race } from '../src/sim/race.js';
import { HALF_WIDTH, Track } from '../src/sim/track.js';

const track = new Track(), storm = new Track(COURSES.trueno);

test('el terreno no tiene cortes: ni zanjas ni paredes de un metro de ancho', () => {
  for (let x = -600; x <= 600; x += 25) for (let z = 60; z < 420; z += 1) {
    if (track.distance(x, z) < 45) continue;
    assert.ok(Math.abs(track.ground(x, z + 1) - track.ground(x, z)) < 5, `${x},${z}`);
  }
});

test('el paisaje es siempre el mismo y no invade el canal', () => {
  const a = placement(track), b = placement(track);
  assert.deepEqual(a, b);
  assert.ok(a.pine0.length + a.pine1.length > 200 && a.house0.length + a.house1.length + a.house2.length > 30 && a.church.length === 1);
  for (const k in a) if (k !== 'sailboat') for (const o of a[k]) assert.ok(track.distance(o.x, o.z) > HALF_WIDTH + 3, k);
});

test('en mar abierto el fondo no sube junto a la corchera', () => {
  let n = 0;
  for (let s = 0; s < track.length; s += 10) for (const l of [-39, 39]) {
    const p = track.at(s, l), out = track.at(s, l * 1.8);
    if (Math.abs(track.distance(p.x, p.z) - 39) > 2 || track.ground(out.x, out.z) > -6) continue;
    n++;
    assert.ok(track.ground(p.x, p.z) < -3, `${s} ${l}: ${track.ground(p.x, p.z)}`);
  }
  assert.ok(n > 20);
});

test('Cabo Trueno: circuito limpio, pueblo, faro y puerto en su sitio', () => {
  const p = placement(storm), count = (k) => p[k].length;
  assert.deepEqual(p, placement(storm));
  assert.ok(count('house0') + count('house1') + count('house2') > 30 && count('church') === 1 && count('lighthouse') === 1 && count('jetty') >= 2);
  for (const k in p) if (k !== 'sailboat') for (const o of p[k]) assert.ok(storm.distance(o.x, o.z) > HALF_WIDTH + 3, k);
  for (let s = 0; s < storm.length; s += 5) for (const l of [-34, 0, 34]) {
    const q = storm.at(s, l);
    assert.ok(storm.ground(q.x, q.z) < -0.5, `fondo en ${s}, ${l}`);
  }
  // Tramos distintos nunca se tocan
  for (let i = 0; i < storm.n; i += 6) for (let j = i + 90; j < storm.n; j += 6)
    if (storm.n - j + i > 90) assert.ok(Math.hypot(storm.pts[i].x - storm.pts[j].x, storm.pts[i].z - storm.pts[j].z) > HALF_WIDTH * 2 + 20);
});

test('la carrera en la tormenta se puede acabar y tiene más oleaje que la cala', () => {
  const r = new Race({ autopilot: true, track: storm });
  while (r.clock < 230 && !r.racers.every((q) => q.finish)) r.step({});
  assert.ok(r.racers.every((q) => q.finish > 140 && q.missed <= 6), r.racers.map((q) => `${q.finish.toFixed(0)}/${q.missed}`).join(' '));
  const top = (sea) => Math.max(...Array.from({ length: 4000 }, (_, i) => sea.height(-300 + (i % 60) * 3, -250 - Math.floor(i / 60) * 2, i * 0.02)));
  assert.ok(top(storm.sea) > top(track.sea) * 1.3);
});
