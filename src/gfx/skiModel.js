import * as THREE from 'three/webgpu';
import { Fn, attribute, float, mix, mx_noise_float, positionGeometry, positionWorld, select, texture, uniform, uv } from 'three/tsl';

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
function finish(model, main, accent, suit, sunAt) {
  const m = new THREE.MeshPhysicalNodeMaterial();
  const c1 = uniform(new THREE.Color(main)), c2 = uniform(new THREE.Color(accent)), c3 = uniform(new THREE.Color(suit));
  const pbr = attribute('pbr', 'vec4'), kind = pbr.w, mask = texture(model.mask, uv());
  const occ = texture(model.ao, uv()).r;
  const tint = select(kind.greaterThan(2.5), c3, select(kind.greaterThan(1.5), c2, select(kind.greaterThan(0.5), c1, attribute('base', 'vec3'))));
  const painted = mix(mix(tint, c1, mask.r), c2, mask.g);
  m.colorNode = painted.mul(mix(float(0.42), float(1), occ.smoothstep(0.1, 0.8)));
  m.aoNode = occ.pow(1.25);
  // Variación sutil: salitre y roce rompen el brillo perfecto
  const grime = mx_noise_float(positionGeometry.mul(9)).mul(0.07).add(mx_noise_float(positionGeometry.mul(38)).mul(0.04));
  m.roughnessNode = pbr.x.add(grime).clamp(0.04, 1);
  m.metalnessNode = pbr.y;
  m.clearcoatNode = pbr.z.mul(occ.smoothstep(0.05, 0.6));
  m.clearcoatRoughnessNode = float(0.07).add(grime.abs().mul(0.8));
  // Bajo la sombra horneada de la isla la moto pierde sol, pero nunca del todo: tiene que seguir leyéndose
  if (sunAt) m.receivedShadowNode = Fn(([shadow]) => shadow.mul(mix(float(0.42), float(1), sunAt(positionWorld.xz))));
  m.envMapIntensity = 1;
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

export class SkiVisual {
  constructor(models, id, main, accent, suit) {
    this.root = new THREE.Group();
    this.rider = new THREE.Group();
    this.root.add(this.rider);
    this.ski = models[id];
    this.pilot = models.piloto;
    this.gripY = HOOD[id] + 0.272;
    const hull = finish(this.ski, main, accent, suit, models.sunAt), cloth = finish(this.pilot, main, accent, suit, models.sunAt);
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
    this.lean = this.side = this.stand = 0;
    this.fallen = null;
    this.t = Math.random() * 9;
    this.pose(0, 0, 0, 0, 1);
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
  #frames(J, headYaw, headRoll) {
    const M = (n) => this.bones[this.pilot.bones.indexOf(n)].matrix;
    const dir = v3().subVectors(J.chest, J.hip);
    const fwd = v3().crossVectors(RIGHT, dir);
    frame(M('pelvis'), J.hip, dir, fwd);
    frame(M('chest'), J.chest, dir, fwd.applyAxisAngle(Y.copy(dir).normalize(), headYaw * 0.35));
    M('head').makeRotationFromEuler(new THREE.Euler(0, headYaw, headRoll, 'YXZ')).setPosition(J.head);
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1, el = J['el' + s], kn = J['kn' + s];
      const arm = v3(sx * 0.9, -0.6, -0.3), leg = v3(sx * 0.5, 0.35, 1);
      frame(M('ua' + s), J['sh' + s], v3().subVectors(el, J['sh' + s]), arm);
      frame(M('fa' + s), el, v3().subVectors(J['wrist' + s], el), arm);
      frame(M('hand' + s), J['hand' + s], UP, v3(0, 0, 1).applyAxisAngle(UP, this.barYaw || 0));
      frame(M('th' + s), J['hp' + s], v3().subVectors(kn, J['hp' + s]), leg);
      frame(M('sh' + s), kn, v3().subVectors(J['ank' + s], kn), leg);
      frame(M('foot' + s), J['ank' + s], UP, FWD);
    }
  }

  pose(dt, steer, lean, air, speed) {
    const k = Math.min(1, dt * 9) || 1, J = this.now;
    this.side += (steer - this.side) * k;
    this.lean += (lean - this.lean) * k;
    this.stand += (air - this.stand) * k * 0.6;
    this.t += dt;
    const bob = Math.sin(this.t * 7) * 0.006 * speed, sx = -this.side; // derecha = -x
    this.barYaw = sx * 0.3;
    this.bars.rotation.y = this.barYaw;
    J.hip.set(sx * 0.12, 0.8 + this.stand * 0.17 + bob - Math.abs(sx) * 0.01, -0.4 - this.lean * 0.24);
    J.chest.set(sx * 0.27, 1.27 + this.stand * 0.1 - this.lean * 0.03 + bob * 2 - Math.abs(sx) * 0.05, -0.1 - this.lean * 0.32 + this.stand * 0.02);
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
      // Si el brazo no llega, el hombro se adelanta: el puño nunca se suelta del manillar
      const reach = sh.distanceTo(wr);
      if (reach > 0.535) sh.lerp(wr, 1 - 0.535 / reach);
      joint(sh, wr, 0.29, 0.255, v3(q * 0.9, -0.6, -0.3), J['el' + s]);
      hp.copy(J.hip).addScaledVector(across, q * 0.1);
      hp.y -= 0.01;
      an.copy(this.rest['ank' + s]);
      joint(hp, an, 0.42, 0.41, v3(q * 0.5, 0.35, 1), J['kn' + s]);
    }
    this.#frames(J, sx * 0.42, -sx * 0.16);
    for (const b of this.bones) b.matrixWorldNeedsUpdate = true;
  }
}
