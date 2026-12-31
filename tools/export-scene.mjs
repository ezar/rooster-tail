// Vuelca relieve y objetos a JSON para hornear la luz en Blender: node tools/export-scene.mjs salida.json
import { writeFileSync } from 'node:fs';
import { placement } from '../src/gfx/placement.js';
import { Track } from '../src/sim/track.js';

const track = new Track(), { x0, z0, nx, nz, c } = track.field, k = 2; // relieve al doble de resolución que la malla
const w = (nx - 1) * k + 1, h = (nz - 1) * k + 1, g = [];
for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) g.push(+track.ground(x0 + (i * c) / k, z0 + (j * c) / k).toFixed(3));
writeFileSync(process.argv[2], JSON.stringify({ x0, z0, w, h, c: c / k, g, things: placement(track) }));
