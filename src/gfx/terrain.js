import * as THREE from 'three/webgpu';
import { Discard, Fn, mx_noise_float, positionWorld, vertexColor } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_WIDTH, WALL } from '../sim/track.js';
import { clamp, fbm, noise2, rng, smoothstep } from '../sim/util.js';
import { waveHeight } from '../sim/waves.js';

const C = (h) => new THREE.Color(h);
const SAND = C('#e0b98a'), ROCK = C('#a4674a'), ROCK2 = C('#6d4a45'), SCRUB = C('#4e5a2c'), DARK = C('#2f3f26'), DRY = C('#97813f');
const lambert = (o) => new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, ...o });
const painted = lambert({ vertexColors: true, flatShading: true });

function tint(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  const c = C(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const at = (g, x, y, z) => (g.translate(x, y, z), g);

function land(track) {
  const { nx, nz, x0, z0, c } = track.field;
  const H = new Float32Array(nx * nz), pos = [], col = [], idx = [], map = new Int32Array(nx * nz).fill(-1);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = track.ground(x0 + i * c, z0 + j * c);
  const h = (i, j) => H[clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
  const k = C('#000');
  const vert = (i, j) => {
    const o = j * nx + i;
    if (map[o] >= 0) return map[o];
    const x = x0 + i * c, z = z0 + j * c, y = H[o];
    const s = Math.hypot(h(i + 1, j) - h(i - 1, j), h(i, j + 1) - h(i, j - 1)) / (2 * c);
    const n = fbm(x * 0.05, z * 0.05, 3), m = noise2(x * 0.31, z * 0.31);
    k.copy(SCRUB).lerp(DRY, smoothstep(0.45, 0.65, n)).lerp(DARK, smoothstep(0.55, 0.3, n) * 0.8);
    k.lerp(m > 0.5 ? ROCK : ROCK2, smoothstep(0.55, 0.95, s + (m - 0.5) * 0.35));
    k.lerp(SAND, smoothstep(3.2, 1.2, y + (n - 0.5) * 2));
    pos.push(x, y, z);
    col.push(k.r, k.g, k.b);
    return (map[o] = pos.length / 3 - 1);
  };
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (Math.max(h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1)) < -0.8) continue;
    const a = vert(i, j), b = vert(i + 1, j), d = vert(i, j + 1), e = vert(i + 1, j + 1);
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = lambert({});
  m.colorNode = Fn(() => {
    Discard(positionWorld.y.lessThan(-0.7));
    const n = mx_noise_float(positionWorld.mul(0.55)).mul(0.22).add(mx_noise_float(positionWorld.mul(2.3)).mul(0.14)).add(1);
    return vertexColor().mul(n);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Islotes lejanos: siluetas en la bruma. */
function farIsles() {
  const parts = [];
  const r = rng(12);
  for (const [x, z, w, h] of [[-1250, -1500, 420, 150], [-560, -1900, 260, 80], [340, -1750, 520, 190], [1050, -1300, 300, 120], [-1700, -500, 380, 170], [1500, -300, 420, 200]]) {
    const g = new THREE.PlaneGeometry(2, 2, 44, 26).rotateX(-Math.PI / 2), p = g.attributes.position, o = r() * 90;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getZ(i), d = Math.hypot(u, v);
      p.setXYZ(i, x + u * w, -6 + (h + 6) * Math.max(0, 1 - d) ** 0.8 * (0.35 + 1.1 * fbm(u * 3 + o, v * 3, 4)), z + v * w * 0.5);
    }
    g.computeVertexNormals();
    parts.push(tint(g, '#6b5a4c'));
  }
  return new THREE.Mesh(mergeGeometries(parts), painted);
}

/** Pino mediterráneo: tronco inclinado y copa aplanada. */
function pineGeometry() {
  const r = rng(4), parts = [tint(at(new THREE.CylinderGeometry(0.16, 0.3, 5.4, 6), 0, 2.6, 0), '#5d4031')];
  for (const [x, y, z, s] of [[0, 5.9, 0, 2.2], [1.5, 5.4, 0.5, 1.5], [-1.4, 5.3, -0.5, 1.6], [0.2, 5.3, -1.5, 1.4], [-0.3, 5.5, 1.5, 1.4]]) {
    const g = new THREE.IcosahedronGeometry(s, 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.82 + 0.36 * noise2(p.getX(i) * 2.3 + s * 9, p.getY(i) * 2.3 + p.getZ(i) * 2.9);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.5, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    parts.push(tint(at(g, x, y, z), r() > 0.5 ? '#47592a' : '#3a4d27'));
  }
  return mergeGeometries(parts);
}

function rockGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.62 + 0.7 * noise2(p.getX(i) * 1.7 + 9, p.getY(i) * 1.7 + p.getZ(i) * 2.1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.75, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return tint(g, '#8f6350');
}

function village(track) {
  const r = rng(21), walls = [], lights = [];
  let n = 0;
  for (let t = 0; t < 900 && n < 46; t++) {
    const x = -260 + r() * 460, z = 215 + r() * 150, y = track.ground(x, z);
    if (y < 2.4 || y > 34 || track.inside(x, z)) continue;
    const w = 5 + r() * 5, h = 4 + r() * 4.5, d = 5 + r() * 4;
    n++;
    walls.push(tint(at(new THREE.BoxGeometry(w, h + 6, d), x, y + h / 2 - 3, z), ['#f1e3d2', '#ead2b8', '#f5ece0', '#e2b79a'][Math.floor(r() * 4)]));
    const roof = new THREE.CylinderGeometry(0.01, 1, 1, 4, 1);
    roof.rotateY(Math.PI / 4).scale((w + 0.9) * 0.71, 1.5, (d + 0.9) * 0.71);
    walls.push(tint(at(roof, x, y + h + 0.75, z), '#b0573a'));
    for (let q = -1; q <= 1; q += 2) for (let f = 0; f < 2; f++) {
      const c = r() > 0.45 ? lights : walls;
      c.push(tint(at(new THREE.BoxGeometry(0.9, 1.2, 0.12), x + q * w * 0.24, y + 1.6 + f * 2.5, z - d / 2 - 0.02), c === lights ? '#ffc37a' : '#47506a'));
    }
  }
  const g = new THREE.Group();
  const a = new THREE.Mesh(mergeGeometries(walls), painted);
  a.castShadow = a.receiveShadow = true;
  const glow = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  glow.color.setScalar(2.2);
  g.add(a, new THREE.Mesh(mergeGeometries(lights), glow));
  return g;
}

function lighthouse(track) {
  let best = null;
  for (let x = -120; x < 200; x += 6) for (let z = -90; z < 60; z += 6) {
    const y = track.ground(x, z);
    if (track.inside(x, z) && y > 0 && (!best || y - z * 0.05 > best.v)) best = { x, y, z, v: y - z * 0.05 };
  }
  const { x, y, z } = best, P = [];
  for (let i = 0; i < 5; i++) P.push(tint(at(new THREE.CylinderGeometry(2.4 - i * 0.22 - 0.22, 2.4 - i * 0.22, 3.6, 18), x, y + 1 + i * 3.6, z), i % 2 ? '#c8452f' : '#f4ece2'));
  P.push(tint(at(new THREE.CylinderGeometry(2.1, 2.1, 0.4, 18), x, y + 17.4, z), '#2b2a30'));
  P.push(tint(at(new THREE.ConeGeometry(1.5, 1.5, 18), x, y + 20.4, z), '#c8452f'));
  const g = new THREE.Group(), m = new THREE.Mesh(mergeGeometries(P), painted);
  m.castShadow = true;
  const lm = new THREE.MeshBasicNodeMaterial();
  lm.color.setRGB(7, 4.6, 2.2);
  const lamp = new THREE.Mesh(at(new THREE.CylinderGeometry(1, 1, 2, 12), x, y + 18.6, z), lm);
  g.add(m, lamp);
  return g;
}

function banner() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 176;
  const g = c.getContext('2d');
  g.fillStyle = '#f2482f';
  g.fillRect(0, 0, 2048, 176);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) for (const s of [0, 1]) {
    g.fillStyle = (i + j) % 2 ? '#fff6ea' : '#17161c';
    g.fillRect(s ? 2048 - (j + 1) * 44 : j * 44, i * 44, 44, 44);
  }
  g.fillStyle = '#fff6ea';
  g.font = 'italic 700 150px "Barlow Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.letterSpacing = '26px';
  g.fillText('ROOSTER TAIL', 1024, 96);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function startArch(track) {
  const p = track.at(0, 0), g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.yaw;
  const W = HALF_WIDTH - 1;
  const post = [];
  for (const s of [-1, 1]) {
    post.push(tint(at(new THREE.CylinderGeometry(1.25, 1.5, 14, 20), s * W, 5, 0), '#f2482f'));
    for (let i = 0; i < 3; i++) post.push(tint(at(new THREE.CylinderGeometry(1.44, 1.44, 1.1, 20), s * W, 1.6 + i * 3.6, 0), '#fff6ea'));
    post.push(tint(at(new THREE.SphereGeometry(1.35, 20, 12), s * W, 12.2, 0), '#ffb02e'));
  }
  const m = new THREE.Mesh(mergeGeometries(post), lambert({ vertexColors: true, roughness: 0.55 }));
  m.castShadow = true;
  const tex = banner();
  const mat = lambert({ map: tex, roughness: 0.6, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.3 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(W * 2 - 2, 4.4, 0.7), [painted0, painted0, painted0, painted0, mat, mat]);
  b.position.y = 10.4;
  b.castShadow = true;
  g.add(m, b);
  return g;
}
const painted0 = lambert({ color: '#c93a25' });

function arrowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.lineWidth = 20;
  g.lineJoin = g.lineCap = 'round';
  for (const [w, s] of [[30, '#17161c'], [16, '#ffffff']]) {
    g.lineWidth = w;
    g.strokeStyle = s;
    for (const x of [34, 68]) {
      g.beginPath();
      g.moveTo(x, 30); g.lineTo(x + 30, 64); g.lineTo(x, 98);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function sailboat(hull) {
  const h = new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.4, 1.5, 4.6);
  const sail = (pts) => {
    const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)))).rotateY(-Math.PI / 2);
    return tint(g, '#fbe9d2');
  };
  const m = new THREE.Mesh(mergeGeometries([
    tint(at(h, 0, 0.8, 0), hull), tint(at(new THREE.BoxGeometry(2.3, 0.14, 7), 0, 0.82, 0), '#a77a52'),
    tint(at(new THREE.BoxGeometry(1.3, 0.7, 2.4), 0, 1.2, 0.2), '#f7efe4'),
    tint(at(new THREE.CylinderGeometry(0.07, 0.09, 11, 6), 0, 6, 0.6), '#d9d4cc'),
    sail([[0.4, 1.9], [-3.6, 1.9], [0.4, 11]]), sail([[0.9, 1.6], [4.2, 1.2], [0.9, 9.4]]),
  ]), lambert({ vertexColors: true, side: THREE.DoubleSide }));
  m.castShadow = true;
  return m;
}

export function createWorld(track) {
  const g = new THREE.Group();
  g.add(land(track), farIsles(), village(track), lighthouse(track), startArch(track));

  const r = rng(77), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler();
  const scatter = (geo, n, pick) => {
    const m = new THREE.InstancedMesh(geo, painted, n);
    let k = 0;
    for (let t = 0; t < n * 60 && k < n; t++) {
      const x = -520 + r() * 1040, z = -200 + r() * 640, y = track.ground(x, z), o = pick(x, y, z);
      if (!o) continue;
      M.compose(P.set(x, y + (o.dy || 0), z), Q.setFromEuler(E.set(o.tilt * (r() - 0.5), r() * 6.28, o.tilt * (r() - 0.5))), S.set(o.s * (0.8 + r() * 0.5), o.s, o.s * (0.8 + r() * 0.5)));
      m.setMatrixAt(k++, M);
    }
    m.count = k;
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  };
  g.add(scatter(pineGeometry(), 340, (x, y, z) => y > 2.6 && y < 40 && fbm(x * 0.02, z * 0.02, 2) > 0.44 && { s: 0.75 + r() * 0.8, tilt: 0.3, dy: -0.3 }));
  g.add(scatter(rockGeometry(), 190, (x, y) => y > -0.4 && y < 1.3 && { s: 0.5 + r() ** 2 * 3, tilt: 2 }));

  // Boyas del recorrido
  const cone = (c1, c2) => mergeGeometries([
    tint(at(new THREE.CylinderGeometry(1.05, 1.2, 0.7, 24), 0, 0.15, 0), '#1d1c22'),
    tint(at(new THREE.CylinderGeometry(0.62, 0.98, 1.3, 24), 0, 1.1, 0), c1),
    tint(at(new THREE.CylinderGeometry(0.42, 0.62, 0.7, 24), 0, 2.1, 0), c2),
    tint(at(new THREE.CylinderGeometry(0.05, 0.42, 0.9, 24), 0, 2.9, 0), c1),
  ]);
  const bm = lambert({ vertexColors: true, roughness: 0.4 });
  const right = cone('#ef3d2a', '#fff4e6'), left = cone('#ffc21f', '#17161c');
  const arrow = arrowTexture();
  const buoys = track.buoys.map((b) => {
    const m = new THREE.Mesh(b.side > 0 ? right : left, bm);
    m.castShadow = true;
    const am = new THREE.SpriteNodeMaterial({ map: arrow, transparent: true, depthWrite: false, fog: false });
    am.color.set(b.side > 0 ? '#ff5a43' : '#ffce3d').multiplyScalar(1.5);
    const a = new THREE.Sprite(am);
    a.scale.set(b.side > 0 ? 3.4 : -3.4, 3.4, 1);
    if (b.side < 0) {
      am.rotation = Math.PI; // la escala negativa no refleja un sprite; medio giro sí invierte la flecha
      a.scale.set(3.4, 3.4, 1);
    }
    g.add(m, a);
    return { b, m, a };
  });

  // Corchera que marca el límite en mar abierto
  const line = [];
  for (let s = 0; s < track.length; s += 7) for (const l of [-WALL, WALL]) {
    const p = track.at(s, l);
    if (Math.abs(track.distance(p.x, p.z) - WALL) < 2 && track.ground(p.x + (p.x - track.at(s).x) * 0.3, p.z + (p.z - track.at(s).z) * 0.3) < -1.5) line.push(p);
  }
  const floats = new THREE.InstancedMesh(tint(new THREE.SphereGeometry(0.42, 12, 8), '#ff7a2f'), bm, Math.max(1, line.length));
  floats.frustumCulled = false;
  g.add(floats);

  const boats = [[-220, -255, 0.6, '#2c4a63'], [-70, -290, 2.4, '#f3e9dc'], [90, -205, 1.2, '#8c2f2a'], [255, -245, 4, '#f3e9dc'], [-400, -200, 5.2, '#2f5a55'], [-330, -330, 1.9, '#f3e9dc']].map(([x, z, yaw, c]) => {
    const m = sailboat(c);
    m.position.set(x, 0, z);
    m.rotation.y = yaw;
    g.add(m);
    return m;
  });

  return {
    group: g,
    update(t, nextGate) {
      const n = buoys.length;
      buoys.forEach(({ b, m, a }, i) => {
        const y = waveHeight(b.x, b.z, t);
        const sx = waveHeight(b.x + 1, b.z, t) - y, sz = waveHeight(b.x, b.z + 1, t) - y;
        m.position.set(b.x, y, b.z);
        m.rotation.set(sz * 0.8 + b.hit * Math.sin(t * 9) * 0.5, 0, -sx * 0.8 + b.hit * Math.cos(t * 8) * 0.5);
        const k = (i - (nextGate % n) + n) % n;
        a.visible = nextGate >= 0 && k < 2;
        const s = k === 0 ? 3.6 + Math.sin(t * 6) * 0.35 : 2.5;
        a.scale.set(s, s, 1);
        a.position.set(b.x, y + 5.6 + (k === 0 ? Math.sin(t * 6) * 0.15 : 0), b.z);
      });
      line.forEach((p, i) => {
        M.makeTranslation(p.x, waveHeight(p.x, p.z, t) + 0.1, p.z);
        floats.setMatrixAt(i, M);
      });
      floats.instanceMatrix.needsUpdate = true;
      boats.forEach((m, i) => {
        m.position.y = waveHeight(m.position.x, m.position.z, t) * 0.7 - 0.1;
        m.rotation.z = Math.sin(t * 0.7 + i) * 0.06;
        m.rotation.x = Math.sin(t * 0.9 + i * 2) * 0.05;
      });
    },
  };
}
