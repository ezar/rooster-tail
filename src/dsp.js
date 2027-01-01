import { rng } from './sim/util.js';

// Muestras generadas una vez al cargar. Sin archivos y sin Web Audio: se pueden probar en Node.
export const RATE = 44100;
export const LAYERS = [1500, 2100, 2900, 4000, 5500, 7300]; // rpm de cada bucle de motor
const TAU = Math.PI * 2;

/** Filtro bicuadrático: 'bp' (pico unitario), 'lp' o 'hp'. Con `loop` da dos vueltas para que el final empalme con el principio. */
export function filter(x, type, f, q, loop = false) {
  const w = (TAU * f) / RATE, a = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + a;
  const [b0, b1, b2] = type === 'bp' ? [a, 0, -a] : type === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -1 - c, (1 + c) / 2];
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = loop ? 0 : 1; pass < 2; pass++) for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - a) * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}
function level(x, rms, top = 0.95) {
  let s = 0, m = 0;
  for (const v of x) s += v * v;
  const k = rms / Math.sqrt(s / x.length);
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs((x[i] *= k)));
  if (m > top) for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] / top) * top; // recorte suave de picos
  return x;
}
const add = (y, x, g) => {
  for (let i = 0; i < y.length; i++) y[i] += x[i] * g;
};
const white = (n, r) => Float32Array.from({ length: n }, () => r() * 2 - 1);

/** Tres cilindros, cuatro tiempos: cada explosión sale algo distinta en fuerza, momento y aspereza. */
export function engineLoop(rpm, seed = 1) {
  const r = rng(seed * 97 + Math.round(rpm)), cycle = 120 / rpm, cycles = Math.round(1.7 / cycle), n = Math.round(cycles * cycle * RATE);
  const x = new Float32Array(n), breath = new Float32Array(n), cyl = [1, 0.8, 0.92], loose = 1.6 - 1.1 * Math.min(1, rpm / 7000);
  const tau = 0.0007 + 0.45 / rpm; // la explosión se acorta al subir de vueltas
  let wander = 0;
  for (let c = 0; c < cycles; c++) {
    wander = wander * 0.8 + (r() - 0.5) * 0.12;
    for (let k = 0; k < 3; k++) {
      const at = ((c + k / 3 + (r() - 0.5) * 0.016 * loose) * cycle) * RATE;
      const g = cyl[k] * (1 + wander * loose + (r() - 0.5) * 0.24 * loose);
      const len = Math.floor(tau * 7 * RATE), i0 = Math.floor(at), fr = at - i0;
      for (let i = 0; i < len; i++) {
        const t = (i + 1 - fr) / RATE, j = (((i0 + i) % n) + n) % n;
        x[j] += g * ((1 - Math.exp(-t / 0.00025)) * Math.exp(-t / tau) - 0.42 * Math.exp(-t / (tau * 2.3)));
        breath[j] += g * Math.exp(-t / (tau * 1.5));
      }
    }
  }
  const hiss = white(n, r);
  for (let i = 0; i < n; i++) x[i] += hiss[i] * breath[i] * 0.2;
  // Escape bajo el agua y casco de fibra: resonancias fijas que no suben con las vueltas. El peso va en los medios
  // (400-1500 Hz): un móvil o un portátil no reproducen los graves y el motor desaparecería bajo el agua.
  const y = new Float32Array(n);
  for (const [f, q, g] of [[72, 1.6, 0.7], [135, 2.4, 0.7], [240, 2.6, 0.9], [430, 2.4, 1.5], [760, 2, 1.7], [1350, 1.8, 1.5], [2500, 1.4, 0.8]]) add(y, filter(x, 'bp', f, q, true), g);
  add(y, filter(x, 'lp', 900, 0.7, true), 0.25);
  // Turbina: silbido muy leve, no un tono puro
  add(y, filter(hiss, 'bp', Math.min(5200, rpm * 0.62), 9, true), 0.035 * (rpm / 7300));
  level(y, 0.3, 9);
  for (let i = 0; i < n; i++) y[i] = Math.tanh(y[i] * 1.9);
  return level(filter(y, 'hp', 38, 0.7, true), 0.22);
}

/** Burbujas: cada una es un «plop» que sube de tono al apagarse (así suena el agua de verdad). */
function bubbles(n, count, lo, hi, seed, when = (r) => r()) {
  const r = rng(seed), y = new Float32Array(n);
  for (let b = 0; b < count; b++) {
    const f = lo * (hi / lo) ** r(), d = 0.13 * f + 0.0072 * f ** 1.5, g = (r() ** 2 * 0.9 + 0.1) * (lo / f) ** 0.35, i0 = Math.floor(when(r) * n), rise = 0.1 * d * r();
    const len = Math.min(n, Math.floor((5 / d) * RATE));
    for (let i = 0, ph = 0; i < len; i++) {
      const t = i / RATE;
      ph += (TAU * f * (1 + rise * t)) / RATE;
      y[(i0 + i) % n] += g * Math.min(1, t * 2500) * Math.exp(-d * t) * Math.sin(ph);
    }
  }
  return y;
}

/** Ruido con ráfagas lentas y aleatorias: rompe la sensación de siseo constante. */
function gusty(n, seed, rate, depth) {
  const r = rng(seed), x = white(n, r), k = Math.max(3, Math.round((n / RATE) * rate)), p = Array.from({ length: k }, () => 1 - depth * r());
  for (let i = 0; i < n; i++) {
    const u = (i / n) * k, a = Math.floor(u), f = u - a, s = f * f * (3 - 2 * f);
    x[i] *= p[a % k] * (1 - s) + p[(a + 1) % k] * s;
  }
  return x;
}

/** Casco cortando el agua: cuerpo grave, chapoteo y un poco de espuma. */
export function waterLoop() {
  const n = RATE * 4, x = gusty(n, 5, 11, 0.75), y = new Float32Array(n);
  add(y, filter(x, 'bp', 190, 0.6, true), 1.5);
  add(y, filter(gusty(n, 6, 17, 0.8), 'bp', 620, 0.6, true), 0.75);
  add(y, filter(gusty(n, 7, 23, 0.85), 'bp', 2100, 0.6, true), 0.3);
  add(y, bubbles(n, 1500, 260, 2600, 8), 0.16);
  return level(y, 0.16);
}
/** Lluvia de gotas que levanta el chorro. */
export function sprayLoop() {
  const n = RATE * 3, y = bubbles(n, 2600, 900, 5200, 11);
  add(y, filter(gusty(n, 12, 14, 0.8), 'bp', 3400, 0.7, true), 0.5);
  return level(y, 0.13);
}
export function windLoop() {
  const n = RATE * 5, y = filter(gusty(n, 15, 1.6, 0.6), 'bp', 420, 0.5, true);
  add(y, filter(gusty(n, 16, 2.3, 0.7), 'bp', 1100, 0.8, true), 0.35);
  return level(y, 0.15);
}
/** Orilla: olas pequeñas que llegan y se retiran. */
export function shoreLoop() {
  const n = RATE * 11, x = white(n, rng(19)), hush = filter(x, 'bp', 900, 0.4, true), low = filter(x, 'lp', 260, 0.7, true), y = new Float32Array(n);
  const waves = [[0.3, 1], [3.1, 0.65], [5.6, 0.9], [8.4, 0.75]];
  for (let i = 0; i < n; i++) {
    let e = 0.1;
    for (const [at, g] of waves) {
      const t = (i / RATE - at + 11) % 11;
      e += g * (t < 0.9 ? (t / 0.9) ** 2 : Math.exp(-(t - 0.9) / 1.1));
    }
    y[i] = (hush[i] + low[i] * 0.9) * e;
  }
  add(y, bubbles(n, 900, 500, 2600, 20), 0.02);
  return level(y, 0.1);
}

/** Aguacero: miles de gotas sobre el mar y un fondo de siseo desigual. */
export function rainLoop() {
  const n = RATE * 4, y = bubbles(n, 3800, 1400, 7000, 31);
  add(y, filter(gusty(n, 32, 3, 0.35), 'bp', 4200, 0.35, true), 0.55);
  add(y, filter(gusty(n, 33, 2, 0.5), 'bp', 900, 0.5, true), 0.3);
  return level(y, 0.14);
}
/** Cohete lejano: golpe grave, eco y chisporroteo. */
export function rocket(seed) {
  const r = rng(seed), n = Math.floor(RATE * 2.2), x = white(n, r), y = new Float32Array(n), low = filter(x, 'bp', 150, 0.7), mid = filter(x, 'bp', 520, 0.6), high = filter(x, 'bp', 3600, 0.8);
  let crackle = 0;
  for (let i = 0, ph = 0; i < n; i++) {
    const t = i / RATE, on = Math.min(1, t * 400);
    ph += (TAU * (48 + 70 * Math.exp(-t * 22))) / RATE;
    if (t > 0.35 && r() < 0.0035) crackle = 0.4 + r() * 0.6; // chisporroteo al caer
    crackle *= 0.993;
    y[i] = on * (Math.sin(ph) * Math.exp(-t * 7) * 0.8 + (low[i] * 2.4 + mid[i] * 1.5) * Math.exp(-t * 4.5) + high[i] * crackle * 0.8 * Math.exp(-t * 1.5)) * Math.min(1, (n - i) / 2000);
  }
  let m = 0;
  for (const v of y) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < n; i++) y[i] *= 0.9 / m;
  return y;
}

/** Trueno: chasquido, desgarro y un rodar largo con altibajos. */
export function thunder(seed) {
  const r = rng(seed), n = RATE * 5, x = white(n, r), env = new Float32Array(n), claps = Array.from({ length: 9 }, () => [r() ** 1.6 * 2.6, 0.25 + r() * 0.75, 1.6 + r() * 4]);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    for (const [at, g, d] of claps) if (t > at) env[i] += g * Math.min(1, (t - at) * 30) * Math.exp(-(t - at) * d);
  }
  const y = new Float32Array(n);
  // Los medios (300-900 Hz) son los que se oyen en un móvil
  for (const [f, q, g] of [[62, 0.7, 1.6], [150, 0.7, 1.3], [380, 0.7, 1], [850, 0.7, 0.45]]) add(y, filter(x, 'bp', f, q), g);
  const crack = filter(x, 'bp', 2200, 0.5);
  for (let i = 0; i < n; i++) y[i] = (y[i] * env[i] + crack[i] * Math.exp((-i / RATE) * 11) * 0.7) * Math.min(1, (n - i) / RATE);
  let m = 0;
  for (const v of y) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < n; i++) y[i] *= 0.9 / m;
  return y;
}

/** Golpe del casco contra el agua. big 0…1: del cachete en el rizado al planchazo de un salto. */
export function slap(big, seed) {
  const r = rng(seed), n = Math.floor(RATE * (0.28 + big * 1.25)), y = new Float32Array(n), x = white(n, r);
  const body = new Float32Array(n), f0 = 105 - 38 * big;
  for (let i = 0, ph = 0; i < n; i++) {
    const t = i / RATE;
    ph += (TAU * f0 * (1 + 0.9 * Math.exp(-t * 38))) / RATE;
    body[i] = Math.sin(ph) * Math.min(1, t * 900) * Math.exp(-t * (24 - 13 * big));
    x[i] *= Math.min(1, t * 700) * (Math.exp(-t * 34) + big * 0.4 * Math.min(1, t * 14) * Math.exp(-t * 4.6));
  }
  add(y, body, 0.9);
  for (const [f, q, g] of [[165, 5, 1.5], [290, 6, 1.1], [510, 5, 0.7], [1150, 0.8, 0.9], [2900, 0.7, 0.35 + big * 0.2]]) add(y, filter(x, 'bp', f * (0.94 + r() * 0.12), q), g);
  if (big > 0.2) add(y, bubbles(n, Math.floor(700 * big), 320, 3400, seed + 1, (q) => 0.05 + q() ** 1.7 * 0.8), 0.13 * big);
  for (let i = 1; i <= 900; i++) y[n - i] *= i / 900;
  let m = 0;
  for (const v of y) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < n; i++) y[i] *= 0.9 / m;
  return y;
}

/** Eco corto de la cala, para que los avisos y los golpes no suenen «pegados al oído». */
export function echo(seed) {
  const n = Math.floor(RATE * 1.5), x = white(n, rng(seed));
  for (let i = 0; i < n; i++) x[i] *= Math.exp((-i / RATE) * 4.2) * Math.min(1, i / 500);
  return level(filter(filter(x, 'lp', 2600, 0.6), 'hp', 180, 0.7), 0.003); // energía total cercana a 1: el eco no puede sonar más que el golpe
}

/** Pasa una muestra a otra frecuencia conservando su efecto como eco. Basta interpolar: el eco no tiene agudos. */
export function resample(x, rate) {
  const k = RATE / rate, y = new Float32Array(Math.round(x.length / k));
  for (let i = 0; i < y.length; i++) {
    const u = i * k, a = Math.min(x.length - 1, Math.floor(u)), b = Math.min(x.length - 1, a + 1);
    y[i] = (x[a] + (x[b] - x[a]) * (u - a)) * k;
  }
  return y;
}

/** Lámina de madera: aviso cálido en vez de un pitido. */
export function mallet(f) {
  const n = Math.floor(RATE * 0.9), y = new Float32Array(n), r = rng(Math.round(f));
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    y[i] = Math.min(1, t * 1200) * (Math.sin(TAU * f * t) * Math.exp(-t * 7) + 0.28 * Math.sin(TAU * f * 3.93 * t) * Math.exp(-t * 24) + 0.09 * Math.sin(TAU * f * 9.2 * t) * Math.exp(-t * 60) + (r() - 0.5) * 0.25 * Math.exp(-t * 160)) * 0.7 * Math.min(1, (n - i) / 900);
  }
  return y;
}
