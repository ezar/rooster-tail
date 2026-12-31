import { clamp, fbm, lerp, smoothstep } from './util.js';

/** Circuito «Cala Brava»: vuelta en torno a una isla, con el lado norte abierto al mar. */
const POINTS = [
  [30, 182], [-60, 186], [-160, 172], [-255, 118], [-305, 20], [-285, -85], [-205, -152], [-105, -148],
  [-28, -92], [42, -48], [120, -70], [185, -128], [270, -122], [318, -40], [304, 58], [232, 124], [130, 160],
];
export const HALF_WIDTH = 30;
export const WALL = HALF_WIDTH + 8;
const STEP = 2;

// s: fracción de vuelta; lat: posición lateral (+ derecha); side: +1 se pasa por su derecha, -1 por su izquierda.
const BUOYS = [
  [0.075, 7, -1], [0.13, -7, 1], [0.185, 8, -1], [0.25, 3, 1], [0.31, -10, -1], [0.365, -3, 1], [0.43, -4, -1],
  [0.485, 11, -1], [0.54, -2, 1], [0.6, 8, -1], [0.66, -13, -1], [0.72, 0, -1], [0.78, -13, 1], [0.835, 6, 1], [0.89, -13, -1], [0.945, 10, 1],
];

const catmull = (a, b, c, d, t) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

export class Track {
  constructor() {
    const raw = [];
    const n = POINTS.length;
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [-1, 0, 1, 2].map((k) => POINTS[(i + k + n) % n]);
      for (let k = 0; k < 60; k++) raw.push([catmull(a[0], b[0], c[0], d[0], k / 60), catmull(a[1], b[1], c[1], d[1], k / 60)]);
    }
    const acc = [0];
    for (let i = 1; i <= raw.length; i++) {
      const p = raw[i - 1], q = raw[i % raw.length];
      acc.push(acc[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]));
    }
    this.length = acc[raw.length];
    this.n = Math.round(this.length / STEP);
    this.ds = this.length / this.n;
    this.pts = [];
    for (let i = 0, j = 0; i < this.n; i++) {
      const s = i * this.ds;
      while (acc[j + 1] < s) j++;
      const f = (s - acc[j]) / (acc[j + 1] - acc[j]);
      const p = raw[j], q = raw[(j + 1) % raw.length];
      this.pts.push({ x: lerp(p[0], q[0], f), z: lerp(p[1], q[1], f), tx: 0, tz: 0 });
    }
    this.pts.forEach((p, i) => {
      const a = this.pts[(i - 1 + this.n) % this.n], b = this.pts[(i + 1) % this.n];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      p.tx = (b.x - a.x) / l;
      p.tz = (b.z - a.z) / l;
    });
    this.buoys = BUOYS.map(([f, lat, side]) => {
      const s = f * this.length;
      return { s, lat, side, ...this.at(s, lat), hit: 0 };
    });
    this.#buildDistanceField();
  }

  /** Punto del mundo para (s, desplazamiento lateral), con rumbo. */
  at(s, lat = 0) {
    const u = (((s / this.ds) % this.n) + this.n) % this.n;
    const i = Math.floor(u) % this.n, f = u - Math.floor(u);
    const a = this.pts[i], b = this.pts[(i + 1) % this.n];
    const tx = lerp(a.tx, b.tx, f), tz = lerp(a.tz, b.tz, f);
    return { x: lerp(a.x, b.x, f) - tz * lat, z: lerp(a.z, b.z, f) + tx * lat, yaw: Math.atan2(tx, tz) };
  }

  /** Trazada ideal: pasa a unos metros de cada boya por el lado correcto. */
  lineLat(s, gap = 5) {
    s = ((s % this.length) + this.length) % this.length;
    const B = this.buoys, n = B.length;
    let i = B.findIndex((b) => b.s > s);
    if (i < 0) i = 0;
    const b = B[i], a = B[(i - 1 + n) % n];
    const span = (b.s - a.s + this.length) % this.length;
    const t = ((s - a.s + this.length) % this.length) / span;
    return lerp(a.lat + a.side * gap, b.lat + b.side * gap, smoothstep(0.08, 0.92, t));
  }

  /** Índice más cercano buscando solo alrededor de `from`: impide saltar a otro tramo. */
  project(x, z, from) {
    const D = (i) => {
      const p = this.pts[((i % this.n) + this.n) % this.n];
      return (p.x - x) ** 2 + (p.z - z) ** 2;
    };
    let i = Math.round(from), d = D(i);
    for (let k = 0; k < 12; k++) {
      const a = D(i - 1), b = D(i + 1);
      if (a < d && a <= b) (d = a), i--;
      else if (b < d) (d = b), i++;
      else break;
    }
    const p = this.pts[((i % this.n) + this.n) % this.n];
    const ox = x - p.x, oz = z - p.z;
    return { i, along: ox * p.tx + oz * p.tz, lat: -ox * p.tz + oz * p.tx, tx: p.tx, tz: p.tz };
  }

  #buildDistanceField() {
    const c = 5, x0 = -620, z0 = -520, nx = 249, nz = 209;
    const f = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        let d = 1e9;
        const x = x0 + i * c, z = z0 + j * c;
        for (let k = 0; k < this.n; k += 2) {
          const p = this.pts[k], q = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (q < d) d = q;
        }
        f[j * nx + i] = Math.sqrt(d);
      }
    this.field = { c, x0, z0, nx, nz, f };
  }

  /** Distancia al eje del circuito (campo precalculado, interpolado). */
  distance(x, z) {
    const { c, x0, z0, nx, nz, f } = this.field;
    const gx = clamp((x - x0) / c, 0, nx - 1.001), gz = clamp((z - z0) / c, 0, nz - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, k = j * nx + i;
    return lerp(lerp(f[k], f[k + 1], u), lerp(f[k + nx], f[k + nx + 1], u), v);
  }

  /** Dentro del bucle (isla) o fuera. */
  inside(x, z) {
    let c = false;
    for (let i = 0, j = Math.floor((this.n - 1) / 8) * 8; i < this.n; j = i, i += 8) {
      const a = this.pts[i], b = this.pts[j];
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
    }
    return c;
  }

  /** Altura del terreno en metros; negativa = bajo el agua. La costa empieza pasado WALL. */
  ground(x, z) {
    const d = this.distance(x, z) - WALL - 1;
    const isle = this.inside(x, z);
    // Fuera del bucle, el norte queda abierto al mar.
    const open = isle ? 1 : smoothstep(-70, 40, z + (Math.abs(x) - 300) * 0.25);
    if (d < 0) return lerp(-9, Math.max(-9, d * 0.35 - 0.2), open);
    const n = fbm(x * 0.014 + 5, z * 0.014 + 9, 5);
    const ridge = Math.abs(fbm(x * 0.03, z * 0.03, 4) - 0.5) * 2;
    const beach = Math.min(d, 9) * 0.13;
    const rise = smoothstep(7, isle ? 60 : 130, d - (n - 0.5) * 22);
    const top = isle ? 34 : 62;
    const h = beach + rise * top * (0.25 + n * 1.1) + rise * ridge * 9;
    return lerp(-9, h, open);
  }
}
