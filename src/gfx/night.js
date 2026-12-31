import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { instancedBufferAttribute, instancedDynamicBufferAttribute, uv, vec2, vec3, vec4 } from 'three/tsl';
import { createBeam } from './storm.js';

export const LAMP_H = 5.2; // altura del foco de una farola, m (la misma que usa blender/light.py)
const MIRROR_LAYER = 1;
const WARM = [1, 0.62, 0.28], GREEN = [0.15, 1, 0.42], RED = [1, 0.1, 0.05], AMBER = [1, 0.62, 0.06], WHITE = [0.85, 0.93, 1];

/** Resplandores: un punto de luz por ejemplar, siempre de cara a la cámara. Se ven también en el reflejo del agua. */
function createGlows(list, live = false) {
  const n = list.length, at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), tone = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  list.forEach(({ x = 0, y = 0, z = 0, size, color, power = 1 }, i) => {
    at.setXYZW(i, x, y, z, size);
    tone.setXYZW(i, ...color, power);
  });
  const node = live ? instancedDynamicBufferAttribute : instancedBufferAttribute, p = node(at), c = node(tone);
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.positionNode = p.xyz;
  m.scaleNode = vec2(p.w);
  const d = uv().sub(0.5).length().mul(2).oneMinus().clamp(0, 1);
  // Núcleo casi blanco y halo del color de la lámpara
  m.colorNode = vec4(c.rgb.mul(d.pow(3).mul(0.5)).add(c.rgb.add(0.25).mul(d.smoothstep(0.8, 0.95).mul(5))).mul(c.w), 1);
  const s = new THREE.Sprite(m);
  s.count = n;
  s.frustumCulled = false;
  s.renderOrder = 4;
  return { mesh: s, at, tone };
}

const paint = (g, hex) => {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
const lathe = (pts, seg = 12) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

/** Farola de paseo: basa de fundición, fuste con anillos y farol de cuatro vidrios. */
function lampPost() {
  const iron = '#14181b', H = LAMP_H, parts = [
    paint(lathe([[0.27, 0], [0.27, 0.16], [0.2, 0.24], [0.17, 0.62], [0.2, 0.68], [0.12, 0.8], [0.075, 1.1], [0.062, 3.9], [0.1, 3.96], [0.1, 4.06], [0.05, 4.14], [0.05, 4.62], [0.16, 4.74]]), iron),
    paint(new THREE.CylinderGeometry(0.05, 0.36, 0.26, 4, 1).rotateY(Math.PI / 4).translate(0, H + 0.42, 0), iron),
    paint(new THREE.SphereGeometry(0.06, 8, 6).translate(0, H + 0.6, 0), iron),
    paint(new THREE.BoxGeometry(0.9, 0.05, 0.05).translate(0, 4.02, 0), iron),
  ];
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) parts.push(paint(new THREE.CylinderGeometry(0.018, 0.014, 0.62, 5).translate(a * 0.2, H, b * 0.2), iron));
  return { iron: mergeGeometries(parts), glass: new THREE.CylinderGeometry(0.25, 0.17, 0.56, 4).rotateY(Math.PI / 4).translate(0, H, 0) };
}

/** Baliza de dique: torre troncocónica con franja y linterna. */
const pierTower = (hex) => mergeGeometries([
  paint(lathe([[1.35, -1.5], [1.3, 0], [0.95, 5.4], [1.3, 5.5], [1.3, 5.75], [0.5, 5.8]], 20), hex), paint(lathe([[1.23, 1.9], [1.12, 3.4]], 20).scale(1.01, 1, 1.01), '#f3ebdd'),
  paint(lathe([[0.52, 6.75], [0.6, 6.8], [0.05, 7.2]], 14), '#22262a')]);

/** Noche: farolas con sus guirnaldas, luces de dique, faro, barcos fondeados, balizas encendidas y luces de las motos. */
export function createNight({ place, track, lighthouse, calm }) {
  const group = new THREE.Group(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
  const posts = place.lamp.filter((l) => l.tint === 0), walls = place.lamp.filter((l) => l.tint === 1), piers = place.lamp.filter((l) => l.tint > 1);
  const metal = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
  const lit = new THREE.MeshBasicNodeMaterial({ fog: false });
  lit.colorNode = vec3(...WARM).mul(7);
  const { iron, glass } = lampPost();
  const many = (g, m, list, dy = 0) => {
    const o = new THREE.InstancedMesh(g, m, list.length);
    list.forEach((l, i) => o.setMatrixAt(i, M.compose(P.set(l.x, l.y + dy, l.z), Q.setFromAxisAngle(UP, l.yaw), ONE)));
    o.computeBoundingSphere();
    group.add(o);
  };
  many(iron, metal, posts, -0.05);
  many(glass, lit, posts, -0.05);
  many(new THREE.CylinderGeometry(0.13, 0.09, 0.3, 6), lit, walls);
  for (const p of piers) {
    const t = new THREE.Mesh(pierTower(p.tint === 2 ? '#1f7a4a' : '#b8321f'), metal);
    t.position.set(p.x, p.y, p.z);
    group.add(t);
  }

  // Guirnaldas de bombillas entre farolas vecinas, con la comba de un cable
  const bulbs = [], wire = [];
  posts.forEach((a, i) => {
    for (const b of posts.slice(i + 1)) {
      const D = Math.hypot(a.x - b.x, a.z - b.z);
      if (D > 19 || track.distance((a.x + b.x) / 2, (a.z + b.z) / 2) < 39) continue;
      const n = Math.round(D / 1.5), at = (t) => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + 4.55 - Math.sin(t * Math.PI) * D * 0.06, a.z + (b.z - a.z) * t];
      for (let k = 0; k < n; k++) {
        wire.push(...at(k / n), ...at((k + 1) / n));
        if (k) bulbs.push(at(k / n));
      }
    }
  });
  const cable = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)), new THREE.LineBasicNodeMaterial({ color: '#0a0c10' }));
  group.add(cable);

  const fixed = [
    ...posts.map((l) => ({ x: l.x, y: l.y + LAMP_H - 0.05, z: l.z, size: 4.6, color: WARM, power: 0.75 })),
    ...walls.map((l) => ({ x: l.x, y: l.y, z: l.z, size: 2.4, color: WARM, power: 0.55 })),
    ...bulbs.map(([x, y, z]) => ({ x, y: y - 0.1, z, size: 0.62, color: WARM, power: 0.6 })),
  ];
  const lamps = createGlows(fixed);
  group.add(lamps.mesh);

  // Lo que se mueve o parpadea: diques, barcos, balizas del circuito y motos
  const nb = track.buoys.length, live = createGlows([
    ...piers.map((p) => ({ x: p.x, y: p.y + 6.3, z: p.z, size: 9, color: p.tint === 2 ? GREEN : RED })),
    ...place.sailboat.map((b) => ({ x: b.x, y: 11.4, z: b.z, size: 2.6, color: WHITE, power: 0.8 })),
    ...track.buoys.map((b) => ({ x: b.x, y: 4, z: b.z, size: 5, color: b.side > 0 ? RED : AMBER })),
    ...Array.from({ length: 12 }, (_, i) => ({ size: i % 2 ? 0.95 : 0.9, color: i % 2 ? RED : WHITE, power: 0 })),
  ], true);
  group.add(live.mesh);
  const oPier = 0, oBoat = piers.length, oBuoy = oBoat + place.sailboat.length, oSki = oBuoy + nb;

  const beam = createBeam(lighthouse, 0.3);
  beam.traverse((o) => o.layers.set(MIRROR_LAYER));
  group.add(beam);

  // Foco de la moto propia: alumbra balizas, rocas y rivales; el agua lo calcula aparte
  const head = new THREE.SpotLight('#dfeaff', 26, 80, 0.36, 0.7, 1);
  group.add(head, head.target);

  return {
    group,
    /** `buoyY(i)`: altura a la que flota cada baliza. `skis`: [{ x, y, z, yaw, pitch, lit }]; la primera es la del jugador. `water`: uniformes del agua. */
    update(dt, t, { gate, buoyY, skis, water, showHead }) {
      beam.rotation.y = t * 0.42;
      piers.forEach((p, i) => (live.tone.array[(oPier + i) * 4 + 3] = calm || (t * 0.45 + i * 0.5) % 1 < 0.45 ? 1.3 : 0.12));
      place.sailboat.forEach((b, i) => (live.at.array[(oBoat + i) * 4] = b.x + Math.sin(t * 0.7 + i) * 0.5));
      track.buoys.forEach((b, i) => {
        const k = gate < 0 ? 9 : (i - (gate % nb) + nb) % nb, o = (oBuoy + i) * 4;
        live.at.array[o + 1] = buoyY(i) + 3.85;
        live.at.array[o + 3] = k === 0 ? 5.2 : 3.8;
        // La que toca late despacio; las demás quedan fijas
        live.tone.array[o + 3] = k === 0 ? 1.35 + (calm ? 0 : Math.sin(t * 5) * 0.35) : 0.75;
        water.lights[i].set(b.x, b.z, k === 0 ? 1.6 : 0.9, b.side > 0 ? 1 : 0);
      });
      for (let i = 0; i < 6; i++) {
        const s = skis[i], o = (oSki + i * 2) * 4, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), on = s.lit ? 1 : 0;
        live.at.setXYZ(oSki + i * 2, s.x + fx * 1.42, s.y + 0.52 + Math.sin(s.pitch) * 1.4, s.z + fz * 1.42);
        live.at.setXYZ(oSki + i * 2 + 1, s.x - fx * 1.5, s.y + 0.42 - Math.sin(s.pitch) * 1.4, s.z - fz * 1.5);
        live.tone.array[o + 3] = i ? on : 0; // el foco propio no se ve desde detrás
        live.tone.array[o + 7] = on * 0.8;
      }
      live.at.needsUpdate = live.tone.needsUpdate = true;
      const me = skis[0], fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), on = showHead && me.lit ? 1 : 0;
      head.position.set(me.x + fx * 1.3, me.y + 0.75, me.z + fz * 1.3);
      head.target.position.set(me.x + fx * 20, me.y + 0.6 + Math.sin(me.pitch) * 18, me.z + fz * 20);
      head.intensity = 26 * on;
      water.head.value.set(me.x, me.z, fx, fz);
      water.headOn.value = on;
    },
  };
}
