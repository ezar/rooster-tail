const RADIUS = 52; // recorrido del pulgar, en píxeles
const curve = (v) => {
  const a = Math.min(1, Math.abs(v));
  return a < 0.08 ? 0 : Math.sign(v) * ((a - 0.08) / 0.92) ** 1.25; // más finura cerca del centro
};

/** Mandos en pantalla: palanca flotante a la izquierda y botones a la derecha. Admite varios dedos a la vez. */
export function bindTouch(root, touch) {
  const zone = root.querySelector('#stick'), base = root.querySelector('#stickBase'), knob = root.querySelector('#stickKnob');
  let id = null, ox = 0, oy = 0;
  const move = (e) => {
    const dx = e.clientX - ox, dy = e.clientY - oy, k = Math.min(1, RADIUS / (Math.hypot(dx, dy) || 1));
    touch.steer = curve(dx / RADIUS);
    touch.pitch = curve(dy / RADIUS); // hacia abajo = mortal atrás
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  };
  const drop = () => {
    id = null;
    touch.steer = touch.pitch = 0;
    base.classList.remove('on');
    base.style.left = base.style.top = knob.style.transform = '';
  };
  zone.addEventListener('pointerdown', (e) => {
    if (id !== null) return;
    e.preventDefault();
    id = e.pointerId;
    try {
      zone.setPointerCapture(id);
    } catch {}
    const r = zone.getBoundingClientRect();
    ox = e.clientX;
    oy = e.clientY;
    base.style.left = `${ox - r.left}px`;
    base.style.top = `${oy - r.top}px`;
    base.classList.add('on');
    move(e);
  });
  zone.addEventListener('pointermove', (e) => e.pointerId === id && move(e));
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(t, (e) => e.pointerId === id && drop());

  const releases = [drop];
  for (const b of root.querySelectorAll('[data-hold]')) {
    const set = (on) => {
      touch[b.dataset.hold] = on;
      b.classList.toggle('on', on);
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        b.setPointerCapture(e.pointerId);
      } catch {}
      set(true);
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => set(false));
    releases.push(() => set(false));
  }
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  return { release: () => releases.forEach((f) => f()) };
}
