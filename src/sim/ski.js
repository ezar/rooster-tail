import { clamp, wrapAngle } from './util.js';

/**
 * Moto de agua. Ejes: y arriba; con yaw = 0 mira hacia +z y su derecha es -x.
 * pitch > 0 = morro arriba; roll > 0 = inclinada a la derecha.
 */
export const MODELS = {
  agil: { id: 'agil', name: 'Libélula', kind: 'Ágil', vmax: 27, accel: 11.5, turn: 1.55, grip: 2.7, air: 1.2, stats: [3, 5, 5] },
  equilibrada: { id: 'equilibrada', name: 'Marrajo', kind: 'Equilibrada', vmax: 28.2, accel: 10.5, turn: 1.32, grip: 2.4, air: 1, stats: [4, 4, 4] },
  rapida: { id: 'rapida', name: 'Tramontana', kind: 'Rápida', vmax: 29.6, accel: 9.8, turn: 1.27, grip: 2.1, air: 0.86, stats: [5, 3, 3] },
};

const G = 11.5;
const FLOAT = 0.26; // calado: por encima de esto el casco ya no toca el agua
const HUMP = 6.5; // velocidad de la joroba de planeo
const W = { x: 0, z: 0 };
const SKIM = 0.35; // margen de contacto en metros
const TAU = Math.PI * 2;
const C0 = 0.12;
export const CRASH_TIME = 2.4;

export class Ski {
  constructor(model = MODELS.equilibrada) {
    this.model = model;
    this.place(0, 0, 0, 0);
  }

  place(x, y, z, yaw) {
    Object.assign(this, {
      x, y, z, yaw, vx: 0, vy: 0, vz: 0, pitch: 0, roll: 0, yawV: 0, pitchV: 0, rollV: 0,
      boost: 0.25, boosting: false, wet: 1, jet: 1, airT: 0, preload: 0, lean: 0, steer: 0, throttle: 0,
      crashed: 0, limp: 0, flip: 0, spin: 0, tricks: 0, trickName: '', prevH: null, slopePitch: 0, slopeRoll: 0, wakeJumped: false, dig: 0,
    });
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  addBoost(v) {
    this.boost = clamp(this.boost + v, 0, 1);
  }

  /**
   * world.height(x,z) → superficie total. world.emit(type, ski, data) → sucesos.
   * input: throttle 0..1, brake 0..1, steer -1..1 (derecha +), turbo, lean (bool), pitchIn -1..1 (+ = hacia atrás)
   */
  step(dt, input, world) {
    const m = this.model;
    const alive = this.crashed <= 0;
    if (!alive) {
      this.crashed -= dt;
      if (this.crashed <= 0) {
        this.crashed = 0;
        this.pitch = this.slopePitch;
        this.roll = 0;
        this.pitchV = this.rollV = this.yawV = 0;
        world.emit('remount', this);
      }
    }
    if (this.limp > 0) this.limp = Math.max(0, this.limp - dt);
    const throttle = alive ? clamp(input.throttle, 0, 1) : 0;
    const brake = alive ? clamp(input.brake, 0, 1) : 0;
    const steer = alive ? clamp(input.steer, -1, 1) : 0;
    const lean = alive && !!input.lean;
    this.throttle += (throttle - this.throttle) * Math.min(1, dt * 9);
    this.steer += (steer - this.steer) * Math.min(1, dt * 8);
    this.lean += ((lean ? 1 : 0) - this.lean) * Math.min(1, dt * 7);

    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const rx = -cy, rz = sy; // derecha
    const hF = world.height(this.x + sy * 1.35, this.z + cy * 1.35);
    const hB = world.height(this.x - sy * 1.25, this.z - cy * 1.25);
    const hR = world.height(this.x + rx * 0.55, this.z + rz * 0.55);
    const hL = world.height(this.x - rx * 0.55, this.z - rz * 0.55);
    const h = (hF + hB + hR + hL) / 4;
    const surfV = this.prevH === null ? 0 : clamp((h - this.prevH) / dt, -14, 14);
    this.prevH = h;
    const gF = (hF - hB) / 2.6, gR = (hR - hL) / 1.1;
    this.slopePitch = Math.atan(gF);
    this.slopeRoll = clamp(-Math.atan(gR), -0.7, 0.7);

    let fv = this.vx * sy + this.vz * cy;
    let lv = this.vx * rx + this.vz * rz;
    // El agua también se mueve: el casco roza contra ella, no contra el mundo
    W.x = W.z = 0;
    world.flow?.(this.x, this.z, W);
    const wf = W.x * sy + W.z * cy, wl = W.x * rx + W.z * rz;

    const depth = h + Math.min(0.1, Math.abs(fv) * 0.004) - this.y;
    const buoy = clamp((depth + FLOAT) / FLOAT, 0, 1);
    // Contacto con margen: en el rizado la bomba sigue tragando agua y hay control; solo se vuela en saltos de verdad.
    const wet = clamp((depth + FLOAT + SKIM) / SKIM, 0, 1);
    const wasAir = this.airT;
    this.wet = wet;
    const rearDepth = hB - (this.y - Math.sin(this.pitch) * 1.25) + FLOAT;
    const upright = Math.cos(this.pitch) > 0.3 && Math.cos(this.roll) > 0.3;
    this.jet = upright ? clamp((rearDepth + SKIM) / SKIM, 0, 1) : 0;

    // --- vertical
    let ay = -G;
    if (depth > -FLOAT) {
      const rel = surfV - this.vy;
      ay += clamp((G * (depth + FLOAT)) / FLOAT + (rel > 0 ? 7.5 * rel : 2.2 * rel) * buoy, -G * 0.6, 95);
    } else if (wet > 0) ay -= 9 * wet; // succión del casco
    this.vy += ay * dt;

    if (wet > 0 && this.vy > 7) this.vy = 7; // un salto enorme sería ingobernable

    // --- impulso hacia arriba al soltar el peso atrasado
    if (wet > 0.15) {
      if (lean) this.preload = Math.min(1, this.preload + dt * 1.8);
      else if (this.preload > 0) {
        if (this.preload > 0.25 && fv > 8) {
          this.vy += 3.3 * this.preload * m.air;
          this.y += 0.05;
          world.emit('hop', this);
        }
        this.preload = 0;
      }
    } else if (!lean) this.preload = 0;

    // --- avance, chorro y giro
    const vmax = m.vmax * (this.limp > 0 ? 0.62 : 1);
    this.boosting = alive && !!input.turbo && this.boost > 0 && throttle > 0.1 && this.limp <= 0;
    if (this.boosting) {
      this.boost = Math.max(0, this.boost - dt * 0.3);
    }
    const cd = (m.accel - C0 * vmax) / (vmax * vmax);
    const push = m.accel * this.throttle * (this.boosting ? 1.75 : 1) * this.jet;
    const rf = fv - wf, hump = Math.exp(-(((fv - HUMP) / 3.2) ** 2));
    // Morro clavado: la proa por debajo de la superficie y apuntando hacia abajo
    const bow = hF - (this.y + Math.sin(this.pitch) * 1.35), nose = clamp((this.slopePitch - this.pitch - 0.22) * 2.2, 0, 1);
    const dig = alive && fv > 6 ? clamp((bow - 0.12) / 0.5, 0, 1) * nose : 0;
    if (dig > 0.15 && this.dig <= 0.15) world.emit('dig', this, { power: dig * fv });
    this.dig = dig;
    const drag = wet * (cd * rf * Math.abs(rf) + C0 * rf + hump * 1.1 * this.throttle + brake * clamp(fv * 1.2, -4, 11) + dig * fv * 1.5) + 0.03 * fv * (1 - wet) + (alive ? 0 : 2 * fv * wet);
    fv += (push - drag) * dt;
    const grip = m.grip * wet * (brake > 0.1 && fv > 9 ? 0.42 : 1) * (1 - this.lean * 0.25) * (0.94 + 0.3 * clamp(Math.abs(this.roll) - 0.1, 0, 0.45)); // canteada, la quilla muerde más
    lv = wl + (lv - wl) * Math.exp(-grip * dt);
    // La pendiente de la ola empuja: se surfea cuesta abajo y las estelas desvían.
    fv -= G * gF * 0.4 * wet * dt;
    lv -= G * clamp(gR, -0.6, 0.6) * 0.45 * wet * dt;

    // El chorro dirige: sin gas casi no hay giro.
    const auth = 0.1 + 0.9 * Math.max(this.throttle, brake * 0.75);
    const sf = Math.min(1, Math.abs(fv) / 7) * (1 - 0.3 * clamp(fv / m.vmax, 0, 1.3)) + 0.25 * this.throttle * Math.max(0, 1 - Math.abs(fv) / 7);
    const drift = brake > 0.1 && this.throttle > 0.4 ? 1.25 : 1;
    const targetYaw = -this.steer * m.turn * auth * sf * drift;
    this.yawV += (targetYaw - this.yawV) * Math.min(1, (6 * wet * Math.max(this.jet, 0.4) + 0.25) * dt);
    this.yawV += clamp(gR, -0.6, 0.6) * 0.5 * wet * dt * Math.min(1, fv / 10);
    this.yaw += this.yawV * dt;

    this.vx = sy * fv + rx * lv;
    this.vz = cy * fv + rz * lv;

    // --- actitud
    const air = wet < 0.02;
    if (!air && upright) {
      const kp = 55 * wet, cp = 9 * wet;
      const tp = this.slopePitch + 0.05 + 0.03 * this.throttle * Math.max(0, 1 - fv / m.vmax) + 0.13 * hump * this.throttle + this.lean * 0.16 - brake * 0.06 + (this.boosting ? 0.04 : 0);
      this.pitchV += (kp * wrapAngle(tp - this.pitch) - cp * this.pitchV) * dt;
      const tr = this.slopeRoll * 0.8 + clamp(-this.yawV * fv * 0.026, -0.62, 0.62) + this.steer * 0.12;
      this.rollV += (kp * wrapAngle(tr - this.roll) - cp * this.rollV) * dt;
    } else if (air && alive) {
      const pin = lean ? clamp(input.pitchIn || 0, -1, 1) : 0, rin = lean ? steer : 0;
      const doPitch = Math.abs(pin) > 0.3, doRoll = !doPitch && Math.abs(rin) > 0.3;
      if (doPitch) this.pitchV += (Math.sign(pin) * 7.4 * m.air - this.pitchV) * Math.min(1, dt * 11);
      else {
        const t = clamp(Math.atan2(this.vy, Math.max(6, fv)) * 0.55, -0.4, 0.4);
        this.pitchV += (15 * wrapAngle(t - this.pitch) - 5.5 * this.pitchV) * dt;
      }
      if (doRoll) this.rollV += (Math.sign(rin) * 8.2 * m.air - this.rollV) * Math.min(1, dt * 11);
      else this.rollV += (15 * wrapAngle(-this.roll + steer * 0.2) - 5.5 * this.rollV) * dt;
      this.flip += this.pitchV * dt;
      this.spin += this.rollV * dt;
      if (Math.abs(this.flip) > 5.0) this.#trick(this.flip > 0 ? 'Mortal atrás' : 'Mortal adelante', 'flip', world);
      if (Math.abs(this.spin) > 5.0) this.#trick('Tonel', 'spin', world);
    } else if (!alive) {
      this.pitchV *= Math.exp(-2 * dt);
      this.rollV *= Math.exp(-2 * dt);
      if (!air) {
        this.pitchV += 20 * wrapAngle(-this.pitch) * dt;
        this.rollV += 20 * wrapAngle(-this.roll) * dt;
      }
    }
    this.pitch += this.pitchV * dt;
    this.roll += this.rollV * dt;

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    if (this.y < h - 1.3) {
      this.y = h - 1.3;
      if (this.vy < 0) this.vy = 0;
    }

    // --- vuelo y aterrizaje
    if (air) this.airT += dt;
    else if (wasAir > 0) {
      this.#land(wasAir, surfV, alive, world);
    }
  }

  #trick(name, axis, world) {
    this.tricks++;
    this.trickName = name;
    this[axis] = 0;
    world.emit('trick', this, { name });
  }

  #land(airT, surfV, alive, world) {
    const pe = Math.abs(wrapAngle(this.pitch - this.slopePitch));
    const re = Math.abs(wrapAngle(this.roll - this.slopeRoll));
    const impact = Math.max(0, surfV - this.vy);
    const tricks = this.tricks;
    this.airT = 0;
    this.flip = this.spin = this.tricks = 0;
    this.wakeJumped = false;
    if (!alive) return;
    if (pe > 1.0 || re > 1.0) {
      this.crashed = CRASH_TIME;
      this.boost *= 0.5;
      this.preload = 0;
      world.emit('crash', this, { impact });
      return;
    }
    this.pitch = wrapAngle(this.pitch);
    this.roll = wrapAngle(this.roll);
    if (airT < 0.32) return;
    const good = pe < 0.42 && re < 0.42;
    let gain = 0;
    if (good) {
      gain = Math.min(0.3, airT * 0.15) + tricks * 0.35;
      this.addBoost(gain);
    } else {
      const k = 0.78;
      this.vx *= k;
      this.vz *= k;
    }
    world.emit('land', this, { airT, impact, good, gain, tricks });
  }
}

export { TAU };
