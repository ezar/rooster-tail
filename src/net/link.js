import { Peer } from 'peerjs';

/**
 * Cómo viajan los mensajes de una sala: conexión directa entre navegadores (WebRTC). El servicio público de PeerJS solo los presenta;
 * si no hay camino directo, prueba con sus repetidores. Para pasar a un servidor propio, basta con otro módulo con `hostLink` y `joinLink`.
 */
const PREFIX = 'rooster-tail-', LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const newCode = (n = 10) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => LETTERS[b % LETTERS.length]).join('');
export const isCode = (c) => typeof c === 'string' && /^[a-z0-9]{6,20}$/.test(c);
const options = () => ({ debug: 0, ...globalThis.__peer }); // __peer: servidor de pruebas

function wrap(c) {
  const conn = {
    send(m) {
      if (c.open && (c.dataChannel?.bufferedAmount ?? 0) < 2e5) c.send(m);
    },
    close: () => c.close(),
  };
  c.on('data', (m) => conn.onmessage?.(m));
  const end = (why) => {
    const f = conn.onclose;
    conn.onclose = null;
    f?.(why);
  };
  c.on('close', () => end('cerrada'));
  c.on('error', (e) => end(e?.type || 'error'));
  c.on('iceStateChanged', (s) => (s === 'failed' || s === 'closed') && end('red'));
  return conn;
}

/** Abre la sala `code`. `status`: 'lista' | 'sin red'. */
export function hostLink(code, { conn, status }) {
  let peer, timer, over = false, opened = false;
  const open = () => {
    opened = false;
    if (over) return;
    peer = new Peer(PREFIX + code, options());
    const again = (ms) => (clearTimeout(timer), (timer = setTimeout(() => (peer.destroy(), open()), ms)));
    peer.on('open', () => ((opened = true), status('lista')));
    peer.on('connection', (c) => c.on('open', () => conn(wrap(c))));
    peer.on('disconnected', () => {
      if (over || peer.destroyed) return;
      // Se ha perdido quien presenta; quienes ya están dentro siguen conectados
      status('sin red');
      clearTimeout(timer);
      timer = setTimeout(() => !over && !peer.destroyed && peer.disconnected && peer.reconnect(), 1500);
    });
    peer.on('error', (e) => {
      if (over) return;
      // Si ya estuvo abierta, hay gente conectada: se reintenta sin destruir nada (lo hace «disconnected»)
      if (e.type === 'unavailable-id' && !opened) again(3000);
      else if (peer.destroyed) status('sin red'), again(3000);
    });
  };
  open();
  return { close: () => ((over = true), clearTimeout(timer), peer.destroy()) };
}

/** Entra en la sala `code` y vuelve a entrar si se corta. `status`: 'buscando' | 'dentro' | 'no está' | 'sin red' | 'sin camino'. */
export function joinLink(code, { conn, status }) {
  let peer, timer, over = false, live = null, tries = 0;
  const later = (ms, f) => (clearTimeout(timer), (timer = setTimeout(() => !over && f(), ms)));
  const open = () => {
    peer?.destroy();
    live = null;
    peer = new Peer(options());
    peer.on('open', call);
    peer.on('error', (e) => {
      if (over || live) return;
      status(e.type === 'peer-unavailable' ? 'no está' : 'sin red');
      later(2500, peer.destroyed || peer.disconnected ? open : call);
    });
    later(12000, () => (status('sin red'), open()));
  };
  const call = () => {
    const c = peer.connect(PREFIX + code, { reliable: false, serialization: 'json' });
    if (!c) return later(2500, open);
    later(12000, () => (c.close(), status(++tries > 1 ? 'sin camino' : 'no está'), call()));
    c.on('open', () => {
      if (over) return c.close();
      clearTimeout(timer);
      tries = 0;
      live = wrap(c);
      const mine = live;
      live.onclose = (why) => {
        if (over || live !== mine) return;
        live = null;
        status('buscando', why);
        later(600, peer.destroyed || peer.disconnected ? open : call);
      };
      status('dentro');
      conn(live);
    });
  };
  status('buscando');
  open();
  return {
    /** Corta y vuelve a intentarlo: la conexión parece muerta aunque nadie lo haya dicho. */
    retry() {
      const old = live, f = old?.onclose;
      if (!old) return;
      old.onclose = null;
      f?.('silencio');
      old.close();
    },
    close: () => ((over = true), clearTimeout(timer), setTimeout(() => peer.destroy(), 300)),
  };
}
