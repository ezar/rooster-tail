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
  /** Nombre con el que firmas los retos. */
  get name() {
    return typeof this.data.name === 'string' ? this.data.name : '';
  }
  set name(n) {
    this.data.name = n;
    this.#write();
  }
  /** Campeonato a medias, tal como se guardó; null si no hay. */
  get cup() {
    return this.data.cup ?? null;
  }
  set cup(c) {
    this.data.cup = c ?? undefined;
    this.#write();
  }
  get cupBest() {
    const b = this.data.cupBest;
    return b && b.place >= 1 && b.points >= 0 ? b : null;
  }
  /** Devuelve true si mejora tu mejor campeonato: antes el puesto y luego los puntos. */
  submitCup(place, points) {
    const b = this.cupBest;
    if (b && (b.place < place || (b.place === place && b.points >= points))) return false;
    this.data.cupBest = { place, points };
    this.#write();
    return true;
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
  /** Tu mejor carrera de cada circuito, ya en forma de reto. */
  loadDuel(id) {
    if (this.kept[`reto.${id}`]) return this.kept[`reto.${id}`];
    try {
      return this.get().getItem(`${KEY}.reto.${id}`);
    } catch {
      return null;
    }
  }
  saveDuel(id, code) {
    this.kept[`reto.${id}`] = code;
    try {
      this.get().setItem(`${KEY}.reto.${id}`, code);
    } catch {}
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
