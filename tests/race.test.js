import test from 'node:test';
import assert from 'node:assert/strict';
import { Race, LAPS } from '../src/sim/race.js';
import { Track, WALL } from '../src/sim/track.js';

const track = new Track();
const idle = { throttle: 0, brake: 0, steer: 0, turbo: false, lean: false, pitchIn: 0 };
const go = (r) => { while (r.phase === 'countdown') r.step(idle); };
const warp = (r, p, lat) => {
  const q = track.at(p, lat), s = r.player.ski;
  s.place(q.x, 0, q.z, q.yaw);
  r.player.idx = Math.round(p / track.ds);
  r.player.p = p;
};

test('el circuito tiene una longitud razonable y agua en todo el recorrido', () => {
  assert.ok(track.length > 1300 && track.length < 2000, `${track.length}`);
  for (let s = 0; s < track.length; s += 10) for (const l of [-28, 0, 28]) {
    const q = track.at(s, l);
    assert.ok(track.ground(q.x, q.z) < 0, `tierra en s=${s}`);
  }
});

test('una carrera completa con piloto automático termina', () => {
  const r = new Race({ track, autopilot: true });
  const n = {}, air = [];
  while (r.clock < 240 && r.racers.some((q) => !q.finish)) {
    r.step(idle);
    for (const e of r.events.splice(0)) { n[e.type] = (n[e.type] || 0) + 1; if (e.type === 'land') air.push(e.airT); }
  }
  console.log(JSON.stringify(n), 'aire máx', Math.max(...air).toFixed(2), r.racers.map((q) => `${q.name} ${q.finish.toFixed(1)} x${q.missed}`).join(' | '));
  for (const q of r.racers) {
    assert.ok(q.finish > 90 && q.finish < 200, `${q.name}: ${q.finish}`);
    assert.ok(q.missed <= 5, `${q.name} falla ${q.missed}`);
    assert.equal(q.laps.length, LAPS);
  }
  assert.ok(n.land > 10);
  assert.deepEqual(r.results().map((x) => x.estimated), Array(6).fill(false));
});

test('boya por el lado malo penaliza; por el bueno y cerca da turbo', () => {
  const b = track.buoys[0];
  const pass = (off) => {
    const r = new Race({ track });
    go(r);
    warp(r, b.s - 15, b.lat + b.side * off);
    r.player.ski.boost = 0.4;
    r.events.length = 0;
    for (let i = 0; i < 600 && !r.events.some((e) => e.racer === r.player && /gate|miss/.test(e.type)); i++) r.step({ ...idle, throttle: 1 });
    return { r, e: r.events.find((e) => e.racer === r.player && /gate|miss/.test(e.type)) };
  };
  const ok = pass(3);
  assert.equal(ok.e.type, 'gate');
  assert.ok(ok.e.close && ok.r.player.ski.boost > 0.5);
  const bad = pass(-4);
  assert.equal(bad.e.type, 'miss');
  assert.ok(bad.r.player.ski.limp > 0 && bad.r.player.ski.boost < 0.3);
});

test('cruzar la meta de un lado a otro no suma vueltas', () => {
  const r = new Race({ track });
  go(r);
  for (let k = 0; k < 4; k++) {
    for (const p of [6, -6]) { warp(r, p, 0); r.step(idle); }
  }
  assert.equal(r.player.lap, 1);
  assert.equal(r.player.laps.length, 0);
});

test('ir al revés se detecta, no se sale del agua y el rescate recoloca', () => {
  const r = new Race({ track });
  go(r);
  warp(r, 300, 0);
  r.player.ski.yaw += Math.PI;
  let wrong = 0;
  for (let i = 0; i < 120 * 20; i++) {
    r.step({ ...idle, throttle: 1, steer: i > 500 ? 0.3 : 0 });
    wrong = Math.max(wrong, r.player.wrong);
    assert.ok(track.distance(r.player.ski.x, r.player.ski.z) < WALL + 2);
  }
  assert.ok(wrong > 1);
  r.rescue();
  assert.equal(r.player.wrong, 0);
  const q = track.project(r.player.ski.x, r.player.ski.z, r.player.idx);
  assert.ok(Math.abs(q.lat) < 13);
});
