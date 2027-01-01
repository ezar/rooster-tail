import * as THREE from 'three/webgpu';
import { Fn, equirectUV, float, mix, normalize, output, pass, positionView, positionWorld, cameraPosition, texture, uniform, vec3, vec4 } from 'three/tsl';
import { createLens } from './lens.js';
import { clean } from './clean.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { clamp, lerp, wrapAngle } from '../sim/util.js';
import { CRASH_TIME } from '../sim/ski.js';
import { bakeSky, createSkyDome, sunOf } from './sky.js';
import { createWater } from './water.js';
import { createWorld } from './terrain.js';
import { SkiVisual } from './skiModel.js';
import { loadGround } from './ground.js';
import { loadModels } from './models.js';
import { loadThings } from './scenery.js';
import { CHURN, DROPS, MIST, SHEET, Spray } from './spray.js';
import { createNight } from './night.js';
import { createPodium, Fireworks } from './podium.js';
import { createStorm } from './storm.js';

export const LIVERY = {
  Nerea: ['#1f7a8c', '#f7e8d0', '#20343f'],
  Biel: ['#f4efe6', '#2456c4', '#1c2440'],
  Ximo: ['#8ac926', '#17161c', '#2a3318'],
  Iria: ['#7b2d5e', '#ffb02e', '#2b1a2b'],
  Unai: ['#23242c', '#e8e2d6', '#3a3b44'],
  Tú: ['#f2482f', '#fff1dc', '#1d2230'],
};
const MIRROR_LAYER = 1; // objetos excluidos del reflejo plano (agua, cielo, partículas)

export async function createScene(canvas, first, { forceWebGL = false, light = false } = {}) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL, powerPreference: 'high-performance' });
  await renderer.init();
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const [models, things] = await Promise.all([loadModels(light), loadThings(light)]);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.15, 6000);
  camera.layers.enable(MIRROR_LAYER);
  const mirrorRT = new THREE.RenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let onThunder = null, onBoom = null;

  /** Todo lo que cambia de un circuito a otro: cielo, luces, terreno, agua y tiempo. */
  async function build(track) {
    const ground = await loadGround(track, light), { mood } = ground, dir = sunOf(mood), flash = uniform(0);
    const scene = new THREE.Scene(), skyTex = bakeSky(mood);
    scene.environment = skyTex;
    scene.environmentIntensity = mood.env;
    const viewDir = normalize(positionWorld.sub(cameraPosition));
    const haze = texture(skyTex, equirectUV(normalize(vec3(viewDir.x, 0.03, viewDir.z)))).level(3).rgb.mul(flash.mul(1.4).add(1));
    const amount = float(1).sub(positionView.length().mul(-mood.fog).exp()).max(0).pow(1.6); // pegado a la cámara el redondeo daría una base negativa, cuya potencia no existe
    scene.fogNode = Fn(() => vec4(clean(mix(output.rgb, haze, amount)), output.a))();

    const dome = createSkyDome(skyTex, mood, flash);
    const water = createWater(track, skyTex, mirrorRT.texture, ground, flash);
    const world = createWorld(track, ground, things);
    const spray = new Spray(mood, models.spray, light);
    for (const o of [dome, water.mesh, spray.mesh]) {
      o.layers.set(MIRROR_LAYER);
      scene.add(o);
    }
    scene.add(world.group);

    const sun = new THREE.DirectionalLight(...mood.key);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 320 });
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.022;
    sun.shadow.radius = 2.2;
    scene.add(sun, sun.target);
    // Relleno suave desde la bahía para que las motos no queden a contraluz total.
    // Relleno del cielo: luz difusa sin reflejo; con una luz direccional, el barniz mojado parecía llevar un foco
    const fill = new THREE.HemisphereLight(mood.fill[0], '#000', mood.fill[1] * 0.6);
    fill.position.set(0.4, 0.7, 1);
    // Rebote del mar y de la arena sobre las partes bajas
    const bounce = new THREE.HemisphereLight(...mood.bounce);
    scene.add(fill, bounce);
    let storm = null;
    if (mood.rain) {
      storm = createStorm({ light, lighthouse: world.lighthouse, flash, calm, onThunder: (k) => onThunder?.(k) });
      storm.group.traverse((o) => o.layers.set(MIRROR_LAYER));
      scene.add(storm.group);
    }
    const night = mood.night ? createNight({ place: world.place, track, lighthouse: world.lighthouse, calm }) : null;
    if (night) scene.add(night.group);
    return { night, lampAt: ground.lampAt, mood, dir, scene, dome, water, world, spray, sun, fill, bounce, flash, storm, sunAt: ground.sunAt, shadeAt: ground.shadeAt };
  }

  const stages = new Map();
  let stage = await build(first);
  stages.set(first.course.id, stage);

  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(stage.scene, camera, { samples: 4 });
  const color = scenePass.getTextureNode();
  // Un solo píxel inválido o desbordado se extendería en bloques al difuminarlo (en móviles pasa antes)
  const glow = bloom(vec4(clean(color.rgb, 24), 1), 0.32, 0.55, 1.15);
  const lens = createLens(color, glow);
  pipeline.outputNode = lens.full;

  function enter(next) {
    clearPodium();
    if (race) clearRace();
    stage = next;
    models.sunAt = stage.sunAt;
    models.lampAt = stage.lampAt;
    scenePass.scene = stage.scene;
    renderer.toneMappingExposure = stage.mood.exposure;
    lens.setMood(stage.mood, stage.dir);
    stage.water.useRefl.value = S.quality > 0 ? 1 : 0;
    stage.water.reflSize.value.set(mirrorRT.width, mirrorRT.height);
  }
  /** Cambia de circuito. La primera vez lo construye; después queda guardado. */
  async function setCourse(track) {
    const { id } = track.course;
    if (!stages.has(id)) stages.set(id, await build(track));
    enter(stages.get(id));
  }

  const mirrorCam = new THREE.PerspectiveCamera();
  const clear = new THREE.Color(0, 0, 0);
  function renderMirror() {
    camera.updateMatrixWorld();
    const p = camera.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    mirrorCam.position.set(p.x, -p.y, p.z);
    mirrorCam.up.set(u.x, -u.y, u.z);
    mirrorCam.lookAt(p.x + f.x, -p.y - f.y, p.z + f.z);
    mirrorCam.fov = camera.fov;
    mirrorCam.aspect = camera.aspect;
    mirrorCam.near = camera.near;
    mirrorCam.far = camera.far;
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirrorCam.coordinateSystem = camera.coordinateSystem;
    const tm = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(mirrorRT);
    renderer.setClearColor(clear, 0);
    renderer.render(stage.scene, mirrorCam);
    renderer.setRenderTarget(null);
    renderer.toneMapping = tm;
  }

  let race = null, visuals = [];
  const cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), yaw: 0, fov: 62, shake: 0, roll: 0, ready: false };
  const S = { quality: 2, mode: 'menu', orbit: 0 };

  function clearRace() {
    for (const v of visuals) {
      stage.scene.remove(v.root, v.rider);
      v.dispose();
    }
    visuals = [];
  }
  let stand = null; // podio del campeonato
  /** De noche, los del podio apenas se verían: sube las luces mientras dura. */
  function spotlight(k) {
    for (const [l, i] of [[stage.sun, stage.mood.key[1]], [stage.bounce, stage.mood.bounce[2]], [stage.fill, stage.mood.fill[1] * 0.6]]) l.intensity = i * k;
  }
  function clearPodium() {
    if (!stand) return;
    spotlight(1);
    stand.podium.group.removeFromParent();
    stand.podium.dispose();
    stand.sky?.mesh.removeFromParent();
    stand.sky?.dispose();
    stand = null;
  }
  /** Sube a los tres primeros al podio y deja a los demás flotando al lado. Necesita una carrera recién creada. */
  function setPodium(order, party) {
    clearPodium();
    const at = race.track.at(38, 0), yaw = Math.atan2(stage.dir.x, stage.dir.z) + 0.55, podium = createPodium(); // de cara a la luz
    podium.group.position.set(at.x, 0, at.z);
    podium.group.rotation.y = yaw;
    stage.scene.add(podium.group);
    stand = { podium, order, yaw, x: at.x, z: at.z, y: race.world.height(at.x, at.z), t: 0, sky: null };
    if (party) {
      stand.sky = new Fireworks({ light, calm, onBoom: (k) => onBoom?.(k) });
      stand.sky.center.set(at.x - Math.sin(yaw) * 105, 0, at.z - Math.cos(yaw) * 105);
      stand.sky.across.set(Math.cos(yaw), 0, -Math.sin(yaw));
      stage.scene.add(stand.sky.mesh);
    }
    spotlight(stage.night ? 1.9 : 1.1);
    S.mode = 'podium';
  }
  function poseOnStand(r, v, dt) {
    const i = stand.order.indexOf(r.name), q = stand.podium.spot(i), c = Math.cos(stand.yaw), s = Math.sin(stand.yaw);
    st.x = stand.x + q.x * c + q.z * s;
    st.z = stand.z - q.x * s + q.z * c;
    st.y = q.y === null ? race.world.height(st.x, st.z) : stand.y + q.y;
    st.yaw = stand.yaw + q.yaw;
    st.pitch = st.roll = 0;
    v.root.position.set(st.x, st.y, st.z);
    v.root.rotation.set(0, st.yaw, 0);
    v.setDetail(S.quality > 1 || i === 0 ? 0 : 1);
    v.pose(dt, 0, 0, i < 3 ? 1 : 0, 0, i === 0 ? 2 : i < 3 ? 1 : 0);
  }
  function setRace(next) {
    clearPodium();
    clearRace();
    race = next;
    visuals = race.racers.map((r) => {
      const v = new SkiVisual(models, r.base.id, ...(LIVERY[r.look] || Object.values(LIVERY)[(r.look + 5) % 6]));
      stage.scene.add(v.root);
      return v;
    });
    stage.spray.clear();
    cam.ready = false;
  }

  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    const pr = Math.min(devicePixelRatio, 2) * [0.6, 0.8, 1][S.quality] * (S.quality < 2 ? 1 : Math.min(1, 1600 / (w * Math.min(devicePixelRatio, 2)) + 0.25));
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    const half = pr * (S.quality > 1 ? 0.65 : 0.5);
    mirrorRT.setSize(Math.max(2, Math.round(w * half)), Math.max(2, Math.round(h * half)));
    stage.water.reflSize.value.set(mirrorRT.width, mirrorRT.height);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function setQuality(q) {
    S.quality = clamp(q, 0, 2);
    stage.water.useRefl.value = S.quality > 0 ? 1 : 0;
    pipeline.outputNode = S.quality > 0 ? lens.full : lens.light;
    pipeline.needsUpdate = true;
    resize();
  }

  const R = (a) => (Math.random() - 0.5) * 2 * a;
  function emitSpray(r, st, dt) {
    const s = r.ski, sy = Math.sin(st.yaw), cy = Math.cos(st.yaw), v = s.speed;
    const D = camera.position.distanceTo(st);
    if (D > 140) return;
    const near = (D < 60 ? 1 : 0.4) * stage.spray.rate, shade = stage.shadeAt(st.x, st.z);
    const count = (n) => Math.floor(n * dt * near + Math.random());
    const E = (kind, l, w, h, out, up, along, size, life, dens) => // posición y velocidad en ejes de la moto: delante, a la derecha, arriba
      stage.spray.emit(kind, st.x + sy * l - cy * w, st.y + h, st.z + cy * l + sy * w, s.vx * along - cy * out, up, s.vz * along + sy * out, size, life, dens, shade);
    const q = Math.random;
    if (s.wet > 0.05 && s.throttle > 0.2 && s.jet > 0.3) {
      // Cola de gallo: columna de gotas, agua batida en la salida y niebla que se queda atrás
      const k = s.throttle * (0.5 + v / 40) * (s.boosting ? 1.6 : 1), swing = -s.steer * 3;
      for (let i = count(105 * k); i > 0; i--) E(DROPS, -1.95, R(0.14), 0, swing + R(0.8), 2.6 + q() * 4.2 * k, 0.42 + q() * 0.14, 0.45 + q() * 0.55, 0.55 + q() * 0.6, 0.95);
      for (let i = count(20 * k); i > 0; i--) E(SHEET, -1.9, R(0.1), -0.05, swing * 0.7 + R(0.5), 2.2 + q() * 2.4 * k, 0.5, 0.5 + q() * 0.4, 0.35 + q() * 0.25, 0.6);
      for (let i = count(46 * k); i > 0; i--) E(CHURN, -1.9 - q() * 0.5, R(0.3), -0.12, swing * 0.4 + R(0.9), 0.7 + q() * 1.5, 0.4 + q() * 0.2, 0.45 + q() * 0.5, 0.3 + q() * 0.35, 0.8);
      for (let i = count(20 * k); i > 0; i--) E(MIST, -2.3, R(0.3), 0.2, swing * 0.5 + R(0.7), 1.2 + q() * 1.8 * k, 0.45, 0.7 + q() * 0.8, 0.8 + q() * 0.8, 0.26);
    }
    if (s.wet > 0.1 && v > 7) {
      // Láminas laterales: más fuertes en la banda interior del giro
      const fast = Math.min(1, v / 24);
      for (const side of [-1, 1]) {
        const lean = clamp(st.roll * side * 1.8, 0, 1);
        for (let i = count((20 + 62 * lean) * fast); i > 0; i--) E(SHEET, 0.1 + q() * 1, side * 0.55, -0.12, side * (2.2 + q() * 2 + lean * 3.2), 0.9 + q() * (1.1 + lean * 2.4), 0.78, 0.4 + q() * 0.4 + lean * 0.35, 0.28 + q() * 0.25, 0.72);
        for (let i = count((60 + 130 * lean) * fast); i > 0; i--) E(DROPS, -0.2 + q() * 1.2, side * 0.62, -0.06, side * (1.8 + q() * 2.6 + lean * 3), 0.9 + q() * (1.5 + lean * 2.8), 0.76, 0.2 + q() * 0.3 + lean * 0.12, 0.26 + q() * 0.34, 0.8);
        for (let i = count((5 + 22 * lean) * fast); i > 0; i--) E(MIST, 0, side * 0.9, 0.1, side * (2 + lean * 2), 0.8 + lean, 0.6, 0.7 + q() * 0.6, 0.6 + q() * 0.5, 0.2);
      }
      // Golpe de proa contra la ola que viene
      const slapped = clamp((s.vy - (r.lastVy ?? s.vy)) * 0.5 - 0.35, 0, 1.5);
      for (let i = Math.floor(slapped * 16 * near + q()); i > 0 && slapped > 0; i--) {
        const side = q() < 0.5 ? -1 : 1;
        E(q() < 0.4 ? SHEET : DROPS, 0.7 + q() * 0.7, side * 0.45, -0.05, side * (2.5 + q() * 3.5), 1.6 + q() * 2.6 * slapped, 0.85, 0.45 + q() * 0.5, 0.4 + q() * 0.35, 0.85);
      }
    }
    r.lastVy = s.vy;
  }
  /** El viento arranca rociones de las crestas altas. */
  function spindrift(dt, t) {
    const { sea } = race.track, p = camera.position;
    for (let i = Math.floor(420 * dt + Math.random()); i > 0; i--) {
      const a = Math.random() * 6.283, d = 6 + Math.random() * 60, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, h = sea.height(x, z, t);
      if (h < 1.25 || sea.height(x + sea.dir[0] * 3, z + sea.dir[1] * 3, t) > h) continue;
      for (let k = 0; k < 3; k++) stage.spray.emit(k ? MIST : DROPS, x + R(0.8), h + 0.1, z + R(0.8), 7 + R(2), 0.8 + Math.random() * 1.6, 8.5 + R(2), 0.7 + Math.random() * 0.9, 0.5 + Math.random() * 0.6, k ? 0.3 : 0.7);
    }
  }
  function burst(s, power) {
    const n = Math.min(130, 18 + power * 12) * stage.spray.rate, shade = stage.shadeAt(s.x, s.z), q = Math.random;
    for (let i = 0; i < n; i++) {
      const a = q() * 6.283, o = 1.5 + q() * (1.5 + power * 0.5), kind = i % 9 === 0 ? MIST : i % 3 === 0 ? SHEET : i % 3 === 1 ? DROPS : CHURN, low = kind === CHURN ? 0.45 : 1;
      stage.spray.emit(kind, s.x + Math.cos(a) * 0.7, s.y - 0.1, s.z + Math.sin(a) * 0.9, s.vx * 0.6 + Math.cos(a) * o, (1.2 + q() * (1.6 + power * 0.46)) * low, s.vz * 0.6 + Math.sin(a) * o, 0.5 + q() * 0.75, 0.45 + q() * 0.55, kind === MIST ? 0.28 : 0.82, shade);
    }
  }
  function onEvent(e) {
    if (!race || !e.racer) return;
    const me = e.racer.isPlayer, s = e.racer.ski;
    if (e.type === 'land') burst(s, e.impact), me && ((cam.shake = Math.min(1, e.impact * 0.07)), lens.splash(e.impact * 0.09));
    if (e.type === 'crash') burst(s, 9), me && ((cam.shake = 1), lens.splash(1));
    if (e.type === 'dig') burst({ ...s, x: s.x + Math.sin(s.yaw) * 1.5, z: s.z + Math.cos(s.yaw) * 1.5 }, 2 + e.power * 0.4), me && ((cam.shake = Math.max(cam.shake, 0.3)), lens.splash(0.7));
    if (e.type === 'bump' && me) cam.shake = Math.max(cam.shake, Math.min(0.7, e.power * 0.05));
    if (e.type === 'rescue' && me) cam.ready = false;
  }

  function updateRider(r, v, st, dt, alpha) {
    const s = r.ski;
    if (s.crashed > 0) {
      if (!v.fallen) {
        const side = s.roll > 0 ? -5.5 : 5.5; // hacia un lado, para que la moto no lo tape
        // El piloto sale despedido y espera flotando hasta volver a subir.
        v.fallen = { p: new THREE.Vector3(st.x, st.y + 0.9, st.z), v: new THREE.Vector3(s.vx * 0.5 + Math.cos(st.yaw) * side, 4.5, s.vz * 0.5 - Math.sin(st.yaw) * side), a: 0, side: Math.sign(side) };
        v.root.remove(v.rider);
        stage.scene.add(v.rider);
        v.rider.rotation.set(0, st.yaw, 0);
      }
      const f = v.fallen, h = race.world.height(f.p.x, f.p.z), left = s.crashed / CRASH_TIME;
      if (f.p.y > h && !f.afloat) f.v.y -= 11 * dt;
      else {
        if (!f.afloat) burst({ x: f.p.x, y: h, z: f.p.z, vx: f.v.x, vz: f.v.z }, 5);
        f.afloat = true;
        f.v.set(s.vx, 0, s.vz);
        f.p.y = lerp(f.p.y, h, 1 - Math.exp(-8 * dt));
        f.a = lerp(f.a, 0, dt * 4);
        // Nada junto a la moto, visible para la cámara, hasta que vuelve a subir
        const k = 1 - Math.exp(-3.5 * dt), c = Math.cos(st.yaw), q = Math.sin(st.yaw);
        f.p.x += (st.x + c * f.side * 2.3 + q * 1.6 - f.p.x) * k;
        f.p.z += (st.z - q * f.side * 2.3 + c * 1.6 - f.p.z) * k;
      }
      if (!f.afloat) f.a += dt * 6;
      f.p.addScaledVector(f.v, dt);
      if (left < 0.22) f.p.lerp(A.set(st.x, st.y, st.z), Math.min(1, dt * 7));
      v.rider.position.copy(f.p);
      v.rider.position.y -= 0.85;
      v.rider.rotation.x = f.a;
    } else if (v.fallen) {
      v.fallen = null;
      stage.scene.remove(v.rider);
      v.root.add(v.rider);
      v.rider.position.set(0, 0, 0);
      v.rider.rotation.set(0, 0, 0);
    }
    v.pose(dt, s.steer, s.lean, clamp(s.airT * 4, 0, 1), Math.min(1, s.speed / 20));
  }

  const A = new THREE.Vector3(), B = new THREE.Vector3();
  function updateCamera(st, s, dt) {
    if (S.mode === 'menu') {
      S.orbit += dt;
      const a = st.yaw - 0.95 + Math.sin(S.orbit * 0.22) * 0.3, narrow = camera.aspect < 1;
      const d = narrow ? 6.4 : 4.7;
      camera.fov = 44;
      camera.position.set(st.x + Math.sin(a) * d, 1.25 + st.y * 0.4, st.z + Math.cos(a) * d);
      // Encuadre: la moto queda a la derecha del menú
      const o = narrow ? 0 : 1.35;
      camera.up.set(0, 1, 0);
      camera.lookAt(st.x - Math.cos(a) * o, (narrow ? -0.6 : 0.62) + st.y * 0.5, st.z + Math.sin(a) * o);
      camera.updateProjectionMatrix();
      return;
    }
    if (S.mode === 'podium') {
      const a = stand.yaw + Math.sin(stand.t * 0.2) * 0.22, tall = camera.aspect < 1, d = (tall ? 19 : 10.5) - 2 * Math.exp(-stand.t * 0.5);
      camera.fov = 46;
      camera.up.set(0, 1, 0);
      camera.position.set(stand.x + Math.sin(a) * d, 2.5, stand.z + Math.cos(a) * d);
      // La tabla ocupa la izquierda (o la mitad de abajo, en vertical): el podio va al hueco libre
      const o = tall ? 0 : -2.3;
      camera.lookAt(stand.x + Math.cos(a) * o, tall ? -2.6 : 3.3, stand.z - Math.sin(a) * o);
      camera.updateProjectionMatrix();
      return;
    }
    const v = s.speed;
    const vel = v > 5 ? Math.atan2(s.vx, s.vz) : st.yaw;
    const want = st.yaw + wrapAngle(vel - st.yaw) * 0.35;
    if (!cam.ready) cam.yaw = want;
    cam.yaw += wrapAngle(want - cam.yaw) * (1 - Math.exp(-5.2 * dt));
    const back = 5.6 + v * 0.035 + (s.boosting ? 0.7 : 0), up = 2.25;
    B.set(st.x - Math.sin(cam.yaw) * back, 0, st.z - Math.cos(cam.yaw) * back);
    const floor = race.world.height(B.x, B.z) + 1.0;
    const y = Math.max(st.y * 0.8 + up, floor);
    if (!cam.ready) {
      cam.back = back;
      cam.pos.y = y;
      cam.look.y = st.y + 1.1;
      cam.ready = true;
    }
    cam.back = lerp(cam.back, back, 1 - Math.exp(-3 * dt));
    cam.pos.set(st.x - Math.sin(cam.yaw) * cam.back, Math.max(lerp(cam.pos.y, y, 1 - Math.exp(-7 * dt)), floor - 0.35), st.z - Math.cos(cam.yaw) * cam.back);
    cam.look.set(st.x + Math.sin(cam.yaw) * 5, lerp(cam.look.y, st.y * 0.85 + 1.15, 1 - Math.exp(-9 * dt)), st.z + Math.cos(cam.yaw) * 5);
    cam.shake *= Math.exp(-5 * dt);
    const q = cam.shake * 0.22 + (s.boosting ? 0.012 : 0);
    camera.position.copy(cam.pos).add(A.set(R(q), R(q), R(q)));
    cam.roll = lerp(cam.roll, clamp(st.roll, -0.6, 0.6) * 0.16 * (s.airT > 0 ? 0.3 : 1), 1 - Math.exp(-5 * dt));
    camera.up.set(-Math.cos(cam.yaw) * Math.sin(cam.roll), Math.cos(cam.roll), Math.sin(cam.yaw) * Math.sin(cam.roll));
    camera.lookAt(cam.look);
    cam.fov = lerp(cam.fov, 60 + v * 0.38 + (s.boosting ? 7 : 0), 1 - Math.exp(-3.5 * dt));
    camera.fov = camera.aspect < 1 ? cam.fov * 1.2 : cam.fov;
    camera.updateProjectionMatrix();
  }

  const st = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  const lights = Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, lit: true })); // la propia, primero
  let spirit = null; // fantasma de tu mejor vuelta
  function updateGhost(g, mine, dt) {
    if (spirit && (!g || spirit.model !== g.model || spirit.root.parent !== stage.scene)) {
      spirit.root.removeFromParent();
      if (g && spirit.model !== g.model) spirit.dispose(), (spirit = null);
    }
    if (!g) return;
    if (!spirit) (spirit = new SkiVisual(models, g.model, '#fff', '#fff', '#fff').haunt(MIRROR_LAYER)), (spirit.model = g.model);
    if (!spirit.root.parent) stage.scene.add(spirit.root);
    spirit.root.position.set(g.x, g.y, g.z);
    spirit.root.rotation.set(-g.pitch, g.yaw, g.roll, 'YXZ');
    spirit.setDetail(S.quality > 1 ? 0 : 1);
    spirit.near.value = clamp((Math.hypot(g.x - mine.x, g.z - mine.z) - 1.3) / 3, 0, 1);
    spirit.pose(dt, clamp(g.roll * 1.6, -1, 1), 0, clamp((g.up - 0.5) * 2, 0, 1), 1);
  }
  function frame(alpha, dt, ghost = null) {
    if (stand) {
      stand.t += dt;
      stand.y += (race.world.height(stand.x, stand.z) * 0.6 - stand.y) * Math.min(1, dt * 3);
      stand.podium.group.position.y = stand.y;
      stand.sky?.update(dt);
    }
    const { sun, dome, water, world, spray, storm } = stage;
    const t = lerp(race.prevTime, race.time, alpha);
    let mine;
    let other = 1;
    race.racers.forEach((r, i) => {
      const s = r.ski, p = r.prev, v = visuals[i];
      for (const k in st) st[k] = lerp(p[k], s[k], alpha);
      if (Math.abs(s.pitch - p.pitch) > 2) st.pitch = s.pitch;
      if (Math.abs(s.roll - p.roll) > 2) st.roll = s.roll;
      if (stand) {
        poseOnStand(r, v, dt);
        if (r.isPlayer) mine = { ...st, s };
        if (stage.night) Object.assign(lights[r.isPlayer ? 0 : other++], st, { lit: false });
        return;
      }
      const fx = Math.sin(st.yaw), fz = Math.cos(st.yaw), dive = Math.sin(st.pitch);
      // El punto más cubierto de proa, centro y popa manda
      let gap = 9;
      for (const l of [-1.2, 0, 0.9]) gap = Math.min(gap, st.y + dive * l - race.world.height(st.x + fx * l, st.z + fz * l));
      v.absorb(dt, s, st.pitch, gap);
      v.root.position.set(st.x, st.y - v.sink, st.z);
      v.root.rotation.set(-st.pitch, st.yaw, st.roll, 'YXZ');
      const far = Math.hypot(st.x - camera.position.x, st.z - camera.position.z);
      v.setDetail(S.quality === 0 || far > (r.isPlayer ? 40 : S.quality > 1 ? 13 : 6) ? 1 : 0);
      updateRider(r, v, st, dt, alpha);
      if (dt > 0) emitSpray(r, st, dt);
      if (r.isPlayer) mine = { ...st, s };
      if (stage.night) Object.assign(lights[r.isPlayer ? 0 : other++], st, { y: st.y - v.sink, lit: !(s.crashed > 0) });
    });
    if (dt > 0) {
      spray.eye.value.set(race.player.ski.vx, 0, race.player.ski.vz);
      spray.update(dt, race.world.height);
    }
    updateGhost(ghost, mine, dt);
    updateCamera(mine, mine.s, dt);
    const fwd = S.mode === 'race' ? 14 : 0;
    sun.target.position.set(mine.x + Math.sin(cam.yaw) * fwd, 0, mine.z + Math.cos(cam.yaw) * fwd);
    sun.position.copy(sun.target.position).addScaledVector(stage.dir, 150);
    dome.position.copy(camera.position);
    water.update(t, camera.position.x, camera.position.z, race.wake);
    world.cull(camera.position);
    world.update(t, race.phase === 'finished' || S.mode !== 'race' ? -1 : race.player.gate, race.world.height);
    stage.night?.update(dt, t, { gate: race.phase === 'finished' || S.mode !== 'race' ? -1 : race.player.gate, buoyY: world.buoyY, skis: lights, water: water.night, showHead: S.mode === 'race' });
    if (storm) {
      storm.update(dt, t, camera);
      stage.bounce.intensity = stage.mood.bounce[2] + stage.flash.value * 3;
      if (dt > 0) spindrift(dt, t);
    }
    lens.update(camera, S.mode === 'race' ? dt : 0, race);
    if (S.quality > 0) renderMirror();
    pipeline.render();
  }

  /** Punto del mundo en píxeles de pantalla y su distancia; null si queda detrás. */
  const onScreen = new THREE.Vector3();
  function screen(x, y, z) {
    const d = onScreen.set(x, y, z).distanceTo(camera.position);
    onScreen.project(camera);
    return onScreen.z > 1 ? null : { x: (onScreen.x * 0.5 + 0.5) * innerWidth, y: (0.5 - onScreen.y * 0.5) * innerHeight, d };
  }

  enter(stage);
  resize();
  addEventListener('resize', resize);
  return {
    renderer, camera, screen, state: S, setRace, setCourse, setPodium,
    get spray() { return stage.spray; },
    get stage() { return stage; },
    set onThunder(f) { onThunder = f; },
    set onBoom(f) { onBoom = f; },
     frame, onEvent, setQuality,
    backend: renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2',
    setMode(m) {
      S.mode = m;
      cam.ready = false;
    },
  };
}
