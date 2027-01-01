import { clamp, wrapAngle } from './util.js';

/** Una moto que se conduce en otro equipo: llega su estado unas 15 veces por segundo y aquí sigue la misma física, corregida hacia él. */
const G = 11.5, AHEAD = 0.6, SILENCE = 1.3, SNAP = 9, N = 26;
const r3 = (v) => Math.round(v * 1000) / 1000;
const LIMIT = [5, 3600, 4000, 200, 4000, 80, 80, 80, 1e4, 1e4, 1e4, 30, 30, 30, 1, 1, 1, 15, 1, 1, 5, 3, 500, 500, 3600, 1e5];

export function pack(race, slot) {
  const r = race.racers[slot], s = r.ski, c = r.cmd || {};
  const flags = (c.turbo ? 1 : 0) | (c.lean ? 2 : 0) | (s.wet < 0.02 ? 4 : 0);
  return [slot, race.clock, s.x, s.y, s.z, s.vx, s.vy, s.vz, s.yaw, s.pitch, s.roll, s.yawV, s.pitchV, s.rollV, c.throttle || 0, c.brake || 0, c.steer || 0, flags, c.pitchIn || 0, s.boost, Math.max(0, s.crashed), s.limp, r.gate, r.missed, r.finish, r.p].map(r3);
}
/** Lo que llega por la red no es de fiar: o son 26 números dentro de lo posible, o nada. */
export function unpack(a) {
  if (!Array.isArray(a) || a.length !== N || !a.every((v, i) => typeof v === 'number' && Math.abs(v) <= LIMIT[i])) return null;
  const [slot, t, x, y, z, vx, vy, vz, yaw, pitch, roll, yawV, pitchV, rollV, throttle, brake, steer, flags, pitchIn, boost, crashed, limp, gate, missed, finish, p] = a;
  if (![slot, flags, gate, missed].every((v) => Number.isInteger(v) && v >= 0) || [throttle, brake, boost, crashed, limp, finish].some((v) => v < 0)) return null;
  return { slot, t, x, y, z, vx, vy, vz, yaw, pitch, roll, yawV, pitchV, rollV, air: !!(flags & 4), boost, crashed, limp, gate, missed, finish, p, cmd: { throttle, brake, steer, pitchIn, turbo: !!(flags & 1), lean: !!(flags & 2) } };
}

export class Remote {
  st = null;
  heard = -99;
  push(st, clock) {
    if (this.st && st.t <= this.st.t) return false; // llega tarde o repetido
    this.st = st;
    this.heard = clock;
    return true;
  }
  live(clock) {
    return !!this.st && clock - this.heard < SILENCE;
  }
  /** Lleva la moto hacia donde debe de estar ahora la de verdad. Devuelve true si ha tenido que saltar. */
  steer(s, clock, dt) {
    const o = this.st, a = clamp(clock - o.t, 0, AHEAD), turn = o.yawV * a, c = Math.cos(turn), q = Math.sin(turn), cm = Math.cos(turn / 2), qm = Math.sin(turn / 2);
    const x = o.x + (o.vx * cm + o.vz * qm) * a, z = o.z + (o.vz * cm - o.vx * qm) * a, vx = o.vx * c + o.vz * q, vz = o.vz * c - o.vx * q, yaw = o.yaw + turn;
    const jump = Math.hypot(x - s.x, z - s.z) > SNAP, slow = jump ? 1 : 1 - Math.exp(-dt * 7), fast = jump ? 1 : 1 - Math.exp(-dt * 11);
    s.x += (x - s.x) * slow;
    s.z += (z - s.z) * slow;
    s.vx += (vx - s.vx) * fast;
    s.vz += (vz - s.vz) * fast;
    s.yaw += wrapAngle(yaw - s.yaw) * fast;
    s.yawV += (o.yawV - s.yawV) * fast;
    if (jump) (s.y = o.y), (s.vy = o.vy), (s.pitch = o.pitch), (s.roll = o.roll), (s.prevH = null);
    else if (o.air) {
      // En el aire no hay agua que mande: cuenta la parábola y el giro de la acrobacia
      s.y += (o.y + o.vy * a - (G * a * a) / 2 - s.y) * slow;
      s.vy += (o.vy - G * a - s.vy) * fast;
      s.pitch += wrapAngle(o.pitch + o.pitchV * a - s.pitch) * fast;
      s.roll += wrapAngle(o.roll + o.rollV * a - s.roll) * fast;
      s.pitchV = o.pitchV;
      s.rollV = o.rollV;
    }
    s.crashed = o.crashed > 0 ? Math.max(0.01, o.crashed - a) : 0;
    s.limp = Math.max(0, o.limp - a);
    s.boost = o.boost;
    return jump;
  }
}
