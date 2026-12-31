import test from 'node:test';
import assert from 'node:assert/strict';
import { Ski, MODELS } from '../src/sim/ski.js';

const DT = 1 / 120;
const idle = { throttle: 0, brake: 0, steer: 0, turbo: false, lean: false, pitchIn: 0 };
const flat = () => {
  const events = [];
  return { events, height: () => 0, emit: (type, ski, data) => events.push({ type, ...data }) };
};
const run = (ski, input, secs, world) => {
  for (let i = 0; i < secs * 120; i++) ski.step(DT, input, world);
};

test('flota en reposo a nivel del agua', () => {
  const s = new Ski(), w = flat();
  run(s, idle, 4, w);
  assert.ok(Math.abs(s.y) < 0.1, `y=${s.y}`);
  assert.ok(Math.abs(s.pitch) < 0.15 && Math.abs(s.roll) < 0.05);
});

for (const m of Object.values(MODELS)) {
  test(`${m.name}: alcanza su velocidad punta y el turbo la supera`, () => {
    const s = new Ski(m), w = flat();
    run(s, { ...idle, throttle: 1 }, 14, w);
    assert.ok(Math.abs(s.speed - m.vmax) < 1.2, `${s.speed}`);
    s.boost = 1;
    run(s, { ...idle, throttle: 1, turbo: true }, 3, w);
    assert.ok(s.speed > m.vmax * 1.15, `${s.speed}`);
  });
}

test('sin gas gira menos del 25 % que con gas', () => {
  const turn = (throttle) => {
    const s = new Ski(), w = flat();
    run(s, { ...idle, throttle: 1 }, 6, w);
    run(s, { ...idle, throttle }, 0.5, w);
    const y0 = s.yaw;
    run(s, { ...idle, throttle, steer: 1 }, 1, w);
    return Math.abs(s.yaw - y0);
  };
  assert.ok(turn(0) < 0.25 * turn(1), `${turn(0)} vs ${turn(1)}`);
});

test('con rizado suave mantiene el contacto; una ola grande la hace volar', () => {
  const contact = (amp, len) => {
    const s = new Ski(), w = flat();
    w.height = (x, z) => amp * Math.sin((z * 2 * Math.PI) / len);
    run(s, { ...idle, throttle: 1 }, 6, w);
    let on = 0;
    for (let i = 0; i < 960; i++) {
      s.step(DT, { ...idle, throttle: 1 }, w);
      on += s.wet > 0;
    }
    return on / 960;
  };
  assert.ok(contact(0.14, 18) > 0.95, `rizado ${contact(0.14, 18)}`);
  assert.ok(contact(1.1, 46) < 0.8, `ola ${contact(1.1, 46)}`);
});

test('steer positivo gira a la derecha', () => {
  const s = new Ski(), w = flat();
  run(s, { ...idle, throttle: 1, steer: 1 }, 2, w);
  assert.ok(s.x < -1); // mirando a +z, la derecha es -x
});

test('caer bien da turbo; caer del revés tira al piloto', () => {
  const drop = (pitch) => {
    const s = new Ski(), w = flat();
    s.boost = 0;
    s.vz = 20;
    s.y = 4;
    s.pitch = pitch;
    if (pitch) s.model = { ...s.model };
    for (let i = 0; i < 300 && !w.events.length; i++) {
      s.step(DT, idle, w);
      if (pitch) { s.pitch = pitch; s.pitchV = 0; }
    }
    return { s, e: w.events[0] };
  };
  const ok = drop(0);
  assert.equal(ok.e.type, 'land');
  assert.ok(ok.e.good && ok.s.boost > 0.05);
  const bad = drop(Math.PI);
  assert.equal(bad.e.type, 'crash');
  const w = flat();
  run(bad.s, idle, 5, w);
  assert.equal(bad.s.crashed, 0);
  assert.ok(Math.abs(bad.s.pitch) < 0.2, 'vuelve a quedar derecha');
});

test('un mortal completo cuenta como acrobacia y se aterriza', () => {
  const s = new Ski(), w = flat();
  s.boost = 0;
  s.y = 5;
  s.vz = 24;
  s.vy = 3;
  for (let i = 0; i < 400 && !w.events.some((e) => e.type === 'land' || e.type === 'crash'); i++) {
    const done = w.events.some((e) => e.type === 'trick');
    s.step(DT, { ...idle, lean: !done, pitchIn: done ? 0 : 1 }, w);
  }
  assert.deepEqual(w.events.map((e) => e.type), ['trick', 'land']);
  assert.ok(s.boost > 0.35);
});

test('la corriente arrastra una moto parada', () => {
  const s = new Ski(), w = flat();
  w.flow = (x, z, o) => ((o.x = 1.5), (o.z = 0), o);
  run(s, idle, 5, w);
  assert.ok(s.vx > 0.8, `${s.vx}`);
});

test('al arrancar levanta el morro y luego planea', () => {
  const s = new Ski(), w = flat();
  let hump = 0;
  for (let i = 0; i < 1200; i++) {
    s.step(DT, { ...idle, throttle: 1 }, w);
    hump = Math.max(hump, s.pitch);
  }
  assert.ok(hump > s.pitch + 0.05, `${hump} vs ${s.pitch}`);
});

test('caer de morro lo clava y frena más que caer plano', () => {
  const drop = (pitch) => {
    const s = new Ski(), w = flat();
    s.vz = 22; s.y = 2.5; s.pitch = pitch;
    for (let i = 0; i < 160; i++) {
      s.step(DT, { ...idle, throttle: 1 }, w);
      if (s.airT > 0) { s.pitch = pitch; s.pitchV = 0; }
    }
    return { v: s.speed, dig: w.events.some((e) => e.type === 'dig'), crash: s.crashed > 0 };
  };
  const flatDrop = drop(0.05), nose = drop(-0.7);
  assert.ok(nose.dig && !flatDrop.dig && !nose.crash);
  assert.ok(nose.v < flatDrop.v - 2.5, `${nose.v} vs ${flatDrop.v}`);
});
