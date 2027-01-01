export const POINTS = [10, 7, 5, 3, 2, 1];

/** Campeonato: un circuito tras otro con la misma moto. Solo guarda el orden de llegada de cada carrera; los puntos salen de ahí. */
export class Cup {
  constructor(model, courses, races = []) {
    Object.assign(this, { model, courses, races });
  }
  get done() {
    return this.races.length >= this.courses.length;
  }
  /** Circuito que toca; con todo corrido, el último, que es donde está el podio. */
  get course() {
    return this.courses[Math.min(this.races.length, this.courses.length - 1)];
  }

  /** Apunta una carrera: nombres por orden de llegada. */
  add(order) {
    if (!this.done) this.races.push([...order]);
  }

  /** Clasificación. A igualdad de puntos, más victorias; si no, mejor puesto en la última carrera. */
  standings() {
    return (this.races[0] || []).map((name) => {
      const places = this.races.map((o) => o.indexOf(name) + 1), points = places.map((p) => POINTS[p - 1]);
      return { name, places, points: points.reduce((a, b) => a + b, 0), gain: points.at(-1), wins: places.filter((p) => p === 1).length };
    }).sort((a, b) => b.points - a.points || b.wins - a.wins || a.places.at(-1) - b.places.at(-1));
  }
  placeOf(name) {
    return this.standings().findIndex((r) => r.name === name) + 1;
  }

  save() {
    return { model: this.model, races: this.races };
  }
  /** null si lo guardado no es un campeonato válido a medias. */
  static restore(d, models, courses, names) {
    const ok = d && typeof d === 'object' && Object.hasOwn(models, d.model) && Array.isArray(d.races) && d.races.length > 0 && d.races.length <= courses.length
      && d.races.every((o) => Array.isArray(o) && o.length === names.length && names.every((n) => o.includes(n)));
    return ok ? new Cup(d.model, courses, d.races.map((o) => [...o])) : null;
  }
}
