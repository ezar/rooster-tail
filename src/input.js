const MAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'turbo', ShiftLeft: 'lean', ShiftRight: 'lean',
};
const dead = (v) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);

export class Input {
  constructor() {
    this.held = new Set();
    this.padPrev = [];
    this.touch = { active: false, steer: 0, pitch: 0, brake: false, turbo: false, lean: false };
  }

  key(code, down) {
    if (!MAP[code]) return false;
    down ? this.held.add(code) : this.held.delete(code);
    return true;
  }

  clear() {
    this.held.clear();
    Object.assign(this.touch, { steer: 0, pitch: 0, brake: false, turbo: false, lean: false });
  }

  /** Combina teclado y mando (si hay) en los mandos de la moto. */
  read(pad = null) {
    const h = {};
    for (const c of this.held) h[MAP[c]] = 1;
    const o = {
      throttle: h.up || 0, brake: h.down || 0, steer: (h.right || 0) - (h.left || 0), turbo: !!h.turbo, lean: !!h.lean,
      pitchIn: (h.down || 0) - (h.up || 0),
    };
    const t = this.touch;
    if (t.active) {
      // En táctil el gas es automático; el freno lo corta.
      if (t.brake) o.brake = 1;
      else if (!o.brake) o.throttle = 1;
      o.steer ||= t.steer;
      o.pitchIn = t.pitch || o.pitchIn;
      o.turbo ||= t.turbo;
      o.lean ||= t.lean;
    }
    if (pad) {
      const b = (i) => pad.buttons[i]?.value || 0;
      o.throttle = Math.max(o.throttle, b(7));
      o.brake = Math.max(o.brake, b(6));
      o.steer ||= dead(pad.axes[0] || 0);
      o.pitchIn ||= dead(pad.axes[1] || 0);
      o.turbo ||= b(0) > 0.5;
      o.lean ||= b(1) > 0.5 || b(5) > 0.5;
    }
    return o;
  }

  /** Botones del mando recién pulsados. */
  pressed(pad) {
    if (!pad) return ((this.padPrev = []), []);
    const now = pad.buttons.map((b) => b.pressed), out = now.map((v, i) => v && !this.padPrev[i]);
    this.padPrev = now;
    return out;
  }

  static pad() {
    try {
      return [...(navigator.getGamepads?.() || [])].find((p) => p?.connected && p.mapping === 'standard') || null;
    } catch {
      return null; // marcos con permisos restringidos
    }
  }
}
