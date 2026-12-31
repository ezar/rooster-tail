import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cross, fract, normalWorldGeometry, normalize, positionGeometry, positionWorld, uniform, uv, vec3, vec4 } from 'three/tsl';
import { rng } from '../sim/util.js';

const GLOW = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide };
const BOX = [46, 26, 46]; // caja de lluvia que acompaña a la cámara

/** Lluvia: láminas finas que caen con el viento. La posición se calcula entera en la tarjeta gráfica. */
function createRain(n, wind) {
  const r = rng(8), g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n * 4 }, () => r()), 4));
  g.instanceCount = n;
  const t = uniform(0), eye = uniform(new THREE.Vector3()), m = new THREE.MeshBasicNodeMaterial({ ...GLOW, blending: THREE.NormalBlending });
  const seed = attribute('seed', 'vec4'), box = vec3(...BOX), vel = vec3(...wind).mul(seed.w.mul(0.3).add(0.85));
  const c = fract(seed.xyz.add(vel.mul(t).sub(cameraPosition).div(box))).sub(0.5).mul(box).add(cameraPosition);
  // La gota se ve estirada según se mueve respecto a la cámara
  const dir = normalize(vel.sub(eye.mul(0.75))), side = normalize(cross(dir, c.sub(cameraPosition)));
  const far = c.sub(cameraPosition).length();
  m.positionNode = c.add(dir.mul(positionGeometry.y.mul(seed.w.mul(0.45).add(0.55)))).add(side.mul(positionGeometry.x).mul(far.mul(0.0007).add(0.0035)));
  m.colorNode = vec4(vec3(0.62, 0.68, 0.72), far.smoothstep(1.2, 5).mul(far.smoothstep(23, 12)).mul(0.2));
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return { mesh, t, eye };
}

/** Haz del faro: dos conos de luz que barren la lluvia o la bruma. */
export function createBeam(o, power = 1) {
  const g = new THREE.Group();
  g.position.set(o.x, o.y + 19.6 * o.s, o.z);
  const m = new THREE.MeshBasicNodeMaterial(GLOW), v = uv();
  // Se apaga hacia los bordes y con la distancia: es luz en la lluvia, no un sólido
  const face = normalWorldGeometry.dot(normalize(cameraPosition.sub(positionWorld))).abs();
  m.colorNode = vec4(vec3(1, 0.86, 0.6).mul(v.y.pow(3).mul(face.pow(1.8)).mul(0.34 * power)), 1);
  for (const k of [0, 1]) {
    const cone = new THREE.CylinderGeometry(0.5, 13, 230, 24, 1, true).translate(0, -115, 0).rotateX(k ? Math.PI / 2 : -Math.PI / 2);
    g.add(new THREE.Mesh(cone, m));
  }
  const hm = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const d = v.sub(0.5).length().mul(2).oneMinus().max(0);
  hm.colorNode = vec4(vec3(1.6, 1.25, 0.75).mul(d.pow(3)), 1);
  const halo = new THREE.Sprite(hm);
  halo.scale.setScalar(13);
  g.add(halo);
  return g;
}

const SEG = 46;
/** Temporal: lluvia, relámpagos y faro. `flash` (0…1) lo leen también cielo y agua. */
export function createStorm({ light, lighthouse, flash, onThunder, calm }) {
  const group = new THREE.Group(), rain = createRain(light ? 1500 : 4200, [9, -21, 11]), beam = createBeam(lighthouse);
  const pos = new Float32Array(SEG * 6), idx = [];
  for (let i = 0; i < SEG - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  bg.setIndex(idx);
  const power = uniform(0), bm = new THREE.MeshBasicNodeMaterial(GLOW);
  bm.colorNode = vec4(vec3(2.4, 2.7, 3.4).mul(power), 1);
  const bolt = new THREE.Mesh(bg, bm);
  bolt.frustumCulled = false;
  bolt.visible = false;
  group.add(rain.mesh, beam, bolt);

  const last = new THREE.Vector3(), v = new THREE.Vector3();
  let next = 5, since = 9, sound = 0, near = 0, seeded = false;
  function strike(camera) {
    // Cae lejos, dentro de lo que se ve o casi; si hay costa delante, asoma por detrás
    const cam = camera.position, f = camera.getWorldDirection(v), a = Math.atan2(f.x, f.z) + (Math.random() - 0.5) * 1.5, D = 700 + Math.random() * 900;
    let x = cam.x + Math.sin(a) * D, z = cam.z + Math.cos(a) * D, drift = 0;
    const nx = Math.cos(a), nz = -Math.sin(a);
    for (let i = 0; i < SEG; i++) {
      const f = i / (SEG - 1), w = (1.1 - f * 0.7) * D * 0.0038;
      drift = drift * 0.9 + (Math.random() - 0.5) * 24;
      const o = drift + (Math.random() - 0.5) * 12;
      const y = 420 * (1 - f);
      pos.set([x + nx * (o - w), y, z + nz * (o - w), x + nx * (o + w), y, z + nz * (o + w)], i * 6);
    }
    bg.attributes.position.needsUpdate = true;
    since = 0;
    near = 1 - (D - 700) / 900;
    sound = 0.7 + (D - 700) / 500;
  }
  return {
    group,
    update(dt, t, camera) {
      if (!seeded) (seeded = true), last.copy(camera.position);
      if (dt > 0) {
        v.copy(camera.position).sub(last).divideScalar(dt);
        if (v.length() < 60) rain.eye.value.lerp(v, 1 - Math.exp(-8 * dt));
      }
      last.copy(camera.position);
      rain.t.value = t;
      beam.rotation.y = t * 0.55;
      next -= dt;
      if (next < 0) {
        next = 8 + Math.random() * 11;
        strike(camera);
      }
      // Dos golpes de luz como mucho, y uno solo y tenue si se ha pedido menos movimiento
      since += dt;
      const k = Math.exp(-since * 9) + (calm || since < 0.2 ? 0 : 0.6 * Math.exp(-(since - 0.2) * 5));
      flash.value = Math.min(1, k) * (calm ? 0.25 : 0.55 + near * 0.35);
      power.value = calm ? k * 0.5 : k;
      bolt.visible = since < 0.55;
      if (sound > 0 && (sound -= dt) <= 0) onThunder?.(0.45 + near * 0.55);
    },
  };
}
