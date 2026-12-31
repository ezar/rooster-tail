import * as THREE from 'three/webgpu';
import { equirectUV, float, floor, fract, mx_noise_float, positionLocal, texture, time, uniform, vec2, vec3 } from 'three/tsl';

export const sunOf = (mood) => new THREE.Vector3(...mood.sun).normalize();
const half = THREE.DataUtils.toHalfFloat;

/** Cielo del circuito calculado una sola vez a una textura equirectangular HDR. */
export function bakeSky(mood, w = 1536, h = 768) {
  const S = sunOf(mood);
  const data = new Uint16Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const el = ((j + 0.5) / h - 0.5) * Math.PI, y = Math.sin(el), ce = Math.cos(el);
    for (let i = 0; i < w; i++) {
      const az = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
      const x = Math.cos(az) * ce, z = Math.sin(az) * ce;
      const c = mood.sky(x, y, z, S);
      const o = (j * w + i) * 4;
      data[o] = half(c[0]);
      data[o + 1] = half(c[1]);
      data[o + 2] = half(c[2]);
      data[o + 3] = 15360; // 1.0
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Luna llena con sus mares y estrellas de brillo desigual. Va en la cúpula, no en la textura: ahí saldrían como manchas. */
function moonAndStars(d, sky, S) {
  const right = new THREE.Vector3(0, 1, 0).cross(S).normalize(), up = S.clone().cross(right), R = 0.027; // radio aparente: el triple del real, como la recuerda el ojo
  const p = vec2(d.dot(uniform(right)), d.dot(uniform(up))).div(R).toVar(), r = p.length().toVar(), front = d.dot(uniform(S)).greaterThan(0);
  const disc = front.select(r.smoothstep(1.02, 0.97), float(0)).toVar();
  const maria = mx_noise_float(vec3(p.mul(1.5), 3.1)).mul(0.6).add(mx_noise_float(vec3(p.mul(4.1), 8)).mul(0.25)).smoothstep(-0.12, 0.3);
  const face = maria.mul(0.55).add(0.45).mul(r.mul(r).mul(-0.25).add(1));
  // Celdas sobre una esfera a trozos: la cara mayor del vector decide el plano
  const a = d.abs().toVar(), xy = a.x.greaterThan(a.y).and(a.x.greaterThan(a.z)).select(d.yz.div(a.x.max(0.1)), a.y.greaterThan(a.z).select(d.xz.div(a.y.max(0.1)).add(5), d.xy.div(a.z.max(0.1)).add(11))).mul(58).toVar();
  const cell = floor(xy).toVar(), h = fract(cell.x.mul(127.1).add(cell.y.mul(311.7)).sin().mul(4375.85)).toVar(), h2 = fract(h.mul(917.3)).toVar(), h3 = fract(h.mul(4123.7));
  const off = fract(xy).sub(vec2(h2, h3).mul(0.7).add(0.15)).length();
  const bright = h2.pow(7).mul(2.4).add(0.16), twinkle = time.mul(h3.mul(2.5).add(1)).add(h.mul(40)).sin().mul(0.22).add(0.78);
  const star = off.smoothstep(0.075, 0.015).mul(h.greaterThan(0.66).select(bright, float(0))).mul(twinkle).mul(d.y.smoothstep(0.03, 0.28));
  const veil = sky.b.smoothstep(0.16, 0.07); // las nubes y el halo las tapan
  return sky.add(vec3(0.85, 0.92, 1).mul(star.mul(veil))).mul(disc.oneMinus()).add(vec3(1, 0.97, 0.9).mul(face).mul(disc).mul(1.75));
}

export function createSkyDome(skyTex, mood, flash) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const d = positionLocal.normalize();
  const mu = d.dot(uniform(sunOf(mood))).max(0);
  const disc = mu.smoothstep(0.99955, 0.9998);
  const sky = texture(skyTex, equirectUV(d)).level(0).rgb;
  m.colorNode = mood.night ? moonAndStars(d, sky, sunOf(mood)) : mood.disc ? sky.add(vec3(1, 0.62, 0.3).mul(disc.mul(14)).add(vec3(1, 0.5, 0.2).mul(mu.pow(float(900)).mul(1.6)))) : sky.mul(flash.mul(2.2).add(1)).add(vec3(0.05, 0.06, 0.08).mul(flash));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), m);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  return dome;
}
