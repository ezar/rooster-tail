import * as THREE from 'three/webgpu';
import { Fn, float, floor, fract, hash, luminance, mix, screenUV, uniform, vec2, vec3 } from 'three/tsl';
import { clean } from './clean.js';
import { clamp } from '../sim/util.js';

/** Acabado de cámara: rayos de sol, gotas en el objetivo, viñeta y color. `light` prescinde de lo caro. */
export function createLens(color, glow) {
  const SUN = new THREE.Vector3(0, 0, -1), tone = uniform(new THREE.Vector3(1, 1, 1));
  let rain = 0;
  const sun = uniform(new THREE.Vector2()), rays = uniform(0), wet = uniform(0), aspect = uniform(1), slide = uniform(0);

  // Gotas: rejilla con una gota posible por celda; actúan como lentes diminutas.
  const drops = (p, n, seed) => {
    const g = p.mul(n), id = floor(g), h = hash(id.x.add(id.y.mul(57)).add(seed));
    const c = vec2(hash(id.x.mul(13).add(id.y.mul(91)).add(seed)), hash(id.x.mul(71).add(id.y.mul(17)).add(seed))).mul(0.5).add(0.25);
    const d = fract(g).sub(c), r = h.mul(0.16).add(0.05), on = h.lessThan(wet.mul(0.42)).select(float(1), float(0));
    return d.mul(r.oneMinus()).mul(d.length().smoothstep(r, r.mul(0.7))).mul(on);
  };
  const grade = (c, uv) => {
    const l = luminance(c);
    const sat = mix(vec3(l), c, 1.1).max(0);
    const con = sat.div(0.2).pow(vec3(1.07)).mul(0.2); // contraste alrededor del gris medio
    const cool = vec3(0.95, 1.0, 1.07), warm = vec3(1.035, 1.0, 0.95);
    const split = con.mul(mix(cool, warm, l.smoothstep(0.03, 0.7)));
    const v = uv.sub(0.5).length();
    return split.mul(v.smoothstep(0.95, 0.35).mul(0.32).add(0.68));
  };

  const halo = glow.getTextureNode();
  const full = Fn(() => {
    const p = vec2(screenUV.x.mul(aspect), screenUV.y);
    const off = drops(p.add(vec2(0, slide.mul(-0.12))), 7, 3).add(drops(p.add(vec2(0, slide.mul(-0.05))), 15, 41).mul(0.6)).toVar();
    const uv = screenUV.sub(off.mul(0.55)).clamp(0.001, 0.999).toVar();
    const base = clean(color.sample(uv).rgb).add(glow.rgb).toVar();
    // Rayos: se acumula el resplandor ya difuminado en dirección al sol, así que casas y pinos los recortan
    const step = sun.sub(uv).div(14), acc = vec3(0).toVar();
    for (let i = 0; i < 12; i++) {
      const s = halo.sample(uv.add(step.mul(i + 0.5)).clamp(0.001, 0.999)).rgb;
      acc.addAssign(s.min(1.2).mul(0.94 ** i));
    }
    return grade(base.add(acc.mul(rays).mul(tone)), screenUV);
  })();
  const light = grade(clean(color.rgb).add(glow.rgb), screenUV);

  const v = new THREE.Vector3(), f = new THREE.Vector3();
  let amount = 0;
  return {
    full, light,
    setMood(mood, dir) {
      SUN.copy(dir);
      tone.value.set(...mood.rays);
      rain = mood.rain;
      amount = 0;
    },
    splash: (k) => (amount = Math.min(1, amount + k)),
    update(camera, dt, race) {
      aspect.value = camera.aspect;
      v.copy(camera.position).addScaledVector(SUN, 1000).project(camera);
      const ahead = f.set(0, 0, -1).applyQuaternion(camera.quaternion).dot(SUN);
      sun.value.set(v.x * 0.5 + 0.5, 0.5 - v.y * 0.5);
      rays.value = 0.11 * clamp((ahead - 0.35) * 2.2, 0, 1);
      // Rociones cerca de una estela rival
      const me = race.player.ski;
      for (const r of race.racers) {
        if (r.isPlayer) continue;
        const dx = r.ski.x - me.x, dz = r.ski.z - me.z, d = Math.hypot(dx, dz);
        if (d < 9 && dx * me.vx + dz * me.vz > 0 && r.ski.speed > 9) amount = Math.min(0.75, amount + dt * 0.9);
      }
      amount = Math.max(dt ? rain * 0.3 : 0, amount - dt * 0.34); // con lluvia nunca queda seco
      wet.value = amount;
      slide.value += dt;
    },
  };
}
