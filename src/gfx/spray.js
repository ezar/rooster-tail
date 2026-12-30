import * as THREE from 'three/webgpu';
import { Fn, instancedDynamicBufferAttribute, uv, positionView, texture, vec4, vec3, mix } from 'three/tsl';
import { rng } from '../sim/util.js';

const N = 4200;

function puff() {
  const n = 64, d = new Uint8Array(n * n * 4), r = rng(3);
  // Muchas gotas pequeñas y un poco de neblina: agua, no humo.
  const blobs = Array.from({ length: 70 }, (_, i) => [0.5 + (r() - 0.5) * 0.8, 0.5 + (r() - 0.5) * 0.8, i < 5 ? 0.12 + r() * 0.06 : 0.012 + r() * 0.026, i < 5 ? 0.16 : 0.9]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n, y = (j + 0.5) / n;
    let a = 0;
    for (const [bx, by, s, k] of blobs) a += Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (s * s)) * k;
    const edge = Math.max(0, 1 - Math.hypot(x - 0.5, y - 0.5) * 2);
    d.set([255, 255, 255, Math.min(255, a * Math.min(1, edge * 2.6) * 255)], (j * n + i) * 4);
  }
  const t = new THREE.DataTexture(d, n, n);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Salpicaduras: partículas balísticas en CPU dibujadas como sprites instanciados. */
export class Spray {
  constructor() {
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2);
    this.vel = new Float32Array(N * 3);
    this.life = new Float32Array(N);
    this.max = new Float32Array(N).fill(1);
    this.size = new Float32Array(N);
    this.dens = new Float32Array(N);
    this.next = 0;
    const p = instancedDynamicBufferAttribute(this.pos), f = instancedDynamicBufferAttribute(this.fx);
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    m.positionNode = p.xyz;
    m.scaleNode = p.w;
    m.rotationNode = f.y;
    const map = texture(puff(), uv());
    m.colorNode = Fn(() => vec4(mix(vec3(0.6, 0.55, 0.62), vec3(1.25, 0.95, 0.78), uv().y), map.a.mul(f.x).mul(positionView.z.negate().smoothstep(1.2, 4.5))))();
    this.mesh = new THREE.Sprite(m);
    this.mesh.count = N;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  emit(x, y, z, vx, vy, vz, size, life, dens = 0.6) {
    const i = this.next;
    this.next = (i + 1) % N;
    this.pos.setXYZW(i, x, y, z, size * 0.5);
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.size[i] = size;
    this.life[i] = this.max[i] = life;
    this.dens[i] = dens;
    this.fx.setY(i, Math.random() * 6.28);
  }

  update(dt, height) {
    const P = this.pos.array, V = this.vel, drag = Math.exp(-1.1 * dt);
    for (let i = 0; i < N; i++) {
      const k = i * 4, q = i * 3;
      if (this.life[i] <= 0) {
        P[k + 3] = 0;
        this.fx.array[i * 2] = 0;
        continue;
      }
      this.life[i] -= dt;
      V[q] *= drag;
      V[q + 2] *= drag;
      V[q + 1] = (V[q + 1] - 9.8 * dt) * Math.exp(-0.5 * dt);
      P[k] += V[q] * dt;
      P[k + 1] += V[q + 1] * dt;
      P[k + 2] += V[q + 2] * dt;
      const a = 1 - this.life[i] / this.max[i];
      P[k + 3] = this.size[i] * (0.5 + 0.9 * a);
      this.fx.array[i * 2] = this.dens[i] * Math.min(1, a * 12) * (1 - a) ** 1.4;
      if (V[q + 1] < 0 && P[k + 1] < height(P[k], P[k + 2]) - 0.1) this.life[i] = 0;
    }
    this.pos.needsUpdate = this.fx.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
  }
}
