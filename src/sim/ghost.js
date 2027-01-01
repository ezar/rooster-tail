import { DT } from './race.js';
import { clamp, lerp, wrapAngle } from './util.js';

const HZ = 10, EVERY = Math.round(1 / DT / HZ), LONGEST = 240; // s; una vuelta más larga no se guarda
// Por muestra: x, z, altura sobre el agua, rumbo, cabeceo, balanceo y metros de vuelta. En enteros de 16 bits.
const SCALE = [20, 20, 200, 10000, 10000, 10000, 10], K = SCALE.length;

/** Una vuelta grabada. */
export class Lap {
  constructor(model, time, data) {
    Object.assign(this, { model, time, data, n: data.length / K });
  }

  /** Postura en el segundo `t` de la vuelta. */
  at(t, out = {}) {
    const u = clamp(t * HZ, 0, this.n - 1), i = Math.min(Math.floor(u), Math.max(0, this.n - 2)), f = u - i, D = this.data;
    const get = (k, turn) => {
      const a = D[i * K + k] / SCALE[k], b = D[Math.min(i + 1, this.n - 1) * K + k] / SCALE[k];
      return turn ? a + wrapAngle(b - a) * f : lerp(a, b, f);
    };
    return Object.assign(out, { x: get(0), z: get(1), up: get(2), yaw: get(3, true), pitch: get(4, true), roll: get(5, true), p: get(6) });
  }

  /** Segundo en el que pasó por primera vez por el metro `p` de la vuelta. */
  timeAt(p) {
    const D = this.data, q = p * SCALE[6];
    let top = D[6];
    if (q <= D[6]) return 0;
    for (let i = 1; i < this.n; i++) {
      const v = D[i * K + 6];
      if (v >= q) return (i - 1 + (q - top) / (v - top)) / HZ;
      top = v;
    }
    return this.time;
  }

  pack() {
    const b = new Uint8Array(this.data.buffer, this.data.byteOffset, this.data.byteLength);
    let s = '';
    for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096));
    return JSON.stringify({ m: this.model, t: this.time, d: btoa(s) });
  }

  /** null si lo guardado no es una vuelta entera y válida. */
  static unpack(text, models) {
    try {
      const { m, t, d } = JSON.parse(text), b = Uint8Array.from(atob(d), (c) => c.charCodeAt(0));
      if (!Object.hasOwn(models, m) || !(t > 0) || b.length % (K * 2) || Math.abs(b.length / (K * 2) - t * HZ) > 3) return null;
      return new Lap(m, t, new Int16Array(b.buffer));
    } catch {
      return null;
    }
  }
}

/** Graba tus vueltas y corre la mejor contra ti. La primera, que sale de parado, y la segunda, lanzada, se comparan cada una con la suya. */
export class Ghosts {
  constructor(store) {
    this.store = store;
    this.out = {};
  }

  /** `duel`: la carrera de otra persona; si la hay, se corre contra ella y no contra tus vueltas. */
  start(race, course, model, duel = null) {
    Object.assign(this, { course, model, duel, on: !race.autopilot, laps: 0, gate: 0, run: [] });
    this.#lap(0);
  }
  #lap(n) {
    this.rival = this.store.load(`${this.course}.${n + 1}`);
    this.rec = [];
    this.tick = 0;
    if (!this.duel || !n) this.delta = null;
  }
  /** Las dos vueltas de la carrera recién terminada, o null si no quedó entera. */
  get whole() {
    return this.on && this.run.length === 2 && this.run.every(Boolean) ? this.run : null;
  }

  /** Después de cada paso de la carrera. Devuelve { lap, delta, saved } al completar una vuelta. */
  step(race) {
    const r = race.player, s = r.ski;
    if (!this.on || race.phase === 'countdown' || this.laps >= 2) return null;
    if (r.laps.length > this.laps) {
      const time = r.laps[this.laps++], old = this.rival, lap = new Lap(this.model, time, Int16Array.from(this.rec));
      const whole = Math.abs(lap.n - time * HZ) <= 3, saved = whole && (!old || time < old.time);
      if (saved) this.store.save(`${this.course}.${this.laps}`, lap);
      this.run.push(whole ? lap : null);
      if (this.laps < 2) this.#lap(this.laps);
      else this.rival = null;
      if (this.duel) return { lap: this.laps, time, delta: race.clock - (this.laps < 2 ? this.duel.lap : this.duel.time), saved };
      return { lap: this.laps, time, delta: old ? time - old.time : null, saved };
    }
    const p = r.p - this.laps * race.track.length;
    if (r.gate !== this.gate) {
      this.gate = r.gate;
      if (this.duel) this.delta = race.clock - this.duel.timeAt(r.p);
      else if (this.rival) this.delta = race.clock - r.lapStart - this.rival.timeAt(p);
    }
    if (this.tick++ % EVERY === 0 && this.rec.length < LONGEST * HZ * K) {
      const v = [s.x, s.z, s.y - race.world.height(s.x, s.z), wrapAngle(s.yaw), wrapAngle(s.pitch), wrapAngle(s.roll), p];
      for (let k = 0; k < K; k++) this.rec.push(clamp(Math.round(v[k] * SCALE[k]), -32768, 32767));
    }
    return null;
  }

  /** Dónde está el fantasma ahora, sobre el agua de ahora; null si no hay o ya ha llegado. */
  now(race, alpha = 1) {
    const g = this.duel || this.rival, r = race.player;
    if (!g || !this.on || race.phase === 'finished') return null;
    const t = race.phase === 'countdown' ? 0 : Math.max(0, race.clock - (this.duel ? 0 : r.lapStart) - (1 - alpha) * DT);
    if (t > g.time) return null;
    const o = g.at(t, this.out);
    o.y = race.world.height(o.x, o.z) + o.up;
    o.model = g.model;
    return o;
  }
}
