import assert from 'node:assert/strict';
import test from 'node:test';
import { MOODS } from '../src/gfx/moods.js';
import { CHURN, DROPS, MIST, SHEET, Spray } from '../src/gfx/spray.js';
import * as THREE from 'three/webgpu';

test('ninguna salpicadura llega a la tarjeta gráfica con un valor inválido, tampoco al desaparecer', () => {
  const s = new Spray(MOODS.cala, new THREE.Texture(), true), sent = [s.pos.array, s.fx.array, s.vel.array];
  for (let f = 0; f < 240; f++) {
    for (const kind of [DROPS, SHEET, CHURN, MIST]) for (let i = 0; i < 6; i++) s.emit(kind, 0, 1, 0, 3, 4, 3, 0.5, 0.2 + i * 0.13);
    s.update([1 / 120, 1 / 60, 1 / 30, 0.05][f % 4], () => 0);
    for (const a of sent) for (const v of a) assert.ok(Number.isFinite(v), `fotograma ${f}`);
    for (let i = 0; i < s.N; i++) assert.ok(s.fx.array[i * 4] >= 0 && s.fx.array[i * 4] <= 1);
  }
});
