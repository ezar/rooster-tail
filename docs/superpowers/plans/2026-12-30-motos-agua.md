# Motos de agua: plan

**Goal:** arcade de motos de agua en navegador, según `docs/superpowers/specs/2026-12-30-motos-agua-design.md`.
**Architecture:** `src/sim` es JavaScript puro (sin Three ni DOM) y corre a 120 Hz, probado con `node --test`.
`src/gfx` solo lee ese estado. `main.js` une simulación, gráficos, HUD, controles y audio.
**Tech Stack:** Vite, Three.js (`three/webgpu`, TSL), Web Audio. **Ejecución:** nativa, en esta sesión.

## Review Focus (cada punto con prueba)
1. Pestaña oculta o fotograma larguísimo: la simulación no se dispara (máx. pasos por fotograma).
2. Perder el foco con una tecla pulsada: no queda acelerando.
3. `localStorage` bloqueado o corrupto: se juega igual, sin récord.
4. Salirse del recorrido o ir al revés: se avisa, y siempre se puede volver.
5. Dar vueltas a una línea sin recorrer el circuito: no cuenta vueltas.

## Tareas
- [x] **1. Agua** `sim/waves.js` `waveHeight(x,z,t)`, `waveGrad(x,z,t,out)`; `sim/wake.js` `class Wake{step(dt), recenter(x,z), disturb(x,z,h,foam,r), height(x,z)}`.
      Pruebas: gradiente = diferencias finitas; la estela se propaga, decae y no explota.
- [x] **2. Moto** `sim/ski.js` `class Ski{step(dt,input,world)}`, `MODELS`.
      Pruebas: flota; alcanza su punta; sin gas gira < 25 % que con gas; caer del revés = piloto al agua; caer bien = turbo.
- [x] **3. Carrera** `sim/track.js`, `sim/ai.js`, `sim/race.js` `class Race{step(dt,input), events}`.
      Pruebas: carrera completa solo con IA termina; boya fallada penaliza; punto 4 y 5 del Review Focus.
- [x] **4. Gráficos** `gfx/sky.js, water.js, terrain.js, skiModel.js, spray.js, scene.js`. Prueba: capturas en Chromium.
- [x] **5. Juego** `main.js, input.js, hud.js, audio.js, storage.js, index.html`. Pruebas: 1, 2, 3 y carrera real en navegador.
- [x] **6. Entrega** README, revisión y versión jugable en un enlace.
