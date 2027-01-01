import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { instancedDynamicBufferAttribute, atan, cameraViewMatrix, uv, vec2, vec4 } from 'three/tsl';

const KEEL = 0.3; // del origen de la moto a su quilla, m
/** Puestos en ejes de la balsa: el segundo a la izquierda de quien mira y el tercero a la derecha. */
const STEPS = [
  { x: 0, h: 1.5, color: '#f0b429', ink: '#3a2405' },
  { x: -2.5, h: 1.05, color: '#c9d2da', ink: '#232a31' },
  { x: 2.5, h: 0.75, color: '#c27a45', ink: '#2f1707' },
];

function numeral(n, { color, ink }) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = 256;
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = ink;
  g.font = 'italic 700 250px "Barlow Condensed", sans-serif';
  g.textAlign = 'center';
  g.fillText(String(n), 120, 216);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Balsa con los tres cajones. `spot(i)` da dónde va la moto del puesto i, y dónde flotan las demás. */
export function createPodium() {
  const group = new THREE.Group(), made = [];
  const box = (w, h, d, x, y, z, color, rough = 0.5, r = 0.07) => {
    const g = new RoundedBoxGeometry(w, h, d, 3, r), m = new THREE.MeshStandardNodeMaterial({ color, roughness: rough });
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    group.add(o);
    made.push(g, m);
    return o;
  };
  box(8.5, 0.75, 4.9, 0, 0.02, 0, '#1d2230', 0.7, 0.2);
  for (let i = 0; i < 9; i++) box(8.2, 0.06, 0.48, 0, 0.42, -2.08 + i * 0.52, i % 2 ? '#8a6040' : '#7b5436', 0.85, 0.015); // tablas
  STEPS.forEach((s, i) => {
    box(2.3, s.h, 3.7, s.x, 0.44 + s.h / 2, 0, '#f6eee0', 0.45);
    box(2.36, 0.1, 3.76, s.x, 0.44 + s.h, 0, s.color, 0.35, 0.04);
    const side = Math.min(s.h - 0.2, 1), g = new THREE.PlaneGeometry(side, side), map = numeral(i + 1, s), m = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.4, emissiveMap: map, emissive: '#fff', emissiveIntensity: 0.35 });
    const o = new THREE.Mesh(g, m);
    o.position.set(s.x, 0.4 + s.h / 2, 1.856);
    group.add(o);
    made.push(g, m, map);
  });
  return {
    group,
    spot(i) {
      if (i < 3) return { x: STEPS[i].x, y: 0.49 + STEPS[i].h + KEEL, z: -0.1, yaw: -STEPS[i].x * 0.07 };
      return { x: [-7.6, 7.4, 10.6][i - 3], y: null, z: [-1.2, -2.2, -5.5][i - 3], yaw: [0.5, -0.55, -0.7][i - 3] };
    },
    dispose() {
      for (const o of made) o.dispose();
    },
  };
}

const TINTS = [[1, 0.28, 0.16], [1, 0.72, 0.25], [0.35, 0.85, 1], [0.55, 1, 0.5], [1, 0.45, 0.85], [0.95, 0.95, 1]];
/** Fuegos artificiales sobre la bahía. Están en la capa normal, así que el agua los refleja. */
export class Fireworks {
  constructor({ light, calm, onBoom }) {
    const N = (this.N = light ? 700 : 1400);
    Object.assign(this, { onBoom, sparks: light ? 70 : 130, every: calm ? 2.4 : 0.55, next: 0, wait: 0.4, center: new THREE.Vector3(), across: new THREE.Vector3() });
    const A = (k) => new THREE.InstancedBufferAttribute(new Float32Array(N * k), k);
    this.pos = A(4); // centro y tamaño
    this.vel = A(4);
    this.tone = A(4); // color y brillo
    this.life = new Float32Array(N);
    this.size = new Float32Array(N);
    this.max = new Float32Array(N).fill(1);
    const p = instancedDynamicBufferAttribute(this.pos), v = instancedDynamicBufferAttribute(this.vel), c = instancedDynamicBufferAttribute(this.tone);
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const fly = cameraViewMatrix.mul(vec4(v.xyz, 0)).xy, pace = fly.length();
    m.positionNode = p.xyz;
    m.scaleNode = vec2(p.w, p.w.mul(pace.mul(0.13).clamp(0, 3.5).add(1)));
    m.rotationNode = atan(fly.x.negate(), fly.y.add(1e-4)); // sin 0/0 cuando no se mueve
    const d = uv().sub(0.5).length().mul(2).oneMinus().clamp(0, 1);
    m.colorNode = vec4(c.rgb.mul(d.mul(d).mul(0.9)).add(c.rgb.add(0.12).mul(d.smoothstep(0.45, 0.95).mul(1.1))).mul(c.w), 1);
    this.mesh = new THREE.Sprite(m);
    this.mesh.count = N;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  #burst() {
    const q = Math.random, side = (q() - 0.5) * 82, x = this.center.x + this.across.x * side, z = this.center.z + this.across.z * side, y = 33 + q() * 20;
    const tint = TINTS[Math.floor(q() * TINTS.length)], two = TINTS[Math.floor(q() * TINTS.length)], power = 24 + q() * 12, ring = q() < 0.3;
    for (let i = 0; i < this.sparks; i++) {
      const k = this.next;
      this.next = (k + 1) % this.N;
      const u = ring ? (q() - 0.5) * 0.15 : q() * 2 - 1, a = q() * 6.283, r = Math.sqrt(1 - u * u), w = power * (0.86 + q() * 0.14);
      this.pos.setXYZW(k, x, y, z, 1);
      this.vel.setXYZW(k, Math.cos(a) * r * w, u * w, Math.sin(a) * r * w, 0);
      this.tone.setXYZW(k, ...(i % 3 ? tint : two), 0);
      this.life[k] = this.max[k] = 1.7 + q() * 1.1;
      this.size[k] = 1.5;
    }
    // Destello al abrirse
    const k = this.next;
    this.next = (k + 1) % this.N;
    this.pos.setXYZW(k, x, y, z, 1);
    this.vel.setXYZW(k, 0, 0, 0, 0);
    this.tone.setXYZW(k, ...tint, 0);
    this.life[k] = this.max[k] = 0.32;
    this.size[k] = 26;
    this.onBoom?.(0.5 + q() * 0.5);
  }

  update(dt) {
    if ((this.wait -= dt) <= 0) {
      this.#burst();
      this.wait = this.every * (0.5 + Math.random());
    }
    const P = this.pos.array, V = this.vel.array, T = this.tone.array, drag = Math.exp(-1.35 * dt);
    for (let i = 0; i < this.N; i++) {
      const k = i * 4;
      if (this.life[i] <= 0) {
        P[k + 3] = T[k + 3] = 0;
        continue;
      }
      this.life[i] -= dt;
      const a = Math.min(1, Math.max(0, 1 - this.life[i] / this.max[i])), fade = (1 - a) * (1 - a);
      V[k] *= drag;
      V[k + 2] *= drag;
      V[k + 1] = V[k + 1] * drag - 3.4 * dt;
      P[k] += V[k] * dt;
      P[k + 1] += V[k + 1] * dt;
      P[k + 2] += V[k + 2] * dt;
      P[k + 3] = this.size[i] * (0.6 + 0.4 * fade);
      T[k + 3] = (this.size[i] > 9 ? 1.2 : 5.5) * (1 - a) * (1 - a * 0.5) * (a > 0.55 ? 0.55 + Math.random() * 0.6 : 1); // al apagarse, titilan
    }
    this.pos.needsUpdate = this.vel.needsUpdate = this.tone.needsUpdate = true;
  }

  dispose() {
    this.mesh.material.dispose();
  }
}
