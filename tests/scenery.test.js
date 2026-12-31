import assert from 'node:assert/strict';
import test from 'node:test';
import { placement } from '../src/gfx/placement.js';
import { HALF_WIDTH, Track } from '../src/sim/track.js';

const track = new Track();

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
