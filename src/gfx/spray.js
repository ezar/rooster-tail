import * as THREE from 'three/webgpu';
import { Fn, atan, cameraPosition, cameraViewMatrix, cameraWorldMatrix, float, floor, fract, instancedDynamicBufferAttribute, mix, normalize, positionView, select, texture, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { sunOf } from './sky.js';

/** Fila del dibujo (blender/spray.py) y comportamiento de cada tipo de agua levantada. */
export const DROPS = 0, SHEET = 1, CHURN = 2, MIST = 3;
const KIND = [ // rozamiento, gravedad, crecimiento y cuánto se estira con la velocidad
  { drag: 0.55, g: 9.8, grow: 0.7, pull: 0.055 },
  { drag: 0.9, g: 9.8, grow: 0.9, pull: 0.04 },
  { drag: 1.6, g: 8.5, grow: 0.8, pull: 0.02 },
  { drag: 2.4, g: 1.1, grow: 1.9, pull: 0 },
];

/** Agua en el aire: partículas balísticas en CPU con salpicaduras renderizadas en Blender, giradas hacia donde vuelan. */
export class Spray {
  constructor(mood, atlas, light = false) {
    const N = (this.N = light ? 1800 : 3600);
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); // centro y tamaño
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); // opacidad, azar, tipo, sombra
    this.vel = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); // velocidad y altura del agua debajo (solo niebla)
    this.life = new Float32Array(N);
    this.max = new Float32Array(N).fill(1);
    this.size = new Float32Array(N);
    this.dens = new Float32Array(N);
    this.next = 0;
    this.rate = light ? 0.55 : 1;
    this.eye = uniform(new THREE.Vector3()); // velocidad de la cámara: el estirado es respecto a ella

    const p = instancedDynamicBufferAttribute(this.pos), f = instancedDynamicBufferAttribute(this.fx), q = instancedDynamicBufferAttribute(this.vel);
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    const fly = cameraViewMatrix.mul(vec4(q.xyz.sub(this.eye), 0)).xyz, pace = fly.xy.length();
    m.positionNode = p.xyz.add(vec3(0, p.w.mul(0.3), 0)); // apoyada en el agua, no cortada por ella
    const pull = select(f.z.lessThan(0.5), KIND[0].pull, select(f.z.lessThan(1.5), KIND[1].pull, select(f.z.lessThan(2.5), KIND[2].pull, 0)));
    const long = pace.mul(pull).clamp(0, 1.1);
    m.scaleNode = vec2(p.w.mul(long.mul(-0.22).add(1)), p.w.mul(long.add(1)));
    m.rotationNode = select(f.z.lessThan(2.5).and(pace.greaterThan(0.3)), atan(fly.x.negate(), fly.y), f.y.mul(6.283));

    const seed = varying(f.y), alpha = varying(f.x), row = varying(f.z), shade = varying(f.w), sea = varying(q.w);
    const facing = varying(normalize(p.xyz.sub(cameraPosition)).dot(uniform(sunOf(mood))));
    m.colorNode = Fn(() => {
      const flip = fract(seed.mul(17.7)).greaterThan(0.5), u = select(flip, uv().x.oneMinus(), uv().x);
      const cell = vec2(floor(fract(seed.mul(7.31)).mul(3.999)), floor(row.add(0.5)));
      const at = cell.add(vec2(u, uv().y.oneMinus()).mul(0.96).add(0.02)).div(4).toVar();
      const tap = (k) => texture(atlas, vec2(at.x.add(k).div(3), at.y)).r;
      // Las gotas dejan pasar la luz: contra el sol se encienden, a favor se ven blancas y con volumen
      const toSun = facing.mul(0.5).add(0.5), beam = facing.max(0).pow(7).mul(1.5);
      const lit = tap(0).mul(toSun.oneMinus().mul(0.85).add(0.25)).add(tap(1).mul(toSun.mul(0.75).add(beam)));
      const sky = mix(float(0.62), float(1.05), uv().y).mul(tap(0).mul(0.5).add(0.72));
      const col = vec3(...mood.spray[0]).mul(sky).add(vec3(...mood.spray[1]).mul(lit).mul(shade));
      // La niebla se posa sobre el agua sin cortarse contra ella
      const above = cameraWorldMatrix.mul(vec4(positionView, 1)).y.sub(sea), settle = select(row.greaterThan(2.5), above.smoothstep(0.02, 0.6), 1);
      return vec4(col, tap(2).mul(alpha).mul(settle).mul(positionView.z.negate().smoothstep(1.1, 3.6)));
    })();
    this.mesh = new THREE.Sprite(m);
    this.mesh.count = N;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  emit(kind, x, y, z, vx, vy, vz, size, life, dens = 0.8, shade = 1) {
    const i = this.next;
    this.next = (i + 1) % this.N;
    this.pos.setXYZW(i, x, y, z, size * 0.5);
    this.vel.setXYZW(i, vx, vy, vz, y - 0.3);
    this.fx.setXYZW(i, 0, Math.random(), kind, shade);
    this.size[i] = size;
    this.life[i] = this.max[i] = life;
    this.dens[i] = dens;
  }

  update(dt, height) {
    const P = this.pos.array, V = this.vel.array, F = this.fx.array;
    const drag = KIND.map((k) => Math.exp(-k.drag * dt));
    for (let i = 0; i < this.N; i++) {
      const k = i * 4;
      if (this.life[i] <= 0) {
        P[k + 3] = F[k] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = F[k + 2], K = KIND[t];
      V[k] *= drag[t];
      V[k + 2] *= drag[t];
      V[k + 1] = (V[k + 1] - K.g * dt) * Math.exp(-0.4 * dt);
      P[k] += V[k] * dt;
      P[k + 1] += V[k + 1] * dt;
      P[k + 2] += V[k + 2] * dt;
      const a = Math.min(1, 1 - this.life[i] / this.max[i]); // sin pasar de 1: la potencia de un negativo no existe y el iPhone pinta la gota de negro
      P[k + 3] = this.size[i] * (0.45 + K.grow * Math.sqrt(a));
      F[k] = this.dens[i] * Math.min(1, a * 14) * (1 - a) ** (t === MIST ? 1.6 : 0.9);
      if (t === MIST) V[k + 3] = height(P[k], P[k + 2]);
      else if (V[k + 1] < 0 && P[k + 1] < height(P[k], P[k + 2]) - 0.12) this.life[i] = 0;
    }
    this.pos.needsUpdate = this.fx.needsUpdate = this.vel.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
  }
}
