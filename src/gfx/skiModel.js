import * as THREE from 'three/webgpu';
import { clamp } from '../sim/util.js';
import { Fn, attribute, float, mix, mx_noise_float, normalMap, normalView, output, positionGeometry, positionView, positionWorld, select, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { clean } from './clean.js';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const A = v3(), B = v3(), X = v3(), Y = v3(), Z = v3();
const GRIP_Z = 0.287, PIVOT_Z = 0.34;
const HOOD = { agil: 0.7, equilibrada: 0.72, rapida: 0.68 };

/** Codo/rodilla: tercer punto de dos huesos de longitud a y b, doblado hacia `pole`. */
function joint(p, q, a, b, pole, out) {
  A.subVectors(q, p);
  const d = Math.min(A.length(), (a + b) * 0.999);
  A.normalize();
  const x = (a * a - b * b + d * d) / (2 * d), y = Math.sqrt(Math.max(0, a * a - x * x));
  B.copy(pole).addScaledVector(A, -pole.dot(A)).normalize();
  return out.copy(p).addScaledVector(A, x).addScaledVector(B, y);
}

/** Pintura, neopreno, goma y metal en un solo material: los colores del piloto entran como uniformes. */
function finish(model, main, accent, suit, { sunAt, lampAt, beads }, soaked, span) {
  const m = new THREE.MeshPhysicalNodeMaterial();
  const c1 = uniform(new THREE.Color(main)), c2 = uniform(new THREE.Color(accent)), c3 = uniform(new THREE.Color(suit));
  const pbr = attribute('pbr', 'vec4'), kind = pbr.w, mask = texture(model.mask, uv());
  const occ = texture(model.ao, uv()).r;
  const tint = select(kind.greaterThan(2.5), c3, select(kind.greaterThan(1.5), c2, select(kind.greaterThan(0.5), c1, attribute('base', 'vec3'))));
  const painted = mix(mix(tint, c1, mask.r), c2, mask.g);
  // Tela y goma oscurecen al mojarse; la pintura no
  const cloth = pbr.z.oneMinus().mul(pbr.y.oneMinus()).mul(soaked);
  m.colorNode = painted.mul(mix(float(0.42), float(1), occ.smoothstep(0.1, 0.8))).mul(cloth.mul(-0.3).add(1));
  // Relieve fino horneado (blender/detail.py) y gotas posadas sobre lo barnizado
  const drop = texture(beads, uv().mul(span)), wetGloss = pbr.z.smoothstep(0.3, 0.9).mul(soaked);
  const fine = vec2(texture(model.fine, vec2(uv().x.mul(0.5), uv().y)).r, texture(model.fine, vec2(uv().x.mul(0.5).add(0.5), uv().y)).r).sub(128 / 255).mul(pbr.z.lessThan(0.3).select(float(5.6), float(3.1))); // tela y goma, algo exageradas: se ven a seis metros
  const slope = fine.add(drop.xy.sub(128 / 255).mul(drop.z).mul(wetGloss).mul(1.5));
  const bumped = normalMap(vec3(slope.x, slope.y, 1).normalize().mul(0.5).add(0.5));
  m.normalNode = bumped;
  m.clearcoatNormalNode = bumped;
  m.aoNode = occ.pow(1.25);
  // Variación sutil: salitre y roce rompen el brillo perfecto
  const grime = mx_noise_float(positionGeometry.mul(9)).mul(0.07).add(mx_noise_float(positionGeometry.mul(38)).mul(0.04));
  m.roughnessNode = pbr.x.add(grime).mul(cloth.mul(-0.42).add(1)).clamp(0.04, 1);
  m.metalnessNode = pbr.y;
  m.clearcoatNode = pbr.z.mul(occ.smoothstep(0.05, 0.6));
  m.clearcoatRoughnessNode = float(0.07).add(grime.abs().mul(0.8));
  // Bajo la sombra horneada de la isla la moto pierde sol, pero nunca del todo: tiene que seguir leyéndose
  if (sunAt) m.receivedShadowNode = Fn(([shadow]) => shadow.mul(mix(float(0.42), float(1), sunAt(positionWorld.xz))));
  // De noche, la luz de las farolas más cercanas la tiñe por los lados
  if (lampAt) m.emissiveNode = painted.mul(lampAt(positionWorld.xz)).mul(occ).mul(0.7);
  m.envMapIntensity = 1;
  // Un reflejo del sol en una gota puede dar un píxel cientos de veces más brillante que el propio sol: el resplandor lo volvería una mancha
  m.outputNode = vec4(clean(output.rgb, 9), output.a);
  return m;
}

/** Sistema de ejes de un hueso: y a lo largo, z hacia `hint`. */
function frame(out, p, along, hint) {
  Y.copy(along).normalize();
  X.crossVectors(Y, hint).normalize();
  Z.crossVectors(X, Y);
  return out.makeBasis(X, Y, Z).setPosition(p);
}
const FWD = v3(0, 0, 1), RIGHT = v3(1, 0, 0), UP = v3(0, 1, 0);

/** Cuánto bajar el casco dibujado según lo que sobresale del agua (`gap`, m): asienta al planear y nunca deja la borda sumergida. */
export const draft = (gap) => clamp(gap < 0 ? gap * 0.85 - 0.03 : gap - 0.03, -0.7, 0.09);

/** Silueta de luz: contornos claros y centro casi transparente. `near` la apaga cuando taparía tu moto. */
function spectre(near) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, fog: false });
  const rim = normalView.dot(positionView.normalize()).abs().oneMinus().clamp(0, 1);
  m.colorNode = vec4(mix(vec3(0.1, 0.55, 0.85), vec3(0.75, 1.15, 1.3), rim), rim.mul(0.62).add(0.3).mul(near).mul(positionView.z.negate().smoothstep(2, 6)));
  return m;
}

export class SkiVisual {
  constructor(models, id, main, accent, suit) {
    this.root = new THREE.Group();
    this.rider = new THREE.Group();
    this.root.add(this.rider);
    this.ski = models[id];
    this.pilot = models.piloto;
    this.gripY = HOOD[id] + 0.272;
    this.soaked = uniform(0.3);
    const hull = finish(this.ski, main, accent, suit, models, this.soaked, 30), cloth = finish(this.pilot, main, accent, suit, models, this.soaked, 13);
    this.materials = [hull, cloth];
    const add = (m, parent) => {
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    this.hull = add(new THREE.Mesh(this.ski.lods[0].body, hull), this.root);
    this.bars = new THREE.Group();
    this.bars.position.z = PIVOT_Z;
    this.root.add(this.bars);
    this.bar = add(new THREE.Mesh(this.ski.lods[0].bar, hull), this.bars);
    this.bar.position.z = -PIVOT_Z;

    const J = (this.rest = Object.fromEntries(Object.entries(this.pilot.rest).map(([k, a]) => [k, v3(...a)])));
    this.now = Object.fromEntries(Object.entries(J).map(([k, a]) => [k, a.clone()]));
    this.bones = this.pilot.bones.map((name) => {
      const b = new THREE.Bone();
      b.name = name;
      b.matrixAutoUpdate = false;
      this.rider.add(b);
      return b;
    });
    this.#frames(J, 0, 0);
    this.body = add(new THREE.SkinnedMesh(this.pilot.lods[0].body, cloth), this.rider);
    this.body.frustumCulled = false;
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map((b) => b.matrix.clone().invert()));
    this.body.bind(this.skeleton, new THREE.Matrix4());
    this.lod = 0;
    this.lean = this.side = this.stand = this.dip = this.dipV = this.vy = this.level = this.sink = this.sinkV = this.gap = 0;
    this.fallen = null;
    this.t = Math.random() * 9;
    this.pose(0, 0, 0, 0, 1);
  }

  /** Convierte la moto en fantasma: sin sombra, sin reflejo y translúcida. */
  haunt(layer) {
    this.near = uniform(0);
    const m = spectre(this.near);
    for (const old of this.materials) old.dispose();
    this.materials = [m];
    this.root.traverse((o) => {
      o.layers.set(layer);
      if (!o.isMesh) return;
      o.material = m;
      o.castShadow = o.receiveShadow = false;
      o.renderOrder = 7;
    });
    return this;
  }

  /** 0 = detalle completo · 1 = lejano o móvil. */
  setDetail(l) {
    if (l === this.lod) return;
    this.lod = l;
    this.hull.geometry = this.ski.lods[l].body;
    this.bar.geometry = this.ski.lods[l].bar;
    this.body.geometry = this.pilot.lods[l].body;
  }

  dispose() {
    for (const m of this.materials) m.dispose();
    this.skeleton.dispose();
  }

  /** Coloca cada hueso a partir de las articulaciones J. */
  #frames(J, headYaw, headRoll, headPitch = 0) {
    const M = (n) => this.bones[this.pilot.bones.indexOf(n)].matrix;
    const dir = v3().subVectors(J.chest, J.hip);
    const fwd = v3().crossVectors(RIGHT, dir);
    frame(M('pelvis'), J.hip, dir, fwd);
    frame(M('chest'), J.chest, dir, fwd.applyAxisAngle(Y.copy(dir).normalize(), headYaw * 0.35));
    M('head').makeRotationFromEuler(new THREE.Euler(headPitch, headYaw, headRoll, 'YXZ')).setPosition(J.head);
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1, el = J['el' + s], kn = J['kn' + s];
      const arm = v3(sx * 0.9, -0.6, -0.3), leg = v3(sx * 0.5, 0.35, 1);
      frame(M('ua' + s), J['sh' + s], v3().subVectors(el, J['sh' + s]), arm);
      frame(M('fa' + s), el, v3().subVectors(J['wrist' + s], el), arm);
      if (this['up' + s]) frame(M('hand' + s), J['hand' + s], v3(0, 0, -1), UP);
      else frame(M('hand' + s), J['hand' + s], UP, v3(0, 0, 1).applyAxisAngle(UP, this.barYaw || 0));
      frame(M('th' + s), J['hp' + s], v3().subVectors(kn, J['hp' + s]), leg);
      frame(M('sh' + s), kn, v3().subVectors(J['ank' + s], kn), leg);
      frame(M('foot' + s), J['ank' + s], UP, FWD);
    }
  }

  /** Piernas y brazos amortiguan: el cuerpo sigue su camino mientras la moto sube y baja debajo. */
  absorb(dt, ski, pitch, gap) {
    if (!(dt > 0)) return;
    const push = clamp((ski.vy - this.vy) / dt, -60, 90);
    this.vy = ski.vy;
    for (let i = 0, h = dt / 4; i < 4; i++) {
      this.dipV += (-push * 0.42 - 95 * this.dip - 11 * this.dipV) * h;
      this.dip = clamp(this.dip + this.dipV * h, -0.17, 0.1);
      if (this.dip === -0.17 || this.dip === 0.1) this.dipV = 0;
    }
    this.level += (clamp(pitch, -0.5, 0.5) - this.level) * Math.min(1, dt * 12);
    // Anticipa la caída 60 ms y persigue con un muelle: el casco emerge a tiempo y sin tirón
    const fall = clamp((gap - this.gap) / dt, -15, 0) * 0.06;
    this.gap = gap;
    const want = draft(gap + fall) * Math.max(ski.wet, gap < 0.25 ? 1 : 0);
    for (let i = 0, h = dt / 4; i < 4; i++) {
      this.sinkV += (400 * (want - this.sink) - 40 * this.sinkV) * h;
      this.sink += this.sinkV * h;
    }
    this.soaked.value = clamp(this.soaked.value + dt * (ski.speed > 7 && ski.wet > 0.2 ? 0.3 : -0.03), 0.3, 1);
  }

  /** `cheer`: 1 levanta el brazo derecho; 2, los dos. */
  pose(dt, steer, lean, air, speed, cheer = 0) {
    const k = Math.min(1, dt * 9) || 1, J = this.now;
    this.side += (steer - this.side) * k;
    this.lean += (lean - this.lean) * k;
    this.stand += (air - this.stand) * k * 0.6;
    this.t += dt;
    const bob = Math.sin(this.t * 7) * 0.006 * speed, sx = -this.side; // derecha = -x
    this.barYaw = sx * 0.3;
    this.bars.rotation.y = this.barYaw;
    J.hip.set(sx * 0.12, 0.8 + Math.min(0.19, this.stand * 0.17 + this.dip) + bob - Math.abs(sx) * 0.01, -0.4 - this.lean * 0.24 + this.dip * 0.35);
    J.chest.set(sx * 0.27, 1.27 + Math.min(0.14, this.stand * 0.1 + this.dip * 1.15) - this.lean * 0.03 + bob * 2 - Math.abs(sx) * 0.05, -0.1 - this.lean * 0.32 + this.stand * 0.02 - this.dip * 0.3);
    const dir = v3().subVectors(J.chest, J.hip).normalize();
    J.head.copy(J.chest).addScaledVector(dir, 0.12).add(X.set(sx * 0.02, 0.092, 0.052));
    const across = v3().crossVectors(dir, Y.crossVectors(RIGHT, dir)).normalize();
    for (const s of ['L', 'R']) {
      const q = s === 'L' ? 1 : -1, sh = J['sh' + s], hand = J['hand' + s], wr = J['wrist' + s], hp = J['hp' + s], an = J['ank' + s];
      sh.copy(J.chest).addScaledVector(across, q * 0.195);
      sh.y -= 0.01;
      hand.set(q * 0.315, 0, GRIP_Z - PIVOT_Z).applyAxisAngle(UP, this.barYaw);
      hand.y = this.gripY;
      hand.z += PIVOT_Z;
      wr.set(-q * 0.004, 0.035, -0.075).applyAxisAngle(UP, this.barYaw).add(hand);
      const up = cheer > (s === 'L' ? 1 : 0);
      this['up' + s] = up;
      if (up) {
        const w = Math.sin(this.t * 5 + q) * 0.05;
        wr.copy(sh).add(X.set(q * 0.2 + w, 0.47 + Math.abs(w) * 0.5, 0.06));
        hand.copy(wr).add(X.set(q * 0.02, 0.075, 0));
      }
      // Si el brazo no llega, el hombro se adelanta: el puño nunca se suelta del manillar
      const reach = sh.distanceTo(wr);
      if (reach > 0.535) sh.lerp(wr, 1 - 0.535 / reach);
      joint(sh, wr, 0.29, 0.255, v3(q * 0.9, -0.6, -0.3), J['el' + s]);
      hp.copy(J.hip).addScaledVector(across, q * 0.1);
      hp.y -= 0.01;
      an.copy(this.rest['ank' + s]);
      joint(hp, an, 0.42, 0.41, v3(q * 0.5, 0.35, 1), J['kn' + s]);
    }
    this.#frames(J, sx * 0.42, -sx * 0.16, this.level * 0.7 - this.dip * 0.6);
    for (const b of this.bones) b.matrixWorldNeedsUpdate = true;
  }
}
