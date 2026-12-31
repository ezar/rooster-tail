import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSES } from '../src/sim/courses.js';
import { Wake } from '../src/sim/wake.js';

const { sea } = COURSES.cala;

test('la pendiente del oleaje coincide con diferencias finitas', () => {
  const g = {};
  for (const [x, z, t] of [[3, -200, 1], [-90, -150, 7.3], [40, 170, 20]]) {
    sea.grad(x, z, t, g);
    const e = 0.01;
    assert.ok(Math.abs(g.x - (sea.height(x + e, z, t) - sea.height(x - e, z, t)) / (2 * e)) < 1e-3);
    assert.ok(Math.abs(g.z - (sea.height(x, z + e, t) - sea.height(x, z - e, t)) / (2 * e)) < 0.02);
  }
});

test('hay más oleaje en mar abierto que en la bahía', () => {
  const range = (z) => {
    let m = 0;
    for (let i = 0; i < 400; i++) m = Math.max(m, Math.abs(sea.height(i, z, i * 0.1)));
    return m;
  };
  assert.ok(range(-150) > 2 * range(170));
});

test('una perturbación se propaga, decae y no explota', () => {
  const w = new Wake();
  w.reset(0, 0);
  for (let i = 0; i < 20; i++) w.disturb(0, 0, -1, 0.5, 1.5);
  const energy = () => w.h.reduce((s, v) => s + v * v, 0);
  for (let i = 0; i < 90; i++) w.step(1 / 60);
  const reach = Math.max(...[4, 5, 6, 7].map((d) => Math.abs(w.height(d, 0))));
  assert.ok(reach > 0.01, `alcance ${reach}`);
  const e1 = energy();
  for (let i = 0; i < 1200; i++) w.step(1 / 60);
  assert.ok(energy() < e1 * 0.05);
  assert.ok(w.h.every(Number.isFinite));
});

test('la estela permanece fija en el mundo al mover la ventana', () => {
  const w = new Wake();
  w.reset(0, 0);
  w.disturb(5, 5, -3, 1, 2);
  for (let i = 0; i < 10; i++) w.step(1 / 60);
  const a = w.height(5, 5);
  w.recenter(30, -20);
  assert.equal(w.height(5, 5), a);
  w.recenter(500, 0);
  assert.equal(w.height(500, 0), 0);
});

test('la corriente de la ola va a favor en la cresta y en contra en el valle', () => {
  const o = {}, v = sea.waves[0], at = (ph) => {
    // punto donde la ola principal tiene la fase pedida; se promedia para anular el resto
    let s = 0;
    for (let n = 0; n < 400; n++) {
      const d = (ph + n * 2 * Math.PI - v.phase) / v.k;
      sea.flow(v.dx * d, -400 + v.dz * d - 0, 0, o);
      const z0 = -400 * v.dz * v.k;
      s += (o.x * v.dx + o.z * v.dz) * Math.sign(Math.sin(ph + z0));
    }
    return s / 400;
  };
  assert.ok(at(Math.PI / 2) > 0.1);
  assert.ok(at(-Math.PI / 2) > 0.1);
});

test('la estela rebota en la orilla y no entra en tierra', () => {
  const w = new Wake((x) => (x > 12 ? 1 : 0));
  w.reset(0, 0);
  for (let i = 0; i < 12; i++) w.disturb(6, 0, -2, 0, 1.5);
  let back = 0;
  for (let i = 0; i < 300; i++) {
    w.step(1 / 60);
    assert.ok(Math.abs(w.height(16, 0)) < 1e-6);
    back = Math.max(back, Math.abs(w.height(9, 0)));
  }
  assert.ok(back > 0.005);
  assert.ok(w.h.every(Number.isFinite));
});
