import * as THREE from 'three/webgpu';
import { Fn, instancedDynamicBufferAttribute, fract, uv, positionView, texture, vec2, vec4, vec3, mix } from 'three/tsl';
import { rng } from '../sim/util.js';

const N = 6000;

function puff() {
  const n = 256, d = new Uint8Array(n * n * 4);
  // Cuatro dibujos distintos: cordones de gotas finas sobre un velo de agua pulverizada
  const cell = (seed) => {
    const q = rng(seed), out = [];
    for (let i = 0; i < 6; i++) out.push([0.5 + (q() - 0.5) * 0.42, 0.5 + (q() - 0.5) * 0.42, 0.1 + q() * 0.08, 0.07]);
    for (let k = 0; k < 11; k++) {
      const a = q() * 6.283, x = 0.5 + (q() - 0.5) * 0.3, y = 0.5 + (q() - 0.5) * 0.3, l = 0.12 + q() * 0.22;
      for (let i = 0; i < 15; i++) {
        const t = q(), w = (q() - 0.5) * 0.09;
        out.push([x + Math.cos(a) * l * t - Math.sin(a) * w, y + Math.sin(a) * l * t + Math.cos(a) * w, 0.008 + q() ** 3 * 0.02, 1]);
      }
    }
    return out;
  };
  const cells = [cell(3), cell(14), cell(25), cell(36)], h = n / 2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ((i % h) + 0.5) / h, y = ((j % h) + 0.5) / h, blobs = cells[(i < h ? 0 : 1) + (j < h ? 0 : 2)];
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
  constructor(mood) {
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
    m.positionNode = p.xyz.add(vec3(0, p.w.mul(0.55), 0)); // apoyada en el agua, no cortada por ella
    m.scaleNode = p.w;
    m.rotationNode = f.y;
    const cell = vec2(fract(f.y.mul(7.3)).mul(2).floor(), fract(f.y.mul(3.1)).mul(2).floor());
    const map = texture(puff(), uv().mul(0.96).add(0.02).add(cell).mul(0.5));
    m.colorNode = Fn(() => vec4(mix(vec3(...mood.spray[0]), vec3(...mood.spray[1]), uv().y), map.a.mul(f.x).mul(positionView.z.negate().smoothstep(1.2, 4.5))))();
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
