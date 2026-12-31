import { PIERS } from '../sim/courses.js';
import { HALF_WIDTH, WALL } from '../sim/track.js';
import { fbm, rng, smoothstep as smooth } from '../sim/util.js';

/** Dónde va cada cosa del paisaje. Sin Three.js: lo usan el juego y tools/export-scene.mjs, que hornea la luz en Blender. */
export function placement(track) {
  const out = { pine0: [], pine1: [], bush: [], shrub0: [], shrub1: [], tuft: [], cypress: [], olive: [], flowers: [], crag0: [], crag1: [], rock0: [], rock1: [], rock2: [],
    house0: [], house1: [], house2: [], house3: [], house4: [], house5: [], church: [], parasol: [], jetty: [], llaut: [], lighthouse: [], sailboat: [], lamp: [] };
  const put = (k, x, y, z, yaw, s = 1, tint = 0, tilt = 0) => out[k].push({ x, y, z, yaw, s, tint, tilt });
  const slope = (x, z) => Math.hypot(track.ground(x + 3, z) - track.ground(x - 3, z), track.ground(x, z + 3) - track.ground(x, z - 3)) / 6;
  // Rumbo de una pared: su lado largo, a lo ancho de la ladera
  slope.yaw = (x, z) => Math.atan2(track.ground(x + 3, z) - track.ground(x - 3, z), track.ground(x, z + 3) - track.ground(x, z - 3));
  ({ cala, trueno, luna })[track.course.id](track, put, slope);
  // Nada puede invadir el canal; los peñascos, que son grandes, ni asomarse a la zona navegable
  for (const [k, w] of [['crag0', 1.4], ['crag1', 2.5]]) out[k] = out[k].filter((o) => track.distance(o.x, o.z) > WALL - 0.5 + w * o.s && buried(track, o, k === 'crag0' ? 0.8 : 2.1));
  for (const k in out) if (k !== 'sailboat') out[k] = out[k].filter((o) => track.distance(o.x, o.z) > HALF_WIDTH + 4);
  return out;
}

/** Pueblo apretado en torno a unos centros [x, z, radio]: casas en su bancal, mirando ladera abajo, con cipreses y buganvillas. */
const CORNER = [[-4.3, -2.7], [3.2, -2.1], [2.75, -2.8], [-3.45, -3.8], [1.05, -2.6], [-5, -2.1]];
function village(track, put, slope, { seed, n, box: [x0, x1, z0, z1], hubs, church, top, low = 2.3, isle = false }) {
  const r = rng(seed), H = [];
  for (let t = 0; t < 20000 && H.length < n; t++) {
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), y = track.ground(x, z), q = r(), near = r();
    if (y < low || y > top || track.inside(x, z) !== isle || (low < 2 && track.distance(x, z) < WALL + 15) || slope(x, z) > 0.72) continue;
    if (near > Math.max(0.015, ...hubs.map(([a, b, d]) => Math.exp(-(((x - a) ** 2 + (z - b) ** 2) / (d * d)))))) continue;
    if (H.some((h) => Math.hypot(h.x - x, h.z - z) < (h.church ? 15.5 : 11.3))) continue;
    const gx = track.ground(x + 8, z) - track.ground(x - 8, z), gz = track.ground(x, z + 8) - track.ground(x, z - 8);
    const yaw = Math.atan2(gx, gz) + (r() - 0.5) * 0.3, s = 0.9 + r() * 0.16, isChurch = H.length === church;
    // Abajo, junto al agua, casas de pescadores; arriba, de todo
    const kind = y < 5.5 && q < 0.35 ? 4 : Math.floor(((q * 7.31) % 1) * 6);
    H.push({ x, y, z, yaw, church: isChurch });
    const at = (a, b) => [x + (a * Math.cos(yaw) + b * Math.sin(yaw)) * s, z + (b * Math.cos(yaw) - a * Math.sin(yaw)) * s];
    put(isChurch ? 'church' : `house${kind}`, x, y + 0.15, z, yaw, s, Math.floor(r() * 9));
    if (!isChurch && r() < 0.6) {
      const [a, b] = at(...CORNER[kind]);
      put('flowers', a, y + 0.15, b, yaw, 0.85 + r() * 0.4, r());
    }
    for (let k = r() < 0.4 ? 1 + Math.floor(r() * 2) : 0; k > 0; k--) {
      const [a, b] = at((r() < 0.5 ? -1 : 1) * (6.2 + r()), 1 + r() * 4);
      if (track.ground(a, b) > 2 && H.every((h) => Math.hypot(h.x - a, h.z - b) > 5.4)) put('cypress', a, track.ground(a, b) - 0.2, b, r() * 6.28, 0.7 + r() * 0.5, r(), 0.03);
    }
  }
  const free = (x, z, d) => H.every((h) => Math.hypot(h.x - x, h.z - z) > d);
  free.houses = H;
  return free;
}

/** Lo que viste la ladera: matas a manchas, olivos y hierba en el borde de la arena. */
function undergrowth(scatter, put, height, slope, free, away, { shrubs, olives, tufts, low, top }) {
  scatter(41, shrubs, 60000, (x, y, z, q) => {
    if (y < low || y > top || slope(x, z) > 1.15 || !free(x, z, 7) || !away(x, z, 6) || q() > smooth(0.3, 0.52, fbm(x * 0.035 + 4, z * 0.035, 3)) * (1.25 - y / top)) return false;
    // En corros de tres o cuatro: así se leen como maquia y no como lunares
    for (let k = 0; k < 4; k++) {
      const a = q() * 6.28, d = 0.8 + q() * 3.4, u = x + Math.cos(a) * d, w = z + Math.sin(a) * d;
      if (free(u, w, 6.5)) put(q() < 0.62 ? 'shrub0' : 'shrub1', u, height(u, w) - 0.08, w, q() * 6.28, 1.2 + q() ** 2 * 2.1, q(), 0.25);
    }
    return true;
  });
  scatter(43, olives, 30000, (x, y, z, q) => {
    if (y < low + 1 || y > 26 || slope(x, z) > 0.6 || !free(x, z, 7.5) || !away(x, z, 9) || fbm(x * 0.018 + 9, z * 0.018 + 2, 2) < 0.5) return false;
    put('olive', x, y - 0.15, z, q() * 6.28, 0.85 + q() * 0.6, q(), 0.08);
    return true;
  });
  scatter(47, tufts, 60000, (x, y, z, q) => {
    if (y < 1 || y > 3.2 || !free(x, z, 7) || q() > smooth(0.4, 0.62, fbm(x * 0.06, z * 0.06 + 3, 2))) return false;
    put('tuft', x, y, z, q() * 6.28, 0.7 + q() * 0.8, q(), 0.1);
    return true;
  });
}

/** ¿Queda enterrada toda la base del peñasco? Si no, asomaría en el aire por un extremo. */
export const buried = (track, o, half) => [[-half, 0.7], [half, 0.7], [-half, -0.7], [half, -0.7], [0, 0.7], [0, -0.7]].every(([a, b]) =>
  track.ground(o.x + (a * Math.cos(o.yaw) + b * Math.sin(o.yaw)) * o.s, o.z + (b * Math.cos(o.yaw) - a * Math.sin(o.yaw)) * o.s) > o.y - o.s * 0.25);

/** Peñascos: paredes en lo empinado y farallones al pie del agua. */
function cliffs(scatter, put, slope, free, away, { walls, stacks }) {
  scatter(51, walls, 60000, (x, y, z, q) => {
    if (y < 3 || y > 30 || slope(x, z) < 0.8 || !free(x, z, 13) || !away(x, z, 10)) return false;
    const s = 3 + q() * 4;
    put('crag1', x, y - s * 0.5, z, slope.yaw(x, z) + (q() - 0.5) * 0.5, s, q(), 0.14);
    return true;
  });
  scatter(53, stacks, 90000, (x, y, z, q) => {
    if (y < -1.3 || y > 1.3 || !free(x, z, 22) || fbm(x * 0.012 + 2, z * 0.012 + 6, 2) < 0.52) return false;
    const s = 1.6 + q() ** 2 * 4;
    put(q() < 0.35 ? 'crag0' : 'crag1', x, y - s * 0.42, z, q() * 6.28, s, q(), 0.2);
    return true;
  });
}

function cala(track, put, slope) {
  // Pueblo en la ladera sur, en torno a los dos embarcaderos
  const free = village(track, put, slope, { seed: 21, n: 66, box: [-260, 200, 212, 360], hubs: [[-20, 262, 62], [92, 246, 46], [-190, 240, 34]], church: 7, top: 38 });

  // Faro en la punta de la isla
  let best = null;
  for (let x = -120; x < 200; x += 6) for (let z = -90; z < 60; z += 6) {
    const y = track.ground(x, z);
    if (track.inside(x, z) && y > 0 && (!best || y - z * 0.05 > best.v)) best = { x, y, z, v: y - z * 0.05 };
  }
  put('lighthouse', best.x, best.y - 0.4, best.z, Math.PI);

  const scatter = (seed, n, tries, fn) => {
    const q = rng(seed);
    for (let t = 0, k = 0; t < tries && k < n; t++) {
      const x = -520 + q() * 1040, z = -200 + q() * 640;
      if (fn(x, track.ground(x, z), z, q)) k++;
    }
  };
  const away = (x, z, d) => Math.hypot(x - best.x, z - best.z) > d;
  scatter(77, 330, 20000, (x, y, z, q) => {
    if (y < 2.6 || y > 42 || fbm(x * 0.02, z * 0.02, 2) < 0.44 || slope(x, z) > 0.95 || !free(x, z, 7) || !away(x, z, 9)) return false;
    put(q() < 0.55 ? 'pine0' : 'pine1', x, y - 0.25, z, q() * 6.28, 0.8 + q() * 0.75, q(), 0.12);
    return true;
  });
  scatter(5, 620, 30000, (x, y, z, q) => {
    if (y < 1.5 || y > 46 || slope(x, z) > 1.3 || !free(x, z, 6) || !away(x, z, 5) || q() > 1.25 - y / 45) return false;
    put('bush', x, y - 0.1, z, q() * 6.28, 0.6 + q() * 1.1, q(), 0.3);
    return true;
  });
  scatter(9, 210, 20000, (x, y, z, q) => {
    if (y < -0.7 || y > 1.5 || !free(x, z, 6)) return false;
    const big = q() ** 2.2;
    put(`rock${Math.floor(q() * 3)}`, x, y - 0.25 - big * 0.6, z, q() * 6.28, 0.5 + big * 4.2, q(), 0.5);
    return true;
  });
  scatter(31, 60, 20000, (x, y, z, q) => {
    if (y < 8 || slope(x, z) < 0.8 || !free(x, z, 9)) return false;
    put(`rock${Math.floor(q() * 3)}`, x, y - 1, z, q() * 6.28, 1.8 + q() * 3.4, q(), 0.6);
    return true;
  });

  const height = (x, z) => track.ground(x, z);
  undergrowth(scatter, put, height, slope, free, away, { shrubs: 1300, olives: 90, tufts: 420, low: 2.2, top: 50 });
  cliffs(scatter, put, slope, free, away, { walls: 55, stacks: 26 });

  // Playa del pueblo: sombrillas, embarcaderos y llaüts
  const shore = (x, from = 190) => {
    for (let z = from; z < 330; z += 0.5) if (track.ground(x, z) > 0.05) return z;
    return null;
  };
  const b = rng(55);
  for (let x = -120; x < 120; x += 6.5 + b() * 4) {
    const z = shore(x);
    if (z && Math.abs(x + 12) > 13 && Math.abs(x - 88) > 13) put('parasol', x, track.ground(x, z + 5) - 0.05, z + 4.5 + b() * 2.5, b() * 6.28, 1, Math.floor(b() * 4), 0.12);
  }
  for (const x of [-12, 86]) {
    const z = shore(x);
    if (!z) continue;
    put('jetty', x, 0, z + 1.5, Math.PI);
    for (const [dx, dz, yaw, k] of [[6, 3.4, 0.35, 0], [10.5, 4.2, -0.2, 1], [-7, 3.8, 0.1, 2]]) put('llaut', x + dx, track.ground(x + dx, z + dz) + 0.28, z + dz, yaw, 0.95, k, 0.16); // varados en la arena
  }
  for (const [x, z, yaw, c] of [[-220, -255, 0.6, 0], [-70, -290, 2.4, 1], [90, -205, 1.2, 2], [255, -245, 4, 1], [-400, -200, 5.2, 3], [-330, -330, 1.9, 1]]) put('sailboat', x, 0, z, yaw, 1, c);
}

function trueno(track, put, slope) {
  // Pueblo al abrigo del cabo, alrededor del puerto
  const free = village(track, put, slope, { seed: 64, n: 60, box: [70, 430, 50, 350], hubs: [[190, 255, 60], [390, 120, 55], [320, 225, 45]], church: 6, top: 36 });

  // Faro en el islote del norte, a la vista desde casi todo el circuito
  let best = null;
  for (let x = 50; x < 135; x += 3) for (let z = -195; z < -105; z += 3) {
    const y = track.ground(x, z);
    if (track.inside(x, z) && (!best || y > best.y)) best = { x, y, z };
  }
  put('lighthouse', best.x, best.y - 0.5, best.z, Math.PI * 0.75);
  const away = (x, z, d) => Math.hypot(x - best.x, z - best.z) > d;

  const scatter = (seed, n, tries, fn) => {
    const q = rng(seed);
    for (let t = 0, k = 0; t < tries && k < n; t++) {
      const x = -520 + q() * 1100, z = -420 + q() * 880;
      if (fn(x, track.ground(x, z), z, q)) k++;
    }
  };
  // Costa batida: pocos pinos y solo lejos del agua, mucha roca
  scatter(77, 230, 30000, (x, y, z, q) => {
    if (y < 7 || y > 60 || fbm(x * 0.02, z * 0.02, 2) < 0.47 || slope(x, z) > 0.95 || !free(x, z, 7) || !away(x, z, 12)) return false;
    put(q() < 0.4 ? 'pine0' : 'pine1', x, y - 0.25, z, q() * 6.28, 0.7 + q() * 0.6, q(), 0.2);
    return true;
  });
  scatter(5, 560, 40000, (x, y, z, q) => {
    if (y < 2.5 || y > 60 || slope(x, z) > 1.3 || !free(x, z, 6) || !away(x, z, 5) || q() > 1.3 - y / 60) return false;
    put('bush', x, y - 0.1, z, q() * 6.28, 0.5 + q() * 0.9, q(), 0.3);
    return true;
  });
  scatter(9, 380, 60000, (x, y, z, q) => {
    if (y < -1.4 || y > 1.8 || !free(x, z, 7)) return false;
    const big = q() ** 1.7;
    put(`rock${Math.floor(q() * 3)}`, x, y - 0.2 - big * 0.6, z, q() * 6.28, 0.7 + big * 6, q(), 0.6);
    return true;
  });
  scatter(31, 110, 40000, (x, y, z, q) => {
    if (y < 6 || slope(x, z) < 0.8 || !free(x, z, 10) || !away(x, z, 8)) return false;
    put(`rock${Math.floor(q() * 3)}`, x, y - 1, z, q() * 6.28, 2 + q() * 4.2, q(), 0.6);
    return true;
  });

  const height = (x, z) => track.ground(x, z);
  undergrowth(scatter, put, height, slope, free, away, { shrubs: 950, olives: 0, tufts: 260, low: 3.5, top: 60 });
  cliffs(scatter, put, slope, free, away, { walls: 120, stacks: 60 });

  // Puerto: embarcaderos y llaüts sacados del agua, en la orilla de fuera de la recta de salida
  for (const [f, k] of [[0.985, 0], [0.035, 1], [0.075, 2]]) {
    const s = f * track.length, a = track.at(s, 0);
    for (const side of [-1, 1]) {
      const o = track.at(s, side * WALL), ux = (o.x - a.x) / WALL, uz = (o.z - a.z) / WALL;
      if (track.inside(o.x + ux * 4, o.z + uz * 4)) continue;
      let d = 0;
      while (d < 40 && track.ground(o.x + ux * d, o.z + uz * d) < 0.05) d += 0.5;
      if (d >= 40) continue;
      const x = o.x + ux * d, z = o.z + uz * d;
      put('jetty', x + ux * 1.5, 0, z + uz * 1.5, Math.atan2(-ux, -uz));
      for (const [l, e, w, c] of [[6, 3.6, 0.35, 0], [10, 4.4, -0.2, 1], [-7, 4, 0.1, 2]]) {
        const bx = x - uz * l + ux * e, bz = z + ux * l + uz * e;
        put('llaut', bx, track.ground(bx, bz) + 0.28, bz, Math.atan2(-ux, -uz) + w, 0.95, c + k, 0.16);
      }
    }
  }
  put('sailboat', -430, 0, -240, 0.9, 1, 1);
}

/** Puerto Luna. `lamp`: tint 0 farola del paseo · 1 aplique de fachada · 2 luz verde de dique · 3 roja. La luz que dan se hornea en Blender. */
function luna(track, put, slope) {
  // La isla es el pueblo viejo, con la iglesia en lo alto; enfrente, el barrio del puerto
  const isle = village(track, put, slope, { seed: 91, n: 96, box: [-200, 230, -170, 175], hubs: [[0, 20, 80], [90, 165, 55], [-20, 172, 60], [-120, 125, 50], [150, -60, 60]], church: 3, top: 42, low: 1.6, isle: true });
  const port = village(track, put, slope, { seed: 37, n: 84, box: [-240, 420, 60, 400], hubs: [[40, 302, 65], [180, 292, 60], [312, 170, 55], [-90, 302, 55]], church: -1, top: 34, low: 1.6 });
  const free = (x, z, d) => isle(x, z, d) && port(x, z, d);

  // Faro en la punta de poniente, la primera que se dobla
  let best = null;
  for (let x = -300; x < -150; x += 3) for (let z = -170; z < -20; z += 3) {
    const y = track.ground(x, z), v = y - Math.hypot(x + 235, z + 115) * 0.12;
    if (track.inside(x, z) && y > 2 && (!best || v > best.v)) best = { x, y, z, v };
  }
  put('lighthouse', best.x, best.y - 0.5, best.z, Math.PI * 1.25);
  const away = (x, z, d) => Math.hypot(x - best.x, z - best.z) > d;

  // Paseo iluminado a los dos lados del agua
  const posts = [];
  for (let s = 0; s < track.length; s += 3) for (const side of [-1, 1]) {
    const o = track.at(s, side * WALL), a = track.at(s), ux = (o.x - a.x) / WALL, uz = (o.z - a.z) / WALL;
    let d = 2;
    while (d < 16 && track.ground(o.x + ux * d, o.z + uz * d) < 1.35) d += 0.5;
    const x = o.x + ux * (d + 1), z = o.z + uz * (d + 1), y = track.ground(x, z);
    if (d >= 16 || y > 2.4 || !free(x, z, 7.5) || !away(x, z, 30)) continue;
    // Más juntas donde hay casas; en las puntas solitarias, ninguna
    const near = Math.min(...[...isle.houses, ...port.houses].map((h) => Math.hypot(h.x - x, h.z - z)));
    if (near > 62 || posts.some((p) => Math.hypot(p.x - x, p.z - z) < (near < 30 ? 15 : 22))) continue;
    posts.push({ x, z });
    put('lamp', x, y, z, Math.atan2(-ux, -uz), 1, 0);
  }
  const q = rng(17);
  for (const h of [...isle.houses, ...port.houses]) if (h.church || q() < 0.6) { // al lado de la puerta, ladera abajo
    const f = h.church ? 6.4 : 3.6, side = h.church ? 0 : 1.7 * (q() < 0.5 ? -1 : 1);
    const x = h.x - Math.sin(h.yaw) * f + Math.cos(h.yaw) * side, z = h.z - Math.cos(h.yaw) * f - Math.sin(h.yaw) * side;
    put('lamp', x, h.y + 3.1, z, h.yaw, 1, 1);
  }

  const scatter = (seed, n, tries, fn) => {
    const r = rng(seed);
    for (let t = 0, k = 0; t < tries && k < n; t++) {
      const x = -520 + r() * 1100, z = -420 + r() * 880;
      if (fn(x, track.ground(x, z), z, r)) k++;
    }
  };
  // Escollera: bloques apretados a los dos lados de cada dique y su luz en la punta
  const b = rng(63);
  PIERS.forEach(([x0, z0, x1, z1], i) => {
    const L = Math.hypot(x1 - x0, z1 - z0), nx = (z1 - z0) / L, nz = (x0 - x1) / L;
    for (let k = 0; k < L * 1.5; k++) {
      const t = b(), e = (b() - 0.5) * 21, x = x0 + (x1 - x0) * t + nx * e, z = z0 + (z1 - z0) * t + nz * e, y = track.ground(x, z);
      if (Math.abs(e) > 3 && y > -1.8) put(`rock${Math.floor(b() * 3)}`, x, y - 0.3, z, b() * 6.28, 1.3 + b() * 1.5, b(), 0.8);
    }
    put('lamp', x1, track.ground(x1, z1), z1, 0, 1, 2 + i);
  });
  scatter(77, 240, 30000, (x, y, z, r) => {
    if (y < 3.2 || y > 52 || fbm(x * 0.02, z * 0.02, 2) < 0.45 || slope(x, z) > 0.95 || !free(x, z, 7) || !away(x, z, 10)) return false;
    put(r() < 0.5 ? 'pine0' : 'pine1', x, y - 0.25, z, r() * 6.28, 0.75 + r() * 0.7, r(), 0.12);
    return true;
  });
  scatter(5, 480, 30000, (x, y, z, r) => {
    if (y < 2.6 || y > 50 || slope(x, z) > 1.3 || !free(x, z, 6) || !away(x, z, 5)) return false;
    put('bush', x, y - 0.1, z, r() * 6.28, 0.6 + r(), r(), 0.3);
    return true;
  });
  scatter(9, 230, 40000, (x, y, z, r) => {
    if (y < -1 || y > 1.1 || !free(x, z, 7)) return false;
    const big = r() ** 2;
    put(`rock${Math.floor(r() * 3)}`, x, y - 0.2 - big * 0.6, z, r() * 6.28, 0.5 + big * 3.6, r(), 0.6);
    return true;
  });
  undergrowth(scatter, put, (x, z) => track.ground(x, z), slope, free, away, { shrubs: 850, olives: 70, tufts: 160, low: 3, top: 50 });
  cliffs(scatter, put, slope, free, away, { walls: 40, stacks: 22 });

  // Embarcaderos a lo largo del muelle, con las barcas recogidas
  for (const [x, k] of [[90, 0], [10, 1], [-70, 2]]) {
    let z = 262;
    while (z < 300 && track.ground(x, z) < 0.05) z += 0.5;
    put('jetty', x, 0, z + 1.5, Math.PI);
    for (const [dx, dz, yaw, c] of [[6, 3.4, 0.35, 0], [10.5, 4.2, -0.2, 1], [-7, 3.8, 0.1, 2]]) put('llaut', x + dx, track.ground(x + dx, z + dz) + 0.28, z + dz, yaw, 0.95, c + k, 0.16);
  }
  for (const [x, z, yaw, c] of [[-395, 175, 0.6, 0], [-430, 95, 2.4, 1], [-375, 235, 1.2, 2], [-120, -330, 4, 1], [120, -345, 5.2, 3], [-420, -290, 1.9, 0]]) put('sailboat', x, 0, z, yaw, 1, c);
}
