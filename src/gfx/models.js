import * as THREE from 'three/webgpu';
import pilotBin from '../../assets/piloto.bin?inline';
import pilotAo from '../../assets/piloto-ao.webp?inline';
import pilotMask from '../../assets/piloto-mask.webp?inline';
import pilotFine from '../../assets/piloto-relieve.webp?inline';
import aBin from '../../assets/agil.bin?inline';
import aAo from '../../assets/agil-ao.webp?inline';
import aMask from '../../assets/agil-mask.webp?inline';
import aFine from '../../assets/agil-relieve.webp?inline';
import eBin from '../../assets/equilibrada.bin?inline';
import eAo from '../../assets/equilibrada-ao.webp?inline';
import eMask from '../../assets/equilibrada-mask.webp?inline';
import eFine from '../../assets/equilibrada-relieve.webp?inline';
import rBin from '../../assets/rapida.bin?inline';
import rAo from '../../assets/rapida-ao.webp?inline';
import rMask from '../../assets/rapida-mask.webp?inline';
import rFine from '../../assets/rapida-relieve.webp?inline';

import splash from '../../assets/chorro.webp?inline';
import { rng } from '../sim/util.js';

const SOURCES = { agil: [aBin, aAo, aMask, aFine], equilibrada: [eBin, eAo, eMask, eFine], rapida: [rBin, rAo, rMask, rFine], piloto: [pilotBin, pilotAo, pilotMask, pilotFine] };

/** Acabado por material: color base, rugosidad, metal, barniz y tinte (0 fijo · 1 principal · 2 contraste · 3 neopreno). */
const FINISH = {
  paint_main: ['#ffffff', 0.3, 0.12, 1, 1], paint_accent: ['#ffffff', 0.32, 0.05, 1, 2],
  body_dark: ['#17181b', 0.42, 0, 0.5, 0], gelcoat: ['#15161a', 0.26, 0, 1, 0], rubber: ['#111112', 0.8, 0, 0, 0],
  vinyl: ['#1b1b1e', 0.58, 0, 0.12, 0], vinyl_accent: ['#ffffff', 0.55, 0, 0.12, 1], metal: ['#b9bcc2', 0.27, 1, 0, 0],
  black_metal: ['#1b1b1e', 0.38, 0.7, 0, 0], deckmat: ['#242428', 0.92, 0, 0, 0], screen: ['#07090d', 0.06, 0.3, 1, 0], lamp: ['#fff6e2', 0.15, 0, 1, 0],
  suit: ['#ffffff', 0.55, 0, 0.15, 3], vest: ['#ffffff', 0.62, 0, 0.08, 2], webbing: ['#141416', 0.75, 0, 0, 0], glove: ['#141416', 0.65, 0, 0.1, 0],
  boot: ['#17171a', 0.5, 0, 0.2, 0], sole: ['#8d8d8d', 0.85, 0, 0, 0], helmet: ['#ffffff', 0.22, 0.08, 1, 1], helmet_dark: ['#0c0c0e', 0.6, 0, 0, 0], visor: ['#2a2136', 0.05, 1, 1, 0],
};

export const bytes = (url) => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));

export async function image(url, size, tall = size) {
  const bmp = await createImageBitmap(new Blob([bytes(url)], { type: 'image/webp' }), size ? { resizeWidth: size, resizeHeight: tall, resizeQuality: 'high' } : undefined);
  const t = new THREE.Texture(bmp);
  t.flipY = false;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function parse(url) {
  const b = bytes(url).buffer, n = new DataView(b).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
  let o = 4 + n;
  const take = (T, count) => {
    const a = new T(b, o, count);
    o += Math.ceil(a.byteLength / 4) * 4;
    return a;
  };
  const c = new THREE.Color();
  const finish = head.mats.map((m) => {
    const f = FINISH[m];
    if (!f) throw new Error(`Material sin acabado: ${m}`);
    c.set(f[0]);
    return { rgb: [c.r, c.g, c.b], pbr: f.slice(1) };
  });
  const lods = head.lods.map(({ verts, tris, bars }) => {
    const p = take(Uint16Array, verts * 4), nr = take(Int8Array, verts * 4), uv = take(Uint16Array, verts * 2), mat = take(Uint8Array, verts * 4);
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(verts * 3), rgb = new Float32Array(verts * 3), pbr = new Float32Array(verts * 4), tuv = new Float32Array(verts * 2);
    for (let i = 0; i < verts; i++) {
      for (let k = 0; k < 3; k++) pos[i * 3 + k] = head.lo[k] + (p[i * 4 + k] / 65535) * head.ext[k];
      tuv[i * 2] = uv[i * 2] / 65535;
      tuv[i * 2 + 1] = 1 - uv[i * 2 + 1] / 65535;
      const f = finish[mat[i * 4]];
      rgb.set(f.rgb, i * 3);
      pbr.set(f.pbr, i * 4);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(tuv, 2));
    g.setAttribute('base', new THREE.BufferAttribute(rgb, 3));
    g.setAttribute('pbr', new THREE.BufferAttribute(pbr, 4));
    if (head.bones) {
      g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint16Array.from(take(Uint8Array, verts * 4)), 4));
      const w = Float32Array.from(take(Uint8Array, verts * 4), (v) => v / 255);
      for (let i = 0; i < w.length; i += 4) {
        const s = w[i] + w[i + 1] + w[i + 2] + w[i + 3];
        for (let k = 0; k < 4; k++) w[i + k] /= s;
      }
      g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    }
    const idx = take(Uint16Array, tris * 3), cut = (tris - bars) * 3;
    g.setIndex(new THREE.BufferAttribute(idx.slice(0, cut), 1));
    g.computeBoundingSphere();
    let bar = null;
    if (bars) {
      bar = g.clone();
      for (const k in g.attributes) bar.setAttribute(k, g.attributes[k]);
      bar.setIndex(new THREE.BufferAttribute(idx.slice(cut), 1));
    }
    return { body: g, bar };
  });
  return { lods, bones: head.bones, rest: head.rest };
}

/** Carga los cuatro modelos hechos en Blender. En equipos modestos reduce las texturas. */
export async function loadModels(light = false) {
  const out = {};
  await Promise.all(Object.entries(SOURCES).map(async ([id, [bin, ao, mask, fine]]) => {
    const [a, m, f] = await Promise.all([image(ao, light ? 512 : 0), image(mask, light ? 1024 : 0), image(fine, light ? 1536 : 0, 768)]);
    out[id] = { ...parse(bin), ao: a, mask: m, fine: f };
  }));
  out.beads = beads();
  out.spray = await image(splash, light ? 1536 : 0, 512);
  return out;
}

/** Gotas posadas sobre la pintura: pendiente (RG) y silueta (B), en un azulejo que se repite. */
function beads(n = 256) {
  const r = rng(77), d = new Uint8Array(n * n * 4).fill(128);
  for (let k = 0; k < n * n; k++) (d[k * 4 + 2] = 0), (d[k * 4 + 3] = 255);
  for (let q = 0; q < 330; q++) {
    const x = r() * n, y = r() * n, R = 1.6 + r() ** 3 * 8.5, sx = 1 + (r() - 0.5) * 0.4;
    for (let j = Math.floor(y - R - 1); j <= y + R + 1; j++) for (let i = Math.floor(x - R - 1); i <= x + R + 1; i++) {
      const u = ((i - x) / R) * sx, v = (j - y) / R / sx, l = Math.hypot(u, v);
      if (l >= 1) continue;
      const k = ((((j % n) + n) % n) * n + (((i % n) + n) % n)) * 4, s = Math.min(1, l * 1.5) * 127;
      d[k] = 128 + (u / (l + 1e-6)) * s;
      d[k + 1] = 128 + (v / (l + 1e-6)) * s;
      d[k + 2] = 255 * Math.min(1, (1 - l) * R);
    }
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
