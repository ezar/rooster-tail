import { cleanName } from '../sim/duel.js';
import { pack, unpack } from '../sim/remote.js';
import { RIVALS } from '../sim/race.js';
import { rng } from '../sim/util.js';

/**
 * Una sala: quién está, qué circuito, cuándo se sale y el estado de las motos. No sabe cómo viajan los mensajes
 * (eso es link.js), así que se prueba sin red y se podría cambiar por un servidor.
 * Quien la crea hace de centro: lleva el reloj, reparte los estados y mueve a los rivales automáticos.
 */
export const PROTOCOL = 1, SEATS = 6, AWAY = 10, FORGET = 90;
const SEND = 1 / 15, LEAD = 4.2; // segundos entre estados y margen entre dar la salida y el verde
const isPid = (v) => typeof v === 'string' && /^[a-z0-9]{8,24}$/.test(v);

export class Room {
  /** `on`: { lobby(), start(info), refused(motivo), closed() } */
  constructor({ host, pid, name, model, course, models, courses, now, on }) {
    Object.assign(this, { host, pid, models, courses, now, on, course, round: 0, race: null, slots: [], players: [], seq: 0, at: 0, sentAt: 0, pings: [], pingAt: 0, conn: null, joined: host, mine: { name: cleanName(name), model, ready: true }, readyFor: course });
    if (host) this.players = [{ pid, ...this.mine, conn: null, seen: 0, online: true }];
  }
  get me() {
    return this.host ? 0 : this.players.findIndex((p) => p.me);
  }
  label = (p, i) => p.name || `Jugador ${i + 1}`;

  // --- lo que cambia quien juega
  update(part) {
    Object.assign(this.mine, part);
    if (part.name !== undefined) this.mine.name = cleanName(part.name);
    if (this.host) Object.assign(this.players[0], this.mine), this.#lobby();
    else this.#send(this.conn, { k: 'yo', ...this.mine, course: this.readyFor });
  }
  /** Este equipo ya tiene cargado el circuito `course` y no está corriendo. */
  ready(ready, course) {
    if (this.mine.ready === ready && this.readyFor === course) return;
    this.readyFor = course;
    this.update({ ready });
  }
  setCourse(course) {
    if (!this.host || course === this.course) return;
    this.course = course;
    for (const p of this.players) p.ready = false;
    this.#lobby();
  }

  // --- conexiones
  /** En quien crea la sala: llega alguien. */
  accept(conn) {
    let who = null;
    conn.onmessage = (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.k === 'ping') return this.#send(conn, { k: 'pong', t: m.t, h: this.now() });
      if (m.k === 'hola') {
        if (who) return;
        if (m.v !== PROTOCOL) return this.#refuse(conn, 'version');
        if (!isPid(m.pid) || m.pid === this.pid) return this.#refuse(conn, 'error');
        who = this.players.find((p) => p.pid === m.pid);
        if (!who) {
          this.#tidy(true);
          if (this.players.length >= SEATS) return this.#refuse(conn, 'llena');
          this.players.push((who = { pid: m.pid }));
        } else if (who.conn && who.conn !== conn) who.conn.close(); // vuelve tras un corte
        Object.assign(who, { conn, online: true, seen: this.now() });
        this.#profile(who, m);
        if (this.round && this.slots.includes(who.pid)) this.#send(conn, this.#startFor(who.pid));
        return;
      }
      if (!who || who.conn !== conn) return;
      who.seen = this.now();
      if (!who.online) (who.online = true), this.#lobby();
      if (m.k === 'yo') this.#profile(who, m);
      else if (m.k === 's' && m.r === this.round) {
        const st = unpack(m.c?.[0]);
        if (!st || this.slots[st.slot] !== who.pid) return;
        this.#hear(st);
        for (const p of this.players) if (p.conn && p !== who && p.online) this.#send(p.conn, { k: 's', r: this.round, c: [m.c[0]] }); // se reenvía al llegar: funciona aunque esta pestaña esté oculta
      } else if (m.k === 'adios') {
        this.players = this.players.filter((p) => p !== who);
        who = null;
        this.#lobby();
      }
    };
    conn.onclose = () => {
      if (!who || who.conn !== conn) return;
      who.online = false;
      who.conn = null;
      this.#lobby();
    };
  }
  #refuse(conn, why) {
    this.#send(conn, { k: 'no', why });
    setTimeout(() => conn.close(), 500);
  }
  #profile(p, m) {
    p.name = cleanName(m.name);
    p.model = Object.hasOwn(this.models, m.model) ? m.model : Object.keys(this.models)[0];
    p.ready = m.ready === true && m.course === this.course;
    this.#lobby();
  }
  #tidy(force) {
    const t = this.now(), before = this.players.length;
    for (const p of this.players) if (p.conn && p.online && t - p.seen > AWAY) (p.online = false), (this.dirty = true);
    this.players = this.players.filter((p, i) => !i || p.online || t - p.seen < (force && this.players.length >= SEATS ? AWAY : FORGET));
    if (this.players.length !== before) this.dirty = true;
  }

  /** En quien entra: ya hay conexión con quien creó la sala. */
  attach(conn) {
    this.conn = conn;
    this.pings = [];
    this.pingAt = 0;
    this.heardAt = this.now();
    conn.onmessage = (m) => conn === this.conn && m && typeof m === 'object' && this.#fromHost(m);
    this.#send(conn, { k: 'hola', v: PROTOCOL, pid: this.pid, ...this.mine, course: this.readyFor });
    this.#ping();
  }
  #fromHost(m) {
    this.heardAt = this.now();
    if (m.k === 'pong' && typeof m.h === 'number' && typeof m.t === 'number') {
      const t = this.now(), rtt = t - m.t;
      if (!(rtt >= 0 && rtt < 5)) return;
      this.pings.push({ rtt, offset: m.h + rtt / 2 - t });
      if (this.pings.length > 10) this.pings.shift();
      this.offset = this.pings.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset; // la medida más rápida es la más fiable
    } else if (m.k === 'sala' && Array.isArray(m.players) && m.n > (this.conn.n ?? -1) && Object.hasOwn(this.courses, m.course)) {
      this.conn.n = m.n;
      this.joined = true;
      this.course = m.course;
      this.players = m.players.slice(0, SEATS).map((p, i) => ({ name: cleanName(p?.name), model: Object.hasOwn(this.models, p?.model) ? p.model : Object.keys(this.models)[0], ready: p?.ready === true, online: p?.online === true, me: i === m.you }));
      // Quien lleva la sala nos da por no listos tras cambiar de circuito: se repite si ya lo estamos
      if (this.mine.ready && this.readyFor === m.course && this.players[m.you]?.ready === false) this.#send(this.conn, { k: 'yo', ...this.mine, course: this.readyFor });
      this.on.lobby();
    } else if (m.k === 'sale') {
      const G = m.grid;
      if (!Number.isInteger(m.r) || m.r <= this.round || !Number.isInteger(m.you) || !Array.isArray(G) || G.length !== SEATS || !G[m.you] || typeof m.at !== 'number' || !Object.hasOwn(this.courses, m.course)) return;
      this.round = m.r;
      this.at = m.at;
      this.course = m.course;
      this.on.start({ course: m.course, seed: m.seed | 0, me: m.you, grid: G.map((g, i) => ({ name: cleanName(g?.name) || `Jugador ${i + 1}`, model: Object.hasOwn(this.models, g?.model) ? g.model : Object.keys(this.models)[0], look: Number.isInteger(g?.look) ? Math.min(5, Math.max(0, g.look)) : i, human: g?.human === true, skill: Math.min(1, Math.max(0.8, +g?.skill || 1)), remote: i !== m.you })) });
    } else if (m.k === 's' && m.r === this.round && Array.isArray(m.c)) m.c.slice(0, SEATS).forEach((c) => this.#hear(unpack(c)));
    else if (m.k === 'no') this.on.refused(m.why);
    else if (m.k === 'adios') this.on.closed();
  }
  #hear(st) {
    const r = st && this.race?.racers[st.slot];
    r?.remote?.push(st, this.race.clock);
  }
  #ping() {
    this.#send(this.conn, { k: 'ping', t: this.now() });
  }
  #send(conn, m) {
    conn?.send(m);
  }
  #lobby() {
    this.seq++;
    this.dirty = false;
    const players = this.players.map((p, i) => ({ name: this.label(p, i), model: p.model, ready: p.ready, online: p.online }));
    this.players.forEach((p, you) => p.conn && this.#send(p.conn, { k: 'sala', n: this.seq, course: this.course, players, you }));
    this.on.lobby();
  }

  // --- carrera
  get waiting() {
    return this.players.filter((p) => p.online && !p.ready);
  }
  get canStart() {
    return this.host && !this.waiting.length && this.players.filter((p) => p.online).length > 1;
  }
  start(seed = (Math.random() * 1e9) | 0) {
    if (!this.canStart) return false;
    const rand = rng(seed), here = this.players.map((p, i) => ({ p, i })).filter(({ p }) => p.online), free = [0, 1, 2, 3, 4, 5].filter((k) => !here.some(({ i }) => i === k));
    const grid = here.map(({ p, i }) => ({ pid: p.pid, name: this.label(p, i), model: p.model, look: i, human: true, skill: 0.97 }));
    for (const look of free) {
      const [name, model, skill] = RIVALS[(look + 4) % 5];
      grid.push({ pid: null, name, model, look, human: false, skill });
    }
    for (let i = grid.length - 1; i > 0; i--) { // nadie sale siempre el primero
      const j = Math.floor(rand() * (i + 1));
      [grid[i], grid[j]] = [grid[j], grid[i]];
    }
    this.round++;
    this.slots = grid.map((g) => g.pid);
    this.at = this.now() + LEAD;
    this.info = { k: 'sale', r: this.round, seed, course: this.course, at: this.at, grid: grid.map(({ pid, ...g }) => g) };
    for (const { p } of here) {
      p.ready = false;
      if (p.conn) this.#send(p.conn, this.#startFor(p.pid));
    }
    const me = this.slots.indexOf(this.pid);
    this.on.start({ course: this.course, seed, me, grid: this.info.grid.map((g, i) => ({ ...g, remote: g.human && i !== me })) });
    return true;
  }
  #startFor(pid) {
    return { ...this.info, you: this.slots.indexOf(pid) };
  }
  /** Segundo de carrera según el reloj común. */
  clock() {
    return this.now() + (this.host ? 0 : this.offset || 0) - this.at;
  }
  /** Personas que aún no han llegado a meta (y siguen conectadas). */
  get racing() {
    return this.race ? this.race.humans.filter((r) => !r.finish && !(r.remote && !r.remote.live(this.race.clock))) : [];
  }
  /** Segundos sin noticias de quien creó la sala. */
  get silence() {
    return this.host ? 0 : this.now() - (this.heardAt ?? this.now());
  }

  /** Una vez por fotograma. */
  tick() {
    const t = this.now(), stop = t - (this.tickAt ?? t);
    this.tickAt = t;
    if (stop > 1) {
      // Era este equipo el que estaba parado (cargando o en segundo plano): ese rato no cuenta como silencio de los demás
      for (const p of this.players) p.seen += stop;
      if (this.heardAt) this.heardAt = Math.min(t, this.heardAt + stop);
      this.pings = [];
    }
    if (this.host) {
      this.#tidy(false);
      if (this.dirty) this.#lobby();
    } else if (this.conn && t - this.pingAt > (this.pings.length < 6 ? 0.25 : 1)) (this.pingAt = t), this.#ping();
    if (!this.race || t - this.sentAt < SEND) return;
    this.sentAt = t;
    const R = this.race.racers;
    if (!this.host) return this.#send(this.conn, { k: 's', r: this.round, c: [pack(this.race, R.indexOf(this.race.player))] });
    // Lo suyo, los rivales automáticos y quien se haya quedado sin conexión
    const c = R.flatMap((r, i) => (r.remote?.live(this.race.clock) ? [] : [pack(this.race, i)]));
    for (const p of this.players) if (p.conn && p.online) this.#send(p.conn, { k: 's', r: this.round, c: c.filter((a) => this.slots[a[0]] !== p.pid) });
  }
  leave() {
    for (const p of this.players) this.#send(p.conn, { k: 'adios' });
    if (!this.host) this.#send(this.conn, { k: 'adios' });
  }
}
