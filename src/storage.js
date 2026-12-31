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
  /** El fantasma se ve salvo que se haya quitado. */
  get ghost() {
    return this.data.ghost !== false;
  }
  set ghost(on) {
    this.data.ghost = on;
    this.#write();
  }
  #write() {
    try {
      this.get().setItem(KEY, JSON.stringify(this.data));
    } catch {}
  }
  /** Devuelve true si mejora el récord. */
  submit(kind, time) {
    const b = this.best(kind);
    if (b !== null && b <= time) return false;
    this.data[kind] = time;
    this.#write();
    return true;
  }
}

/** Vueltas del fantasma: cada una en su propia clave, para no reescribirlas con los récords. Si no caben, duran hasta cerrar la página. */
export class GhostStore {
  constructor(unpack, get = () => localStorage) {
    this.unpack = unpack;
    this.get = get;
    this.kept = {};
  }
  load(id) {
    if (this.kept[id]) return this.kept[id];
    try {
      return this.unpack(this.get().getItem(`${KEY}.fantasma.${id}`));
    } catch {
      return null;
    }
  }
  save(id, lap) {
    this.kept[id] = lap;
    try {
      this.get().setItem(`${KEY}.fantasma.${id}`, lap.pack());
    } catch {}
  }
}
export const fmt = (t) => {
  const c = Math.round(Math.max(0, t) * 100);
  return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
};
