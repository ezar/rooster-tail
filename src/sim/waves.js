import { smoothstep } from './util.js';

/**
 * Oleaje analítico. ÚNICA fuente de verdad: la física lo evalúa aquí y el
 * shader del agua (gfx/water.js) construye la misma fórmula a partir de `waves`.
 *
 * Cada ola: h = A * (s + SHARP * (s² - 1/2)), con s = sin(k·(d·p) - w t + φ).
 * El término cuadrático afila las crestas y aplana los valles.
 */
export const SHARP = 0.28;
const G = 9.81;
export const wave = (len, amp, dx, dz, phase, swell) => {
  const n = Math.hypot(dx, dz);
  const k = (2 * Math.PI) / len;
  return { amp, k, dx: dx / n, dz: dz / n, om: Math.sqrt(G * k), phase, swell };
};
// swell = 1: mar de fondo (solo zona abierta). swell = 0: rizado presente en todo el circuito.

/** El mar de un circuito. La zona abierta va de `calm` (abrigo) a `full` (oleaje pleno) a lo largo de `dir`. */
export class Sea {
  constructor({ waves, dir, calm, full, min }) {
    Object.assign(this, { waves, dir, calm, full, min });
  }

  mask(x, z) {
    return this.min + (1 - this.min) * smoothstep(0, 1, (this.calm - x * this.dir[0] - z * this.dir[1]) / (this.calm - this.full));
  }

  height(x, z, t) {
    const W = this.waves, m = this.mask(x, z);
    let h = 0;
    for (let i = 0; i < W.length; i++) {
      const v = W[i];
      const s = Math.sin(v.k * (v.dx * x + v.dz * z) - v.om * t + v.phase);
      h += v.amp * (v.swell ? m : 1) * (s + SHARP * (s * s - 0.5));
    }
    return h;
  }

  /** Pendiente (dh/dx, dh/dz). Se ignora la derivada de la máscara, que es despreciable. */
  grad(x, z, t, out) {
    const W = this.waves, m = this.mask(x, z);
    let gx = 0, gz = 0;
    for (let i = 0; i < W.length; i++) {
      const v = W[i];
      const p = v.k * (v.dx * x + v.dz * z) - v.om * t + v.phase;
      const d = v.amp * (v.swell ? m : 1) * v.k * Math.cos(p) * (1 + 2 * SHARP * Math.sin(p));
      gx += d * v.dx;
      gz += d * v.dz;
    }
    out.x = gx;
    out.z = gz;
    return out;
  }

  /** Velocidad horizontal del agua en superficie (movimiento orbital): a favor en la cresta, en contra en el valle. */
  flow(x, z, t, out) {
    const W = this.waves, m = this.mask(x, z);
    let fx = 0, fz = 0;
    for (let i = 0; i < 6; i++) { // el rizado más corto no arrastra un casco de tres metros
      const v = W[i];
      const u = v.amp * (v.swell ? m : 1) * v.om * Math.sin(v.k * (v.dx * x + v.dz * z) - v.om * t + v.phase);
      fx += u * v.dx;
      fz += u * v.dz;
    }
    out.x = fx;
    out.z = fz;
    return out;
  }
}
