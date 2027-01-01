import assert from 'node:assert/strict';
import test from 'node:test';
import { Room, SEATS } from '../src/net/room.js';
import { COURSES } from '../src/sim/courses.js';
import { DT, Race } from '../src/sim/race.js';
import { pack, unpack } from '../src/sim/remote.js';
import { MODELS } from '../src/sim/ski.js';
import { Track } from '../src/sim/track.js';
import { rng } from '../src/sim/util.js';

const track = new Track();
/** Varios equipos con su propio reloj, unidos por una red con retraso y desorden. */
class Net {
  t = 0; queue = []; rand = rng(3); devices = [];
  constructor(lag = [0.04, 0.14]) { this.lag = lag; }
  pipe() {
    const a = {}, b = {}, dead = { v: false };
    const to = (q) => (m) => dead.v || this.queue.push({ at: this.t + this.lag[0] + this.rand() * (this.lag[1] - this.lag[0]), q, m: JSON.stringify(m), dead });
    const close = () => { if (!dead.v) { dead.v = true; a.onclose?.(); b.onclose?.(); } };
    Object.assign(a, { send: to(b), close });
    Object.assign(b, { send: to(a), close });
    return [a, b];
  }
  device(name, host, model = 'equilibrada') {
    const d = { name, skew: this.devices.length * 137.5 + 3, race: null, asleep: false, log: [] };
    d.room = new Room({ host, pid: `${name.toLowerCase()}00000000`.slice(0, 12), name, model, course: 'cala', models: MODELS, courses: COURSES, now: () => this.t + d.skew, on: {
      lobby() {}, refused: (w) => d.log.push(w), closed: () => d.log.push('cerrada'),
      start: (info) => { d.race = d.room.race = new Race({ track, autopilot: true, ...info }); d.room.ready(false, 'cala'); },
    } });
    this.devices.push(d);
    return d;
  }
  join(guest, host) {
    const [a, b] = this.pipe();
    host.room.accept(b);
    guest.room.attach(a);
    guest.conn = a;
  }
  run(seconds, each) {
    for (const end = this.t + seconds; this.t < end; ) {
      this.t += 1 / 60;
      for (const e of this.queue.filter((e) => e.at <= this.t).sort((x, y) => x.at - y.at)) e.dead.v || e.q.onmessage?.(JSON.parse(e.m));
      this.queue = this.queue.filter((e) => e.at > this.t);
      for (const d of this.devices) {
        if (d.asleep) continue;
        d.room.tick();
        if (!d.race) continue;
        const c = d.room.clock();
        if (c - d.race.clock > 0.6) d.race.skip(c - d.race.clock);
        while (d.race.clock + DT <= c) d.race.step({});
      }
      each?.();
    }
  }
}
const mine = (d) => d.race.player, seen = (d, who) => d.race.racers[who.race.racers.indexOf(who.race.player)];
const gap = (a, b) => Math.hypot(a.ski.x - b.ski.x, a.ski.z - b.ski.z);

test('sala: tres equipos corren la misma carrera con retraso, un corte y una vuelta', () => {
  const net = new Net(), A = net.device('Ana', true), B = net.device('Berto', false, 'agil'), C = net.device('Cleo', false, 'rapida');
  net.join(B, A);
  net.run(0.5);
  net.join(C, A);
  net.run(2);
  assert.deepEqual(C.room.players.map((p) => [p.name, p.model]), [['Ana', 'equilibrada'], ['Berto', 'agil'], ['Cleo', 'rapida']]);
  assert.equal(C.room.me, 2);
  assert.ok(A.room.canStart && !B.room.canStart && !B.room.start());
  assert.ok(A.room.start(5));
  net.run(3);
  for (const d of [B, C]) assert.ok(Math.abs(d.room.clock() - A.room.clock()) < 0.06, 'el reloj es común');
  assert.deepEqual(B.race.racers.map((r) => r.name), A.race.racers.map((r) => r.name));
  assert.equal(A.race.humans.length, 3);
  const off = [], high = [];
  net.run(22, () => {
    if (A.race.clock < 2) return;
    for (const [d, w] of [[A, B], [B, A], [B, C], [C, B]]) off.push(gap(seen(d, w), mine(w))), high.push(Math.abs(seen(d, w).ski.y - mine(w).ski.y));
    for (let i = 0; i < SEATS; i++) if (!A.race.racers[i].human) off.push(gap(A.race.racers[i], C.race.racers[i]));
  });
  const at = (l, k) => l.sort((a, b) => a - b)[Math.floor(l.length * k)];
  console.log('desvío', at(off, 0.5).toFixed(2), at(off, 0.95).toFixed(2), at(off, 0.999).toFixed(2), 'altura', at(high, 0.5).toFixed(2), at(high, 0.95).toFixed(2));
  assert.ok(at(off, 0.5) < 1 && at(off, 0.95) < 2.5 && at(high, 0.95) < 0.8);

  // Berto pierde la conexión: un piloto automático sigue con su moto en todas partes
  const before = seen(A, B).p;
  B.asleep = true;
  B.conn.close();
  net.run(8);
  assert.ok(seen(A, B).p - before > 100, 'su moto sigue');
  assert.ok(gap(seen(A, B), seen(C, B)) < 4, 'y en el mismo sitio para todos');
  assert.equal(A.room.players[1].online, false);
  B.asleep = false;
  net.join(B, A);
  net.run(3);
  assert.equal(A.room.players.length, 3);
  assert.ok(gap(seen(A, B), mine(B)) < 3 && gap(seen(C, B), mine(B)) < 3, 'al volver recupera su moto');
  assert.ok(Math.abs(mine(B).p - mine(A).p) < 150, 'sin quedarse descolgado');

  // La llegada de cada persona la decide su equipo y la ven igual las demás
  for (const d of net.devices) mine(d).finish = 90 + net.devices.indexOf(d);
  net.run(1);
  for (const d of net.devices) assert.deepEqual(net.devices.map((w) => seen(d, w).finish), [90, 91, 92]);
  assert.equal(A.room.racing.length, 0);
  assert.ok(!A.room.canStart);
  for (const d of net.devices) d.room.ready(true, 'cala');
  net.run(1);
  assert.ok(A.room.start(6) && A.room.round === 2, 'revancha');
  net.run(1);
  assert.equal(B.room.round, 2);
  A.room.leave();
  net.run(1);
  assert.deepEqual([B.log, C.log], [['cerrada'], ['cerrada']]);
});

test('sala: llena, de otra versión o con datos raros', () => {
  const net = new Net([0, 0.01]), A = net.device('Ana', true);
  const G = ['Uno0', 'Dos0', 'Tres', 'Cuat', 'Cinc', 'Seis'].map((n) => net.device(n, false));
  for (const g of G) net.join(g, A), net.run(0.1);
  assert.equal(A.room.players.length, SEATS);
  assert.deepEqual(G.map((g) => g.log.join()), ['', '', '', '', '', 'llena']);
  A.room.setCourse('luna');
  net.run(0.3);
  assert.ok(!A.room.canStart && G[0].room.course === 'luna', 'nadie está listo hasta cargar el circuito');
  const [a, b] = net.pipe(), got = [];
  a.onmessage = (m) => got.push(m.why);
  A.room.accept(b);
  for (const m of [null, 3, [], { k: 's', r: 0, c: 'x' }, { k: 'yo' }, { k: 'hola', v: 99, pid: 'aaaaaaaaaa' }, { k: 'hola', v: 1, pid: '<b>' }]) a.send(m);
  net.run(0.2);
  assert.deepEqual(got, ['version', 'error']);
  const race = new Race({ track }), ok = pack(race, 5);
  assert.ok(unpack(JSON.parse(JSON.stringify(ok))));
  for (const bad of [null, {}, [], ok.slice(1), ok.map(() => null), ok.map(() => '1'), ok.map(() => 1e9), [-1, ...ok.slice(1)], [0.5, ...ok.slice(1)]]) assert.equal(unpack(bad), null);
});
