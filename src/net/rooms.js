import { cleanName } from '../sim/duel.js';
import { COURSES } from '../sim/courses.js';
import { MODELS } from '../sim/ski.js';
import { hostLink, joinLink, newCode } from './link.js';
import { Room } from './room.js';

const $ = (id) => document.getElementById(id);
const make = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} y ${a.at(-1)}`);

/**
 * Pantalla de la sala. `app` es el juego: { show, menu, screen(), course(), model(), racing(), busy(), setModel, setCourse, startRace, endRace, unlockAudio, share, records, say }.
 */
export function createRooms(app) {
  let room = null, link = null, code = '', state = '', invited = '', loading = false, lost = '', cuts = [];
  const now = () => performance.now() / 1000, pid = newCode(16);

  function chips(box, items, choose) {
    for (const it of items) {
      const b = make('button', it.name);
      b.dataset.id = it.id;
      b.setAttribute('role', 'radio');
      b.onclick = () => choose(it.id);
      box.append(b);
    }
  }
  chips($('roomSkis'), Object.values(MODELS), (id) => {
    app.setModel(id);
    room?.update({ model: id });
    app.show('room');
    draw();
  });
  chips($('roomCourses'), Object.values(COURSES), (id) => room?.host && !app.busy() && room.setCourse(id));

  const on = {
    lobby: () => (sync(), draw()),
    start: async (info) => {
      if (!(await load(info.course))) return;
      if (room) app.startRace(info);
    },
    refused: (why) => end({ llena: 'La sala está llena: caben seis personas.', version: 'No tenéis la misma versión del juego. Recargad la página en los dos equipos y, si el menú avisa de una versión nueva, actualizad.' }[why] || 'No se ha podido entrar en la sala.'),
    closed: () => end('Quien creó la sala la ha cerrado.'),
  };
  /** La sala ya no existe. Si se está corriendo, la carrera termina con pilotos automáticos. */
  function end(why) {
    close();
    lost = why;
    if (app.racing()) app.say('La sala se ha cerrado: el resto sigue en automático');
    else if (app.screen() === 'results') app.endRace();
    else draw(), app.show('room');
  }
  async function load(course) {
    while (app.busy()) await new Promise((r) => setTimeout(r, 50));
    if (course === app.course()) return true;
    loading = true;
    const ok = await app.setCourse(course);
    loading = false;
    return ok;
  }
  /** Quien entra carga el circuito que toque, salvo que siga corriendo. */
  async function sync() {
    if (!room?.joined || loading || app.racing() || app.screen() === 'results' || room.course === app.course()) return;
    const target = room.course;
    const ok = await load(target);
    if (!room) return;
    app.show('room');
    draw();
    if (ok && room.course !== target) sync();
  }

  const fresh = (host) => new Room({ host, pid, name: app.records.name, model: app.model(), course: app.course(), models: MODELS, courses: COURSES, now, on });
  /** Con la pantalla apagada, el móvil corta la conexión: mientras haya sala, que no se apague sola. */
  let lock = null;
  async function awake() {
    try {
      if (room && !document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen');
      if (!room) lock?.release();
    } catch { /* sin permiso o sin esta opción */ }
  }
  document.addEventListener('visibilitychange', awake);
  function create() {
    app.unlockAudio();
    code = newCode();
    state = 'abriendo';
    lost = '';
    room = fresh(true);
    link = hostLink(code, { conn: (c) => room?.accept(c), status: (s) => ((state = s), draw()) });
    draw();
    app.show('room');
    $('invite').focus();
    awake();
  }
  function enter() {
    app.unlockAudio(); // dentro del toque: la salida la da otra persona y el iPhone exige un gesto
    app.records.name = cleanName($('nick').value);
    lost = '';
    room = fresh(false);
    link = joinLink(code, { conn: (c) => room?.attach(c), status: (s, why) => {
      if (why) cuts.push({ red: 'la red', silencio: 'silencio' }[why] || why);
      if (app.racing() && room?.joined) {
        if (why) app.say('Conexión cortada: reconectando');
        else if (s === 'dentro') app.say('Conexión recuperada');
      }
      state = s;
      draw();
    } });
    draw();
    awake();
  }
  function close() {
    room?.leave();
    link?.close();
    room = link = null;
    awake();
  }
  function leave() {
    close();
    code = '';
    lost = '';
    invited = '';
    cuts = [];
    if (location.hash.includes('sala=')) history.replaceState(null, '', location.pathname + location.search);
    app.menu();
  }

  function draw() {
    const inside = !!room?.joined, P = inside ? room.players : [], wait = inside ? room.waiting : [];
    $('roomTitle').textContent = inside ? 'Sala de amigos' : room ? 'Entrando en la sala' : lost ? 'Sala cerrada' : 'Te esperan en una sala';
    const hint = {
      abriendo: 'Abriendo la sala…', buscando: 'Buscando la sala…',
      'no está': 'Aún no encuentro la sala. Quien la creó tiene que tener el juego abierto en pantalla; sigo probando.',
      'sin red': inside && P.length > 1 ? '' : 'No hay conexión con el servicio que os presenta. Sigo probando.',
      'sin camino': 'Vuestras redes no dejan conectar directamente. Probad en la misma wifi, o cambiando de datos a wifi.',
    }[state] || '';
    $('roomText').textContent = lost || (!room ? 'Al entrar, vuestros equipos se conectan directamente entre sí, y cada uno puede ver la dirección IP de los demás.' : !inside || (room.host && state !== 'lista') ? hint
      : room.host ? P.length < 2 ? 'Invita a alguien con el enlace y déjala abierta hasta que entre. Caben seis.' : P.filter((p) => p.online).length < 2 ? 'Se ha cortado la conexión con el resto. Espera a que vuelvan o invita a alguien.' : wait.length ? `Esperando a ${list(wait.map(name))}.` : 'Ya podéis salir.'
      : state !== 'dentro' ? 'Se ha cortado la conexión. Vuelvo a entrar…' : `La salida la da ${name(P[0])}.`);
    $('players').replaceChildren(...P.map((p, i) => {
      const li = make('li', '', i === room.me ? 'me' : '');
      li.append(make('i', '', `look${i}`), make('span', name(p)), make('small', MODELS[p.model].name), make('b', !p.online ? 'Cortado' : p.ready ? 'Listo' : 'Espera'));
      return li;
    }));
    $('players').hidden = !inside;
    $('roomSet').hidden = !!lost;
    $('roomCourses').hidden = $('roomCourseLabel').hidden = !inside;
    for (const b of $('roomSkis').children) b.setAttribute('aria-checked', b.dataset.id === app.model());
    for (const b of $('roomCourses').children) {
      b.setAttribute('aria-checked', b.dataset.id === room?.course);
      b.disabled = !room?.host;
    }
    if (document.activeElement !== $('nick')) $('nick').value = app.records.name;
    $('roomGo').hidden = !!lost || (!!room && !room.host);
    $('roomGo').textContent = room ? 'Dar la salida' : 'Entrar';
    $('roomGo').disabled = !!room && !room.canStart;
    $('invite').hidden = !room?.host;
    $('invite').disabled = state === 'abriendo';
    $('roomBack').textContent = lost || !room ? 'Ir al menú' : 'Salir de la sala';
    $('roomNote').textContent = invited || (cuts.length ? `Cortes de conexión: ${cuts.length} (${[...new Set(cuts)].join(', ')}).` : '');
    drawResults();
  }
  const name = (p) => p.name || `Jugador ${room.players.indexOf(p) + 1}`;
  /** En los resultados: la revancha la da quien creó la sala, cuando han llegado todos. */
  function drawResults() {
    if (app.screen() !== 'results' || !app.shared()) return;
    const left = room?.racing.filter((r) => !r.isPlayer) ?? [], wait = room?.waiting ?? [];
    $('again').hidden = !room?.host;
    $('again').textContent = 'Revancha';
    $('again').disabled = !!left.length || !room?.canStart;
    const text = !room ? 'La sala se ha cerrado.' : !room.host && state !== 'dentro' ? 'Se ha cortado la conexión con la sala. Vuelvo a entrar…' : left.length ? `En el agua: ${list(left.map((r) => r.name))}.` : !room.host ? 'Esperando la revancha.' : wait.length ? `Esperando a ${list(wait.map(name))}.` : room.players.filter((p) => p.online).length < 2 ? 'Ya no queda nadie más en la sala.' : '';
    if ($('record').textContent !== text) $('record').textContent = text;
  }

  $('friends').onclick = () => app.busy() || create();
  $('roomGo').onclick = () => (!room ? enter() : room.start());
  $('roomBack').onclick = leave;
  // Con cada letra: al tocar un botón, el iPhone no quita el foco del campo y «change» no llega a tiempo
  $('nick').oninput = $('nick').onchange = () => {
    app.records.name = cleanName($('nick').value);
    room?.update({ name: app.records.name });
  };
  $('nick').onkeydown = (e) => e.key === 'Enter' && $('nick').blur();
  $('invite').onclick = async () => {
    const url = `${document.querySelector('link[rel=canonical]').href}#sala=${code}`;
    invited = await app.share(`Te espero en ${COURSES[room.course].name} para una carrera de motos de agua. Entra en la sala:`, url, $('roomLink'));
    draw();
  };
  addEventListener('pagehide', (e) => e.persisted || close());

  let drawnAt = 0;
  return {
    get room() { return room; },
    get open() { return !!room; },
    /** Alguien ha abierto un enlace de sala. */
    invite(c) {
      code = c;
      draw();
      app.show('room');
      $('roomGo').focus();
    },
    /** Vuelve a la sala tras una carrera; si ya no existe, al menú. */
    back() {
      if (!room) return leave();
      room.race = null;
      draw();
      app.show('room');
      sync();
    },
    leave,
    race(r) {
      if (room) room.race = r;
    },
    /** Una vez por fotograma. */
    tick() {
      if (!room) return;
      room.ready(!app.racing() && !app.busy(), app.course());
      room.tick();
      const t = now();
      if (!room.host && state === 'dentro' && room.silence > 25) link.retry(); // una red caída se nota antes: esto es solo por si nadie avisa
      if (t - drawnAt > 0.5) (drawnAt = t), drawResults();
    },
  };
}
