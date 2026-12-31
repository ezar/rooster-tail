// Vuelca el cielo del juego (RGBA float) para los renders de Blender: node tools/export-sky.mjs salida.f32
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { MOODS } from '../src/gfx/moods.js';
import { bakeSky } from '../src/gfx/sky.js';

const { data, width: w, height: h } = bakeSky(MOODS.cala).image, out = new Float32Array(w * h * 4);
for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let k = 0; k < 4; k++)
  out[(j * w + i) * 4 + k] = THREE.DataUtils.fromHalfFloat(data[(j * w + i) * 4 + k]);
writeFileSync(process.argv[2], Buffer.from(out.buffer));
