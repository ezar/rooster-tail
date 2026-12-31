import * as THREE from 'three/webgpu';
import {
  Discard, Fn, cameraViewMatrix, dFdx, dFdy, float, luminance, mix, normalWorldGeometry, positionView, positionWorld, property, smoothstep, texture, time, vec2, vec3, vec4,
} from 'three/tsl';
import lightCala from '../../assets/luz.webp?inline';
import reliefCala from '../../assets/relieve.webp?inline';
import lightTrueno from '../../assets/luz-trueno.webp?inline';
import reliefTrueno from '../../assets/relieve-trueno.webp?inline';
import lightLuna from '../../assets/luz-luna.webp?inline';
import reliefLuna from '../../assets/relieve-luna.webp?inline';
import soilMap from '../../assets/suelo.webp?inline';
import waterMap from '../../assets/agua.webp?inline';
import { image } from './models.js';
import { MOODS } from './moods.js';

const BAKED = { cala: [lightCala, reliefCala], trueno: [lightTrueno, reliefTrueno], luna: [lightLuna, reliefLuna] };
let shared; // suelo y agua: las mismas texturas en todos los circuitos

const C = (h) => vec3(...new THREE.Color(h).toArray());

/** Texturas del terreno y luz horneada en Blender, más las funciones de sombreado que comparten suelo, rocas y agua. */
export async function loadGround(track, light = false) {
  const [lightMap, reliefMap] = BAKED[track.course.id], mood = MOODS[track.course.id];
  shared ||= Promise.all([image(soilMap, light ? 512 : 0), image(waterMap, light ? 512 : 0)]);
  const [lit, relief, [soil, water]] = await Promise.all([image(lightMap), image(reliefMap, light ? 1024 : 0), shared]);
  for (const t of [soil, water]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const { x0, z0, c, nx, nz } = track.field;
  const uvOf = (p) => p.sub(vec2(x0, z0)).div(vec2((nx - 1) * c, (nz - 1) * c));
  // Fuera del mapa, sol pleno
  const outside = (u) => u.x.lessThan(0).or(u.x.greaterThan(1)).or(u.y.lessThan(0)).or(u.y.greaterThan(1));
  // La misma sombra leída en CPU, para que el agua que salta a la sombra de la isla no brille
  const W = 256, cv = document.createElement('canvas'), g2 = cv.getContext('2d', { willReadFrequently: true });
  cv.width = cv.height = W;
  g2.drawImage(lit.image, 0, 0, W, W);
  const px = g2.getImageData(0, 0, W, W).data;
  const shadeAt = (x, z) => {
    const i = Math.floor(((x - x0) / ((nx - 1) * c)) * W), j = Math.floor(((z - z0) / ((nz - 1) * c)) * W);
    return i < 0 || j < 0 || i >= W || j >= W ? 1 : 0.25 + (px[(j * W + i) * 4] / 255) * 0.75;
  };
  const light2 = Fn(([p]) => {
    const u = uvOf(p).toVar();
    const v = outside(u).select(vec2(1), texture(lit, u).level(0).rg);
    if (!mood.clouds) return v;
    // Claros que corren con el viento: el sol solo pasa a ratos
    const gap = smoothstep(0.4, 0.62, texture(water, p.div(560).sub(vec2(time.mul(0.011), time.mul(0.013)))).level(2).b);
    return vec2(v.x.mul(gap.mul(0.9).add(0.1)), v.y);
  });
  /** Luz de las farolas en el suelo, horneada en Blender (canal azul, en raíz). */
  const lampAt = mood.night ? Fn(([p]) => {
    const u = uvOf(p).toVar(), b = outside(u).select(float(0), texture(lit, u).level(0).b);
    return vec3(...mood.lamp).mul(b.mul(b).mul(4));
  }) : null;
  /** Altura de la roca vista desde los tres ejes. */
  const rockAt = (p, n, scale) => {
    const w = n.abs().pow(4).toVar(), q = p.div(scale);
    return texture(soil, q.zy).bias(1).r.mul(w.x).add(texture(soil, q.xy).bias(1).r.mul(w.z)).add(texture(soil, q.xz).bias(1).r.mul(w.y)).div(w.x.add(w.y).add(w.z));
  };
  /** Relieve a partir de una altura en metros, con derivadas de pantalla. `fx`, `fy`: lo que cambia a un píxel de distancia la parte
   *  medida aparte, porque la derivada de la tarjeta va por bloques de 2×2 y de cerca se ve a cuadros. Devuelve la normal en mundo. */
  const bump = (N, h, fx = 0, fy = 0) => {
    const sx = dFdx(positionWorld).toVar(), sy = dFdy(positionWorld).toVar();
    const r1 = sy.cross(N).toVar(), r2 = N.cross(sx), det = sx.dot(r1).toVar();
    const grad = r1.mul(dFdx(h).add(fx)).add(r2.mul(dFdy(h).add(fy))).mul(det.sign());
    return N.mul(det.abs().max(1e-6)).sub(grad).normalize();
  };
  return {
    mood, soil, water, relief, uvOf, light2, lampAt, rockAt, bump, light,
    sunAt: (p) => light2(p).x,
    shadeAt,
    toView: (n) => cameraViewMatrix.mul(vec4(n, 0)).xyz.normalize(),
  };
}

export const ROCK_LIGHT = C('#b3866a'), ROCK_DARK = C('#54443f');

export function createLand(track, ground) {
  const { nx, nz, x0, z0, c } = track.field, k = ground.light ? 1 : 2;
  const w = (nx - 1) * k + 1, h = (nz - 1) * k + 1, s = c / k;
  const H = new Float32Array(w * h), map = new Int32Array(w * h).fill(-1), pos = [], idx = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) H[j * w + i] = track.ground(x0 + i * s, z0 + j * s);
  const vert = (i, j) => {
    const o = j * w + i;
    if (map[o] < 0) {
      map[o] = pos.length / 3;
      pos.push(x0 + i * s, H[o], z0 + j * s);
    }
    return map[o];
  };
  // En trozos de unos 160 m, para no dibujar lo que queda a la espalda
  const g0 = new THREE.BufferGeometry(), group = new THREE.Group(), step = Math.round(160 / s), chunks = [];
  for (let J = 0; J < h - 1; J += step) for (let I = 0; I < w - 1; I += step) {
    const from = idx.length;
    for (let j = J; j < Math.min(J + step, h - 1); j++) for (let i = I; i < Math.min(I + step, w - 1); i++) {
      const o = j * w + i;
      if (Math.max(H[o], H[o + 1], H[o + w], H[o + w + 1]) < -0.8) continue;
      const a = vert(i, j), b = vert(i + 1, j), d = vert(i, j + 1), e = vert(i + 1, j + 1);
      idx.push(a, d, b, b, d, e);
    }
    if (idx.length > from) chunks.push(idx.slice(from));
  }
  g0.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g0.setIndex(idx);
  g0.computeVertexNormals();

  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  // El color se evalúa primero y deja listo lo que piden después la normal, la rugosidad y la oclusión
  const gN = property('vec3', 'groundN'), gRough = property('float', 'groundRough'), gOcc = property('float', 'groundOcc'), gLamp = property('vec3', 'groundLamp');
  m.colorNode = Fn(() => {
    Discard(positionWorld.y.lessThan(-0.7));
    const P = positionWorld, u = ground.uvOf(P.xz).toVar(), N0 = normalWorldGeometry.toVar();
    const rel = texture(ground.relief, u).toVar();
    const inland = smoothstep(1, 3, P.y).toVar();
    const grad = rel.xy.sub(0.5).mul(3).mul(inland);
    const N1 = vec3(N0.x.div(N0.y).sub(grad.x), 1, N0.z.div(N0.y).sub(grad.y)).normalize().toVar();
    const cavity = rel.z.sub(0.5).mul(6).toVar();

    const big = texture(ground.water, P.xz.div(90)).b.toVar(), mid = texture(ground.water, P.xz.div(23)).b.toVar();
    const rock = ground.rockAt(P, N1, 9).toVar(), fine = ground.rockAt(P, N1, 2.3).toVar();
    const sandT = texture(ground.soil, P.xz.div(3.6)).g.toVar(), scrubT = texture(ground.soil, P.xz.div(6.1)).b.mul(0.55).add(texture(ground.soil, vec2(P.x.mul(0.8).sub(P.z.mul(0.6)), P.x.mul(0.6).add(P.z.mul(0.8))).div(17)).b.mul(0.55)).toVar();

    // Reparto: arena abajo, roca en lo empinado, matorral en el resto
    const wSand = smoothstep(3.4, 1.5, P.y.add(big.sub(0.5).mul(2.2)).add(rock.sub(0.5))).toVar();
    const wRock = smoothstep(0.86, 0.7, N1.y.add(scrubT.sub(0.5).mul(0.16)).add(mid.sub(0.5).mul(0.16))).mul(wSand.oneMinus()).toVar();
    const strata = P.y.mul(1.7).add(big.mul(9)).sin().mul(0.5).add(0.5);
    const rockC = mix(ROCK_DARK, mix(ROCK_LIGHT, C('#cdaa8a'), strata.mul(0.55)), rock.mul(0.75).add(fine.mul(0.35)));
    const sandC = mix(C('#c99a68'), C('#edcda0'), sandT.mul(0.6).add(mid.mul(0.45)));
    const earth = mix(C('#8a6a42'), C('#a98a55'), mid);
    const green = mix(C('#2c3a1e'), C('#66703a'), scrubT.mul(0.8).add(big.mul(0.25)));
    const scrubC = mix(earth, green, smoothstep(0.22, 0.5, scrubT.add(mid.sub(0.5).mul(0.7))));
    const col = mix(mix(scrubC, rockC, wRock), sandC, wSand).toVar();
    col.mulAssign(cavity.mul(0.35).add(1).clamp(0.55, 1.3));
    // Arena mojada junto al agua
    const place = texture(ground.water, P.xz.div(70)).level(3).b.toVar(), T = time.mul(0.75).add(place.mul(40)).toVar();
    // Resaca: cada ola sube deprisa por la arena, se retira despacio y deja la marca
    const swing = T.sin().add(T.mul(2).cos().mul(0.28)).mul(0.4).add(0.5).clamp(0, 1).toVar();
    const top = float(ground.mood.soak ? 0.62 : 0.4).mul(place.mul(0.7).add(0.65)).add(mid.sub(0.5).mul(0.16)).toVar();
    const line = mix(float(0.04), top, swing).toVar(), under = smoothstep(line.add(0.012), line.sub(0.012), P.y).mul(wRock.oneMinus()).toVar();
    const wet = smoothstep(top.add(0.16), top.sub(0.04), P.y).toVar();
    col.mulAssign(mix(float(1), float(0.48), wet));
    if (ground.mood.soak) { // empapado y sin sol cálido: más oscuro y con menos color
      col.assign(mix(col, vec3(luminance(col)), wRock.mul(0.35).add(0.2)).mul(mix(mix(vec3(0.5, 0.57, 0.55), vec3(0.42, 0.49, 0.55), wRock), vec3(0.42, 0.45, 0.46), wSand)));
    }

    // Lengua de espuma en el borde y encaje que se queda atrás al retirarse
    const lace = texture(ground.water, P.xz.div(2.6).add(vec2(T.sin().mul(0.05), 0))).r.toVar();
    const rim = smoothstep(line.sub(0.3), line.sub(0.03), P.y).mul(under), trail = smoothstep(top, line, P.y).mul(under.oneMinus()).mul(smoothstep(0.5, 0.75, lace)).mul(0.3).mul(smoothstep(-0.4, 0.6, T.cos().negate()));
    const froth = smoothstep(0.7, 1.15, rim.mul(0.85).add(lace.mul(0.8)).add(under.mul(0.12))).mul(under).max(trail.mul(wet)).mul(wSand).toVar();
    col.assign(mix(col.mul(mix(vec3(1), vec3(0.72, 0.9, 0.95), under)), vec3(ground.mood.soak ? 0.55 : 0.86), froth.mul(0.9)));

    const height = mix(mix(scrubT.mul(0.34), fine.mul(0.06), wRock), sandT.mul(mix(float(0.035), float(0.006), wet)).mul(smoothstep(60, 12, positionView.z.negate())), wSand);
    const crag = wRock.mul(wSand.oneMinus()).mul(0.5).toVar(), step = (d) => ground.rockAt(P.add(d), N1, 9).sub(rock).mul(crag);
    gN.assign(ground.toView(ground.bump(N1, height, step(dFdx(P)), step(dFdy(P)))));
    gRough.assign(mix(ground.mood.soak ? smoothstep(6, 45, positionView.z.negate()).mul(0.3).add(0.66) : float(0.95), float(0.42), wet));
    gRough.assign(mix(mix(gRough, float(0.12), under), float(0.8), froth));
    gOcc.assign(ground.light2(P.xz).y.mul(scrubT.mul(wRock.oneMinus()).mul(wSand.oneMinus()).mul(0.35).add(0.75)).clamp(0, 1));
    if (ground.lampAt) gLamp.assign(col.mul(ground.lampAt(P.xz)));
    return col;
  })();
  if (ground.lampAt) m.emissiveNode = gLamp;
  m.normalNode = gN;
  m.roughnessNode = gRough;
  m.aoNode = gOcc;
  m.receivedShadowNode = Fn(([shadow]) => shadow.mul(ground.sunAt(positionWorld.xz)));

  for (const list of chunks) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', g0.attributes.position);
    g.setAttribute('normal', g0.attributes.normal);
    g.setIndex(list);
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (const i of list) box.expandByPoint(v.fromBufferAttribute(g0.attributes.position, i));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
