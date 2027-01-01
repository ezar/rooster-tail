import * as THREE from 'three/webgpu';
import {
  Fn, Loop, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, equirectUV, float, mix, normalize, positionGeometry, positionWorld, reflect,
  smoothstep, texture, uniform, uniformArray, vec2, vec3, vec4,
} from 'three/tsl';
import { clean } from './clean.js';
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

/** Transformada inversa de Fourier 2D en el sitio (n potencia de 2). */
function ifft2(re, im, n) {
  const line = (o, st) => {
    for (let i = 1, j = 0; i < n; i++) {
      let b = n >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) for (const a of [re, im]) [a[o + i * st], a[o + j * st]] = [a[o + j * st], a[o + i * st]];
    }
    for (let len = 2; len <= n; len <<= 1) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos((2 * Math.PI * k) / len), s = Math.sin((2 * Math.PI * k) / len);
      for (let i = k; i < n; i += len) {
        const a = o + i * st, b = a + (len / 2) * st, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  };
  for (let k = 0; k < n; k++) line(k * n, 1);
  for (let k = 0; k < n; k++) line(k, n);
}

/**
 * Rizado de viento: azulejo de mar con espectro direccional (el viento sopla hacia +x), pendiente media cuadrática 1.
 * RG = pendiente, B = pendiente². Al alejarse, los mipmaps promedian ambas y su diferencia dice cuánta rugosidad se ha perdido.
 */
function rippleTexture(n = 256) {
  const r = rng(5), N = n * n, gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283 * r());
  // Alturas complejas al azar; la parte real de cada transformada es un campo coherente con las demás
  const hr = new Float32Array(N), hi = new Float32Array(N);
  const each = (f) => {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) f(i < n / 2 ? i : i - n, j < n / 2 ? j : j - n, j * n + i);
  };
  each((kx, kz, q) => {
    const k = Math.hypot(kx, kz);
    if (k < 2.5 || k > 70) return;
    const c = kx / k, amp = ((0.12 + (c > 0 ? 1 : 0.12) * c * c) * Math.exp(-((k / 46) ** 2))) / k ** 2.05;
    hr[q] = gauss() * amp;
    hi[q] = gauss() * amp;
  });
  const field = (w) => { // multiplica por i·w(k) y transforma
    const re = new Float32Array(N), im = new Float32Array(N);
    each((kx, kz, q) => {
      const f = w(kx, kz);
      re[q] = -hi[q] * f;
      im[q] = hr[q] * f;
    });
    ifft2(re, im, n);
    return re;
  };
  const sx = field((x) => x), sz = field((x, z) => z);
  const ox = field((x, z) => -x / (Math.hypot(x, z) || 1)), oz = field((x, z) => -z / (Math.hypot(x, z) || 1));
  const rms = (...f) => Math.sqrt(f.reduce((t, a) => t + a.reduce((u, v) => u + v * v, 0), 0) / N);
  const ks = 1 / rms(sx, sz), kd = 1.2 / rms(ox, oz);
  const at = (a, x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, w = (p, q) => a[((q % n) + n) % n * n + ((p % n) + n) % n];
    return (w(i, j) * (1 - u) + w(i + 1, j) * u) * (1 - v) + (w(i, j + 1) * (1 - u) + w(i + 1, j + 1) * u) * v;
  };
  const data = new Uint16Array(N * 4);
  for (let j = 0, q = 0; j < n; j++) for (let i = 0; i < n; i++, q++) {
    const x = i + ox[q] * kd, y = j + oz[q] * kd, a = at(sx, x, y) * ks, b = at(sz, x, y) * ks; // crestas afiladas, valles anchos
    data[q * 4] = half(a);
    data[q * 4 + 1] = half(b);
    data[q * 4 + 2] = half(a * a + b * b);
    data[q * 4 + 3] = 15360;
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
  const time = uniform(0), center = uniform(new THREE.Vector2()), wakeCenter = uniform(new THREE.Vector2()), useRefl = uniform(1), reflSize = uniform(new THREE.Vector2(1, 1));
  const wakeData = new Uint16Array(WAKE_N * WAKE_N * 2);
  const wakeTex = new THREE.DataTexture(wakeData, WAKE_N, WAKE_N, THREE.RGFormat, THREE.HalfFloatType);
  wakeTex.wrapS = wakeTex.wrapT = THREE.RepeatWrapping;
  wakeTex.magFilter = wakeTex.minFilter = THREE.LinearFilter;
  wakeTex.needsUpdate = true;
  // De noche: balizas (x, z, potencia, 1 roja / 0 ámbar) y foco de la moto (posición y rumbo)
  const night = land.mood.night ? { lights: track.buoys.map((b) => new THREE.Vector4(b.x, b.z, 1, 0)), head: uniform(new THREE.Vector4(0, 0, 0, 1)), headOn: uniform(0) } : null;
  const beacons = night && uniformArray(night.lights, 'vec4');
  const ripple = rippleTexture(), shore = shoreTexture(track);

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

  // Capas de rizado: tamaño del azulejo (m), giro respecto al viento, velocidad (m/s) y pendiente media cuadrática
  const swell = sea.waves.reduce((a, b) => (b.amp > a.amp ? b : a)), wind = Math.atan2(swell.dz, swell.dx);
  const LAYERS = [[31, 0.32, 2.6, 0.022], [9.7, -0.41, 1.5, 0.032], [2.9, 0.12, 0.8, 0.045]];
  const layer = (p, [size, turn, speed]) => {
    const c = Math.cos(wind + turn), s = Math.sin(wind + turn);
    const t = texture(ripple, vec2(p.x.mul(c).add(p.y.mul(s)).sub(time.mul(speed)), p.y.mul(c).sub(p.x.mul(s))).div(size)).toVar();
    return { slope: vec2(t.x.mul(c).sub(t.y.mul(s)), t.x.mul(s).add(t.y.mul(c))), lost: t.z.sub(t.xy.dot(t.xy)).max(0) };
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
    let g = vec2(0), lost = float(0.0011); // lost: pendiente² que ya no se distingue y pasa a ser rugosidad
    for (const v of sea.waves) {
      const ph = phase(v, p).toVar();
      let d = ph.cos().mul(ph.sin().mul(2 * SHARP).add(1)).mul(v.amp * v.k);
      const near = v.swell ? m : smoothstep(v.k > 0.5 ? 260 : 700, 30, dist).toVar();
      d = d.mul(near);
      if (!v.swell) lost = lost.add(near.mul(near).oneMinus().mul((v.amp * v.k) ** 2 / 2));
      g = g.add(vec2(v.dx, v.dz).mul(d));
    }
    const ww = wakeWeight(p).toVar();
    const e = 1 / WAKE_N, u = wakeUV(p).toVar();
    const wk = texture(wakeTex, u).level(0).toVar();
    const tap = (x, y) => texture(wakeTex, u.add(vec2(x * e, y * e))).level(0).r;
    const wg = vec2(tap(1, 0).sub(tap(-1, 0)), tap(0, 1).sub(tap(0, -1))).div(2 * WAKE_CELL).mul(ww);
    // Rachas: manchas de viento que rizan el agua y dejan otras zonas como un espejo
    const gust = texture(land.water, p.div(210).add(vec2(time.mul(0.006), time.mul(0.0035)))).b.mul(0.65).add(texture(land.water, p.div(71).sub(vec2(time.mul(0.008), 0))).b.mul(0.35)).toVar();
    const breeze = smoothstep(0.3, 0.68, gust).mul(W.gusts[1]).add(W.gusts[0]);
    const dg = vec2(0).toVar();
    for (const L of LAYERS) {
      const { slope: q, lost: w } = layer(p, L), k = breeze.mul(L[3] * W.rough).toVar();
      dg.addAssign(q.mul(k));
      lost = lost.add(w.mul(k).mul(k));
    }
    if (land.mood.rain) { // la lluvia pica la superficie
      const d3 = texture(ripple, p.div(1.35).add(vec2(time.mul(0.9).floor().mul(0.37), time.mul(1.7).fract().mul(0.05))));
      dg.addAssign(d3.xy.mul(0.045).mul(smoothstep(45, 8, dist)));
    }
    const rough2 = lost.toVar(), rough = rough2.sqrt().toVar();
    const slope = g.add(wg).add(dg).toVar();
    const N = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();

    // De lejos solo se ven las caras de las olas que miran a la cámara: el reflejo sube hacia el cielo alto
    const flat = normalize(vec2(V.x, V.z)), lean = rough2.div(V.y.max(0).add(rough).max(0.01)).mul(0.55);
    const Ns = normalize(N.add(vec3(flat.x, 0, flat.y).mul(lean))).toVar();
    // Reflejo del cielo, tanto más borroso cuanto más rizada está el agua que no se distingue
    const R = reflect(V.negate(), Ns).toVar();
    const Rk = normalize(vec3(R.x, R.y.abs().max(0.02), R.z)).toVar();
    const sky = texture(skyTex, equirectUV(Rk)).level(rough.mul(17).add(0.35).min(3.6)).rgb.mul(flash.mul(1.6).add(1)).toVar();
    // Reflejo de la escena: el rayo reflejado, visto desde la cámara simétrica bajo el agua, avanza REACH metros
    const REACH = 4, hit = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(positionWorld.add(vec3(Rk.x, Rk.y.negate(), Rk.z).mul(REACH)), 1)).toVar();
    const at = hit.xy.div(hit.w.max(0.01)).mul(vec2(-0.5, -0.5)).add(0.5).clamp(0.004, 0.996).toVar();
    const blur = rough.mul(REACH * 0.6).div(dist.add(REACH)).mul(reflSize.y).max(1).log2();
    const pl = texture(reflTex, at).level(blur).toVar();
    if (night) {
      // Las olas estiran cada luz hacia la cámara: varias lecturas a lo largo de la vertical
      const span = float(0.055).mul(smoothstep(4, 60, dist)).add(0.006), jag = texture(ripple, p.div(3.7).add(time.mul(0.05))).x.mul(0.3);
      for (const [o, w] of [[-1, 0.5], [-0.45, 0.85], [0.5, 0.85], [1.15, 0.5], [2, 0.28]]) pl.addAssign(texture(reflTex, at.add(vec2(jag.mul(0.004), span.mul(jag.add(o)))).clamp(0.004, 0.996)).level(blur.add(0.5)).mul(w));
      pl.divAssign(3.98);
    }
    const refl = mix(sky, pl.rgb.div(pl.a.max(0.001)), pl.a.clamp(0, 1).mul(useRefl));
    const nv = Ns.dot(V).max(0.0).toVar();
    const fres = nv.oneMinus().max(0).pow(rough.mul(-2.69).exp().mul(5)).div(rough.pow(1.5).mul(11).add(1)).mul(0.98).add(0.02).mul(0.92);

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

    // Destello del sol: qué parte de las caras diminutas del agua lo devuelve a la cámara (Cox y Munk)
    const H = normalize(V.add(uniform(SUN))).toVar(), miss = H.xz.negate().div(H.y).sub(slope).toVar();
    const facets = miss.dot(miss).div(rough2.mul(-2)).exp().div(rough2.mul(6.283).mul(H.y.pow(4)));
    const glint = facets.mul(H.dot(V).max(0).oneMinus().pow(5).mul(0.98).add(0.02)).div(V.y.max(0.06).mul(4)).mul(W.sun).min(W.sun * 1.6);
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
    if (night) {
      // Luz que cae sobre el agua: farolas del muelle, balizas y foco. La espuma la devuelve casi toda; el agua lisa, muy poca
      const glow = land.lampAt(p).toVar();
      Loop(night.lights.length, ({ i }) => {
        const b = beacons.element(i), q = p.sub(b.xy).length().div(13).oneMinus().max(0);
        glow.addAssign(mix(vec3(1, 0.5, 0.05), vec3(1, 0.09, 0.04), b.w).mul(q.mul(q).mul(q).mul(b.z).mul(1.6)));
      });
      const ray = p.sub(night.head.xy).toVar(), ahead = ray.dot(night.head.zw).toVar(), aside = ray.x.mul(night.head.w).sub(ray.y.mul(night.head.z)).abs();
      const cone = smoothstep(0.42, 0.1, aside.div(ahead.max(0.5))).mul(smoothstep(1.2, 5, ahead)).mul(ahead.mul(-0.055).exp()).mul(night.headOn).toVar();
      const facing = N.xz.dot(night.head.zw).mul(-2.6).add(0.55).clamp(0.05, 1.6); // las caras que miran al foco
      const beam = vec3(0.75, 0.88, 1).mul(cone.mul(facing)).toVar();
      glow.addAssign(beam.mul(0.5));
      col.addAssign(beam.mul(vec3(0.1, 0.19, 0.2)).mul(foam.oneMinus()));
      col.addAssign(glow.mul(foam.mul(lace.mul(0.4).add(0.6)).mul(0.8).add(vec3(0.045, 0.085, 0.09).mul(foam.oneMinus()))));
    }
    // Agua aireada bajo la estela
    col.addAssign(V3(W.air).mul(wakeFoam.sqrt().mul(1.5).mul(foam.mul(-0.7).add(1))));

    // Bruma hacia el horizonte
    const hz = texture(skyTex, equirectUV(normalize(vec3(V.x.negate(), 0.03, V.z.negate())))).level(3).rgb.mul(flash.mul(1.4).add(1));
    const fog = float(1).sub(dist.mul(-land.mood.fog).exp()).max(0).pow(1.6);
    return vec4(clean(mix(col, hz, fog)), 1);
  })();

  const mesh = new THREE.Mesh(warpedGrid(), mat);
  mesh.frustumCulled = false;

  return {
    mesh, useRefl, reflSize, night,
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
