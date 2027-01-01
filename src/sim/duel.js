import { MODELS } from './ski.js';
import { COURSES } from './courses.js';
import { clamp, wrapAngle } from './util.js';

/** Un reto: una carrera entera de otra persona metida en un enlace. Se guarda respecto al circuito, con una postura cada GAP segundos. */
const VERSION = 1, GAP = 0.3, LONGEST = 600, HEAD = 9;
// Metros de carrera, desvío lateral, rumbo respecto al circuito, altura sobre el agua, cabeceo y balanceo
const UNIT = [0.4, 0.25, 0.07, 0.12, 0.12, 0.1], TREND = [1, 1, 0, 0, 0, 0], K = UNIT.length, CTX = 18;
const courses = Object.keys(COURSES), models = Object.keys(MODELS);

// --- Codificador aritmético binario adaptativo (el de LZMA): aprende sobre la marcha qué valores son frecuentes
const probs = () => new Uint16Array(K * CTX).fill(1024);
class Writer {
  low = 0; range = 0xffffffff; cache = 0; size = 1; out = [];
  bit(P, i, b) {
    const bound = P ? (this.range >>> 11) * P[i] : this.range >>> 1;
    if (!b) (this.range = bound), P && (P[i] += (2048 - P[i]) >> 5);
    else (this.low += bound), (this.range = (this.range - bound) >>> 0), P && (P[i] -= P[i] >> 5);
    while (this.range < 0x1000000) (this.range = (this.range << 8) >>> 0), this.#shift();
  }
  #shift() {
    if (this.low < 0xff000000 || this.low > 0xffffffff) {
      const carry = this.low > 0xffffffff ? 1 : 0;
      do this.out.push((this.cache + carry) & 255), (this.cache = 255); while (--this.size);
      this.cache = Math.floor(this.low / 0x1000000) & 255;
    }
    this.size++;
    this.low = (this.low % 0x1000000) * 256;
  }
  end() {
    for (let i = 0; i < 5; i++) this.#shift();
    return this.out.slice(1);
  }
}
class Reader {
  constructor(b) {
    Object.assign(this, { b, i: 0, range: 0xffffffff, code: 0 });
    for (let k = 0; k < 4; k++) this.code = ((this.code << 8) | this.#byte()) >>> 0;
  }
  #byte() {
    return this.b[this.i++] ?? 0;
  }
  bit(P, i) {
    const bound = P ? (this.range >>> 11) * P[i] : this.range >>> 1, b = this.code >= bound ? 1 : 0;
    if (!b) (this.range = bound), P && (P[i] += (2048 - P[i]) >> 5);
    else (this.code = (this.code - bound) >>> 0), (this.range = (this.range - bound) >>> 0), P && (P[i] -= P[i] >> 5);
    while (this.range < 0x1000000) (this.range = (this.range << 8) >>> 0), (this.code = ((this.code << 8) | this.#byte()) >>> 0);
    return b;
  }
}
/** Un entero con signo: cero o no, signo y tamaño; los grandes, que son raros, llevan el resto en bruto. */
function put(w, P, k, v) {
  const o = k * CTX, m = Math.abs(v);
  w.bit(P, o, m ? 1 : 0);
  if (!m) return;
  w.bit(P, o + 1, v < 0 ? 1 : 0);
  for (let i = 1; i < CTX - 2; i++) {
    w.bit(P, o + 1 + i, m > i ? 1 : 0);
    if (m === i) return;
  }
  for (let i = 15; i >= 0; i--) w.bit(null, 0, ((m - CTX + 2) >> i) & 1);
}
function take(r, P, k) {
  const o = k * CTX;
  if (!r.bit(P, o)) return 0;
  const s = r.bit(P, o + 1) ? -1 : 1;
  for (let i = 1; i < CTX - 2; i++) if (!r.bit(P, o + 1 + i)) return s * i;
  let m = 0;
  for (let i = 15; i >= 0; i--) m = m * 2 + r.bit(null, 0);
  return s * (m + CTX - 2);
}
function digest(b, n) {
  let h = 0x811c9dc5;
  for (let i = 0; i < n; i++) h = Math.imul(h ^ b[i], 0x01000193) >>> 0;
  return (h ^ (h >>> 16)) & 0xffff;
}

/** Convierte una carrera (sus dos vueltas grabadas) en texto apto para un enlace. */
export function encode([one, two], track) {
  const T = one.time + two.time, n = Math.ceil(T / GAP) + 1, w = new Writer(), P = probs(), a = new Int32Array(K), b = new Int32Array(K), q = {};
  for (let i = 0; i < n; i++) {
    const t = Math.min(i * GAP, T), second = t >= one.time, lap = second ? two : one;
    lap.at(second ? t - one.time : t, q);
    const p = q.p + (second ? track.length : 0), c = track.at(p), tx = Math.sin(c.yaw), tz = Math.cos(c.yaw);
    const v = [p, -(q.x - c.x) * tz + (q.z - c.z) * tx, wrapAngle(q.yaw - c.yaw), q.up, wrapAngle(q.pitch), wrapAngle(q.roll)];
    for (let k = 0; k < K; k++) {
      const now = Math.round(v[k] / UNIT[k]), guess = b[k] + (TREND[k] ? b[k] - a[k] : 0);
      put(w, P, k, now - guess);
      a[k] = i ? b[k] : now;
      b[k] = now;
    }
  }
  const ms = (t) => [t >> 16, (t >> 8) & 255, t & 255], body = [VERSION, courses.indexOf(track.course.id), models.indexOf(one.model), ...ms(Math.round(one.time * 1000)), ...ms(Math.round(T * 1000)), ...w.end()];
  const h = digest(body, body.length);
  body.push(h >> 8, h & 255);
  return btoa(String.fromCharCode(...body)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Cabecera de un reto, sin reconstruirlo; null si está cortado, estropeado o es de otra versión. */
export function peek(text) {
  try {
    const b = Uint8Array.from(atob(text.trim().replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), n = b.length - 2;
    if (n < HEAD || b[0] !== VERSION || digest(b, n) !== b[n] * 256 + b[n + 1]) return null;
    const course = courses[b[1]], model = models[b[2]], lap = (b[3] * 65536 + b[4] * 256 + b[5]) / 1000, time = (b[6] * 65536 + b[7] * 256 + b[8]) / 1000;
    return course && model && lap > 0 && time > lap && time <= LONGEST ? { course, model, lap, time, data: b.subarray(HEAD, n) } : null;
  } catch {
    return null;
  }
}

/** La carrera del reto, lista para correr contra ella. */
export class Duel {
  constructor({ course, model, lap, time, data }, track, name = '') {
    Object.assign(this, { course, model, lap, time, track, name });
    const n = (this.n = Math.ceil(time / GAP) + 1), D = (this.data = new Float32Array(n * K)), r = new Reader(data), P = probs(), a = new Int32Array(K), b = new Int32Array(K);
    for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) {
      const now = b[k] + (TREND[k] ? b[k] - a[k] : 0) + take(r, P, k);
      a[k] = i ? b[k] : now;
      b[k] = now;
      D[i * K + k] = now * UNIT[k];
    }
  }
  /** Curva suave entre posturas. */
  #get(u, k) {
    const i = clamp(Math.floor(u), 0, this.n - 2), f = u - i, D = (j) => this.data[clamp(j, 0, this.n - 1) * K + k];
    const y0 = D(i - 1), y1 = D(i), y2 = D(i + 1), y3 = D(i + 2);
    return 0.5 * (2 * y1 + (y2 - y0) * f + (2 * y0 - 5 * y1 + 4 * y2 - y3) * f * f + (3 * y1 - y0 - 3 * y2 + y3) * f * f * f);
  }
  at(t, out = {}) {
    const u = clamp(t / GAP, 0, this.n - 1), c = this.track.at(this.#get(u, 0), this.#get(u, 1));
    return Object.assign(out, { x: c.x, z: c.z, yaw: c.yaw + this.#get(u, 2), up: this.#get(u, 3), pitch: this.#get(u, 4), roll: this.#get(u, 5) });
  }
  /** Segundo de carrera en el que pasó por el metro `p`. */
  timeAt(p) {
    let i = 1;
    while (i < this.n - 1 && this.data[i * K] < p) i++;
    let lo = i - 1, hi = i;
    for (let k = 0; k < 14; k++) {
      const m = (lo + hi) / 2;
      if (this.#get(m, 0) < p) lo = m;
      else hi = m;
    }
    return Math.min(this.time, hi * GAP);
  }
}

/** Nombre apto para enseñar: corto y sin caracteres de control. */
export const cleanName = (s) => [...String(s ?? '').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 14).join('');
