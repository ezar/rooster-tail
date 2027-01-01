import assert from 'node:assert/strict';
import test from 'node:test';
import { echo, engineLoop, filter, LAYERS, mallet, RATE, rainLoop, rocket, shoreLoop, slap, sprayLoop, thunder, waterLoop, windLoop } from '../src/dsp.js';

const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const step = (x) => x.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - x[i - 1])) : 0), 0);

test('los bucles empalman sin chasquido y no saturan', () => {
  for (const x of [...LAYERS.map((r) => engineLoop(r)), waterLoop(), sprayLoop(), windLoop(), shoreLoop(), rainLoop()]) {
    assert.ok(x.every(Number.isFinite) && peak(x) <= 1 && peak(x) > 0.1);
    assert.ok(Math.abs(x[0] - x[x.length - 1]) <= step(x));
  }
});

test('el motor es irregular: ningún ciclo es copia del anterior, pero el régimen es el pedido', () => {
  const x = engineLoop(4000), T = (120 / 4000) * RATE;
  const corr = (lag) => {
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < x.length - lag; i++) (a += x[i] * x[i + lag]), (b += x[i] ** 2), (c += x[i + lag] ** 2);
    return a / Math.sqrt(b * c);
  };
  const same = corr(Math.round(T));
  assert.ok(same > 0.45 && same < 0.97, `${same}`);
  assert.ok(same > corr(Math.round(T * 1.17)) + 0.2);
});

test('golpes y avisos acaban en silencio', () => {
  for (const x of [slap(0.05, 1), slap(1, 2), mallet(740), thunder(3), rocket(5)]) assert.ok(peak(x) < 1 && Math.abs(x[x.length - 1]) < 0.002);
});

test('el eco de la cala no amplifica', () => {
  const e = Math.sqrt(echo(1).reduce((s, v) => s + v * v, 0));
  assert.ok(e > 0.3 && e < 1.1, `${e}`);
});

test('el motor se oye en altavoces pequeños: buena parte de su energía pasa de 350 Hz', () => {
  const E = (x) => x.reduce((s, v) => s + v * v, 0);
  for (const rpm of LAYERS) {
    const x = engineLoop(rpm), part = E(filter(filter(x, 'hp', 350, 0.7, true), 'hp', 350, 0.7, true)) / E(x);
    assert.ok(part > 0.3, `${rpm}: ${part.toFixed(2)}`);
  }
});
