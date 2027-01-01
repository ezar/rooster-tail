import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-600-italic.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-700-italic.css';
import './style.css';
import agil from '../assets/foto-agil.webp?inline';
import equilibrada from '../assets/foto-equilibrada.webp?inline';
import rapida from '../assets/foto-rapida.webp?inline';
import { Audio } from './audio.js';
import { createScene } from './gfx/scene.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { FixedLoop } from './loop.js';
import { cleanName, Duel, encode, peek } from './sim/duel.js';
import { Cup, POINTS } from './sim/cup.js';
import { DT, Race } from './sim/race.js';
import { COURSES } from './sim/courses.js';
import { Ghosts, Lap } from './sim/ghost.js';
import { MODELS } from './sim/ski.js';
import { Track } from './sim/track.js';
import { fmt, GhostStore, Records } from './storage.js';
import { createRooms } from './net/rooms.js';
import { isCode } from './net/link.js';
import { bindInstall, isApple } from './install.js';
import { bindTouch } from './touch.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const PHOTO = { agil, equilibrada, rapida };
const IDLE = { throttle: 0, brake: 0, steer: 0, turbo: false, lean: false, pitchIn: 0 };

// Si WebGPU se cae en este equipo, se recarga una vez en WebGL 2.
const SAFE = 'marejada.webgl';
const session = (fn) => {
  try {
    return fn(sessionStorage);
  } catch {
    return null;
  }
};

async function boot() {
  await Promise.all(['italic 700', '600', '500'].map((w) => document.fonts.load(`${w} 40px "Barlow Condensed"`))).catch(() => {});
  await new Promise((r) => setTimeout(r, 30)); // deja pintar la pantalla de carga
  await new Promise((r) => setTimeout(r));
  const hash = new URLSearchParams(location.hash.slice(1)), dare = hash.has('reto') ? peek(hash.get('reto')) : null;
  let track = new Track(COURSES[dare?.course || params.get('circuito')] || COURSES.cala);
  const tracks = { [track.course.id]: track }, records = new Records(), input = new Input(), audio = new Audio(), hud = new Hud(track), loop = new FixedLoop();
  const ghosts = new Ghosts(new GhostStore((text) => Lap.unpack(text, MODELS)));
  $('version').textContent = `Versión ${__VERSION__}`;
  audio.prepare();
  audio.setStorm(track.course.id === 'trueno');
  let gfx;
  try {
    // Safari en iPhone y iPad pierde fotogramas del lienzo con WebGPU (fallo 301627 de WebKit) y la imagen parpadea: allí, WebGL
    const safer = params.has('webgl') || (isApple() && !params.has('webgpu')) || session((s) => s.getItem(SAFE)) === '1';
    gfx = await createScene($('view'), track, { light: matchMedia('(pointer: coarse)').matches, forceWebGL: safer });
    if (gfx.backend === 'WebGPU') {
      gfx.renderer.onDeviceLost = () => {
        if (session((s) => (s.setItem(SAFE, '1'), true))) location.reload();
      };
    }
  } catch (e) {
    console.error(e);
    $('loadText').textContent = 'Este navegador no puede mostrar gráficos 3D (hace falta WebGPU o WebGL 2). Prueba con una versión reciente de Chrome, Edge, Firefox o Safari, con la aceleración por hardware activada.';
    return;
  }

  $('version').textContent += ` (${gfx.backend})`; // ayuda a situar un fallo gráfico en una captura
  const pad = bindTouch($('pad'), input.touch);
  const releaseAll = () => (pad.release(), input.clear());
  // Los mandos en pantalla salen en móviles y tabletas, o al primer toque en un equipo híbrido.
  const useTouch = () => {
    input.touch.active = true;
    document.body.classList.add('touch');
    if (mode === 'race' && !paused && !$('hud').hidden) $('pad').hidden = false;
  };
  addEventListener('touchstart', () => input.touch.active || useTouch(), { passive: true });

  gfx.onBoom = (k) => audio.rocket(k);
  gfx.onThunder = (k) => mode === 'race' && !paused && audio.thunder(k);

  let first = true, switching = false, race, mode = 'menu', model = 'equilibrada', paused = false, resultsAt = 0, screen = 'menu', cup = null, duel = null, lastRun = null, net = null, redrawAt = 0;
  const show = (id) => (screen = id, ['menu', 'hud', 'pause', 'results', 'cup', 'share', 'duel', 'room', 'installHelp']).forEach((s) => ($(s).hidden = s !== id && !(s === 'hud' && id === 'pause')), ($('pad').hidden = id !== 'hud' || !input.touch.active));

  // Cala Brava conserva las claves de siempre para no perder récords guardados
  const kind = (k) => (track.course.id === 'cala' ? k : `${track.course.id}.${k}`);
  const courseIds = Object.keys(COURSES), ME = 'Tú';
  const savedCup = () => Cup.restore(records.cup, MODELS, courseIds, race.racers.map((r) => r.name));
  function menu() {
    mode = 'menu';
    paused = false;
    cup = duel = net = null;
    race = new Race({ model, track });
    gfx.setRace(race);
    gfx.setMode('menu');
    const t = records.best(kind('race')), l = records.best(kind('lap'));
    $('best').textContent = t ? `Tu mejor carrera: ${fmt(t)}. Mejor vuelta: ${fmt(l)}` : '';
    $('dareBest').hidden = !peek(ghosts.store.loadDuel(track.course.id));
    $('cupOpen').textContent = savedCup() ? 'Seguir campeonato' : 'Campeonato';
    show('menu');
    $('start').focus({ preventScroll: true });
  }
  /** `info`: la parrilla de una sala; entonces manda su reloj y no cuentan récords ni fantasmas. */
  function start(autopilot = false, info = null) {
    if (switching) return;
    net = info && { t: null };
    mode = 'race';
    paused = false;
    resultsAt = 0;
    race = new Race({ model, track, seed: (Math.random() * 1e9) | 0, autopilot, ...info });
    if (info) rooms.race(race);
    gfx.setRace(race);
    gfx.setMode('race');
    hud.reset();
    ghosts.start(info ? { autopilot: true } : race, track.course.id, model, duel);
    lastRun = null;
    releaseAll();
    $('pauseTitle').textContent = info ? 'La carrera sigue' : 'En pausa';
    $('restart').hidden = !!info;
    $('quit').textContent = info ? 'Salir de la sala' : cup ? (cup.races.length ? 'Dejar el campeonato para luego' : 'Salir del campeonato') : 'Cambiar de moto o circuito';
    show('hud');
    $('ghostToggle').hidden = !!duel || !!info;
    if (duel) hud.say(`${duel.name || 'Tu rival'}: ${fmt(duel.time)}`);
    if (cup) hud.say(`${track.course.name}: carrera ${cup.races.length + 1} de ${cup.courses.length}`);
    audio.start(); // al final: si el sonido falla, la carrera empieza igual
    document.activeElement?.blur();
  }
  function pause(on) {
    if (mode !== 'race' || race.phase === 'finished' || (net ? screen === 'pause' : paused) === on) return;
    paused = on && !net; // en una sala no se puede parar el tiempo de los demás
    releaseAll();
    show(on ? 'pause' : 'hud');
    if (on) $('resume').focus();
    else document.activeElement?.blur();
  }

  // --- retos: el enlace lleva dentro la carrera entera
  let sharing = null;
  function openShare(code, back) {
    const d = peek(code);
    if (!d) return;
    sharing = { code, back, time: d.time, course: COURSES[d.course].name };
    $('shareText').textContent = `${fmt(d.time)} en ${sharing.course}. Quien abra el enlace correrá contra tu moto, sin instalar nada.`;
    $('who').value = records.name;
    $('sent').textContent = '';
    $('link').hidden = true;
    show('share');
    $('send').focus();
  }
  async function send() {
    const name = (records.name = cleanName($('who').value)), { code, time, course } = sharing;
    const url = `${document.querySelector('link[rel=canonical]').href}#reto=${code}${name ? `&de=${encodeURIComponent(name)}` : ''}`;
    $('sent').textContent = await share(`¿Bajas de ${fmt(time)} en ${course}? Corre contra mi moto en Rooster Tail:`, url, $('link'));
  }
  /** Comparte o copia un enlace; si no se puede, lo enseña en `box`. Devuelve qué ha pasado. */
  async function share(text, url, box) {
    if (input.touch.active && navigator.share) {
      try {
        await navigator.share({ text, url });
        return 'Enviado.';
      } catch (e) {
        if (e?.name === 'AbortError') return ''; // se ha cerrado el menú de compartir
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      return 'Enlace copiado: pégalo donde quieras.';
    } catch {
      box.value = url;
      box.hidden = false;
      box.select();
      return 'Copia este enlace y envíaselo:';
    }
  }
  function openDuel() {
    $('duelTitle').textContent = dare ? `${duel.name || 'Alguien'} te reta` : 'Este reto no se puede abrir';
    $('duelText').textContent = dare ? `Dos vueltas en ${COURSES[dare.course].name} en ${fmt(dare.time)} con la ${MODELS[dare.model].name}. Correrás con la misma moto, contra la suya, que verás en azul.` : 'El enlace ha llegado cortado o es de otra versión del juego. Pide que te lo envíen otra vez.';
    $('duelGo').hidden = !dare;
    show('duel');
    $(dare ? 'duelGo' : 'duelNo').focus();
  }

  // --- salas: varias personas en la misma carrera
  bindInstall(show, () => menu());
  const rooms = createRooms({
    show, menu, records, share,
    screen: () => screen, course: () => track.course.id, model: () => model, busy: () => switching, shared: () => race.shared,
    racing: () => mode === 'race' && race.shared && screen !== 'results',
    say: (t) => hud.say(t),
    unlockAudio: () => audio.start(),
    setModel: (id) => pick(id),
    setCourse: (id) => pickCourse(id),
    startRace: (info) => start(false, info),
    endRace: () => $('record').textContent = 'La sala se ha cerrado.',
  });
  /** Avanza la carrera hasta el instante que marca el reloj común. */
  function follow(dt, cmd) {
    const room = rooms.room, want = room ? room.clock() : net.t + dt;
    net.t = net.t === null || Math.abs(want - net.t - dt) > 0.25 ? want : net.t + dt + (want - net.t - dt) * Math.min(1, dt * 2);
    if (net.t - race.clock > 0.6) race.skip(net.t - race.clock);
    for (let n = 0; race.clock + DT <= net.t && n < 80; n++) race.step(cmd);
    return Math.min(1, Math.max(0, (net.t - race.clock) / DT));
  }

  // --- campeonato
  function showCup(c) {
    cup = c;
    const n = c.races.length;
    $('cup').classList.remove('podium');
    $('cupTitle').textContent = 'Campeonato';
    hud.cup(c, COURSES, ME);
    const best = records.cupBest;
    $('cupText').textContent = n ? '' : `Las tres carreras seguidas con la ${MODELS[c.model].name}. Puntúan todos: ${POINTS.join(', ')}. Se guarda tras cada carrera.${best ? ` Tu mejor campeonato: ${best.place}.º con ${best.points} puntos.` : ''}`;
    $('cupGo').textContent = c.done ? 'Ver el podio' : n ? `Siguiente: ${COURSES[c.course].name}` : 'Empezar';
    $('cupNew').hidden = !n || c.done;
    $('cupNew').textContent = 'Empezar de cero';
    $('cupBack').hidden = false;
    show('cup');
    $('cupGo').focus();
  }
  const newCup = () => showCup(new Cup(model, courseIds));
  async function playCup() {
    if (switching || !cup) return;
    if (screen === 'cup' && mode === 'podium') return menu();
    const c = cup;
    audio.start(); // dentro del toque: el iPhone no deja arrancar el sonido después de cargar el circuito
    if (model !== c.model) pick(c.model);
    if (!(await pickCourse(c.course))) return menu();
    cup = c;
    if (c.done) podium();
    else start();
  }
  function podium() {
    const table = cup.standings(), place = cup.placeOf(ME), { points } = table[place - 1];
    const best = records.submitCup(place, points);
    records.cup = null;
    mode = 'podium';
    race = new Race({ model, track });
    gfx.setRace(race);
    gfx.setPodium(table.map((r) => r.name), place <= 3);
    audio.fanfare(place === 1);
    hud.cup(cup, COURSES, ME);
    $('cup').classList.add('podium');
    $('cupTitle').textContent = place === 1 ? '¡Campeonato ganado!' : `${place}.º del campeonato`;
    $('cupText').textContent = best ? 'Es tu mejor campeonato.' : '';
    $('cupGo').textContent = 'Volver al menú';
    $('cupNew').hidden = false;
    $('cupNew').textContent = 'Otro campeonato';
    $('cupBack').hidden = true;
    show('cup');
    $('cupGo').focus();
  }

  // --- selector de motos
  const drawStats = () => {
    $('stats').innerHTML = ['Velocidad', 'Agilidad', 'Acrobacia'].map((n, i) => `<dt>${n}</dt><dd aria-label="${MODELS[model].stats[i]} de 5">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= MODELS[model].stats[i] ? 'on' : ''}"></i>`).join('')}</dd>`).join('');
  };
  const ids = Object.keys(MODELS);
  const pick = (id) => {
    model = id;
    for (const b of $('skis').children) b.setAttribute('aria-checked', b.dataset.id === id);
    drawStats();
    menu();
  };
  for (const m of Object.values(MODELS)) {
    const b = document.createElement('button');
    b.dataset.id = m.id;
    b.setAttribute('role', 'radio');
    b.innerHTML = `<img src="${PHOTO[m.id]}" alt=""><b>${m.name}</b><span>${m.kind}</span>`;
    b.onclick = () => pick(m.id);
    $('skis').append(b);
  }

  // --- selector de circuito
  const drawCourse = () => {
    $('lead').textContent = track.course.lead;
    for (const b of $('courses').children) b.setAttribute('aria-checked', b.dataset.id === track.course.id);
  };
  async function pickCourse(id) {
    if (switching) return false;
    if (id === track.course.id) return true;
    switching = true;
    $('loadText').textContent = `Preparando ${COURSES[id].name}…`;
    $('loading').classList.remove('done');
    await new Promise((r) => setTimeout(r, 60)); // deja pintar el aviso
    const before = track;
    try {
      track = tracks[id] ||= new Track(COURSES[id]);
      audio.setStorm(id === 'trueno');
      await gfx.setCourse(track);
    } catch (e) {
      console.error(e);
      track = before;
      audio.setStorm(track.course.id === 'trueno');
      await gfx.setCourse(track);
    }
    hud.setTrack(track);
    drawCourse();
    switching = false;
    first = true;
    menu();
    return track.course.id === id;
  }
  const nextCourse = (d) => pickCourse(courseIds[(courseIds.indexOf(track.course.id) + d + courseIds.length) % courseIds.length]);
  for (const c of Object.values(COURSES)) {
    const b = document.createElement('button');
    b.dataset.id = c.id;
    b.setAttribute('role', 'radio');
    b.innerHTML = `<b>${c.name}</b><span>${c.kind}</span>`;
    b.onclick = () => pickCourse(c.id);
    $('courses').append(b);
  }
  drawCourse();

  $('start').onclick = $('restart').onclick = () => start();
  $('again').onclick = () => (race.shared ? rooms.room?.start() : cup ? showCup(cup) : start());
  $('cupOpen').onclick = () => {
    const c = !switching && savedCup();
    if (c) showCup(c);
    else if (!switching) newCup();
  };
  $('cupGo').onclick = playCup;
  $('cupNew').onclick = () => {
    records.cup = null;
    menu();
    newCup();
  };
  $('cupBack').onclick = menu;
  $('dare').onclick = () => openShare(lastRun, 'results');
  $('dareBest').onclick = () => openShare(ghosts.store.loadDuel(track.course.id), 'menu');
  $('send').onclick = send;
  $('shareBack').onclick = () => (show(sharing.back), $(sharing.back === 'menu' ? 'start' : 'again').focus());
  $('who').onkeydown = (e) => e.key === 'Enter' && $('who').blur();
  $('duelGo').onclick = () => start();
  $('duelNo').onclick = menu;
  addEventListener('hashchange', () => /reto=|sala=/.test(location.hash) && location.reload());
  const drawGhost = () => ($('ghostToggle').textContent = records.ghost ? 'Quitar fantasma' : 'Mostrar fantasma');
  $('ghostToggle').onclick = () => {
    records.ghost = !records.ghost;
    drawGhost();
  };
  drawGhost();
  $('resume').onclick = () => pause(false);
  $('quit').onclick = () => (net ? rooms.leave() : menu());
  $('back').onclick = () => (race.shared ? (menu(), rooms.back()) : menu());
  $('tPause').onclick = () => pause(true);
  $('tRescue').onclick = () => race.phase === 'race' && race.rescue();

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('input, textarea')) return;
    if (e.code === 'KeyM' && !e.repeat) return void (hud.say(audio.toggle() ? 'Sonido apagado' : 'Sonido encendido'));
    if (screen === 'share') return void (e.code === 'Escape' && $('shareBack').click());
    if (screen === 'room') return;
    if (screen === 'cup' || screen === 'duel' || screen === 'installHelp') return void (e.code === 'Escape' && !switching && menu());
    if (mode === 'menu') {
      const d = { ArrowRight: 1, ArrowLeft: -1, KeyD: 1, KeyA: -1 }[e.code];
      if (switching) return;
      if (d) pick(ids[(ids.indexOf(model) + d + ids.length) % ids.length]);
      const c = { ArrowDown: 1, ArrowUp: -1, KeyS: 1, KeyW: -1 }[e.code];
      if (c && !e.repeat) e.preventDefault(), nextCourse(c);
      return;
    }
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) return pause(screen !== 'pause');
    if (paused || !$('results').hidden) return;
    if (e.code === 'KeyR' && !e.repeat && race.phase === 'race') race.rescue();
    if (input.key(e.code, true)) {
      e.preventDefault();
      if (input.touch.active) { // quien usa teclado recupera el gas manual
        input.touch.active = false;
        document.body.classList.remove('touch');
        $('pad').hidden = true;
      }
    }
  });
  addEventListener('keyup', (e) => input.key(e.code, false));
  // El móvil para el sonido tras una llamada o al cambiar de aplicación: cualquier toque lo recupera
  for (const e of ['touchend', 'click', 'keydown']) addEventListener(e, () => audio.wake(), { capture: true, passive: true });
  addEventListener('blur', () => (releaseAll(), net || pause(true)));
  document.addEventListener('visibilitychange', () => document.hidden && !net && pause(true));

  if (matchMedia('(pointer: coarse)').matches) useTouch();

  // --- ajuste automático de calidad
  const perf = { sum: 0, n: 0, warm: 0 };
  let quality = params.has('q') ? +params.get('q') : input.touch.active ? 1 : 2;
  gfx.setQuality(quality);
  function watchPerf(dt) {
    if (params.has('q') || dt > 0.25) return;
    if ((perf.warm += dt) < 3) return;
    perf.sum += dt;
    if (++perf.n < 90) return;
    if (perf.sum / perf.n > 1 / 42 && quality > 0) {
      gfx.setQuality(--quality);
      perf.warm = 1;
    }
    perf.sum = perf.n = 0;
  }

  function frame(dt) {
    rooms.tick();
    if (switching) return;
    const pad = Input.pad(), hit = input.pressed(pad);
    if (screen === 'cup' || screen === 'duel') {
      if (hit[0]) return $(screen === 'cup' ? 'cupGo' : dare ? 'duelGo' : 'duelNo').click();
      if (hit[1]) return menu();
    } else if (screen === 'share') {
      if (hit[1]) return $('shareBack').click();
    } else if (screen === 'installHelp') {
      if (hit[0] || hit[1]) return menu();
    } else if (screen === 'room') {
      if (hit[0] && !$('roomGo').hidden) $('roomGo').click();
      if (hit[1]) return rooms.leave();
    } else if (mode === 'menu') {
      if (hit[14] || hit[15]) pick(ids[(ids.indexOf(model) + (hit[15] ? 1 : -1) + ids.length) % ids.length]);
      if (hit[12] || hit[13]) return void nextCourse(hit[13] ? 1 : -1);
      if (hit[2]) return $('cupOpen').click();
      if (hit[0]) start();
    } else {
      if (hit[9]) pause(screen !== 'pause');
      if (hit[3] && race.phase === 'race' && !paused) race.rescue();
      if (hit[0] && screen === 'results') $('again').click();
    }
    const cmd = mode === 'race' ? input.read(pad) : IDLE;
    let alpha = 1;
    if (net) alpha = follow(Math.min(dt, 1), cmd);
    else if (!paused) {
      alpha = loop.advance(dt, () => {
        if (mode !== 'race') race.clock = -9; // el menú es una parrilla que nunca arranca
        race.step(cmd);
        const done = mode === 'race' && ghosts.step(race);
        if (done) {
          records.submit(kind('lap'), done.time); // la vuelta cuenta aunque luego se abandone la carrera
          hud.lap(duel ? { ...done, saved: false } : records.ghost ? done : { ...done, delta: null, saved: false });
        }
      });
    }
    for (const e of race.events.splice(0)) {
      if (mode !== 'race') continue;
      gfx.onEvent(e);
      hud.event(e);
      audio.event(e);
      if (e.type === 'finish' && e.racer.isPlayer) resultsAt = race.time + 2.2;
    }
    if (mode === 'race' && resultsAt && race.time > resultsAt) {
      resultsAt = 0;
      const p = race.player;
      let record = false;
      if (!race.autopilot && !net) record = records.submit(kind('race'), p.finish);
      if (cup) {
        cup.add(race.results().map((r) => r.name));
        records.cup = cup.save();
      }
      hud.results(race, record, net ? 0 : records.best(kind('race')), cup && POINTS, duel);
      if (ghosts.whole) {
        const { store } = ghosts, { id } = track.course, old = peek(store.loadDuel(id));
        lastRun = encode(ghosts.whole, track);
        if (!old || p.finish < old.time) store.saveDuel(id, lastRun);
      }
      $('dare').hidden = !lastRun || !!cup || !!net;
      $('dare').textContent = duel ? 'Devolver el reto' : 'Retar a un amigo';
      $('again').textContent = cup ? 'Clasificación' : duel ? 'Revancha' : 'Otra carrera';
      $('back').hidden = !!cup;
      $('back').textContent = net ? 'Volver a la sala' : 'Cambiar de moto o circuito';
      show('results');
      if (net) redrawAt = race.time + 0.5;
      $('again').focus();
    }
    if (net && screen === 'results' && race.time > redrawAt) {
      redrawAt = race.time + 0.5; // van llegando los demás
      hud.table(race);
    }
    const ghost = mode === 'race' && (records.ghost || duel) ? ghosts.now(race, paused ? 1 : alpha) : null;
    gfx.frame(alpha, paused ? 0 : Math.min(dt, 0.1), ghost);
    if (mode === 'race') hud.update(race, ghost, ghosts.delta);
    hud.tags(race, gfx.screen);
    audio.update(race, paused || mode !== 'race');
  }

  pick(model);
  if (params.has('auto')) start(true);
  else if (isCode(hash.get('sala'))) rooms.invite(hash.get('sala'));
  else if (hash.has('reto')) {
    if (dare) {
      pick(dare.model);
      duel = new Duel(dare, track, cleanName(hash.get('de')));
    }
    openDuel();
  }
  let last = performance.now();
  gfx.renderer.setAnimationLoop((now) => {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    watchPerf(dt);
    if (!globalThis.__manual) frame(dt);
    if (first && !switching) {
      first = false;
      $('loading').classList.add('done');
    }
  });
  globalThis.__game = { frame, rooms, get duel() { return duel; }, get cup() { return cup; }, ghosts, start, pickCourse, get track() { return track; }, get race() { return race; }, gfx, input, get mode() { return mode; }, get paused() { return paused; } };
}
boot();
