import * as THREE from 'three/webgpu';
import { equirectUV, float, positionLocal, texture, uniform, vec3 } from 'three/tsl';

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

export function createSkyDome(skyTex, mood, flash) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const d = positionLocal.normalize();
  const mu = d.dot(uniform(sunOf(mood))).max(0);
  const disc = mu.smoothstep(0.99955, 0.9998);
  const sky = texture(skyTex, equirectUV(d)).level(0).rgb;
  m.colorNode = mood.disc ? sky.add(vec3(1, 0.62, 0.3).mul(disc.mul(14)).add(vec3(1, 0.5, 0.2).mul(mu.pow(float(900)).mul(1.6)))) : sky.mul(flash.mul(2.2).add(1)).add(vec3(0.05, 0.06, 0.08).mul(flash));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), m);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  return dome;
}
