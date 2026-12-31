import assert from 'node:assert/strict';
import test from 'node:test';
import { Audio } from '../src/audio.js';
import { Race } from '../src/sim/race.js';

// Contexto de audio mínimo que, como los navegadores, rechaza un eco grabado a otra frecuencia que la de la tarjeta.
const param = () => ({ value: 0, setTargetAtTime(v) { assert.ok(Number.isFinite(v)); this.value = v; } });
class Node {
  gain = param(); frequency = param(); Q = param(); pan = param(); playbackRate = param();
  threshold = param(); ratio = param(); attack = param(); release = param();
  connect(n) { return n; }
  disconnect() {}
  start() { this.playing = true; }
}
const fake = (sampleRate) => ({
  sampleRate, currentTime: 0, destination: new Node(),
  createBuffer: (n, length, rate) => ({ length, sampleRate: rate, data: [], copyToChannel(d, i) { this.data[i] = d; } }),
  createConvolver: () => Object.defineProperty(new Node(), 'buffer', { set(b) {
    if (b.sampleRate !== sampleRate) throw new Error(`eco a ${b.sampleRate} Hz en un contexto a ${sampleRate} Hz`);
    this.ir = b;
  }, get() { return this.ir; } }),
  ...Object.fromEntries(['createGain', 'createBufferSource', 'createBiquadFilter', 'createStereoPanner', 'createDynamicsCompressor'].map((k) => [k, () => new Node()])),
});

for (const rate of [44100, 48000, 96000]) test(`el motor suena con la tarjeta de sonido a ${rate} Hz`, () => {
  const a = new Audio(), race = new Race({ autopilot: true }), ctx = fake(rate);
  a.setStorm(true);
  a.start(ctx);
  for (let i = 0; i < 120 * 8; i++) {
    race.step({});
    ctx.currentTime += 1 / 120;
    a.update(race, false);
  }
  assert.ok(a.me.layers.every((l) => l.s.playing) && a.me.out.gain.value > 0.3, 'motor');
  assert.ok(a.water.g.gain.value > 0 && a.rain.g.gain.value > 0, 'agua y lluvia');
  // El eco conserva duración y energía a cualquier frecuencia
  const [ir] = a.room.buffer.data, sum = Math.sqrt(ir.reduce((s, v) => s + v * v, 0) * (rate / 44100));
  assert.ok(Math.abs(ir.length / rate - 1.5) < 0.01 && sum > 0.3 && sum < 1.1, `${sum}`);
});

test('el sonido se pide como reproducción y vuelve tras una interrupción del sistema', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), session = { type: 'auto' };
  Object.defineProperty(globalThis, 'navigator', { value: { audioSession: session }, configurable: true });
  try {
    const a = new Audio(), ctx = Object.assign(fake(48000), { state: 'suspended', calls: 0, resume() { this.calls++; this.state = 'running'; return Promise.resolve(); } });
    a.wake(); // antes de empezar no hace nada
    a.start(ctx);
    assert.equal(session.type, 'playback');
    assert.equal(ctx.state, 'running');
    a.wake();
    assert.equal(ctx.calls, 1);
    ctx.state = 'interrupted'; // así lo llama Safari tras una llamada
    a.wake();
    assert.equal(ctx.state, 'running');
  } finally {
    if (old) Object.defineProperty(globalThis, 'navigator', old);
    else delete globalThis.navigator;
  }
});
