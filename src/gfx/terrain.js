import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_WIDTH, WALL } from '../sim/track.js';
import { fbm, rng } from '../sim/util.js';
import { createLand } from './ground.js';
import { createScenery } from './scenery.js';

const C = (h) => new THREE.Color(h);
const lambert = (o) => new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, ...o });
const painted = lambert({ vertexColors: true });

function tint(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  const c = C(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const at = (g, x, y, z) => (g.translate(x, y, z), g);

/** Islotes lejanos: siluetas en la bruma. */
function farIsles() {
  const parts = [];
  const r = rng(12);
  for (const [x, z, w, h] of [[-1250, -1500, 420, 150], [-560, -1900, 260, 80], [340, -1750, 520, 190], [1050, -1300, 300, 120], [-1700, -500, 380, 170], [1500, -300, 420, 200]]) {
    const g = new THREE.PlaneGeometry(2, 2, 90, 54).rotateX(-Math.PI / 2), p = g.attributes.position, o = r() * 90;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getZ(i), d = Math.hypot(u, v);
      p.setXYZ(i, x + u * w, -6 + (h + 6) * Math.max(0, 1 - d) ** 0.8 * (0.35 + 1.1 * fbm(u * 3 + o, v * 3, 6)), z + v * w * 0.5);
    }
    g.computeVertexNormals();
    parts.push(tint(g, '#6b5a4c'));
  }
  return new THREE.Mesh(mergeGeometries(parts), painted);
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

function startArch(track, night) {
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
  const mat = lambert({ map: tex, roughness: 0.6, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: night ? 1.1 : 0.3 });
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

export function createWorld(track, ground, things) {
  const g = new THREE.Group();
  g.add(createLand(track, ground), farIsles(), startArch(track, ground.mood.night));
  const { cull, group, buoys: bodies, boats, place, lighthouse } = createScenery(track, ground, things);
  g.add(group);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1);

  const arrow = arrowTexture();
  const arrows = track.buoys.map((b) => {
    const am = new THREE.SpriteNodeMaterial({ map: arrow, transparent: true, depthWrite: false, fog: false });
    am.color.set(b.side > 0 ? '#ff5a43' : '#ffce3d').multiplyScalar(1.5);
    if (b.side < 0) am.rotation = Math.PI; // la escala negativa no refleja un sprite; medio giro sí invierte la flecha
    const a = new THREE.Sprite(am);
    g.add(a);
    return a;
  });

  // Corchera que marca el límite en mar abierto
  const line = [];
  for (let s = 0; s < track.length; s += 7) for (const l of [-WALL, WALL]) {
    const p = track.at(s, l);
    if (Math.abs(track.distance(p.x, p.z) - WALL) < 2 && track.ground(p.x + (p.x - track.at(s).x) * 0.3, p.z + (p.z - track.at(s).z) * 0.3) < -1.5) line.push(p);
  }
  const floats = new THREE.InstancedMesh(tint(new THREE.CapsuleGeometry(0.3, 0.5, 5, 12).rotateX(Math.PI / 2), '#ff7a2f'), lambert({ vertexColors: true, roughness: 0.4, ...(ground.mood.night && { emissive: '#ff6a1f', emissiveIntensity: 0.12 }) }), Math.max(1, line.length));
  floats.frustumCulled = false;
  g.add(floats);

  // Las boyas flotan de verdad: un muelle hacia la superficie (oleaje + estelas) y otro hacia su pendiente
  const float_ = track.buoys.map(() => ({ y: 0, v: 0, a: 0, b: 0, va: 0, vb: 0 }));
  let last = null;
  return {
    group: g, lighthouse, place, cull,
    buoyY: (i) => float_[i].y,
    update(t, nextGate, height) {
      const n = track.buoys.length, dt = last === null ? 0 : Math.min(0.05, Math.max(0, t - last));
      const fresh = last === null || t < last;
      last = t;
      track.buoys.forEach((b, i) => {
        const f = float_[i], h = height(b.x, b.z);
        const sx = (height(b.x + 1, b.z) - height(b.x - 1, b.z)) / 2, sz = (height(b.x, b.z + 1) - height(b.x, b.z - 1)) / 2;
        const ta = sz * 0.9 + b.hit * Math.sin(t * 9) * 0.5, tb = -sx * 0.9 + b.hit * Math.cos(t * 8) * 0.5;
        if (fresh) Object.assign(f, { y: h, v: 0, a: ta, b: tb, va: 0, vb: 0 });
        f.v += ((h - f.y) * 60 - f.v * 5) * dt;
        f.va += ((ta - f.a) * 26 - f.va * 2.2) * dt;
        f.vb += ((tb - f.b) * 26 - f.vb * 2.2) * dt;
        f.y += f.v * dt;
        f.a += f.va * dt;
        f.b += f.vb * dt;
        bodies.setMatrixAt(i, M.compose(P.set(b.x, f.y, b.z), Q.setFromEuler(E.set(f.a, i, f.b)), ONE));
        const a = arrows[i], k = (i - (nextGate % n) + n) % n;
        a.visible = nextGate >= 0 && k < 2;
        const s = k === 0 ? 3.6 + Math.sin(t * 6) * 0.35 : 2.5;
        a.scale.set(s, s, 1);
        a.position.set(b.x, f.y + 6.1 + (k === 0 ? Math.sin(t * 6) * 0.15 : 0), b.z);
      });
      bodies.instanceMatrix.needsUpdate = true;
      line.forEach((p, i) => {
        M.makeRotationY(p.yaw).setPosition(p.x, height(p.x, p.z) + 0.08, p.z);
        floats.setMatrixAt(i, M);
      });
      floats.instanceMatrix.needsUpdate = true;
      boats.list.forEach((o, i) => {
        E.set(Math.sin(t * 0.9 + i * 2) * 0.05, o.yaw, Math.sin(t * 0.7 + i) * 0.06, 'YXZ');
        boats.mesh.setMatrixAt(i, M.compose(P.set(o.x, track.sea.height(o.x, o.z, t) * 0.7 - 0.15, o.z), Q.setFromEuler(E), ONE));
      });
      E.order = 'XYZ';
      boats.mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
