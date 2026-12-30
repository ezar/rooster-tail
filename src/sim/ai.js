import { clamp, wrapAngle } from './util.js';
import { swellMask } from './waves.js';

/** Piloto automático: usa los mismos mandos y la misma física que el jugador. */
export class Pilot {
  constructor(skill, rand) {
    this.skill = skill;
    this.gap = 4 + rand() * 4;
    this.wander = rand() * 10;
    this.hopAt = 2 + rand() * 5;
    this.trick = 0;
    this.rand = rand;
    this.out = { throttle: 0, brake: 0, steer: 0, turbo: false, lean: false, pitchIn: 0 };
  }

  drive(dt, r, race) {
    const o = this.out, s = r.ski, tr = race.track;
    const look = 11 + s.speed * 0.62;
    const at = r.p + look;
    let lat = tr.lineLat(at, this.gap) + Math.sin(race.time * 0.4 + this.wander) * 0.8;
    // Esquivar a quien vaya justo delante.
    for (const q of race.racers) {
      if (q === r) continue;
      const dp = q.p - r.p, dl = q.lat - r.lat;
      if (dp > 0 && dp < 11 && Math.abs(dl) < 3) lat += dl > 0 ? -3 : 3;
    }
    const t = tr.at(at, lat);
    const err = wrapAngle(Math.atan2(t.x - s.x, t.z - s.z) - s.yaw);
    o.steer = clamp(-err * 2.4 + s.yawV * 0.35, -1, 1);
    const a = Math.abs(err);
    o.throttle = a > 1.2 ? 0.45 : a > 0.6 ? 0.75 : 1;
    o.brake = 0;
    if (this.boostOn) this.boostOn = s.boost > 0.05 && a < 0.4;
    else if (s.boost > 0.55 && a < 0.12) this.boostOn = true;
    o.turbo = !!this.boostOn;
    // Saltos y alguna acrobacia en mar abierto.
    o.lean = false;
    o.pitchIn = 0;
    this.hopAt -= dt;
    if (s.airT > 0 && this.trick > 0) {
      this.trick = s.tricks ? 0 : this.trick;
      o.lean = this.trick > 0;
      o.pitchIn = 1;
    } else if (this.hopAt < 0 && swellMask(s.z) > 0.6 && s.wet > 0.2) {
      if (s.preload < 0.95) o.lean = true;
      else if (s.vy < 2.2 && this.hopAt > -3) o.lean = true;
      else {
        this.hopAt = 4 + this.rand() * 6;
        this.trick = s.vy > 3 && this.rand() < 0.5 ? 1 : 0;
      }
    } else if (s.wet > 0.2) this.trick = 0;
    return o;
  }
}
