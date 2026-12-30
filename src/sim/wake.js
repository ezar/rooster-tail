/**
 * Estelas: ecuación de ondas 2D en una rejilla que sigue al jugador.
 * Direccionamiento toroidal: la celda (i,j) del mundo vive en (i mod N, j mod N),
 * así la ventana se desplaza sin copiar datos y la textura se muestrea con repetición.
 */
export const WAKE_N = 320;
export const WAKE_CELL = 0.5;
const SPEED = 4.2;
const DAMP = 0.55;
const VISC = 0.12;
const mod = (a, n) => ((a % n) + n) % n;

export class Wake {
  constructor() {
    const n = WAKE_N;
    this.h = new Float32Array(n * n);
    this.v = new Float32Array(n * n);
    this.foam = new Float32Array(n * n);
    this.ci = 0; // celda del mundo en la esquina de la ventana
    this.cj = 0;
  }

  reset(x, z) {
    this.h.fill(0);
    this.v.fill(0);
    this.foam.fill(0);
    this.ci = Math.round(x / WAKE_CELL) - WAKE_N / 2;
    this.cj = Math.round(z / WAKE_CELL) - WAKE_N / 2;
  }

  #clearCol(i) {
    i = mod(i, WAKE_N);
    for (let j = 0; j < WAKE_N; j++) {
      const k = j * WAKE_N + i;
      this.h[k] = this.v[k] = this.foam[k] = 0;
    }
  }
  #clearRow(j) {
    const o = mod(j, WAKE_N) * WAKE_N;
    this.h.fill(0, o, o + WAKE_N);
    this.v.fill(0, o, o + WAKE_N);
    this.foam.fill(0, o, o + WAKE_N);
  }

  recenter(x, z) {
    const ni = Math.round(x / WAKE_CELL) - WAKE_N / 2;
    const nj = Math.round(z / WAKE_CELL) - WAKE_N / 2;
    if (Math.abs(ni - this.ci) >= WAKE_N || Math.abs(nj - this.cj) >= WAKE_N) return this.reset(x, z);
    while (this.ci < ni) this.#clearCol(this.ci++);
    while (this.ci > ni) this.#clearCol(--this.ci);
    while (this.cj < nj) this.#clearRow(this.cj++);
    while (this.cj > nj) this.#clearRow(--this.cj);
  }

  inside(x, z, margin = 3) {
    const i = x / WAKE_CELL - this.ci, j = z / WAKE_CELL - this.cj;
    return i > margin && j > margin && i < WAKE_N - margin && j < WAKE_N - margin;
  }

  /** Impulso vertical (m/s) y espuma en un disco de radio r metros. */
  disturb(x, z, dv, foam, r) {
    if (!this.inside(x, z, 3 + r / WAKE_CELL)) return;
    const ci = x / WAKE_CELL, cj = z / WAKE_CELL, rc = r / WAKE_CELL;
    for (let j = Math.ceil(cj - rc); j <= cj + rc; j++) {
      for (let i = Math.ceil(ci - rc); i <= ci + rc; i++) {
        const d2 = ((i - ci) ** 2 + (j - cj) ** 2) / (rc * rc);
        if (d2 >= 1) continue;
        const f = (1 - d2) ** 2;
        const k = mod(j, WAKE_N) * WAKE_N + mod(i, WAKE_N);
        this.v[k] += dv * f;
        if (foam) this.foam[k] = Math.min(1, this.foam[k] + foam * f);
      }
    }
  }

  step(dt) {
    const n = WAKE_N, { h, v, foam } = this;
    const c = ((SPEED * SPEED) / (WAKE_CELL * WAKE_CELL)) * dt;
    const damp = Math.exp(-DAMP * dt), fd = Math.exp(-0.2 * dt);
    // Los bordes de la matriz se tratan aparte: el bucle interior queda sin saltos.
    for (let j = 0; j < n; j++) {
      const o = j * n, u = (j === 0 ? n - 1 : j - 1) * n, d = (j === n - 1 ? 0 : j + 1) * n, e = n - 1;
      v[o] = (v[o] + c * (h[o + e] + h[o + 1] + h[u] + h[d] - 4 * h[o])) * damp;
      let l = h[o], m = h[o + 1];
      for (let i = 1; i < e; i++) {
        const r = h[o + i + 1];
        v[o + i] = (v[o + i] + c * (l + r + h[u + i] + h[d + i] - 4 * m)) * damp;
        l = m;
        m = r;
      }
      v[o + e] = (v[o + e] + c * (h[o + e - 1] + h[o] + h[u + e] + h[d + e] - 4 * h[o + e])) * damp;
    }
    // Viscosidad ligera: elimina el ruido a escala de celda.
    const q = VISC * 0.5, q2 = 1 - 2 * q;
    for (let j = 0; j < n; j++) {
      const o = j * n, u = (j === 0 ? n - 1 : j - 1) * n;
      let l = v[o + n - 1];
      for (let i = 0; i < n; i++) {
        const k = o + i;
        l = v[k] * q2 + q * (v[u + i] + l);
        v[k] = l;
        h[k] += l * dt;
        foam[k] *= fd;
      }
    }
    // Costura de la ventana toroidal: evita que las ondas reaparezcan por el lado opuesto.
    for (let b = -1; b <= 1; b++) {
      this.#clearCol(this.ci + b);
      this.#clearRow(this.cj + b);
    }
  }

  height(x, z) {
    if (!this.inside(x, z)) return 0;
    const gx = x / WAKE_CELL, gz = z / WAKE_CELL;
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const i0 = mod(i, WAKE_N), i1 = (i0 + 1) % WAKE_N, j0 = mod(j, WAKE_N) * WAKE_N, j1 = mod(j + 1, WAKE_N) * WAKE_N;
    const h = this.h;
    return (h[j0 + i0] * (1 - fx) + h[j0 + i1] * fx) * (1 - fz) + (h[j1 + i0] * (1 - fx) + h[j1 + i1] * fx) * fz;
  }
}
