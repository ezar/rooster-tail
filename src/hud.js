import { LAPS } from './sim/race.js';
import { fmt } from './storage.js';

const $ = (id) => document.getElementById(id);
const set = (el, v) => el.textContent !== v && (el.textContent = v);

/** Diferencia con signo: −0.42 es ir por delante. */
const gap = (d) => `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;

export class Hud {
  constructor(track) {
    this.map = $('map').getContext('2d');
    this.setTrack(track);
  }

  setTrack(track) {
    this.track = track;
    const xs = track.pts.map((p) => p.x), zs = track.pts.map((p) => p.z);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const k = Math.min(280 / (x1 - x0), 220 / (z1 - z0));
    this.xy = (x, z) => [160 + (x - (x0 + x1) / 2) * k, 130 + (z - (z0 + z1) / 2) * k];
    this.path = new Path2D();
    track.pts.forEach((p, i) => i % 4 || this.path[i ? 'lineTo' : 'moveTo'](...this.xy(p.x, p.z)));
    this.path.closePath();
  }

  reset() {
    $('feed').replaceChildren();
    this.big('');
    this.goUntil = 0;
  }

  update(race, ghost, delta = null) {
    const r = race.player, s = r.ski;
    set($('place'), String(r.place));
    set($('clock'), fmt(r.finish || Math.max(0, race.clock)));
    set($('lap'), `Vuelta ${r.lap} de ${LAPS}`);
    const d = $('delta');
    set(d, ghost && delta !== null ? gap(delta) : '');
    d.className = delta < 0 ? 'good' : 'bad';
    set($('kmh'), String(Math.round(s.speed * 3.6)));
    $('turbo').style.width = `${(s.boost * 100).toFixed(1)}%`;
    $('turboBox').className = `turbo${s.boosting ? ' on' : ''}${s.limp > 0 ? ' limp' : ''}`;
    set($('turboText'), s.limp > 0 ? 'Motor limitado' : 'Turbo');
    const B = this.track.buoys, b = B[r.gate % B.length];
    const left = b.s + Math.floor(r.gate / B.length) * this.track.length - r.p;
    set($('buoy'), r.finish || race.phase === 'countdown' ? '' : b.side > 0 ? `Boya roja, por la derecha: ${Math.max(0, Math.round(left))} m` : `Boya amarilla, por la izquierda: ${Math.max(0, Math.round(left))} m`);

    const warn = r.wrong > 1 ? 'Vas al revés' : r.stuck > 1.5 ? document.body.classList.contains('touch') ? 'Toca Volver' : 'Pulsa R para volver' : '';
    if (warn !== this.warned) {
      this.warned = warn;
      this.big(warn, 'warn');
    }
    this.#drawMap(race, ghost);
  }

  /** Nombres sobre las motos de otras personas. `screen` pasa de mundo a píxeles. */
  tags(race, screen) {
    const box = $('tags'), others = race.shared ? race.humans.filter((r) => !r.isPlayer) : [];
    while (box.children.length > others.length) box.lastChild.remove();
    others.forEach((r, i) => {
      const el = box.children[i] || box.appendChild(document.createElement('span'));
      set(el, r.name);
      const q = screen(r.ski.x, r.ski.y + 2.5, r.ski.z), on = q && q.d < 170;
      el.hidden = !on;
      if (on) (el.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px) translate(-50%, -100%)`), (el.style.opacity = Math.min(1, (190 - q.d) / 90).toFixed(2));
    });
  }

  #drawMap(race, ghost) {
    const g = this.map;
    g.clearRect(0, 0, 320, 260);
    g.lineJoin = 'round';
    for (const [w, c] of [[17, 'rgb(30 14 34 / .6)'], [6, '#fff4e4']]) {
      g.lineWidth = w;
      g.strokeStyle = c;
      g.stroke(this.path);
    }
    const dot = (x, z, r, c) => {
      const [a, b] = this.xy(x, z);
      g.beginPath();
      g.arc(a, b, r, 0, 7);
      g.fillStyle = c;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#1b1522';
      g.stroke();
    };
    for (const r of race.racers) if (!r.isPlayer) dot(r.ski.x, r.ski.z, r.human ? 9 : 7, r.human ? '#ffd373' : '#8fd0d6');
    if (ghost) {
      const [a, b] = this.xy(ghost.x, ghost.z);
      g.beginPath();
      g.arc(a, b, 8, 0, 7);
      g.lineWidth = 7;
      g.strokeStyle = '#1b1522';
      g.stroke();
      g.lineWidth = 4;
      g.strokeStyle = '#7fe3ff';
      g.stroke();
    }
    dot(race.player.ski.x, race.player.ski.z, 11, '#f2482f');
  }

  big(text, cls = '') {
    const el = $('big');
    el.className = '';
    el.textContent = text;
    void el.offsetWidth; // reinicia la animación
    el.className = cls;
  }

  say(text, cls = '') {
    const d = document.createElement('div');
    d.textContent = text;
    d.className = cls;
    d.addEventListener('animationend', () => d.remove());
    const f = $('feed');
    f.append(d);
    while (f.children.length > 3) f.firstChild.remove();
  }

  event(e, records) {
    if (e.type === 'count') return this.big(String(e.n), 'pulse');
    if (e.type === 'go') return this.big('¡Ya!', 'pulse');
    if (!e.racer?.isPlayer) return;
    switch (e.type) {
      case 'gate': if (e.close) this.say('Boya al límite', 'good'); break;
      case 'miss': this.say('Boya fallada: motor limitado', 'bad'); break;
      case 'trick': this.say(e.name, 'good'); break;
      case 'land': if (!e.good) this.say('Mala caída', 'bad'); else if (e.tricks || e.airT > 0.9) this.say(e.tricks ? 'Acrobacia clavada' : 'Buen aterrizaje', 'good'); break;
      case 'crash': this.say('¡Piloto al agua!', 'bad'); break;
      case 'wakejump': this.say('Estela saltada', 'good'); break;
    }
  }

  /** Vuelta completada: tiempo, diferencia con el fantasma y si queda como fantasma nuevo. */
  lap({ lap, time, delta, saved }) {
    this.say(`Vuelta: ${fmt(time)}${delta === null ? '' : ` (${gap(delta)})`}`, delta < 0 ? 'good' : '');
    if (saved) this.say(delta === null ? 'Fantasma grabado' : 'Fantasma superado', 'good');
  }

  table(race, points = null) {
    const rows = race.results(), me = race.player.place;
    if (race.shared) $('resTitle').textContent = me === 1 ? 'Has ganado' : `Has quedado ${me}.º`;
    $('table').replaceChildren(...rows.map((r, i) => {
      const li = document.createElement('li');
      if (r.isPlayer) li.className = 'me';
      const cells = [String(i + 1), r.name, fmt(r.time)].map((t) => Object.assign(document.createElement('span'), { textContent: t }));
      if (r.missed) cells[1].append(Object.assign(document.createElement('small'), { textContent: ` ${r.missed} ${r.missed === 1 ? 'boya fallada' : 'boyas falladas'}` }));
      if (r.estimated) cells[2].prepend('≈ ');
      if (points) cells.push(Object.assign(document.createElement('b'), { textContent: `+${points[i]}` }));
      li.append(...cells);
      return li;
    }));
  }

  /** `points`: los que da cada puesto, si la carrera es de campeonato. */
  results(race, record, best, points = null, duel = null) {
    const me = race.player.place;
    $('again').disabled = $('again').hidden = false;
    $('resTitle').textContent = me === 1 ? 'Has ganado' : `Has quedado ${me}.º`;
    this.table(race, points);
    $('table').classList.toggle('scored', !!points);
    const d = duel ? race.player.finish - duel.time : 0, own = record ? 'Nuevo récord personal' : best ? `Tu récord: ${fmt(best)}` : '';
    if (duel) $('resTitle').textContent = d < 0 ? '¡Reto superado!' : 'Reto perdido';
    $('record').textContent = duel ? `${d < 0 ? 'Ganas a' : 'Te gana'} ${duel.name || 'tu rival'} por ${Math.abs(d).toFixed(2)} s.${record ? ' Nuevo récord personal.' : ''}` : own;
  }

  /** Hoja del campeonato: circuitos con el puesto logrado en cada uno y clasificación. */
  cup(cup, courses, me) {
    const rows = cup.standings(), mine = rows.find((r) => r.name === me), el = (tag, text, cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
    $('rounds').replaceChildren(...cup.courses.map((id, i) => {
      const li = el('li', '', i === cup.races.length ? 'next' : mine?.places[i] ? 'done' : '');
      li.append(el('span', courses[id].name), el('b', mine?.places[i] ? `${mine.places[i]}.º` : `Carrera ${i + 1}`));
      return li;
    }));
    $('standings').replaceChildren(...rows.map((r, i) => {
      const li = el('li', '', r.name === me ? 'me' : '');
      li.append(el('span', String(i + 1)), el('span', r.name), el('small', `+${r.gain}`), el('b', String(r.points)));
      return li;
    }));
    $('standings').hidden = !rows.length;
  }
}
