import { Pilot } from './ai.js';
import { Remote } from './remote.js';
import { MODELS, Ski } from './ski.js';
import { HALF_WIDTH, Track, WALL } from './track.js';
import { rng, clamp, smoothstep } from './util.js';
import { Wake } from './wake.js';

export const DT = 1 / 120;
export const LAPS = 2;
export const COUNTDOWN = 3;
export const RIVALS = [
  ['Nerea', 'rapida', 1.0], ['Biel', 'equilibrada', 0.985], ['Ximo', 'agil', 0.99], ['Iria', 'equilibrada', 0.955], ['Unai', 'rapida', 0.93],
];

export class Race {
  /** `grid`: parrilla de una sala, [{ name, model, look, human, skill, remote }]; `me` es tu puesto en ella. */
  constructor({ model = 'equilibrada', seed = 7, autopilot = false, track = new Track(), grid = null, me = 5 } = {}) {
    const rand = rng(seed);
    this.track = track;
    // Costa para las estelas: solo se mira el terreno más allá del límite navegable
    this.wake = new Wake((x, z) => (track.distance(x, z) < WALL - 4 ? 0 : smoothstep(-1.6, 0.15, track.ground(x, z))));
    this.events = [];
    this.time = 0; // reloj del agua
    this.clock = -COUNTDOWN; // reloj de carrera
    this.ticks = 0;
    this.phase = 'countdown';
    this.autopilot = autopilot;
    this.racers = [];
    const add = (name, id, skill, isPlayer, slot, more = {}) => {
      const base = MODELS[id];
      const ski = new Ski({ ...base });
      const s = -9 - (slot % 2) * 6, lat = -15 + slot * 6;
      const g = track.at(s, lat);
      ski.place(g.x, 0, g.z, g.yaw);
      this.racers.push({
        name, isPlayer, ski, base, skill, pilot: new Pilot(skill, rand), p: s, idx: s / track.ds, lat, best: s, gate: 0, missed: 0,
        lap: 1, lapStart: 0, laps: [], finish: 0, place: slot + 1, trail: [], trailAt: 0, wrong: 0, stuck: 0, prev: null, nextWakeJump: 0, look: name, human: isPlayer, remote: null, cmd: null, ...more,
      });
    };
    this.shared = !!grid;
    if (grid) grid.forEach((g, i) => add(g.name, g.model, g.skill, i === me, i, { look: g.look, human: g.human, remote: g.remote ? new Remote() : null }));
    else {
      RIVALS.forEach(([n, id, k], i) => add(n, id, k, false, i));
      add('Tú', model, 1, true, 5);
    }
    this.player = this.racers[me];
    this.humans = this.racers.filter((r) => r.human);
    this.wake.reset(this.player.ski.x, this.player.ski.z);
    this.world = {
      height: (x, z) => track.sea.height(x, z, this.time) + this.wake.height(x, z),
      flow: (x, z, out) => track.sea.flow(x, z, this.time, out),
      emit: (type, ski, data) => this.emit(type, this.racers.find((r) => r.ski === ski), data),
    };
    this.racers.forEach((r) => (r.ski.y = this.world.height(r.ski.x, r.ski.z)));
    for (const b of track.buoys) b.hit = 0;
    this.snapshot();
  }

  emit(type, racer, data) {
    // La caída de otra persona la decide su equipo, no el aterrizaje que salga aquí
    if (type === 'crash' && racer?.remote?.live(this.clock) && !data?.told) return;
    if (racer && (type === 'land' || type === 'crash')) {
      // La caída hunde el agua y lanza un anillo de olas
      const s = racer.ski, k = Math.min(1, (data?.impact || 6) / 12);
      this.wake.disturb(s.x, s.z, -4.2 * k, 0.9 * k, 2.4);
    }
    this.events.push({ type, racer, ...data });
    if (this.events.length > 400) this.events.splice(0, 200);
  }

  /** Guarda el estado anterior para interpolar el dibujo. */
  snapshot() {
    for (const r of this.racers) {
      const s = r.ski, p = (r.prev ||= {});
      p.x = s.x; p.y = s.y; p.z = s.z; p.yaw = s.yaw; p.pitch = s.pitch; p.roll = s.roll;
    }
    this.prevTime = this.time;
  }

  step(input) {
    this.snapshot();
    this.time += DT;
    this.clock += DT;
    this.ticks++;
    if (this.phase === 'countdown') {
      const a = Math.ceil(-this.clock + DT), b = Math.ceil(-this.clock);
      if (a !== b && b > 0) this.emit('count', null, { n: b });
      if (this.clock >= 0) {
        this.phase = 'race';
        this.clock = 0;
        this.emit('go', null);
      }
    }
    for (const r of this.racers) this.#stepRacer(r, input);
    this.#collisions();
    this.#rank();
    if (this.ticks % 2 === 0) {
      const P = this.player.ski;
      this.wake.recenter(P.x + Math.sin(P.yaw) * 18, P.z + Math.cos(P.yaw) * 18);
      for (const r of this.racers) this.#leaveWake(r);
      this.wake.step(DT * 2);
    }
  }

  #stepRacer(r, input) {
    if (r.remote?.live(this.clock)) return this.#stepRemote(r);
    const s = r.ski, auto = !r.isPlayer || this.autopilot || r.finish;
    let inp = auto ? r.pilot.drive(DT, r, this) : input;
    if (this.phase === 'countdown') inp = { ...IDLE };
    if (!r.isPlayer) {
      // Ayuda leve: los rivales no se escapan ni se quedan descolgados.
      const gap = (this.shared ? this.humans.reduce((a, h) => a + h.p, 0) / this.humans.length : this.player.p) - r.p;
      s.model.vmax = r.base.vmax * r.skill * (1 + clamp(gap * 0.0007, -0.05, 0.05));
    }
    if (r.finish) inp.throttle *= 0.55;
    r.cmd = inp;
    s.step(DT, inp, this.world);
    this.#walls(r);
    this.#progress(r, inp);
    this.#wakeJump(r);
  }

  #stepRemote(r) {
    const s = r.ski, N = r.remote, o = N.st, T = this.track, down = s.crashed > 0;
    s.model.vmax = r.base.vmax;
    s.step(DT, this.phase === 'countdown' ? IDLE : o.cmd, this.world);
    if (N.steer(s, this.clock, DT)) (r.idx = Math.round(o.p / T.ds)), (r.trail.length = 0);
    if (s.crashed > 0 && !down) this.emit('crash', r, { impact: 6, told: true });
    const q = T.project(s.x, s.z, r.idx);
    r.idx = q.i;
    r.p = q.i * T.ds + clamp(q.along, -T.ds, T.ds);
    r.lat = q.lat;
    r.gate = o.gate;
    r.missed = o.missed;
    r.finish = o.finish;
    r.lap = clamp(Math.floor(r.p / T.length) + 1, 1, LAPS);
    this.#wakeJump(r);
  }

  /** Salta `gap` segundos que este equipo no ha podido simular (pestaña oculta, llamada): el reloj es común y la moto sigue por la trazada. */
  skip(gap) {
    const T = this.track, r = this.player, moving = Math.min(gap, this.clock + gap);
    this.time += gap;
    this.clock += gap;
    if (this.phase === 'countdown' && this.clock >= 0) {
      this.phase = 'race';
      this.emit('go', null);
    }
    for (const q of this.racers) if (!q.remote && moving > 0 && this.phase !== 'countdown') this.#advance(q, moving * 21);
    if (this.phase !== 'countdown') this.#rank();
    this.wake.reset(r.ski.x, r.ski.z);
    this.snapshot();
  }
  #advance(r, d) {
    const T = this.track, B = T.buoys, s = r.ski, { boost } = s, p = r.p + d, q = T.at(p, T.lineLat(p));
    s.place(q.x, 0, q.z, q.yaw);
    s.y = this.world.height(q.x, q.z);
    s.vx = Math.sin(q.yaw) * 21;
    s.vz = Math.cos(q.yaw) * 21;
    s.boost = boost;
    r.p = p;
    r.idx = Math.round(p / T.ds);
    while (B[r.gate % B.length].s + Math.floor(r.gate / B.length) * T.length <= p) r.gate++;
  }

  #walls(r) {
    const s = r.ski, T = this.track;
    const d = T.distance(s.x, s.z);
    if (d < HALF_WIDTH) return;
    const e = 1.5;
    let nx = T.distance(s.x + e, s.z) - T.distance(s.x - e, s.z), nz = T.distance(s.x, s.z + e) - T.distance(s.x, s.z - e);
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    const over = d - HALF_WIDTH;
    s.vx -= nx * over * 1.6 * DT;
    s.vz -= nz * over * 1.6 * DT;
    const k = Math.exp(-0.06 * over * DT);
    s.vx *= k;
    s.vz *= k;
    if (d > WALL) {
      s.x -= nx * (d - WALL);
      s.z -= nz * (d - WALL);
      const vn = s.vx * nx + s.vz * nz;
      if (vn > 0) {
        s.vx -= nx * vn * 1.4;
        s.vz -= nz * vn * 1.4;
        if (vn > 4) this.emit('bump', r, { power: vn });
      }
    }
  }

  #progress(r, inp) {
    const T = this.track, s = r.ski;
    const q = T.project(s.x, s.z, r.idx);
    r.idx = q.i;
    r.p = q.i * T.ds + clamp(q.along, -T.ds, T.ds);
    r.lat = q.lat;
    const vAlong = s.vx * q.tx + s.vz * q.tz;
    const facing = Math.sin(s.yaw) * q.tx + Math.cos(s.yaw) * q.tz;
    r.wrong = facing < -0.3 && vAlong < -2 ? r.wrong + DT : 0;
    r.stuck = this.phase === 'race' && inp.throttle > 0.5 && s.speed < 2.5 && !s.crashed ? r.stuck + DT : 0;
    if (r.stuck > 4) this.rescue(r);
    if (r.finish || this.phase === 'countdown') return;

    const B = T.buoys, g = B[r.gate % B.length];
    const gp = g.s + Math.floor(r.gate / B.length) * T.length;
    if (r.p >= gp) {
      const off = (r.lat - g.lat) * g.side;
      if (off > 0) {
        const close = off < 4.6;
        if (close) s.addBoost(0.13);
        this.emit('gate', r, { close, index: r.gate % B.length });
      } else {
        r.missed++;
        s.limp = 2;
        s.boost *= 0.5;
        this.emit('miss', r, { index: r.gate % B.length });
      }
      r.gate++;
    }
    const lap = Math.max(1, Math.floor(r.p / T.length) + 1);
    if (lap > r.lap) {
      r.laps.push(this.clock - r.lapStart);
      r.lapStart = this.clock;
      r.lap = lap;
      if (lap > LAPS) {
        r.finish = this.clock;
        r.lap = LAPS;
        this.emit('finish', r);
        if (r.isPlayer) this.phase = 'finished';
      } else this.emit('lap', r, { time: r.laps.at(-1) });
    }
  }

  /** Devuelve la moto al eje del circuito, en el punto donde estaba. */
  rescue(r = this.player) {
    const T = this.track, q = T.at(r.p, clamp(T.lineLat(r.p), -12, 12));
    const { boost } = r.ski;
    r.ski.place(q.x, this.world.height(q.x, q.z), q.z, q.yaw);
    r.ski.boost = boost * 0.7;
    r.stuck = r.wrong = 0;
    this.emit('rescue', r);
    this.snapshot();
  }

  #wakeJump(r) {
    const s = r.ski;
    if (s.wet > 0.5 && s.speed > 9) {
      r.trailAt -= DT;
      if (r.trailAt <= 0) {
        r.trailAt = 0.12;
        r.trail.push({ x: s.x, z: s.z, t: this.time });
        if (r.trail.length > 45) r.trail.shift();
      }
    }
    if (s.airT < 0.3 || s.wakeJumped || this.time < r.nextWakeJump) return;
    for (const q of this.racers) {
      if (q === r) continue;
      for (const p of q.trail)
        if (this.time - p.t < 5 && this.time - p.t > 0.3 && (p.x - s.x) ** 2 + (p.z - s.z) ** 2 < 5) {
          s.wakeJumped = true;
          r.nextWakeJump = this.time + 5;
          s.addBoost(0.14);
          this.emit('wakejump', r);
          return;
        }
    }
  }

  #leaveWake(r) {
    const s = r.ski;
    if (s.wet < 0.1 || s.speed < 1.5) return;
    const f = Math.min(1, s.speed / 22) * s.wet, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    const x = s.x - sy * 2.4, z = s.z - cy * 2.4;
    this.wake.disturb(x, z, -0.5 * f, 0.16 * f, 1.5);
    const turn = Math.abs(s.yawV) * 0.5;
    // Por debajo del planeo el casco empuja agua por delante; planeando apenas toca la proa
    const plow = f * (1 - Math.min(1, s.speed / 13));
    if (plow > 0.02) this.wake.disturb(s.x + sy * 1.5, s.z + cy * 1.5, 0.5 * plow, 0.03 * plow, 1.3);
    if (s.dig > 0.1) this.wake.disturb(s.x + sy * 1.6, s.z + cy * 1.6, -1.2 * s.dig, 0.5 * s.dig, 1.5);
    this.wake.disturb(x - cy * 1.6, z + sy * 1.6, (0.27 + turn * 0.2) * f, 0.05 * f, 1.3);
    this.wake.disturb(x + cy * 1.6, z - sy * 1.6, (0.27 + turn * 0.2) * f, 0.05 * f, 1.3);
  }

  #collisions() {
    const R = this.racers;
    for (let i = 0; i < R.length; i++) {
      const a = R[i].ski;
      for (let j = i + 1; j < R.length; j++) {
        const b = R[j].ski;
        const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        if (d2 > 5.3 || Math.abs(a.y - b.y) > 1.2 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = 2.3 - d;
        // En una sala cada equipo mueve solo lo suyo, y más suave: el otro llega con retraso
        const wa = R[i].remote ? 0 : 1, wb = R[j].remote ? 0 : 1;
        if (!wa && !wb) continue;
        a.x -= nx * pen * 0.5 * wa; a.z -= nz * pen * 0.5 * wa;
        b.x += nx * pen * 0.5 * wb; b.z += nz * pen * 0.5 * wb;
        const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (vn > 0) {
          const k = vn * (this.shared ? 0.45 : 0.65);
          a.vx -= nx * k * wa; a.vz -= nz * k * wa;
          b.vx += nx * k * wb; b.vz += nz * k * wb;
          if (vn > 2) this.emit('bump', R[i].isPlayer ? R[i] : R[j], { power: vn });
        }
      }
      for (const b of this.track.buoys) {
        const dx = a.x - b.x, dz = a.z - b.z, d2 = dx * dx + dz * dz;
        if (d2 > 3.6 || a.y > 2.4 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), pen = 1.9 - d;
        a.x += (dx / d) * pen; a.z += (dz / d) * pen;
        const vn = -(a.vx * dx + a.vz * dz) / d;
        if (vn > 0) {
          a.vx += (dx / d) * vn * 0.8; a.vz += (dz / d) * vn * 0.8;
          if (vn > 2) this.emit('bump', R[i], { power: vn });
        }
        b.hit = 1;
      }
    }
    for (const b of this.track.buoys) b.hit *= 0.985;
  }

  #rank() {
    const o = [...this.racers].sort((a, b) => (a.finish || b.finish ? (a.finish || 1e9) - (b.finish || 1e9) : b.p - a.p));
    o.forEach((r, i) => (r.place = i + 1));
    this.order = o;
  }

  /** Clasificación; a quien no ha llegado se le estima el tiempo. */
  results() {
    return this.order.map((r) => {
      const left = this.track.length * LAPS - r.p;
      return { name: r.name, isPlayer: r.isPlayer, time: r.finish || this.clock + left / 26, estimated: !r.finish, missed: r.missed };
    });
  }
}
const IDLE = { throttle: 0, brake: 0, steer: 0, turbo: false, lean: false, pitchIn: 0 };
