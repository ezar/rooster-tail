import * as THREE from 'three/webgpu';
import { equirectUV, float, positionLocal, texture, uniform, vec3 } from 'three/tsl';
import { clamp, fbm, lerp, smoothstep } from '../sim/util.js';

export const SUN = new THREE.Vector3(-0.5, 0.155, -1).normalize();
const half = THREE.DataUtils.toHalfFloat;

/** Cielo de atardecer calculado una sola vez a una textura equirectangular HDR. */
export function bakeSky(w = 1536, h = 768) {
  const data = new Uint16Array(w * h * 4);
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  for (let j = 0; j < h; j++) {
    const el = ((j + 0.5) / h - 0.5) * Math.PI, y = Math.sin(el), ce = Math.cos(el);
    for (let i = 0; i < w; i++) {
      const az = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
      const x = Math.cos(az) * ce, z = Math.sin(az) * ce;
      const up = Math.abs(y);
      const flat = (x * SUN.x + z * SUN.z) / (Math.hypot(SUN.x, SUN.z) * Math.max(ce, 1e-3));
      const near = Math.pow(clamp(flat * 0.5 + 0.5, 0, 1), 2.2);
      const mu = clamp(x * SUN.x + up * SUN.y + z * SUN.z, -1, 1);
      const horizon = mix([0.5, 0.36, 0.46], [1.55, 0.66, 0.28], near);
      const mid = mix([0.24, 0.27, 0.5], [0.72, 0.42, 0.42], near);
      let c = mix(horizon, mid, smoothstep(0, 0.24, up));
      c = mix(c, [0.075, 0.16, 0.36], smoothstep(0.1, 0.8, up));
      const halo = Math.pow(Math.max(mu, 0), 60) * 1.5 + Math.pow(Math.max(mu, 0), 9) * 0.3;
      c = [c[0] + halo, c[1] + halo * 0.55, c[2] + halo * 0.24];
      if (y > 0.015) {
        const k = 1 / (y + 0.1), px = x * k, pz = z * k;
        const warp = fbm(px * 0.5 + 3, pz * 0.5, 3);
        const n = fbm(px * 0.42 + warp * 1.3 + 11, pz * 1.05 + warp + 4, 6);
        const cover = smoothstep(0.5, 0.74, n) * smoothstep(0.015, 0.12, y) * (1 - 0.45 * smoothstep(0.5, 1, y));
        if (cover > 0) {
          const thick = smoothstep(0.56, 0.84, n);
          const lit = mix([0.78, 0.5, 0.52], [2.1, 0.92, 0.42], near);
          const shade = mix([0.24, 0.22, 0.36], [0.5, 0.25, 0.3], near);
          c = mix(c, mix(lit, shade, thick), cover * 0.85);
        }
      }
      if (y < 0) c = mix(c, [0.05, 0.1, 0.14], smoothstep(0, 0.35, -y));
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

export function createSkyDome(skyTex) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const d = positionLocal.normalize();
  const mu = d.dot(uniform(SUN)).max(0);
  const disc = mu.smoothstep(0.99955, 0.9998);
  m.colorNode = texture(skyTex, equirectUV(d)).level(0).rgb.add(vec3(1, 0.62, 0.3).mul(disc.mul(14)).add(vec3(1, 0.5, 0.2).mul(mu.pow(float(900)).mul(1.6))));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), m);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  return dome;
}
