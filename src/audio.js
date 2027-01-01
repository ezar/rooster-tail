import { clamp } from './sim/util.js';
import { echo, engineLoop, LAYERS, mallet, rainLoop, RATE, rocket, resample, shoreLoop, slap, sprayLoop, thunder, waterLoop, windLoop } from './dsp.js';

const NOTES = [196, 294, 392, 587, 740, 784, 880, 988, 1175];
const VOLUME = 0.8;

/** Motor, agua, viento y golpes. Las muestras se generan al cargar (dsp.js); aquí se mezclan según la carrera. */
export class Audio {
  muted = false;

  /** Genera las muestras durante la carga, para que el primer toque no dé un tirón. */
  prepare() {
    this.data ||= {
      engine: LAYERS.map((r) => engineLoop(r)), water: waterLoop(), spray: sprayLoop(), wind: windLoop(), shore: shoreLoop(),
      small: [1, 2, 3, 4, 5].map((k) => slap(0.05, k * 10)), mid: [1, 2, 3].map((k) => slap(0.4, k * 13)), big: [1, 2].map((k) => slap(1, k * 17)),
      notes: Object.fromEntries(NOTES.map((f) => [f, mallet(f)])), echo: [echo(1), echo(2)],
    };
  }

  /** Lluvia y truenos: solo se generan si se corre bajo la tormenta. */
  setStorm(on) {
    this.stormy = on;
    if (on && !this.stormData) this.stormData = { rain: rainLoop(), thunder: [thunder(3), thunder(8)] };
    this.#loadStorm();
  }
  #loadStorm() {
    if (!this.ctx || !this.stormData || this.rain) return;
    this.rain = this.#loop(this.load(this.stormData.rain));
    this.buf.thunder = this.stormData.thunder.map((d) => this.load(d));
  }
  thunder(k) {
    if (this.ctx && this.stormy && this.buf.thunder) this.#play(this.buf.thunder, 0.3 + k * 0.6, 0.35, 0.8 + k * 0.25);
  }

  /** Cohete del podio: se oye un poco después de verse, como de lejos. */
  rocket(k) {
    if (!this.ctx) return;
    this.buf.rocket ||= [5, 9].map((s) => this.load(rocket(s)));
    this.#play(this.buf.rocket, 0.2 + k * 0.35, 0.4, 0.85 + k * 0.25, 0.3);
  }
  fanfare(won) {
    if (this.ctx) this.#notes(0.34, 0.13, ...(won ? [392, 587, 784, 740, 784, 1175] : [392, 587, 784]));
  }

  start(ctx) {
    if (this.ctx) return this.wake();
    // En iPhone, el interruptor de silencio calla la web salvo que se declare como reproducción (música, juegos)
    try {
      if (globalThis.navigator?.audioSession) navigator.audioSession.type = 'playback';
    } catch { /* navegador sin esta opción */ }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!ctx && !AC) return;
    this.prepare();
    const c = (this.ctx = ctx || new AC()), D = this.data;
    const load = this.load = (...ch) => {
      const b = c.createBuffer(ch.length, ch[0].length, RATE);
      ch.forEach((d, i) => b.copyToChannel(d, i));
      return b;
    };
    this.buf = { small: D.small.map((d) => load(d)), mid: D.mid.map((d) => load(d)), big: D.big.map((d) => load(d)), notes: Object.fromEntries(Object.entries(D.notes).map(([f, d]) => [f, load(d)])) };
    const engines = D.engine.map((d) => load(d));
    this.master = this.#gain(this.muted ? 0 : VOLUME);
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    comp.attack.value = 0.008;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(c.destination);
    this.room = c.createConvolver();
    this.room.normalize = false;
    // El eco es la única muestra que debe ir a la frecuencia de la tarjeta (casi siempre 48 kHz): si no, el navegador la rechaza
    const ir = c.createBuffer(2, resample(D.echo[0], c.sampleRate).length, c.sampleRate);
    D.echo.forEach((d, i) => ir.copyToChannel(resample(d, c.sampleRate), i));
    this.room.buffer = ir;
    this.room.connect(this.master);

    this.me = this.#engine(engines, 0.98, 1);
    this.rivals = [this.#engine(engines, 0.4, 0.93), this.#engine(engines, 0.4, 1.06)];
    this.water = this.#loop(load(D.water));
    this.spray = this.#loop(load(D.spray));
    this.wind = this.#loop(load(D.wind));
    this.shore = this.#loop(load(D.shore));
    this.vy = this.lastSlap = this.at = 0;
    this.#loadStorm();
    this.data = null; // ya están copiadas en la tarjeta de sonido
    this.wake();
  }

  /** Reanuda el sonido si el sistema lo ha parado (llamada, bloqueo, otra aplicación). Debe llamarse desde un toque o una tecla. */
  wake() {
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume?.()?.catch?.(() => {});
  }

  #gain(v) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    return g;
  }

  #loop(buffer) {
    const c = this.ctx, s = c.createBufferSource(), lp = c.createBiquadFilter(), g = this.#gain(0);
    s.buffer = buffer;
    s.loop = true;
    lp.frequency.value = 9000;
    s.connect(lp).connect(g).connect(this.master);
    s.start(0, Math.random());
    return { s, lp, g };
  }

  #engine(buffers, vol, tune) {
    const c = this.ctx, out = this.#gain(0), lp = c.createBiquadFilter(), pan = c.createStereoPanner();
    lp.Q.value = 0.5;
    const layers = buffers.map((buffer) => {
      const s = c.createBufferSource(), g = this.#gain(0);
      s.buffer = buffer;
      s.loop = true;
      s.connect(g).connect(lp);
      s.start(0, Math.random());
      return { s, g };
    });
    lp.connect(out).connect(pan).connect(this.master);
    return { layers, lp, out, pan, vol, tune, rpm: 1700, drift: 0, dist: null, ski: null };
  }

  /** Régimen con inercia: cuesta subir con carga, se dispara sin agua en la turbina y corta al llegar al límite. */
  #drive(e, ski, gain, pan, dt, doppler = 1) {
    const t = this.ctx.currentTime, load = clamp(ski.jet, 0, 1), thr = ski.throttle, v = Math.min(1.1, ski.speed / ski.model.vmax);
    const wet = 1700 + thr * (2300 + 2900 * v) + v * 500 + (ski.boosting ? 750 : 0), dry = 1900 + thr * 6500;
    const want = wet * load + dry * (1 - load);
    e.rpm += (want - e.rpm) * (1 - Math.exp(-dt / (want > e.rpm ? 0.2 - 0.12 * (1 - load) : 0.3)));
    e.drift = e.drift * 0.93 + (Math.random() - 0.5) * 0.012;
    let cut = 1;
    if (e.rpm > 7900 && Math.sin(t * 95) > 0.1) cut = 0.45;
    const rpm = clamp(e.rpm * (1 + e.drift), 1400, 8400), x = Math.log(rpm);
    e.layers.forEach(({ s, g }, i) => {
      const l = Math.log(LAYERS[i]), lo = i ? Math.log(LAYERS[i - 1]) : -9, hi = i < 5 ? Math.log(LAYERS[i + 1]) : 99;
      const w = x < l ? clamp((x - lo) / (l - lo), 0, 1) : clamp((hi - x) / (hi - l), 0, 1);
      g.gain.setTargetAtTime(Math.sin((w * Math.PI) / 2), t, 0.025);
      s.playbackRate.setTargetAtTime(clamp((rpm / LAYERS[i]) * e.tune * doppler, 0.5, 2), t, 0.025);
    });
    const far = e === this.me ? 1 : gain;
    e.lp.frequency.setTargetAtTime((1100 + thr * 3200 + v * 900 + (1 - load) * 1500) * (0.3 + 0.7 * far), t, 0.05);
    e.out.gain.setTargetAtTime(e.vol * gain * (0.55 + thr * 0.45) * cut, t, cut < 1 ? 0.004 : 0.03);
    e.pan.pan.setTargetAtTime(pan, t, 0.08);
  }

  update(race, quiet) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = race.player.ski, k = quiet ? 0 : 1, dt = clamp(t - this.at, 0, 0.1), v = Math.min(1.1, s.speed / 28);
    this.at = t;
    this.#drive(this.me, s, k, 0, dt);
    const near = race.racers.filter((r) => !r.isPlayer).map((r) => ({ ski: r.ski, d: Math.hypot(r.ski.x - s.x, r.ski.z - s.z) })).sort((a, b) => a.d - b.d);
    // Cada canal sigue a su rival mientras siga entre los cercanos; así no salta el sonido de uno a otro
    const two = near.slice(0, 2), free = two.filter((n) => !this.rivals.some((e) => e.ski === n.ski));
    for (const e of this.rivals) {
      let n = two.find((q) => q.ski === e.ski);
      if (!n) (n = free.shift()), (e.ski = n.ski), (e.dist = null);
      const right = (n.ski.x - s.x) * -Math.cos(s.yaw) + (n.ski.z - s.z) * Math.sin(s.yaw);
      const away = e.dist === null || dt < 1e-3 ? 0 : clamp((n.d - e.dist) / dt, -40, 40);
      e.dist = n.d;
      this.#drive(e, n.ski, k * Math.max(0, 1 - n.d / 65) ** 2, clamp(right / 11, -0.85, 0.85), dt, 343 / (343 + away));
    }

    const set = (p, val, tc = 0.06) => p.setTargetAtTime(val, t, tc), turn = Math.min(1, Math.abs(s.yawV) * Math.abs(s.roll) * 1.6);
    set(this.water.g.gain, k * s.wet * v * (0.32 + turn * 0.4));
    set(this.water.lp.frequency, 700 + v * 3800 + turn * 3000);
    set(this.water.s.playbackRate, 0.8 + v * 0.35);
    set(this.spray.g.gain, k * s.wet * (0.06 + 0.22 * v * s.throttle + turn * 0.3 + (s.boosting ? 0.2 : 0)) * Math.min(1, v * 3), 0.09);
    const gale = this.stormy ? 0.13 + 0.05 * Math.sin(t * 0.7) * Math.sin(t * 0.31) : 0;
    set(this.wind.g.gain, k * (gale + v ** 2 * (0.14 + (1 - s.wet) * 0.5)), 0.12);
    if (this.rain) set(this.rain.g.gain, k * (this.stormy ? 0.24 : 0), 0.3);
    set(this.wind.s.playbackRate, 0.8 + v * 0.5, 0.2);
    set(this.shore.g.gain, k * 0.5 * (1 - 0.6 * Math.min(1, v)), 0.4);

    // Cachetes del casco en el rizado: suenan cuando el agua frena la caída de golpe
    const hit = s.vy - this.vy;
    this.vy = s.vy;
    if (k && s.wet > 0.2 && s.speed > 7 && s.crashed <= 0 && hit > 0.7 && t - this.lastSlap > 0.13) {
      this.lastSlap = t;
      this.#play(hit > 2.6 ? this.buf.mid : this.buf.small, Math.min(0.55, 0.1 + hit * 0.13), 0.12);
    }
  }

  /** Reproduce una variante al azar, con tono y volumen algo distintos cada vez. */
  #play(list, gain, wet = 0.2, rate = 1, delay = 0) {
    const c = this.ctx, s = c.createBufferSource(), g = this.#gain(gain * (0.88 + Math.random() * 0.24));
    s.buffer = list[Math.floor(Math.random() * list.length)];
    s.playbackRate.value = rate * (0.92 + Math.random() * 0.16);
    s.connect(g).connect(this.master);
    if (wet) g.connect(this.#send(wet));
    s.start(c.currentTime + delay);
    s.onended = () => g.disconnect();
  }
  #send(v) {
    const g = this.#gain(v);
    g.connect(this.room);
    return g;
  }
  #notes(gain, step, ...f) {
    f.forEach((q, i) => {
      const s = this.ctx.createBufferSource(), g = this.#gain(gain);
      s.buffer = this.buf.notes[q];
      s.connect(g).connect(this.master);
      g.connect(this.#send(0.5));
      s.start(this.ctx.currentTime + i * step);
      s.onended = () => g.disconnect();
    });
  }

  event(e) {
    if (!this.ctx) return;
    if (e.type === 'count') return this.#notes(0.4, 0, 392);
    if (e.type === 'go') return this.#notes(0.45, 0, 392, 784);
    if (!e.racer?.isPlayer) return;
    const { mid, big } = this.buf;
    switch (e.type) {
      case 'land':
        this.lastSlap = this.ctx.currentTime;
        this.#play(e.impact > 6 ? big : mid, clamp(0.2 + e.impact * 0.06, 0, 0.9), 0.3, 1.12 - clamp(e.impact, 0, 12) * 0.02);
        if (e.good && e.airT > 0.7) this.#notes(0.22, 0.08, 587, 880);
        break;
      case 'dig': this.#play(big, 0.6, 0.25, 0.85); break;
      case 'hop': this.#play(mid, 0.25, 0.1, 1.25); break;
      case 'trick': this.#notes(0.26, 0.08, 587, 740, 988); break;
      case 'crash': this.#play(big, 0.95, 0.4, 0.8); this.#play(big, 0.5, 0.4, 1.1, 0.16); break;
      case 'bump': this.#play(mid, 0.6, 0.15, 0.7); break;
      case 'gate': e.close ? this.#notes(0.24, 0.08, 740, 1175) : this.#notes(0.17, 0, 740); break;
      case 'miss': this.#notes(0.34, 0.14, 294, 196); break;
      case 'wakejump': this.#notes(0.22, 0.08, 880, 1175); break;
      case 'lap': this.#notes(0.28, 0.09, 587, 740, 880); break;
      case 'finish': this.#notes(0.32, 0.11, 587, 740, 880, 1175); break;
    }
  }

  toggle() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : VOLUME, this.ctx.currentTime, 0.02);
    return this.muted;
  }
}
