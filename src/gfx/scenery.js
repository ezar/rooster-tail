import * as THREE from 'three/webgpu';
import {
  Discard, Fn, attribute, float, floor, fract, fwidth, luminance, mix, normalGeometry, normalWorldGeometry, positionGeometry, positionLocal, positionView, positionWorld, property,
  select, smoothstep, texture, time, uv, vec2, vec3,
} from 'three/tsl';
import sceneBin from '../../assets/escena.bin?inline';
import sceneAo from '../../assets/escena-ao.webp?inline';
import leafMap from '../../assets/hojas.webp?inline';
import { rng } from '../sim/util.js';
import { ROCK_DARK, ROCK_LIGHT } from './ground.js';
import { bytes, image } from './models.js';
import { placement } from './placement.js';
import { sunOf } from './sky.js';

// Tipos de superficie: 0 color fijo · 1 tinte · 2 luz encendida · 3 fachada · 4 teja · 5 piedra · 6 postigo · 7 segundo color · 8 hoja · 9 flor · 10 piedra seca · 11 ventana
const FINISH = {
  wall: ['#ffffff', 0.92, 3], trim: ['#d9c4a6', 0.9, 0], tile: ['#b1502f', 0.85, 4], shutter: ['#2f6f7a', 0.6, 6], wood: ['#6d4a30', 0.8, 0],
  glass: ['#1a222b', 0.08, 11], glow: ['#ffb868', 0.5, 2], iron: ['#1c1c20', 0.45, 0], bark: ['#6a4a38', 0.95, 0], leaf: ['#ffffff', 0.85, 8], leaf_dry: ['#d8c27a', 0.9, 8],
  leaf_dark: ['#93a878', 0.9, 8], leaf_grey: ['#d9dcc4', 0.9, 8], petal: ['#d8327e', 0.8, 9], straw: ['#b39a55', 0.9, 0], dry: ['#a39884', 0.92, 10],
  stone: ['#a5674a', 0.9, 5], red: ['#c33a26', 0.5, 0], white: ['#f3ebdd', 0.6, 0], black: ['#17171a', 0.6, 0], tint: ['#ffffff', 0.45, 1], tint2: ['#fff4e4', 0.5, 7],
  sail: ['#fbecd6', 0.8, 0], planks: ['#8c6b4b', 0.85, 0], rubber_b: ['#17171a', 0.7, 0],
};
const TINTS = {
  house0: ['#f6e8d2', '#f0cfa2', '#f7efe2', '#e7ab86', '#f3dcae', '#f8f1e6', '#d99a78', '#efe0c6', '#e9b7a0'], parasol: ['#e8533a', '#f3b33d', '#2f8f9b', '#f4efe6'],
  llaut: ['#2b6f8f', '#d9553a', '#3f7d5a'], sailboat: ['#27465e', '#f1e8da', '#8f2f2a', '#2f5b55'],
};
for (const k of [1, 2, 3, 4, 5]) TINTS[`house${k}`] = TINTS.house0;
const REACH = { tuft: 150, flowers: 420, bush: 420, shrub: 420 }; // metros
const LEAFY = /^(pine|bush|shrub|cypress|olive|flowers|tuft)/;

/** Lee las piezas del paisaje hechas en Blender. */
export async function loadThings(light = false) {
  const [ao, leaf] = await Promise.all([image(sceneAo, light ? 1024 : 0), image(leafMap)]);
  leaf.colorSpace = THREE.SRGBColorSpace;
  const b = bytes(sceneBin).buffer, n = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
  let o = 4 + n;
  const take = (T, count) => {
    const a = new T(b, o, count);
    o += Math.ceil(a.byteLength / 4) * 4;
    return a;
  };
  const c = new THREE.Color(), geo = {};
  for (const [id, d] of Object.entries(head.things)) {
    const p = take(Uint16Array, d.verts * 4), nr = take(Int8Array, d.verts * 4), tuv = take(Uint16Array, d.verts * 2), mat = take(Uint8Array, d.verts * 4), idx = take(Uint16Array, d.tris * 3);
    const pos = new Float32Array(d.verts * 3), rgb = new Float32Array(d.verts * 3), fin = new Float32Array(d.verts * 2), st = new Float32Array(d.verts * 2);
    for (let i = 0; i < d.verts; i++) {
      for (let k = 0; k < 3; k++) pos[i * 3 + k] = d.lo[k] + (p[i * 4 + k] / 65535) * d.ext[k];
      const f = FINISH[head.mats[d.remap[mat[i * 4]]]];
      c.set(f[0]).toArray(rgb, i * 3);
      fin.set([f[1], f[2]], i * 2);
      st[i * 2] = tuv[i * 2] / 65535;
      st[i * 2 + 1] = 1 - tuv[i * 2 + 1] / 65535;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(st, 2));
    g.setAttribute('base', new THREE.BufferAttribute(rgb, 3));
    g.setAttribute('fin', new THREE.BufferAttribute(fin, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.userData.top = d.lo[1] + d.ext[1];
    geo[id] = g;
  }
  return { geo, ao, leaf };
}

function material(ground, things, leafy) {
  const { mood } = ground, SUN = sunOf(mood);
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: leafy ? THREE.DoubleSide : THREE.FrontSide });
  const base = attribute('base', 'vec3'), fin = attribute('fin', 'vec2'), kind = fin.y, inst = attribute('itint', 'vec4'), vis = attribute('ivis', 'vec3');
  const is = (k) => kind.greaterThan(k - 0.5).and(kind.lessThan(k + 0.5));
  const gN = property('vec3', 'thingN'), gRough = property('float', 'thingRough'), gOcc = property('float', 'thingOcc'), gGlow = property('vec3', 'thingGlow');

  if (leafy) {
    // Brisa: la copa se mece más cuanto más alta
    const h = positionGeometry.y.max(0), q = time.mul(1.3).add(inst.w.mul(40));
    m.positionNode = positionLocal.add(vec3(q.sin().mul(h.mul(h)).mul(0.0022 * (1 + 2 * mood.rain)), 0, q.mul(1.37 + mood.rain).add(positionGeometry.x).sin().mul(h).mul(0.008 * (1 + 1.5 * mood.rain))));
  }
  m.colorNode = Fn(() => {
    const P = positionWorld, N = normalWorldGeometry.toVar();
    const patch = texture(ground.water, P.xz.add(P.y).div(7)).b.toVar();
    const col = base.toVar(), occ = float(1).toVar();
    gGlow.assign(vec3(0));
    gRough.assign(fin.x);
    if (leafy) {
      const lf = texture(things.leaf, uv()).toVar(), leaf = is(8).or(is(9)).toVar();
      Discard(leaf.and(lf.a.lessThan(mix(float(0.4), float(0.16), smoothstep(20, 110, positionView.z.negate())))));
      const tone = mix(vec3(0.5, 0.72, 0.5), vec3(0.95, 1.02, 0.66), inst.w);
      const own = select(is(9), vec3(luminance(lf.rgb)).mul(base).mul(mix(float(1.6), float(2.6), inst.w)), lf.rgb.mul(base).mul(tone).mul(1.15)).toVar();
      // Las matas de dentro de la copa reciben menos cielo
      const inner = smoothstep(-0.25, 0.75, N.y).mul(0.55).add(0.45);
      col.assign(select(leaf, own, base.mul(patch.mul(0.5).add(0.7))));
      occ.assign(select(leaf, inner, float(0.8)));
      // Contraluz: el sol atraviesa las acículas
      const through = N.dot(vec3(SUN.x, SUN.y, SUN.z)).negate().mul(0.35).add(0.4).clamp(0, 1);
      gGlow.assign(select(leaf, own.mul(vec3(...mood.leaf)).mul(through).mul(vis.x), vec3(0)));
      if (ground.lampAt) gGlow.addAssign(own.mul(ground.lampAt(P.xz)).mul(smoothstep(9, 1, positionGeometry.y)).mul(0.6));
      gN.assign(ground.toView(N));
    } else {
      occ.assign(texture(things.ao, uv()).r);
      const stone = is(5).toVar(), y = positionGeometry.y;
      const rock = ground.rockAt(P, N, 6).toVar(), fine = ground.rockAt(P, N, 1.7).toVar();
      col.assign(select(is(1), inst.rgb, col));
      col.assign(select(is(7), mix(base, vec3(0.012, 0.012, 0.015), inst.w.greaterThan(1.5).select(1, 0)), col));
      // Fachadas encaladas: desconchones, chorretones y zócalo más sucio
      const stain = smoothstep(2.2, 0, y).mul(0.22).add(patch.sub(0.5).mul(0.3)).add(fine.sub(0.5).mul(0.1));
      col.assign(select(is(3), inst.rgb.mul(stain.oneMinus()), col));
      col.assign(select(is(4), base.mul(fract(P.x.mul(2.9).floor().mul(12.99).add(P.z.mul(1.1).floor().mul(78.2)).sin().mul(437.5)).mul(0.5).add(0.72)).mul(patch.mul(0.4).add(0.8)).mul(mix(vec3(1.12, 0.98, 0.86), vec3(0.78, 0.8, 0.84), fract(inst.w.mul(7.3)))), col));
      // Muro de piedra seca: hiladas irregulares con la junta en sombra
      const dry = is(10).toVar(), G = positionGeometry, side = select(normalGeometry.x.abs().greaterThan(normalGeometry.z.abs()), G.z, G.x);
      const vy = G.y.div(0.3).add(patch.mul(0.7)).toVar(), row = floor(vy).toVar(), hr = fract(row.mul(127.1).add(inst.w.mul(91)).sin().mul(437.5)).toVar();
      const vx = side.div(hr.mul(0.3).add(0.32)).add(hr.mul(17)).toVar(), hs = fract(floor(vx).mul(12.99).add(row.mul(78.2)).sin().mul(437.5)).toVar();
      const edge = fract(vec2(vx, vy)).sub(0.5).abs().mul(vec2(0.46, 0.3)), gapD = float(0.23).sub(edge.x).min(float(0.15).sub(edge.y)).toVar();
      const joint = smoothstep(0.045, 0.012, gapD).mul(smoothstep(0.35, 0.08, fwidth(vy))).toVar();
      col.assign(select(dry, base.mul(hs.mul(0.5).add(0.62)).mul(fine.mul(0.5).add(0.7)).mul(joint.mul(0.6).oneMinus()), col));
      const w = inst.w;
      col.assign(select(is(6), select(w.lessThan(0.4), base, select(w.lessThan(0.7), vec3(0.055, 0.13, 0.07), vec3(0.17, 0.07, 0.035))), col));
      const wet = smoothstep(0.8, 0.1, P.y).toVar();
      col.assign(select(stone, mix(ROCK_DARK, mix(ROCK_LIGHT, vec3(0.61, 0.402, 0.254), P.y.mul(1.7).add(patch.mul(5)).sin().mul(0.25).add(0.25)), rock.mul(0.75).add(fine.mul(0.35))).mul(mix(float(1), float(0.42), wet)), col));
      gRough.assign(select(stone, mix(fin.x, float(0.3), wet), gRough));
      if (mood.soak) {
        col.assign(select(stone, mix(col, vec3(luminance(col)), 0.6), col));
        col.assign(select(is(2), col, col.mul(select(stone, vec3(0.5, 0.54, 0.57), vec3(0.78, 0.8, 0.82)))));
        gRough.mulAssign(smoothstep(8, 50, positionView.z.negate()).mul(0.3).add(0.7)); // de cerca brilla; de lejos parpadearía
      }
      gGlow.assign(select(is(2), base.mul(mood.lamps), vec3(0)));
      if (ground.lampAt) {
        // De noche, unas ventanas tienen luz y otras no: se decide por casa, planta y fachada
        const G2 = normalGeometry, face = select(G2.x.abs().greaterThan(G2.z.abs()), G2.x.sign().add(3), G2.z.sign()), bay = select(G2.x.abs().greaterThan(G2.z.abs()), positionGeometry.z, positionGeometry.x).div(1.9).floor();
        const dice = fract(inst.w.mul(91.7).add(floor(y.div(2.7)).mul(12.99)).add(face.mul(7.13)).add(bay.mul(3.71)).sin().mul(437.5)).toVar();
        const room = mix(vec3(1, 0.5, 0.17), vec3(1, 0.72, 0.42), fract(dice.mul(9.7))).mul(dice.mul(2.2).add(0.7));
        gGlow.assign(select(is(11).and(dice.greaterThan(0.52)), room, gGlow));
        // Lo que sube de las farolas por las fachadas
        const reach = smoothstep(10, 0.5, y).mul(N.y.abs().mul(-0.55).add(1));
        gGlow.addAssign(col.mul(ground.lampAt(P.xz.add(N.xz.mul(1.6)))).mul(reach).mul(0.75));
      }
      gN.assign(ground.toView(ground.bump(N, select(stone, rock.mul(0.16).add(fine.mul(0.06)), select(is(3), fine.mul(0.02), select(dry, fine.mul(0.05).sub(joint.mul(0.05)), float(0)))))));
    }
    gOcc.assign(occ.mul(mix(vis.z, float(1), smoothstep(0, 5, positionGeometry.y))));
    return col.mul(mix(float(0.5), float(1), occ));
  })();
  m.normalNode = gN;
  m.roughnessNode = gRough;
  m.aoNode = gOcc;
  m.emissiveNode = gGlow;
  // El sol llega o no según el pie y lo alto de cada pieza, calculado al colocarla
  m.receivedShadowNode = Fn(([shadow]) => shadow.mul(mix(vis.x, vis.y, attribute('high', 'float'))));
  return m;
}

/** ¿Llega el sol a este punto? Recorre el relieve hacia el sol. */
function sunVisible(track, SUN, x, y, z) {
  const k = 1 / Math.hypot(SUN.x, SUN.z), dx = SUN.x * k, dz = SUN.z * k, up = SUN.y * k;
  let open = 1;
  for (let d = 6; d < 420; d += 5 + d * 0.03) {
    const over = y + up * d - track.ground(x + dx * d, z + dz * d);
    open = Math.min(open, 0.5 + over / (d * 0.06 + 1));
    if (open <= 0) return 0;
    if (y + up * d > 75) break;
  }
  return Math.max(0, open);
}

export function createScenery(track, ground, things) {
  const SUN = sunOf(ground.mood), place = placement(track), group = new THREE.Group(), solid = material(ground, things, false), leafy = material(ground, things, true);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler(0, 0, 0, 'YXZ'), C = new THREE.Color();
  const r = rng(303);

  function build(id, list, { mirror = true, still = true } = {}) {
    const src = things.geo[id], g = new THREE.BufferGeometry(), top = src.userData.top, n = list.length;
    for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
    g.setIndex(src.index);
    const high = new Float32Array(src.attributes.position.count);
    for (let i = 0; i < high.length; i++) high[i] = Math.min(1, Math.max(0, src.attributes.position.getY(i) / top));
    g.setAttribute('high', new THREE.BufferAttribute(high, 1));
    const tint = new Float32Array(n * 4), vis = new Float32Array(n * 3);
    const m = new THREE.InstancedMesh(g, LEAFY.test(id) ? leafy : solid, n);
    list.forEach((o, i) => {
      E.set((r() - 0.5) * 2 * o.tilt, o.yaw, (r() - 0.5) * 2 * o.tilt);
      m.setMatrixAt(i, M.compose(P.set(o.x, o.y, o.z), Q.setFromEuler(E), S.setScalar(o.s)));
      const t = TINTS[id];
      C.set(o.color || (t ? t[o.tint % t.length] : '#f7efe2')).toArray(tint, i * 4);
      tint[i * 4 + 3] = o.w ?? r();
      vis[i * 3] = still ? sunVisible(track, SUN, o.x, o.y + 0.8, o.z) : 1;
      vis[i * 3 + 1] = still ? sunVisible(track, SUN, o.x, o.y + top * o.s, o.z) : 1;
      vis[i * 3 + 2] = 0.72;
    });
    g.setAttribute('itint', new THREE.InstancedBufferAttribute(tint, 4));
    g.setAttribute('ivis', new THREE.InstancedBufferAttribute(vis, 3));
    m.receiveShadow = true;
    if (!mirror) m.layers.set(1);
    if (!still) m.instanceMatrix.setUsage(THREE.DynamicDrawUsage), (m.frustumCulled = false);
    else m.computeBoundingSphere();
    group.add(m);
    return m;
  }

  const small = [];
  for (const [id, all] of Object.entries(place)) {
    if (id === 'sailboat' || id === 'lamp' || !all.length) continue;
    const list = ground.light && /^(bush|shrub|tuft)/.test(id) ? all.filter((_, i) => i % 2) : all;
    // Por parcelas: así se descarta lo que no se ve
    const cells = new Map(), far = REACH[id.replace(/\d/, '')], size = far ? 160 : 210;
    for (const o of list) {
      const k = list.length > 20 ? `${Math.floor(o.x / size)},${Math.floor(o.z / size)}` : '';
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(o);
    }
    for (const part of cells.values()) {
      const m = build(id, part, { mirror: !(ground.light ? /^(bush|parasol|pine|rock|shrub|tuft|olive|cypress|flowers|crag)/ : /^(bush|parasol|shrub|tuft|flowers|olive|cypress)/).test(id) });
      if (far) small.push({ m, far, c: m.boundingSphere.center });
    }
  }
  const boats = { list: place.sailboat, mesh: build('sailboat', place.sailboat, { still: false }) };
  const buoys = build('buoy', track.buoys.map((b) => ({ x: b.x, y: 0, z: b.z, yaw: 0, s: 1, tint: 0, tilt: 0, color: b.side > 0 ? '#ef3d2a' : '#ffc21f', w: b.side > 0 ? 1 : 2 })), { still: false });
  buoys.castShadow = true;
  /** Lo menudo solo se dibuja donde se distingue. */
  const cull = (eye) => {
    for (const { m, far, c } of small) m.visible = Math.hypot(c.x - eye.x, c.z - eye.z) < far + 60;
  };
  return { cull, group, buoys, boats, place, lighthouse: place.lighthouse[0] };
}
