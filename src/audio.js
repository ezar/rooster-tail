/** Sonido sintetizado con Web Audio: motor, agua, viento y efectos. Sin archivos. */
export class Audio {
  muted = false;

  start() {
    if (this.ctx) return this.ctx.resume?.();
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);

    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.me = this.#engine(0.2);
    this.rival = this.#engine(0.12);
    this.water = this.#hiss('bandpass', 900, 0.5);
    this.wind = this.#hiss('highpass', 2600, 0.3);
    this.turbo = this.#hiss('bandpass', 1500, 1.4);
  }

  #engine(level) {
    const c = this.ctx, out = c.createGain(), lp = c.createBiquadFilter(), ws = c.createWaveShaper(), pan = c.createStereoPanner();
    out.gain.value = 0;
    lp.type = 'lowpass';
    lp.Q.value = 2;
    ws.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.6));
    const osc = [['sawtooth', 1, 0.5], ['square', 0.5, 0.35], ['sawtooth', 2.01, 0.18]].map(([type, ratio, g]) => {
      const o = c.createOscillator(), a = c.createGain();
      o.type = type;
      a.gain.value = g;
      o.connect(a).connect(ws);
      o.start();
      return { o, ratio };
    });
    ws.connect(lp).connect(out).connect(pan).connect(this.master);
    return { out, lp, osc, pan, level };
  }

  #hiss(type, f, q) {
    const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    g.gain.value = 0;
    s.connect(b).connect(g).connect(this.master);
    s.start();
    return { b, g };
  }

  #setEngine(e, ski, gain, pan) {
    const t = this.ctx.currentTime, free = ski.jet < 0.3 ? 1.28 : 1; // sin agua en el chorro el motor se embala
    const rpm = (52 + ski.throttle * 62 + ski.speed * 2.1) * free * (ski.boosting ? 1.12 : 1);
    for (const { o, ratio } of e.osc) o.frequency.setTargetAtTime(rpm * ratio, t, 0.05);
    e.lp.frequency.setTargetAtTime(350 + ski.throttle * 1300 + ski.speed * 26, t, 0.06);
    e.out.gain.setTargetAtTime(e.level * gain * (0.45 + ski.throttle * 0.55), t, 0.07);
    e.pan.pan.setTargetAtTime(pan, t, 0.1);
  }

  update(race, quiet) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = race.player.ski, k = quiet ? 0 : 1;
    this.#setEngine(this.me, s, k, 0);
    let near = null, best = 1e9;
    for (const r of race.racers) {
      if (r.isPlayer) continue;
      const d = Math.hypot(r.ski.x - s.x, r.ski.z - s.z);
      if (d < best) (best = d), (near = r.ski);
    }
    const right = (near.x - s.x) * -Math.cos(s.yaw) + (near.z - s.z) * Math.sin(s.yaw);
    this.#setEngine(this.rival, near, k * Math.max(0, 1 - best / 45) ** 1.5, Math.max(-0.8, Math.min(0.8, right / 12)));
    this.water.g.gain.setTargetAtTime(k * s.wet * Math.min(1, s.speed / 26) * 0.24, t, 0.05);
    this.water.b.frequency.setTargetAtTime(650 + s.speed * 28 + Math.abs(s.yawV) * 500, t, 0.08);
    this.wind.g.gain.setTargetAtTime(k * (1 - s.wet) * Math.min(1, s.speed / 26) * 0.11, t, 0.06);
    this.turbo.g.gain.setTargetAtTime(k * (s.boosting ? 0.16 : 0), t, 0.08);
  }

  #burst(f, dur, gain, q = 0.7) {
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    b.type = 'bandpass';
    b.Q.value = q;
    b.frequency.setValueAtTime(f * 1.8, t);
    b.frequency.exponentialRampToValueAtTime(f * 0.5, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(b).connect(g).connect(this.master);
    s.start(t, Math.random(), dur);
  }

  #tone(f, dur, gain, delay = 0, type = 'triangle') {
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  event(e) {
    if (!this.ctx) return;
    if (e.type === 'count') return this.#tone(392, 0.22, 0.3);
    if (e.type === 'go') return this.#tone(784, 0.6, 0.35);
    if (!e.racer?.isPlayer) return;
    const seq = (...n) => n.forEach((f, i) => this.#tone(f, 0.22, 0.2, i * 0.075));
    switch (e.type) {
      case 'land': this.#burst(520, 0.45, Math.min(0.55, 0.12 + e.impact * 0.045)); if (e.good && e.airT > 0.7) seq(659, 880); break;
      case 'trick': seq(587, 740, 988); break;
      case 'crash': this.#burst(380, 0.9, 0.7); break;
      case 'bump': this.#burst(190, 0.2, 0.5, 1.2); break;
      case 'gate': e.close ? seq(740, 1109) : this.#tone(740, 0.14, 0.12); break;
      case 'miss': this.#tone(196, 0.4, 0.22, 0, 'sawtooth'); this.#tone(147, 0.5, 0.22, 0.13, 'sawtooth'); break;
      case 'wakejump': seq(880, 1175); break;
      case 'lap': seq(587, 740, 880); break;
      case 'finish': seq(587, 740, 880, 1175, 1480); break;
    }
  }

  toggle() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.02);
    return this.muted;
  }
}
