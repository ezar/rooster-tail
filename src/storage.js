const KEY = 'marejada.v1'; // nombre antiguo del juego: se mantiene para no perder récords guardados

/** Récords del navegador. Si el almacenamiento falla o está corrupto, se juega sin récord. */
export class Records {
  constructor(get = () => localStorage) {
    this.get = get;
    this.data = {};
    try {
      const d = JSON.parse(get().getItem(KEY));
      if (d && typeof d === 'object') this.data = d;
    } catch {}
  }
  best(kind) {
    const v = this.data[kind];
    return typeof v === 'number' && v > 0 ? v : null;
  }
  /** Devuelve true si mejora el récord. */
  submit(kind, time) {
    const b = this.best(kind);
    if (b !== null && b <= time) return false;
    this.data[kind] = time;
    try {
      this.get().setItem(KEY, JSON.stringify(this.data));
    } catch {}
    return true;
  }
}
export const fmt = (t) => {
  const c = Math.round(Math.max(0, t) * 100);
  return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
};
