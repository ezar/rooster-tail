import { HALF_WIDTH } from '../sim/track.js';
import { fbm, rng } from '../sim/util.js';

/** Dónde va cada cosa del paisaje. Sin Three.js: lo usan el juego y tools/export-scene.mjs, que hornea la luz en Blender. */
export function placement(track) {
  const out = { pine0: [], pine1: [], bush: [], rock0: [], rock1: [], rock2: [], house0: [], house1: [], house2: [], church: [], parasol: [], jetty: [], llaut: [], lighthouse: [], sailboat: [] };
  const put = (k, x, y, z, yaw, s = 1, tint = 0, tilt = 0) => out[k].push({ x, y, z, yaw, s, tint, tilt });
  const slope = (x, z) => Math.hypot(track.ground(x + 3, z) - track.ground(x - 3, z), track.ground(x, z + 3) - track.ground(x, z - 3)) / 6;

  // Pueblo en la ladera sur
  const r = rng(21), H = [];
  for (let t = 0; t < 2500 && H.length < 48; t++) {
    const x = -260 + r() * 460, z = 215 + r() * 150, y = track.ground(x, z), q = r(), turn = (r() - 0.5) * 0.5;
    if (y < 2.4 || y > 36 || track.inside(x, z) || slope(x, z) > 0.75) continue;
    if (H.some((h) => Math.hypot(h.x - x, h.z - z) < (H.length ? 11.5 : 0))) continue;
    H.push({ x, z });
    const low = Math.min(...[[-4, -4], [4, -4], [-4, 4], [4, 4]].map(([a, b]) => track.ground(x + a, z + b)));
    // El frente mira a la bahía (-z)
    put(H.length === 9 ? 'church' : `house${Math.floor(q * 3)}`, x, Math.max(low + 0.6, y - 1.6), z, turn, 0.92 + r() * 0.2, Math.floor(r() * 5));
  }
  const free = (x, z, d) => H.every((h) => Math.hypot(h.x - x, h.z - z) > d);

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
  // Nada puede invadir el canal
  for (const k in out) if (k !== 'sailboat') out[k] = out[k].filter((o) => track.distance(o.x, o.z) > HALF_WIDTH + 4);
  return out;
}
