import assert from 'node:assert/strict';
import test from 'node:test';
import { buried, placement } from '../src/gfx/placement.js';
import { COURSES } from '../src/sim/courses.js';
import { Race } from '../src/sim/race.js';
import { HALF_WIDTH, Track, WALL } from '../src/sim/track.js';

const track = new Track(), storm = new Track(COURSES.trueno), night = new Track(COURSES.luna);
const houses = (p) => Object.keys(p).filter((k) => /^house/.test(k)).flatMap((k) => p[k]);

test('el terreno no tiene cortes: ni zanjas ni paredes de un metro de ancho', () => {
  for (let x = -600; x <= 600; x += 25) for (let z = 60; z < 420; z += 1) {
    if (track.distance(x, z) < 45) continue;
    assert.ok(Math.abs(track.ground(x, z + 1) - track.ground(x, z)) < 5, `${x},${z}`);
  }
});

test('el paisaje es siempre el mismo y no invade el canal', () => {
  const a = placement(track), b = placement(track);
  assert.deepEqual(a, b);
  assert.ok(a.pine0.length + a.pine1.length > 200 && houses(a).length > 40 && a.church.length === 1);
  for (const k in a) if (k !== 'sailboat') for (const o of a[k]) assert.ok(track.distance(o.x, o.z) > HALF_WIDTH + 3, k);
});

test('las casas no se pisan ni quedan en el aire, y los peñascos no asoman a la zona navegable', () => {
  for (const t of [track, storm, night]) {
    const p = placement(t), H = [...houses(p), ...p.church];
    H.forEach((a, i) => H.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 11)));
    // El bancal baja 9 m: la esquina más honda de la terraza tiene que seguir enterrada
    for (const h of houses(p)) for (const [a, b] of [[-6.3, -6.3], [6.3, -6.3], [-6.3, 4], [6.3, 4]]) {
      const x = h.x + (a * Math.cos(h.yaw) + b * Math.sin(h.yaw)) * h.s, z = h.z + (b * Math.cos(h.yaw) - a * Math.sin(h.yaw)) * h.s;
      assert.ok(t.ground(x, z) > h.y - 9 * h.s, `${h.x | 0},${h.z | 0}`);
    }
    for (const [k, w] of [['crag0', 1.4], ['crag1', 2.4]]) for (const o of p[k]) assert.ok(t.distance(o.x, o.z) - w * o.s > WALL - 1 && buried(t, o, k === 'crag0' ? 0.8 : 2.1), k);
    assert.ok(p.crag0.length + p.crag1.length > 15);
  }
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
  assert.ok(houses(p).length > 35 && count('church') === 1 && count('lighthouse') === 1 && count('jetty') >= 2);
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

test('Puerto Luna: circuito limpio, pueblo en la isla y farolas en tierra, fuera del agua y sin chocar con las casas', () => {
  const p = placement(night), H = [...houses(p), ...p.church], posts = p.lamp.filter((l) => l.tint === 0);
  assert.deepEqual(p, placement(night));
  assert.ok(H.filter((h) => night.inside(h.x, h.z)).length > 40 && H.filter((h) => !night.inside(h.x, h.z)).length > 40);
  assert.ok(p.church.length === 1 && p.lighthouse.length === 1 && p.jetty.length === 3 && posts.length > 60);
  for (const l of posts) assert.ok(l.y > 1 && night.distance(l.x, l.z) > WALL && H.every((h) => Math.hypot(h.x - l.x, h.z - l.z) > 7), `${l.x | 0},${l.z | 0}`);
  for (const k of [2, 3]) assert.ok(p.lamp.some((l) => l.tint === k && l.y > 1), 'luz de dique');
  for (const k in p) if (k !== 'sailboat') for (const o of p[k]) assert.ok(night.distance(o.x, o.z) > HALF_WIDTH + 3, k);
  for (const b of p.sailboat) assert.ok(night.distance(b.x, b.z) > WALL + 8 && night.ground(b.x, b.z) < -3, `velero en ${b.x},${b.z}`);
  for (let s = 0; s < night.length; s += 5) for (const l of [-34, 0, 34]) {
    const q = night.at(s, l);
    assert.ok(night.ground(q.x, q.z) < -0.5, `fondo en ${s}, ${l}`);
  }
  for (let i = 0; i < night.n; i += 6) for (let j = i + 90; j < night.n; j += 6)
    if (night.n - j + i > 90) assert.ok(Math.hypot(night.pts[i].x - night.pts[j].x, night.pts[i].z - night.pts[j].z) > HALF_WIDTH * 2 + 20);
});

test('la carrera de noche se puede acabar y el agua del puerto está más tranquila que la de la cala', () => {
  const r = new Race({ autopilot: true, track: night });
  while (r.clock < 230 && !r.racers.every((q) => q.finish)) r.step({});
  assert.ok(r.racers.every((q) => q.finish > 140 && q.missed <= 6), r.racers.map((q) => `${q.finish.toFixed(0)}/${q.missed}`).join(' '));
  const top = (t) => Math.max(...Array.from({ length: 3000 }, (_, i) => { const a = t.at((i % 60) * 4 - 60, 0); return t.sea.height(a.x, a.z, i * 0.07); }));
  assert.ok(top(night) < 0.45, `${top(night)}`);
});
