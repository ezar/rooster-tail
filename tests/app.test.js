import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedLoop } from '../src/loop.js';
import { Input } from '../src/input.js';
import { Records, fmt } from '../src/storage.js';

test('un fotograma de 30 s no dispara la simulación', () => {
  const l = new FixedLoop();
  let n = 0;
  const a = l.advance(30, () => n++);
  assert.equal(n, FixedLoop.MAX);
  assert.ok(a >= 0 && a < 1);
  n = 0;
  l.advance(1 / 60, () => n++);
  assert.ok(n <= 3);
});

test('60 fotogramas de 1/60 s dan 120 pasos', () => {
  const l = new FixedLoop();
  let n = 0;
  for (let i = 0; i < 60; i++) l.advance(1 / 60, () => n++);
  assert.ok(Math.abs(n - 120) <= 1);
});

test('perder el foco suelta las teclas', () => {
  const i = new Input();
  i.key('KeyW', true);
  i.key('ArrowRight', true);
  assert.equal(i.read().throttle, 1);
  assert.equal(i.read().steer, 1);
  i.clear();
  assert.equal(i.read().throttle, 0);
  assert.equal(i.read().steer, 0);
});

test('mando: gatillos, zona muerta y desconexión', () => {
  const i = new Input(), buttons = Array.from({ length: 16 }, () => ({ value: 0, pressed: false }));
  buttons[7] = { value: 0.8, pressed: true };
  const r = i.read({ axes: [0.05, 0], buttons });
  assert.equal(r.throttle, 0.8);
  assert.equal(r.steer, 0);
  assert.equal(i.pressed({ buttons })[7], true);
  assert.equal(i.pressed({ buttons })[7], false);
  assert.deepEqual(i.pressed(null), []);
  assert.equal(i.read(null).throttle, 0);
});

test('récords: funciona con almacenamiento bloqueado o corrupto', () => {
  const blocked = new Records(() => { throw new Error('SecurityError'); });
  assert.equal(blocked.best('race'), null);
  assert.equal(blocked.submit('race', 100), true);
  assert.equal(blocked.submit('race', 101), false);
  for (const raw of ['{{', 'null', '"x"', '{"race":"hola"}']) {
    const r = new Records(() => ({ getItem: () => raw, setItem() {} }));
    assert.equal(r.best('race'), null);
    assert.equal(r.submit('race', 90), true);
  }
});

test('formato de tiempo', () => {
  assert.equal(fmt(0), '0:00.00');
  assert.equal(fmt(59.999), '1:00.00');
  assert.equal(fmt(151.237), '2:31.24');
});

test('táctil: gas automático, el freno lo corta y clear() lo suelta todo', () => {
  const i = new Input();
  assert.equal(i.read().throttle, 0, 'sin táctil no acelera solo');
  i.touch.active = true;
  assert.equal(i.read().throttle, 1);
  Object.assign(i.touch, { steer: 0.5, pitch: 1, lean: true, turbo: true });
  assert.deepEqual(i.read(), { throttle: 1, brake: 0, steer: 0.5, turbo: true, lean: true, pitchIn: 1 });
  i.touch.brake = true;
  assert.equal(i.read().throttle, 0);
  assert.equal(i.read().brake, 1);
  i.clear();
  assert.deepEqual(i.read(), { throttle: 1, brake: 0, steer: 0, turbo: false, lean: false, pitchIn: 0 });
});
