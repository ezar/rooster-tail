import { clamp, fbm, lerp, smoothstep } from '../sim/util.js';

const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Atardecer: horizonte encendido hacia el sol y nubes altas. */
function sunset(x, y, z, S) {
  const ce = Math.hypot(x, z), up = Math.abs(y);
  const flat = (x * S.x + z * S.z) / (Math.hypot(S.x, S.z) * Math.max(ce, 1e-3));
  const near = Math.pow(clamp(flat * 0.5 + 0.5, 0, 1), 2.2);
  const mu = clamp(x * S.x + up * S.y + z * S.z, -1, 1);
  const horizon = mix([0.5, 0.36, 0.46], [1.55, 0.66, 0.28], near);
  const mid = mix([0.24, 0.27, 0.5], [0.72, 0.42, 0.42], near);
  let c = mix(horizon, mid, smoothstep(0, 0.24, up));
  c = mix(c, [0.075, 0.16, 0.36], smoothstep(0.1, 0.8, up));
  const halo = Math.pow(Math.max(mu, 0), 60) * 1.5 + Math.pow(Math.max(mu, 0), 9) * 0.3;
  c = [c[0] + halo, c[1] + halo * 0.55, c[2] + halo * 0.24];
  if (y > 0.015) {
    const k = 1 / (y + 0.1), px = x * k, pz = z * k;
    const warp = fbm(px * 0.5 + 3, pz * 0.5, 3);
    const n = fbm(px * 0.42 + warp * 1.3 + 11, pz * 1.05 + warp + 4, 6);
    const cover = smoothstep(0.5, 0.74, n) * smoothstep(0.015, 0.12, y) * (1 - 0.45 * smoothstep(0.5, 1, y));
    if (cover > 0) {
      const thick = smoothstep(0.56, 0.84, n);
      const lit = mix([0.78, 0.5, 0.52], [2.1, 0.92, 0.42], near);
      const shade = mix([0.24, 0.22, 0.36], [0.5, 0.25, 0.3], near);
      c = mix(c, mix(lit, shade, thick), cover * 0.85);
    }
  }
  if (y < 0) c = mix(c, [0.05, 0.1, 0.14], smoothstep(0, 0.35, -y));
  return c;
}

/** Temporal: techo de nubes bajo, un claro frío sobre el horizonte y cortinas de lluvia. */
function gale(x, y, z, S) {
  const ce = Math.max(Math.hypot(x, z), 1e-3), up = Math.abs(y);
  const flat = (x * S.x + z * S.z) / (Math.hypot(S.x, S.z) * ce);
  const near = Math.pow(clamp(flat * 0.5 + 0.5, 0, 1), 5);
  const k = 1 / (up + 0.13), px = x * k, pz = z * k;
  const warp = fbm(px * 0.45 + 7, pz * 0.45 + 2, 4);
  const n = fbm(px * 0.5 + warp * 1.9 + 3, pz * 0.8 + warp * 1.4 + 8, 6), fine = fbm(px * 2.1 + warp * 2, pz * 2.6 + 5, 5);
  // Panza de las nubes: oscura donde son gruesas, algo de luz en los jirones
  const thick = smoothstep(0.36, 0.66, n * 0.8 + fine * 0.2);
  let c = mix([0.235, 0.29, 0.33], [0.045, 0.062, 0.085], thick);
  c = mix(c, mix([0.72, 0.72, 0.62], [0.15, 0.18, 0.2], thick), near * smoothstep(0.62, 0.1, up) * 0.85);
  // Claro bajo las nubes, con el borde roto
  const edge = 0.1 + near * 0.13 + (warp - 0.5) * 0.16;
  const gap = smoothstep(edge + 0.07, edge - 0.05, up);
  c = mix(c, mix([0.24, 0.3, 0.33], [1.15, 1.1, 0.86], near), gap * (0.55 + near * 0.45));
  // Cortinas de lluvia que cuelgan de la nube
  const az = Math.atan2(x, z), veil = smoothstep(0.5, 0.72, fbm(az * 2.3 + 20, 3.1, 3)) * smoothstep(0.34, 0.08, up);
  const streak = fbm(az * 26 + up * 7, up * 1.4, 3);
  c = mix(c, [0.12, 0.155, 0.18], veil * (0.45 + streak * 0.6) * (1 - near * 0.55));
  if (y < 0) c = mix(c, [0.05, 0.075, 0.085], smoothstep(0, 0.35, -y));
  return c;
}

/** Noche de luna: añil profundo, halo de luna, nubes finas plateadas y el resplandor del pueblo en el horizonte. Las estrellas van aparte (gfx/sky.js). */
function moonlit(x, y, z, S) {
  const up = Math.abs(y), mu = clamp(x * S.x + up * S.y + z * S.z, -1, 1), m = Math.max(mu, 0);
  let c = mix([0.052, 0.082, 0.135], [0.012, 0.024, 0.06], smoothstep(0, 0.42, up));
  const halo = Math.pow(m, 700) * 1.1 + Math.pow(m, 60) * 0.16 + Math.pow(m, 6) * 0.05;
  c = [c[0] + halo * 0.72, c[1] + halo * 0.86, c[2] + halo];
  // Luz del pueblo en la bruma, por el sur y el este
  const az = clamp((x * 0.45 + z * 0.89) / Math.max(Math.hypot(x, z), 1e-3), 0, 1), town = Math.pow(az, 1.6) * smoothstep(0.3, 0, up);
  c = [c[0] + town * 0.085, c[1] + town * 0.05, c[2] + town * 0.022];
  if (y > 0.015) {
    const k = 1 / (y + 0.12), px = x * k, pz = z * k, warp = fbm(px * 0.4 + 31, pz * 0.4 + 5, 3);
    const n = fbm(px * 0.34 + warp * 1.5 + 2, pz * 0.8 + warp + 19, 6);
    const cover = smoothstep(0.5, 0.76, n) * smoothstep(0.015, 0.14, y) * 0.8;
    const near = Math.pow(m, 5), lit = mix([0.05, 0.068, 0.105], [0.27, 0.33, 0.43], near), shade = mix([0.022, 0.032, 0.06], [0.075, 0.1, 0.15], near);
    c = mix(c, mix(lit, shade, smoothstep(0.58, 0.84, n)), cover);
  }
  if (y < 0) c = mix(c, [0.006, 0.014, 0.026], smoothstep(0, 0.35, -y));
  return c;
}

/** Luz y color de cada circuito. Sin Three.js: tools/ y Blender leen de aquí el mismo sol. */
export const MOODS = {
  cala: {
    sun: [-0.5, 0.155, -1], sky: sunset, disc: 1, exposure: 0.95, env: 1.05, fog: 0.00085,
    key: ['#ffb27a', 4.2], fill: ['#b9c6f2', 1.9], bounce: ['#c9b6d6', '#2f7f86', 0.55], rays: [1, 0.78, 0.52], lamps: 2.4, soak: 0, clouds: 0,
    leaf: [1.5, 0.85, 0.3], spray: [[0.4, 0.4, 0.52], [1.5, 0.9, 0.56]],
    water: {
      deep: [0.006, 0.052, 0.078], shallow: [0.018, 0.2, 0.215], sss: [0.03, 0.34, 0.27], glint: [1, 0.58, 0.27], bedAmb: [0.52, 0.5, 0.52], bedSun: [0.3, 0.17, 0.08], caustic: [0.75, 0.5, 0.3],
      foamSun: [1.7, 0.98, 0.56], foamAmb: [0.42, 0.42, 0.52], air: [0.02, 0.13, 0.12], caps: [0.62, 1.5, 0.5], streaks: 0, rough: 1, gusts: [0.3, 1.25], sun: 5,
    },
    rain: 0,
  },
  trueno: {
    sun: [-0.74, 0.34, -0.67], sky: gale, disc: 0, exposure: 1.02, env: 1.25, fog: 0.0019,
    key: ['#e9ecd6', 2.3], fill: ['#a9bccb', 1.15], bounce: ['#9fb0bb', '#2c4a4a', 0.75], rays: [0.4, 0.43, 0.39], lamps: 5, soak: 1, clouds: 1,
    leaf: [0.6, 0.62, 0.35], spray: [[0.4, 0.46, 0.5], [0.5, 0.53, 0.48]],
    water: {
      deep: [0.008, 0.034, 0.038], shallow: [0.035, 0.115, 0.1], sss: [0.04, 0.2, 0.16], glint: [0.42, 0.42, 0.36], bedAmb: [0.36, 0.4, 0.4], bedSun: [0.2, 0.2, 0.15], caustic: [0.1, 0.1, 0.08],
      foamSun: [0.5, 0.51, 0.45], foamAmb: [0.34, 0.39, 0.42], air: [0.03, 0.1, 0.085], caps: [1.0, 2.7, 0.8], streaks: 1, rough: 2.1, gusts: [0.55, 1.05], sun: 1.6,
    },
    rain: 1,
  },
  luna: {
    sun: [-0.9, 0.33, -0.44], sky: moonlit, disc: 0, exposure: 1.3, env: 1.7, fog: 0.0006,
    key: ['#a9c4ff', 0.95], fill: ['#8fa9e0', 0.42], bounce: ['#5f78ad', '#3a3034', 0.3], rays: [0.3, 0.36, 0.46], lamps: 7, soak: 0, clouds: 0,
    leaf: [0.12, 0.17, 0.2], spray: [[0.055, 0.075, 0.115], [0.26, 0.33, 0.45]],
    water: {
      deep: [0.0015, 0.007, 0.014], shallow: [0.004, 0.024, 0.032], sss: [0.004, 0.035, 0.042], glint: [0.6, 0.75, 1], bedAmb: [0.04, 0.055, 0.08], bedSun: [0.05, 0.065, 0.09], caustic: [0.03, 0.04, 0.05],
      foamSun: [0.22, 0.28, 0.38], foamAmb: [0.042, 0.058, 0.09], air: [0.003, 0.02, 0.026], caps: [0.75, 1.5, 0.35], streaks: 0, rough: 0.72, gusts: [0.3, 1.2], sun: 0.62,
    },
    rain: 0, night: 1, lamp: [1.5, 0.82, 0.36], // color de las farolas; dónde llega su luz está horneado en luz-luna.webp (canal azul)
  },
};
