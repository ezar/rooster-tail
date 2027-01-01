import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = readFileSync('src/gfx/models.js', 'utf8');
for (const id of ['agil', 'equilibrada', 'rapida', 'piloto']) test(`modelo ${id}: fichero coherente y dentro de presupuesto`, () => {
  const b = readFileSync(`assets/${id}.bin`), n = b.readUInt32LE(0), h = JSON.parse(b.subarray(4, 4 + n).toString());
  for (const m of h.mats) assert.match(code, new RegExp(`\\b${m}: \\[`), `falta acabado para ${m}`);
  const al = (x) => Math.ceil(x / 4) * 4;
  let size = 4 + n;
  for (const l of h.lods) size += l.verts * (8 + 4 + 4 + 4 + (h.bones ? 8 : 0)) + al(l.tris * 6);
  assert.equal(b.length, size);
  assert.ok(h.lods[0].tris <= 36000 && h.lods[1].tris <= 7300);
  assert.ok(h.lods.every((l) => l.verts < 65536));
  // Sin picos: ningún triángulo del nivel lejano puede cruzar la moto o el piloto de arriba abajo
  let o = 4 + n;
  const tops = h.lods.map((l) => {
    const tri = [];
    const P = (i, k) => h.lo[k] + (b.readUInt16LE(o + i * 8 + k * 2) / 65535) * h.ext[k];
    const at = o + l.verts * (8 + 4 + 4 + 4 + (h.bones ? 8 : 0));
    for (let t = 0; t < l.tris; t++) {
      const v = [0, 1, 2].map((k) => b.readUInt16LE(at + (t * 3 + k) * 2)), y = v.map((i) => P(i, 1));
      tri.push(Math.max(...y) - Math.min(...y));
    }
    o = at + al(l.tris * 6);
    return Math.max(...tri);
  });
  assert.ok(tops[1] < tops[0] + 0.25, `triángulo vertical de ${tops[1].toFixed(2)} m en el nivel lejano`);
  // El casco mira hacia fuera: del revés se ve hueco desde la proa
  if (!h.bones) {
    let q = 4 + n, v = 0;
    const l = h.lods[0], at = q + l.verts * 20, mat = q + l.verts * 16, P = (i) => [0, 1, 2].map((k) => h.lo[k] + (b.readUInt16LE(q + i * 8 + k * 2) / 65535) * h.ext[k]);
    for (let t = 0; t < l.tris; t++) {
      const ids = [0, 1, 2].map((k) => b.readUInt16LE(at + (t * 3 + k) * 2));
      if (h.mats[b[mat + ids[0] * 4]] !== 'gelcoat') continue;
      const [A, B, C] = ids.map(P);
      if (Math.max(A[1], B[1], C[1]) > 0) continue; // obra viva
      const u = B.map((x, k) => x - A[k]), w = C.map((x, k) => x - A[k]);
      v += u[2] * w[0] - u[0] * w[2]; // componente vertical de la cara
    }
    assert.ok(v < -1, `el fondo del casco mira hacia ${v > 0 ? 'arriba' : 'ningún lado'}`);
  }
  if (h.bones) {
    assert.equal(h.bones.length, 15);
    for (const k of ['sh', 'el', 'wrist', 'hand', 'hp', 'kn', 'ank']) assert.ok(Math.abs(h.rest[k + 'L'][0] + h.rest[k + 'R'][0]) < 1e-3, `simetría ${k}`);
  } else assert.ok(h.lods[0].bars > 0, 'manillar separado');
});

test('escenario: fichero coherente y con acabado para cada material', () => {
  const b = readFileSync('assets/escena.bin'), n = b.readUInt32LE(0), h = JSON.parse(b.subarray(4, 4 + n).toString());
  const src = readFileSync('src/gfx/scenery.js', 'utf8');
  for (const m of h.mats) assert.match(src, new RegExp(`\\b${m}: \\[`), `falta acabado para ${m}`);
  let size = 4 + n;
  for (const d of Object.values(h.things)) size += d.verts * 20 + Math.ceil((d.tris * 6) / 4) * 4;
  assert.equal(b.length, size);
});
