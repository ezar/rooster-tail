import { smoothstep } from './util.js';

/**
 * Oleaje analítico. ÚNICA fuente de verdad: la física lo evalúa aquí y el
 * shader del agua (gfx/water.js) construye la misma fórmula a partir de WAVES.
 *
 * Cada ola: h = A * (s + SHARP * (s² - 1/2)), con s = sin(k·(d·p) - w t + φ).
 * El término cuadrático afila las crestas y aplana los valles.
 */
export const SHARP = 0.28;
const G = 9.81;
const w = (len, amp, dx, dz, phase, swell) => {
  const n = Math.hypot(dx, dz);
  const k = (2 * Math.PI) / len;
  return { amp, k, dx: dx / n, dz: dz / n, om: Math.sqrt(G * k), phase, swell };
};
// swell = 1: mar de fondo (solo zona abierta). swell = 0: rizado presente en todo el circuito.
export const WAVES = [
  // Tres trenes de longitud parecida: al sumarse forman series, con olas grandes y calmas entre ellas.
  w(46, 0.76, -0.85, 0.52, 0.0, 1),
  w(38, 0.4, -0.95, 0.3, 2.4, 1),
  w(31, 0.42, -0.6, 0.8, 1.7, 1),
  w(24, 0.16, -0.2, 0.98, 2.1, 0),
  w(15, 0.11, -0.95, 0.3, 4.2, 0),
  w(9.5, 0.055, 0.5, 0.86, 0.6, 0),
  w(6.3, 0.03, -0.7, -0.7, 3.3, 0),
  w(4.1, 0.016, -0.99, 0.1, 5.1, 0),
];

/** Zona de mar abierto: de z = SWELL_Z0 (calma) a SWELL_Z1 (plena). */
export const SWELL_Z0 = 80;
export const SWELL_Z1 = -110;
export const SWELL_MIN = 0.16;
export const swellMask = (z) => SWELL_MIN + (1 - SWELL_MIN) * smoothstep(0, 1, (SWELL_Z0 - z) / (SWELL_Z0 - SWELL_Z1));

export function waveHeight(x, z, t) {
  const m = swellMask(z);
  let h = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const v = WAVES[i];
    const s = Math.sin(v.k * (v.dx * x + v.dz * z) - v.om * t + v.phase);
    h += v.amp * (v.swell ? m : 1) * (s + SHARP * (s * s - 0.5));
  }
  return h;
}

/** Pendiente (dh/dx, dh/dz). Se ignora la derivada de la máscara, que es despreciable. */
export function waveGrad(x, z, t, out) {
  const m = swellMask(z);
  let gx = 0, gz = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const v = WAVES[i];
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
export function waveFlow(x, z, t, out) {
  const m = swellMask(z);
  let fx = 0, fz = 0;
  for (let i = 0; i < 6; i++) { // el rizado más corto no arrastra un casco de tres metros
    const v = WAVES[i];
    const u = v.amp * (v.swell ? m : 1) * v.om * Math.sin(v.k * (v.dx * x + v.dz * z) - v.om * t + v.phase);
    fx += u * v.dx;
    fz += u * v.dz;
  }
  out.x = fx;
  out.z = fz;
  return out;
}
