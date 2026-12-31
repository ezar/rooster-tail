import * as THREE from 'three/webgpu';
import {
  Fn, cameraPosition, equirectUV, float, mix, normalize, positionGeometry, positionWorld, reflect, screenUV,
  smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { SHARP } from '../sim/waves.js';
import { WAKE_CELL, WAKE_N } from '../sim/wake.js';
import { rng } from '../sim/util.js';
import { sunOf } from './sky.js';

const half = THREE.DataUtils.toHalfFloat;

/** Rejilla densa cerca del jugador que se abre hasta el horizonte. */
function warpedGrid() {
  const R = 170, n = R * 2 + 1;
  const pos = new Float32Array(n * n * 3);
  const w = (i) => {
    const a = Math.abs(i), f = Math.max(0, a - 56);
    return Math.sign(i) * (a * 0.5 + f * f * 0.006 + f ** 4 * 1.55e-5);
  };
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k += 3) {
    pos[k] = w(i - R);
    pos[k + 2] = w(j - R);
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  for (let j = 0, k = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.set([a, c, b, b, c, d], k);
    k += 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Rizado fino: pendientes periódicas (RG) y un ruido de espuma (B). */
function detailTexture(n = 256) {
  const r = rng(5), sx = new Float32Array(n * n), sz = new Float32Array(n * n), nz = new Float32Array(n * n);
  const add = (kx, kz, a, ph, foam) => {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const p = ((kx * i + kz * j) / n) * 2 * Math.PI + ph, c = Math.cos(p) * a, k = j * n + i;
      if (foam) nz[k] += c;
      else (sx[k] += c * kx), (sz[k] += c * kz);
    }
  };
  for (let q = 0; q < 42; q++) {
    const k = 2 + r() ** 1.6 * 22, a = r() * 6.283;
    add(Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), 0.32 / k ** 1.35, r() * 6.283, false);
  }
  for (let q = 0; q < 46; q++) {
    const k = 2 + r() * 26, a = r() * 6.283;
    add(Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), 1 / k ** 0.55, r() * 6.283, true);
  }
  let m = 0;
  for (const v of nz) m += v * v;
  m = Math.sqrt(m / nz.length);
  const data = new Uint16Array(n * n * 4);
  for (let k = 0; k < n * n; k++) {
    data[k * 4] = half(sx[k]);
    data[k * 4 + 1] = half(sz[k]);
    // Crestas finas (|ruido| pequeño) = filamentos de espuma.
    data[k * 4 + 2] = half(Math.max(0, 1 - Math.abs(nz[k] / m) * 0.9));
    data[k * 4 + 3] = 15360;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Profundidad del fondo (0 = playa, 1 = hondo) para aclarar el agua junto a la orilla. */
function shoreTexture(track) {
  const { nx, nz, x0, z0, c } = track.field;
  const data = new Uint16Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) data[j * nx + i] = half(track.ground(x0 + i * c, z0 + j * c));
  const t = new THREE.DataTexture(data, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  t.unpackAlignment = 1;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createWater(track, skyTex, reflTex, land, flash) {
  const { sea } = track, SUN = sunOf(land.mood), W = land.mood.water, V3 = (a) => vec3(...a);
  const time = uniform(0), center = uniform(new THREE.Vector2()), wakeCenter = uniform(new THREE.Vector2()), useRefl = uniform(1);
  const wakeData = new Uint16Array(WAKE_N * WAKE_N * 2);
  const wakeTex = new THREE.DataTexture(wakeData, WAKE_N, WAKE_N, THREE.RGFormat, THREE.HalfFloatType);
  wakeTex.wrapS = wakeTex.wrapT = THREE.RepeatWrapping;
  wakeTex.magFilter = wakeTex.minFilter = THREE.LinearFilter;
  wakeTex.needsUpdate = true;
  const detail = detailTexture(), shore = shoreTexture(track);

  const mask = (p) => {
    const t = float(sea.calm).sub(p.x.mul(sea.dir[0])).sub(p.y.mul(sea.dir[1])).div(sea.calm - sea.full).clamp(0, 1);
    return t.mul(t).mul(float(3).sub(t.mul(2))).mul(1 - sea.min).add(sea.min);
  };
  const phase = (v, p) => p.x.mul(v.k * v.dx).add(p.y.mul(v.k * v.dz)).sub(time.mul(v.om)).add(v.phase);
  const waveH = (p) => {
    const m = mask(p).toVar();
    let h = float(0);
    for (const v of sea.waves) {
      const s = phase(v, p).sin().toVar();
      const e = s.add(s.mul(s).sub(0.5).mul(SHARP)).mul(v.amp);
      h = h.add(v.swell ? e.mul(m) : e);
    }
    return h;
  };
  const wakeUV = (p) => p.div(WAKE_CELL).add(0.5).div(WAKE_N);
  const wakeWeight = (p) => {
    const d = p.sub(wakeCenter).abs();
    return smoothstep(float((WAKE_N * WAKE_CELL) / 2 - 2), float((WAKE_N * WAKE_CELL) / 2 - 16), d.x.max(d.y));
  };

  const mat = new THREE.MeshBasicNodeMaterial({ fog: false });
  mat.positionNode = Fn(() => {
    const p = positionGeometry.xz.add(center).toVar();
    const far = positionGeometry.xz.length();
    const y = waveH(p).mul(smoothstep(1100, 350, far)).add(texture(wakeTex, wakeUV(p)).level(0).r.mul(wakeWeight(p)));
    return vec3(p.x, y, p.y);
  })();

  mat.colorNode = Fn(() => {
    const p = positionWorld.xz.toVar();
    const toCam = cameraPosition.sub(positionWorld).toVar();
    const dist = toCam.length().toVar();
    const V = toCam.div(dist).toVar();

    // Pendiente: olas analíticas + estela + rizado
    const m = mask(p).toVar();
    let g = vec2(0);
    for (const v of sea.waves) {
      const ph = phase(v, p).toVar();
      let d = ph.cos().mul(ph.sin().mul(2 * SHARP).add(1)).mul(v.amp * v.k);
      d = v.swell ? d.mul(m) : d.mul(smoothstep(v.k > 0.5 ? 260 : 700, 30, dist));
      g = g.add(vec2(v.dx, v.dz).mul(d));
    }
    const ww = wakeWeight(p).toVar();
    const e = 1 / WAKE_N, u = wakeUV(p).toVar();
    const wk = texture(wakeTex, u).level(0).toVar();
    const tap = (x, y) => texture(wakeTex, u.add(vec2(x * e, y * e))).level(0).r;
    const wg = vec2(tap(1, 0).sub(tap(-1, 0)), tap(0, 1).sub(tap(0, -1))).div(2 * WAKE_CELL).mul(ww);
    // Rachas: manchas de viento que rizan el agua y dejan otras zonas como un espejo
    const gust = texture(land.water, p.div(210).add(vec2(time.mul(0.006), time.mul(0.0035)))).b.mul(0.65).add(texture(land.water, p.div(71).sub(vec2(time.mul(0.008), 0))).b.mul(0.35)).toVar();
    const breeze = smoothstep(0.3, 0.68, gust).mul(1.15).add(0.45);
    const d1 = texture(detail, p.div(5.3).add(vec2(time.mul(0.05), time.mul(0.034))));
    const d2 = texture(detail, p.yx.div(17).add(vec2(time.mul(-0.021), time.mul(0.026))));
    const dg = d1.xy.mul(0.055).add(d2.yx.mul(0.05)).mul(breeze).mul(W.rough).toVar();
    if (land.mood.rain) { // la lluvia pica la superficie
      const d3 = texture(detail, p.div(1.35).add(vec2(time.mul(0.9).floor().mul(0.37), time.mul(1.7).fract().mul(0.05))));
      dg.addAssign(d3.xy.mul(0.05).mul(smoothstep(45, 8, dist)));
    }
    else { // rizado de centímetros: solo se ve de cerca y quita el aspecto de plástico
      const d3 = texture(detail, p.yx.div(1.9).add(vec2(time.mul(0.11), time.mul(-0.08)))), d4 = texture(detail, p.div(0.83).sub(vec2(time.mul(0.16), time.mul(0.12))));
      dg.addAssign(d3.xy.mul(0.034).add(d4.yx.mul(0.02)).mul(breeze).mul(smoothstep(38, 5, dist)));
    }
    const slope = g.add(wg).add(dg).toVar();
    const N = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();

    // Reflejo del cielo + reflejo plano de la escena
    const R = reflect(V.negate(), N).toVar();
    const Rk = normalize(vec3(R.x, R.y.abs().max(0.02), R.z)).toVar();
    const lod = smoothstep(15, 500, dist).mul(2.6).add(0.6);
    const sky = texture(skyTex, equirectUV(Rk)).level(lod).rgb.mul(flash.mul(1.6).add(1)).toVar();
    const wob = N.xz.mul(vec2(0.1, 0.16)).mul(float(1).sub(smoothstep(150, 700, dist).mul(0.7)));
    const pl = texture(reflTex, vec2(screenUV.x.oneMinus(), screenUV.y).add(wob)).level(0);
    const refl = mix(sky, pl.rgb.div(pl.a.max(0.001)), pl.a.clamp(0, 1).mul(useRefl));
    const nv = N.dot(V).max(0.0).toVar();
    const fres = nv.oneMinus().pow(5).mul(0.96).add(0.03).mul(0.86);

    // Color del agua
    const { x0, z0, c, nx, nz } = track.field;
    const ground = texture(shore, p.sub(vec2(x0, z0)).div(c).add(0.5).div(vec2(nx, nz))).level(0).r.toVar();
    const lamp = land.light2(p).toVar(), sunny = lamp.x;
    // Fondo de arena visto a través del agua: refracción, absorción por colores y cáusticas
    const depth = positionWorld.y.sub(ground).max(0).toVar();
    const seen = p.sub(V.xz.div(V.y.max(0.25)).mul(depth.min(3)).mul(0.42)).add(slope.mul(depth.min(2.5)).mul(0.8)).toVar();
    const sand = texture(land.soil, seen.div(3.6)).g.mul(0.35).add(0.75);
    const weed = smoothstep(0.54, 0.72, texture(land.water, seen.div(47)).b).mul(smoothstep(0.8, 2.2, depth));
    const wob2 = vec2(time.mul(0.032), time.mul(0.021));
    const c1 = texture(land.water, seen.div(6.1).add(wob2)).g, c2 = texture(land.water, seen.yx.div(7.7).sub(wob2)).g;
    const caustic = c1.min(c2).mul(4.2).pow(1.35).mul(smoothstep(0.05, 0.8, depth)).mul(depth.mul(-0.33).exp()).mul(sunny.mul(0.8).add(0.2));
    const bed = mix(vec3(0.62, 0.45, 0.28), vec3(0.05, 0.075, 0.03), weed).mul(sand).mul(V3(W.bedAmb).add(V3(W.caustic).mul(caustic)).add(V3(W.bedSun).mul(sunny)));
    const path = depth.mul(float(1).add(V.y.max(0.2).reciprocal().mul(0.35)));
    const through = path.mul(vec3(-0.62, -0.17, -0.2)).exp();
    const turbid = mix(V3(W.deep), V3(W.shallow), smoothstep(-8.5, -1.2, ground)).mul(sunny.mul(0.3).add(0.7));
    const deep = mix(turbid, bed, through);
    const sunFlat = normalize(vec3(SUN.x, 0, SUN.z));
    const back = V.negate().dot(sunFlat).max(0).pow(2);
    const crest = positionWorld.y.mul(0.55).add(slope.length().mul(0.9)).clamp(0, 1.3);
    const sss = V3(W.sss).mul(crest.mul(back.mul(0.8).add(0.2))).mul(0.75).mul(sunny.mul(0.75).add(0.25));
    const body = deep.add(sss);

    const col = mix(body, refl, fres).toVar();

    // Destello del sol
    const sh = R.dot(uniform(SUN)).max(0).toVar();
    const glint = sh.pow(520).mul(9).add(sh.pow(70).mul(0.42));
    col.addAssign(V3(W.glint).mul(glint).mul(sunny));

    // Espuma
    const f1 = texture(land.water, p.div(6.4).add(slope.mul(0.06))).r;
    const f2 = texture(land.water, p.yx.div(12.3).add(vec2(time.mul(0.008), 0))).r;
    const close = smoothstep(55, 8, dist).toVar();
    const f3 = texture(land.water, p.yx.div(1.75).add(slope.mul(0.05))).r.toVar();
    const lace = f1.mul(0.62).add(f2.mul(0.5)).add(f3.sub(0.42).mul(close).mul(0.34)).toVar();
    const wakeFoam = wk.g.mul(ww).toVar();
    const cap = smoothstep(W.caps[0], W.caps[1], positionWorld.y.sub(wk.r).add(g.length().mul(0.8))).mul(W.caps[2]).mul(smoothstep(500, 120, dist)).mul(W.streaks ? smoothstep(0.3, 0.62, texture(land.water, p.div(31).add(vec2(time.mul(0.02), 0))).b).mul(0.75).add(0.25) : float(1));
    const swash = ground.mul(1.5).add(time.mul(0.9).add(p.x.mul(0.05)).sin().mul(0.35)).toVar();
    const beach = smoothstep(-1.1, 0.1, swash).mul(0.9);
    // Regueros de espuma que el temporal peina a favor del viento
    const along = p.x.mul(sea.dir[0]).add(p.y.mul(sea.dir[1])), across = p.x.mul(sea.dir[1]).sub(p.y.mul(sea.dir[0]));
    const comb = W.streaks ? smoothstep(0.52, 0.8, texture(land.water, vec2(across.div(17), along.div(150).sub(time.mul(0.012)))).b).mul(m).mul(0.42).mul(smoothstep(420, 60, dist)) : float(0);
    const amount = wakeFoam.pow(0.85).mul(1.02).add(cap).add(beach).add(comb).clamp(0, 1.25).toVar();
    const foam = smoothstep(amount.oneMinus(), amount.oneMinus().add(0.38), lace).mul(smoothstep(0.02, 0.2, amount)).toVar();
    // La espuma tiene cuerpo: burbujas y grumos con su luz y su sombra
    const px = 0.09, bx = texture(land.water, p.add(vec2(px, 0)).div(6.4)).r.sub(texture(land.water, p.sub(vec2(px, 0)).div(6.4)).r), bz = texture(land.water, p.add(vec2(0, px)).div(6.4)).r.sub(texture(land.water, p.sub(vec2(0, px)).div(6.4)).r);
    const Nf = normalize(N.sub(vec3(bx, 0, bz).mul(close.mul(1.5).add(0.5)).mul(foam))).toVar();
    const pits = mix(float(1), f3.mul(0.75).add(f1.mul(0.35)).add(0.2).min(1.15), close.mul(0.8).add(0.2));
    const lit = Nf.dot(uniform(SUN)).max(0).mul(V3(W.foamSun)).mul(sunny).add(f1.mul(0.12)).add(V3(W.foamAmb).mul(flash.add(1)));
    col.assign(mix(col, lit.mul(0.95).mul(pits), foam.mul(lace.mul(0.35).add(0.66)).min(0.94)));
    // Agua aireada bajo la estela
    col.addAssign(V3(W.air).mul(wakeFoam.sqrt().mul(1.5).mul(foam.mul(-0.7).add(1))));

    // Bruma hacia el horizonte
    const hz = texture(skyTex, equirectUV(normalize(vec3(V.x.negate(), 0.03, V.z.negate())))).level(3).rgb.mul(flash.mul(1.4).add(1));
    const fog = float(1).sub(dist.mul(-land.mood.fog).exp()).pow(1.6);
    return vec4(mix(col, hz, fog), 1);
  })();

  const mesh = new THREE.Mesh(warpedGrid(), mat);
  mesh.frustumCulled = false;

  return {
    mesh, useRefl,
    update(t, x, z, wake) {
      time.value = t;
      center.value.set(Math.round(x * 2) / 2, Math.round(z * 2) / 2);
      wakeCenter.value.set((wake.ci + WAKE_N / 2) * WAKE_CELL, (wake.cj + WAKE_N / 2) * WAKE_CELL);
      const { h, foam } = wake;
      for (let i = 0, k = 0; i < h.length; i++) {
        const a = h[i], b = foam[i];
        wakeData[k++] = a > 1e-4 || a < -1e-4 ? half(a) : 0;
        wakeData[k++] = b > 1e-3 ? half(b) : 0;
      }
      wakeTex.needsUpdate = true;
    },
  };
}
