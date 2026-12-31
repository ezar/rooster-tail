import { clamp, fbm, lerp, smoothstep } from './util.js';
import { Sea, wave } from './waves.js';

/**
 * Circuitos. Cada uno: trazado (POINTS), boyas [fracción de vuelta, lateral (+ derecha), lado de paso], relieve y mar.
 * shape(x, z, d, isle): altura del terreno a `d` metros del límite navegable; negativa = bajo el agua.
 */
const CALA = {
  id: 'cala',
  name: 'Cala Brava',
  kind: 'Atardecer, mar de fondo',
  lead: 'Dos vueltas a Cala Brava. Cinco rivales. El mar decide el resto.',
  // Vuelta en torno a una isla, con el lado norte abierto al mar
  points: [
    [30, 182], [-60, 186], [-160, 172], [-255, 118], [-305, 20], [-285, -85], [-205, -152], [-105, -148],
    [-28, -92], [42, -48], [120, -70], [185, -128], [270, -122], [318, -40], [304, 58], [232, 124], [130, 160],
  ],
  buoys: [
    [0.075, 7, -1], [0.13, -7, 1], [0.185, 8, -1], [0.25, 3, 1], [0.31, -10, -1], [0.365, -3, 1], [0.43, -4, -1],
    [0.485, 11, -1], [0.54, -2, 1], [0.6, 8, -1], [0.66, -13, -1], [0.72, 0, -1], [0.78, -13, 1], [0.835, 6, 1], [0.89, -13, -1], [0.945, 10, 1],
  ],
  shape(x, z, d, isle) {
    // Fuera del bucle, el norte queda abierto al mar.
    const open = isle ? 1 : smoothstep(-70, 40, z + (Math.abs(x) - 300) * 0.25);
    if (d < 0) return lerp(-9, Math.max(-9, d * 0.35 - 0.2), open);
    const n = fbm(x * 0.014 + 5, z * 0.014 + 9, 5);
    const ridge = Math.abs(fbm(x * 0.03, z * 0.03, 4) - 0.5) * 2;
    const beach = Math.min(d, 9) * 0.13;
    const rise = smoothstep(7, isle ? 60 : 130, d - (n - 0.5) * 22);
    const top = isle ? 34 : 62;
    const h = beach + rise * top * (0.25 + n * 1.1) + rise * ridge * 9;
    return lerp(-9, h, open);
  },
  sea: new Sea({
    // Tres trenes de longitud parecida: al sumarse forman series, con olas grandes y calmas entre ellas.
    waves: [
      wave(46, 0.76, -0.85, 0.52, 0.0, 1),
      wave(38, 0.4, -0.95, 0.3, 2.4, 1),
      wave(31, 0.42, -0.6, 0.8, 1.7, 1),
      wave(24, 0.16, -0.2, 0.98, 2.1, 0),
      wave(15, 0.11, -0.95, 0.3, 4.2, 0),
      wave(9.5, 0.055, 0.5, 0.86, 0.6, 0),
      wave(6.3, 0.03, -0.7, -0.7, 3.3, 0),
      wave(4.1, 0.016, -0.99, 0.1, 5.1, 0),
    ],
    dir: [0, 1], calm: 80, full: -110, min: 0.16,
  }),
};

// Islotes de Cabo Trueno: [x, z, radio]
const SKERRIES = [[-215, 62, 62], [62, 45, 46], [92, -150, 50]];
const TRUENO = {
  id: 'trueno',
  name: 'Cabo Trueno',
  kind: 'Tormenta, olas grandes',
  lead: 'Dos vueltas a Cabo Trueno en plena tormenta. Aquí se gana en el aire.',
  // Sale del abrigo del pueblo, rodea los islotes por mar abierto y vuelve pegado al faro
  points: [
    [262, 172], [170, 192], [70, 164], [-20, 118], [-110, 138], [-190, 186], [-285, 178], [-348, 98], [-334, 0], [-262, -62],
    [-168, -58], [-92, -40], [-38, -88], [-42, -172], [20, -246], [112, -262], [196, -214], [226, -124], [204, -38], [262, 26], [330, 84], [326, 142],
  ],
  buoys: [
    [0.06, 8, -1], [0.115, -4, 1], [0.17, 9, 1], [0.225, 6, -1], [0.285, -4, 1], [0.34, -14, -1], [0.395, 10, 1], [0.45, -13, -1],
    [0.505, 6, 1], [0.56, -5, -1], [0.615, 7, -1], [0.67, 9, 1], [0.73, 2, -1], [0.785, 2, 1], [0.84, 8, -1], [0.895, -3, -1], [0.95, 4, -1],
  ],
  shape(x, z, d, isle) {
    let open;
    if (isle) {
      open = 0;
      for (const [a, b, r] of SKERRIES) open = Math.max(open, smoothstep(r + 14, r - 22, Math.hypot(x - a, z - b) + (fbm(x * 0.03, z * 0.03, 3) - 0.5) * 40));
    } else open = smoothstep(60, 150, x * 0.62 + z * 0.78 + (fbm(x * 0.012 + 3, z * 0.012, 3) - 0.5) * 90);
    if (d < 0) return lerp(-11, Math.max(-11, d * 0.45 - 0.3), open);
    const n = fbm(x * 0.017 + 31, z * 0.017 + 4, 5);
    const ridge = Math.abs(fbm(x * 0.036 + 7, z * 0.036, 4) - 0.5) * 2;
    const beach = Math.min(d, 8) * 0.12;
    // Acantilado: sube antes y con escalones
    const rise = smoothstep(5, isle ? 34 : 95, d - (n - 0.5) * 26);
    const h = beach + rise * (isle ? 27 : 78) * (0.25 + n * 1.1) + rise * ridge * 13;
    return lerp(-11, h, clamp(open, 0, 1));
  },
  sea: new Sea({
    // Mar de temporal del noroeste: más largo, más alto y con mar de viento cruzada
    waves: [
      wave(58, 1.4, 0.66, 0.75, 0.0, 1),
      wave(47, 0.72, 0.42, 0.91, 1.9, 1),
      wave(35, 0.6, 0.86, 0.5, 4.1, 1),
      wave(26, 0.24, 0.95, 0.3, 2.1, 0),
      wave(16, 0.15, 0.5, 0.86, 4.2, 0),
      wave(9.5, 0.085, 0.9, -0.43, 0.6, 0),
      wave(6.3, 0.045, 0.3, 0.95, 3.3, 0),
      wave(4.1, 0.022, 0.99, 0.1, 5.1, 0),
    ],
    dir: [0.62, 0.78], calm: 190, full: -20, min: 0.2,
  }),
};
// Puerto Luna: diques [x1, z1, x2, z2] que cierran la dársena
export const PIERS = [[-296, 285, -330, 150], [402, -95, 398, -190]];
const LUNA = {
  id: 'luna',
  name: 'Puerto Luna',
  kind: 'De noche, mar tranquila',
  lead: 'Dos vueltas a Puerto Luna, de noche. Agua lisa y curvas cerradas: manda la trazada.',
  // Sale por el muelle, sigue la luna hasta mar abierto y vuelve rodeando la isla del pueblo
  points: [
    [130, 236], [30, 242], [-80, 236], [-178, 208], [-232, 142], [-222, 62], [-262, -14], [-336, -66], [-346, -150], [-276, -206],
    [-180, -186], [-96, -212], [0, -250], [104, -234], [170, -170], [256, -146], [328, -84], [322, 8], [248, 58], [226, 124], [236, 178], [200, 222],
  ],
  buoys: [
    [0.065, 7, -1], [0.12, -7, 1], [0.175, 9, 1], [0.225, -8, -1], [0.28, 6, 1], [0.335, -9, 1], [0.385, 8, 1], [0.435, 2, -1],
    [0.485, -9, 1], [0.54, 6, -1], [0.595, -5, 1], [0.65, 8, -1], [0.705, -7, 1], [0.76, 9, 1], [0.81, -6, -1], [0.86, 7, 1], [0.91, -8, -1], [0.955, 5, 1],
  ],
  shape(x, z, d, isle) {
    const open = isle ? 1 : smoothstep(40, 130, x * 0.55 + z * 0.84 + (fbm(x * 0.012 + 8, z * 0.012 + 5, 3) - 0.5) * 60);
    let h = -9;
    if (d < 0) h = lerp(-9, Math.max(-9, d * 0.4 - 0.25), open);
    else {
      const n = fbm(x * 0.015 + 17, z * 0.015 + 23, 5), ridge = Math.abs(fbm(x * 0.03 + 3, z * 0.03 + 6, 4) - 0.5) * 2;
      // Paseo llano junto al agua y, detrás, el pueblo que sube
      const quay = Math.min(d, 8) * 0.21, rise = smoothstep(17, isle ? 92 : 150, d - (n - 0.5) * 14);
      h = lerp(-9, quay + rise * (isle ? 34 : 52) * (0.45 + n * 0.8) + rise * ridge * 5, open);
    }
    if (!isle && d > 2) for (const [a, b, u, v] of PIERS) {
      const t = clamp(((x - a) * (u - a) + (z - b) * (v - b)) / ((u - a) ** 2 + (v - b) ** 2), 0, 1);
      h = Math.max(h, lerp(-9, 2.6, smoothstep(17, 4, Math.hypot(x - a - (u - a) * t, z - b - (v - b) * t))) * smoothstep(2, 8, d) - 9 * smoothstep(8, 2, d));
    }
    return h;
  },
  sea: new Sea({
    // Noche en calma: mar de fondo largo y suave fuera, casi un plato dentro de la dársena
    waves: [
      wave(64, 0.62, 0.62, 0.78, 0.0, 1),
      wave(49, 0.4, 0.86, 0.5, 1.7, 1),
      wave(36, 0.3, 0.3, 0.95, 3.9, 1),
      wave(22, 0.09, 0.95, 0.3, 2.1, 0),
      wave(14, 0.055, 0.4, 0.92, 4.2, 0),
      wave(9.5, 0.03, 0.9, -0.43, 0.6, 0),
      wave(6.3, 0.018, 0.3, 0.95, 3.3, 0),
      wave(4.1, 0.009, 0.99, 0.1, 5.1, 0),
    ],
    dir: [0.6, 0.8], calm: 110, full: -170, min: 0.12,
  }),
};
export const COURSES = { cala: CALA, trueno: TRUENO, luna: LUNA };
