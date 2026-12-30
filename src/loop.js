import { DT } from './sim/race.js';

/** Paso fijo a 120 Hz. Un fotograma larguísimo (pestaña oculta) avanza como mucho MAX pasos y descarta el resto. */
export class FixedLoop {
  static MAX = 12;
  acc = 0;
  advance(seconds, step) {
    this.acc += Math.max(0, seconds);
    let n = 0;
    while (this.acc >= DT && n < FixedLoop.MAX) {
      step();
      this.acc -= DT;
      n++;
    }
    if (n === FixedLoop.MAX) this.acc = Math.min(this.acc, DT * 0.99);
    return this.acc / DT; // fracción para interpolar
  }
}
