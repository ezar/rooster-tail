import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp } from '../sim/util.js';

const col = new THREE.Color();
/** Color por cara (no por vértice), para que las franjas tengan borde nítido. */
function paint(g, color) {
  const quads = g.userData.quads;
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count, p = g.attributes.position, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    if (typeof color === 'function') {
      const q = Math.floor(i / 6), z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
      const j = q % quads;
      col.set(color(Math.min(j, quads - 1 - j), z, y));
    } else col.set(color);
    for (let k = 0; k < 3; k++) col.toArray(a, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
/** Superficie a partir de secciones: cada una devuelve medio perfil [(x,y)…] de la quilla/borde al centro. */
function loft(zs, profile) {
  const pos = [], idx = [];
  let m = 0;
  zs.forEach((z) => {
    const h = profile(z), full = [...h.map(([x, y]) => [x, y]), ...h.slice().reverse().map(([x, y]) => [-x, y])];
    m = full.length;
    for (const [x, y] of full) pos.push(x, y, z);
  });
  for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j, b = a + 1, c = a + m, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.quads = m - 1;
  return g;
}
const keys = (z, pts) => {
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (z <= pts[i][0]) {
    const t = (z - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
    return lerp(pts[i - 1][1], pts[i][1], t * t * (3 - 2 * t));
  }
  return pts.at(-1)[1];
};
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

const SHAPES = {
  agil: { w: 0.5, len: 0.92, hood: 0.66, nose: 0.4 },
  equilibrada: { w: 0.58, len: 1, hood: 0.7, nose: 0.42 },
  rapida: { w: 0.6, len: 1.1, hood: 0.64, nose: 0.34 },
};

const gloss = new THREE.MeshPhysicalNodeMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
const matte = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide });
const visor = new THREE.MeshStandardNodeMaterial({ color: '#120c14', roughness: 0.08, metalness: 0.9 });

function hullGeometry(id, main, accent) {
  const S = SHAPES[id], L = S.len;
  const W = (z) => S.w * keys(z / L, [[-1.6, 0.86], [-0.6, 1], [0.3, 1], [1.0, 0.76], [1.5, 0.34], [1.72, 0.05]]);
  const gun = (z) => keys(z / L, [[-1.6, 0.14], [0.2, 0.17], [1.1, 0.3], [1.72, S.nose]]);
  const keel = (z) => keys(z / L, [[-1.6, -0.24], [0.5, -0.27], [1.2, -0.1], [1.72, S.nose - 0.05]]);
  const top = (z) => keys(z / L, [[-1.6, 0.2], [-1.15, 0.22], [-0.95, 0.42], [0.1, 0.46], [0.42, S.hood], [0.75, S.hood - 0.04], [1.3, 0.5], [1.72, S.nose + 0.03]]);
  const zs = range(-1.6 * L, 1.72 * L, 44);
  const hull = loft(zs, (z) => {
    const w = W(z), k = keel(z), g = gun(z);
    return [[w, g], [w * 0.97, lerp(k, g, 0.55)], [w * 0.8, lerp(k, g, 0.28)], [w * 0.42, lerp(k, g, 0.1)], [0, k]];
  });
  const rim = loft(zs, (z) => {
    const w = W(z), g = gun(z);
    return [[w * 0.98, g + 0.055], [w + 0.045, g + 0.05], [w + 0.05, g - 0.02], [w * 0.98, g - 0.03]];
  });
  // Cubierta: carenado con hombro marcado y franja de color.
  const deck = loft(zs, (z) => {
    const w = W(z), g = gun(z) + 0.045, t = top(z), n = clamp((z / L + 1.1) * 4, 0, 1);
    return [[w * 0.98, g], [lerp(w * 0.94, w * 0.72, n), lerp(g, t, 0.12)], [lerp(w * 0.9, w * 0.58, n), lerp(g, t, 0.42)], [lerp(w * 0.85, w * 0.47, n), lerp(g, t, 0.8)], [lerp(w * 0.6, w * 0.3, n), t], [0, t + 0.015]];
  });
  const glossy = [
    paint(hull, (k) => (k === 0 ? '#23252e' : '#121318')),
    // k: 0 = borda … 5 = centro de la cubierta
    paint(deck, (k, z) => {
      z /= L;
      if (z < -1.02) return '#1b1c22';
      if (k === 1) return z > 0.95 ? main : accent;
      if (k === 2 && z < 0.55) return main;
      if (k >= 4 && z > 0.62) return z > 1.3 ? '#1b1c22' : accent;
      return main;
    }),
  ];
  const cyl = (r, l, x, y, z, rx = 0, rz = 0, c = '#1a1a20') => {
    const g = new THREE.CylinderGeometry(r, r, l, 12);
    g.rotateX(rx); g.rotateZ(rz); g.translate(x, y, z);
    return paint(g, c);
  };
  const seat = loft(range(-1.02 * L, 0.22 * L, 16), (z) => {
    const u = (z / L + 1.02) / 1.24, e = Math.sin(Math.min(1, u * 5) * 1.57) * Math.sin(Math.min(1, (1 - u) * 7) * 1.57);
    const h = 0.4 + e * keys(u, [[0, 0.34], [0.3, 0.32], [0.55, 0.26], [1, 0.3]]), w = 0.17 + 0.05 * (1 - u);
    return [[w + 0.05, 0.38], [w + 0.03, lerp(0.38, h, 0.6)], [w * 0.75, h - 0.02], [0, h + 0.01]];
  });
  const mats = [
    paint(rim, '#0d0d11'),
    paint(seat, (k) => (k === 1 ? accent : '#22212a')),
    cyl(0.1, 0.3, 0, -0.08, -1.66 * L, Math.PI / 2, 0, '#3a3b45'),
    cyl(0.045, 0.34, 0, S.hood + 0.1, 0.42, -0.5),
    cyl(0.026, 0.78, 0, S.hood + 0.26, 0.34, 0, Math.PI / 2, '#8b8d98'),
    cyl(0.036, 0.16, 0.34, S.hood + 0.26, 0.34, 0, Math.PI / 2),
    cyl(0.036, 0.16, -0.34, S.hood + 0.26, 0.34, 0, Math.PI / 2),
  ];
  const dash = new THREE.BoxGeometry(0.26, 0.05, 0.2);
  dash.rotateX(0.5); dash.translate(0, S.hood + 0.13, 0.56);
  mats.push(paint(dash, '#101014'));
  for (const s of [-1, 1]) {
    const mirror = new THREE.SphereGeometry(0.075, 12, 8);
    mirror.scale(1.35, 0.8, 0.9); mirror.translate(s * S.w * 0.72, S.hood + 0.06, 0.82 * L);
    glossy.push(paint(mirror, main));
    const spons = new THREE.BoxGeometry(0.06, 0.09, 0.8);
    spons.translate(s * (S.w + 0.005), 0.0, -0.75 * L);
    mats.push(paint(spons, accent));
  }
  return { gloss: mergeGeometries(glossy), matte: mergeGeometries(mats), gripY: S.hood + 0.27 };
}

const LIMB = new THREE.CapsuleGeometry(1, 1, 5, 12);
const A = new THREE.Vector3(), B = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const v = (x, y, z) => new THREE.Vector3(x, y, z);

/** Rodilla/codo: tercer punto de dos huesos de longitud a y b, doblado hacia `pole`. */
function joint(p, q, a, b, pole, out) {
  A.subVectors(q, p);
  const d = Math.min(A.length(), (a + b) * 0.999);
  A.normalize();
  const x = (a * a - b * b + d * d) / (2 * d), y = Math.sqrt(Math.max(0, a * a - x * x));
  B.copy(pole).addScaledVector(A, -pole.dot(A)).normalize();
  return out.copy(p).addScaledVector(A, x).addScaledVector(B, y);
}

export class SkiVisual {
  constructor(id, main, accent, suit) {
    this.root = new THREE.Group();
    const g = hullGeometry(id, main, accent);
    this.gripY = g.gripY;
    const add = (geo, mat, parent = this.root) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    add(g.gloss, gloss);
    add(g.matte, matte);

    this.rider = new THREE.Group();
    this.root.add(this.rider);
    const cloth = new THREE.MeshStandardNodeMaterial({ color: suit, roughness: 0.6 });
    const vest = new THREE.MeshStandardNodeMaterial({ color: accent, roughness: 0.65 });
    const skin = new THREE.MeshStandardNodeMaterial({ color: '#b9785a', roughness: 0.6 });
    const shell = new THREE.MeshPhysicalNodeMaterial({ color: main, roughness: 0.3, clearcoat: 1 });
    this.torso = add(new THREE.CapsuleGeometry(0.2, 0.3, 6, 16), vest, this.rider);
    this.torso.scale.set(0.98, 0.95, 0.74);
    this.yoke = add(new THREE.CapsuleGeometry(0.105, 0.3, 6, 14).rotateZ(Math.PI / 2), cloth, this.rider);
    this.neck = add(LIMB, skin, this.rider);
    this.neck.userData.r = 0.06;
    this.head = new THREE.Group();
    this.rider.add(this.head);
    const helmet = add(new THREE.SphereGeometry(0.165, 24, 18), shell, this.head);
    helmet.scale.set(0.95, 1.02, 1.14);
    const vis = add(new THREE.SphereGeometry(0.168, 24, 12, -1.0 + Math.PI / 2, 2.0, 1.2, 0.62), visor, this.head);
    vis.scale.set(0.97, 1.03, 1.17);
    const chin = add(new THREE.BoxGeometry(0.15, 0.07, 0.12), shell, this.head);
    chin.position.set(0, -0.105, 0.105);
    const limb = (mat, r) => {
      const m = add(LIMB, mat, this.rider);
      m.userData.r = r;
      return m;
    };
    this.limbs = [];
    for (let s = 0; s < 2; s++) this.limbs.push({ ua: limb(cloth, 0.066), fa: limb(skin, 0.05), th: limb(cloth, 0.098), sh: limb(cloth, 0.07), ft: limb(matteDark, 0.06) });
    this.lean = this.side = this.stand = 0;
    this.fall = null;
    this.t = Math.random() * 9;
    this.pose(0, 0, 0, 0, 1);
  }

  /** Libera lo que es propio de esta moto; los materiales y la cápsula compartidos se conservan. */
  dispose() {
    for (const g of [this.root, this.rider]) g.traverse((o) => {
      if (!o.isMesh) return;
      if (o.geometry !== LIMB) o.geometry.dispose();
      if (![gloss, matte, visor, matteDark].includes(o.material)) o.material.dispose();
    });
  }

  #bone(m, p, q) {
    const l = p.distanceTo(q), r = m.userData.r;
    m.position.addVectors(p, q).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, A.subVectors(q, p).normalize());
    m.scale.set(r, l / 2.4, r);
  }

  pose(dt, steer, lean, air, speed) {
    const k = Math.min(1, dt * 9) || 1;
    this.side += (steer - this.side) * k;
    this.lean += (lean - this.lean) * k;
    this.stand += (air - this.stand) * k * 0.6;
    this.t += dt;
    const bob = Math.sin(this.t * 7) * 0.008 * speed;
    const sx = -this.side; // derecha = -x
    const hip = v(sx * 0.13, 0.8 + this.stand * 0.2 + bob, -0.4 - this.lean * 0.3);
    const chest = v(sx * 0.3, 1.27 + this.stand * 0.14 - this.lean * 0.02 + bob * 2, -0.1 - this.lean * 0.42);
    const dir = v(0, 0, 0).subVectors(chest, hip).normalize();
    this.torso.position.copy(hip).addScaledVector(dir, 0.22);
    this.torso.quaternion.setFromUnitVectors(UP, dir);
    this.yoke.position.copy(chest).addScaledVector(dir, 0.02);
    this.yoke.rotation.z = this.side * 0.18;
    this.head.position.copy(chest).addScaledVector(dir, 0.13).add(v(0, 0.13, 0.05));
    this.#bone(this.neck, chest, this.head.position);
    this.head.rotation.set(0.08, -this.side * 0.4, this.side * 0.12);
    const J = v(0, 0, 0);
    this.limbs.forEach((L, i) => {
      const s = i ? -1 : 1;
      const sh = v(chest.x + s * 0.23, chest.y + 0.0, chest.z);
      const yawBar = this.side * 0.12 * s;
      const grip = v(s * 0.34, this.gripY, 0.32 + yawBar);
      joint(sh, grip, 0.31, 0.3, v(s * 0.9, -0.6, -0.3), J);
      this.#bone(L.ua, sh, J);
      this.#bone(L.fa, J, grip);
      const hp = v(hip.x + s * 0.12, hip.y - 0.02, hip.z), foot = v(s * 0.4, 0.3, -0.22);
      joint(hp, foot, 0.42, 0.42, v(s * 0.55, 0.35, 1), J);
      this.#bone(L.th, hp, J);
      this.#bone(L.sh, J, foot);
      this.#bone(L.ft, v(foot.x, foot.y - 0.03, foot.z - 0.05), v(foot.x, foot.y - 0.03, foot.z + 0.17));
    });
  }
}
const matteDark = new THREE.MeshStandardNodeMaterial({ color: '#17161b', roughness: 0.8 });
