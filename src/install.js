const $ = (id) => document.getElementById(id);
const installed = () => navigator.standalone === true || ['fullscreen', 'standalone'].some((m) => matchMedia(`(display-mode: ${m})`).matches && !document.fullscreenElement);
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Instalación como aplicación, uso sin conexión y aviso de versión nueva. `show` cambia de pantalla. */
export function bindInstall(show, back) {
  // Solo en su web (o en local): dentro de otra página no hay archivo sw.js ni se puede instalar
  const home = new URL(document.querySelector('link[rel=canonical]').href).host;
  if (location.host !== home && location.hostname !== 'localhost') return;
  let ask = null;
  const offer = () => ($('install').hidden = installed() || !(ask || isApple()));
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    ask = e;
    offer();
  });
  addEventListener('appinstalled', () => ((ask = null), ($('install').hidden = true)));
  $('install').onclick = async () => {
    if (!ask) return show('installHelp'), $('installBack').focus();
    const e = ask;
    ask = null; // solo sirve una vez
    await e.prompt();
    offer();
  };
  $('installBack').onclick = back;
  offer();
  if (installed()) navigator.storage?.persist?.().catch(() => {});

  const sw = navigator.serviceWorker;
  if (!sw) return;
  let wanted = false;
  sw.addEventListener('controllerchange', () => wanted && location.reload());
  const ready = (w) => {
    if (!sw.controller) return; // primera visita: no hay versión anterior que cambiar
    $('update').hidden = false;
    $('update').onclick = () => {
      wanted = true;
      $('update').disabled = true;
      $('update').textContent = 'Actualizando…';
      w.postMessage('ya');
    };
  };
  sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const watch = (w) => w?.addEventListener('statechange', () => w.state === 'installed' && ready(w));
    if (reg.waiting) ready(reg.waiting);
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    // La aplicación instalada puede pasar días abierta en segundo plano
    let at = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - at < 6e5) return;
      at = Date.now();
      reg.update().catch(() => {});
    });
  }).catch((e) => console.warn('Sin modo sin conexión:', e.message));
}
