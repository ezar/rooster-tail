# Rooster Tail

![Rooster Tail](assets/portada.webp)

Carreras de motos de agua en el navegador: dos vueltas contra cinco rivales, en Cala Brava
(atardecer, mar de fondo), Cabo Trueno (tormenta, olas grandes) o Puerto Luna (de noche, mar tranquila).
Three.js (WebGPU, con WebGL 2 como alternativa), física propia a 120 Hz y sonido sintetizado con Web Audio.

**Jugar: https://ezar.github.io/rooster-tail/**

```bash
npm install
npm run dev      # desarrollo
npm test         # pruebas de simulación
npm run build    # dist/index.html, un único archivo jugable
```

## Controles

| Acción | Teclado | Mando |
|---|---|---|
| Gas / freno | W / S o flechas | RT / LT |
| Girar (necesita gas) | A / D o flechas | Stick izquierdo |
| Turbo | Espacio | A |
| Peso atrás; al soltar, salto | Mayús | B o RB |
| Acrobacia en el aire | Mayús + dirección | B o RB + stick |
| Volver al recorrido | R | Y |
| Pausa / sonido | Esc o P / M | Start |

En móviles y tabletas salen mandos en pantalla: gas automático, pulgar izquierdo para girar y botones de
Turbo, Salto y Freno. En el aire, Salto + deslizar hace una acrobacia.

## Modelos 3D (Blender)

Motos y piloto se generan con scripts de Blender y se hornean a `assets/`. En `blender/` están los scripts y un
`.blend` por modelo para abrirlo y mirarlo. Los `.blend` son una salida: para que un cambio llegue al juego hay que
hacerlo en el script y volver a hornear (Python 3.13 con `pip install bpy pillow scipy scikit-image fonttools brotli`):

    cd blender && python bake.py equilibrada   # agil | equilibrada | rapida | piloto
    python detail.py piloto   # relieve fino: costuras, pliegues y juntas (también agil, equilibrada y rapida; siempre después de bake.py)
    python spray.py   # las salpicaduras del chorro

El escenario sigue el mismo camino. Si cambias el trazado, el relieve o la colocación (`src/gfx/placement.js`), hay que
volver a hornear la luz, porque las sombras de la cala están calculadas de antemano:

    python scenery.py                      # casas, faro, vegetación, rocas, barcas y boyas
    python textures.py                     # roca, arena, matorral, espuma y follaje
    node ../tools/export-scene.mjs /tmp/scene.json && python light.py /tmp/scene.json
    node ../tools/export-scene.mjs /tmp/trueno.json trueno && python light.py /tmp/trueno.json
    node ../tools/export-scene.mjs /tmp/luna.json luna && python light.py /tmp/luna.json   # también hornea las farolas

Las imágenes del menú y la portada son renders de Cycles:

    python renders.py motos
    node ../tools/export-sky.mjs /tmp/sky.f32 && python renders.py portada /tmp/scene.json

## Dónde tocar

- `src/sim/ski.js`: manejo y las tres motos (`MODELS`).
- `src/sim/waves.js`: oleaje y corriente. La física y el shader del agua leen los mismos valores.
- `src/sim/wake.js`: estelas; rebotan en la orilla y mueven motos y boyas.
- `src/sim/courses.js`: circuitos: trazado, boyas, relieve y olas de cada uno.
- `src/gfx/moods.js`: sol, cielo y colores de cada circuito; `src/gfx/storm.js`: lluvia, rayos y faro; `src/gfx/night.js`: farolas, balizas encendidas y luces de las motos.
- `public/manifest.webmanifest`, `src/install.js` y `src/sw.js`: aplicación instalable y juego sin conexión. La compilación escribe en `dist/sw.js` la huella de la página; una versión nueva se descarga en segundo plano y el menú ofrece actualizar.
- `src/net/`: las salas de amigos. `link.js` conecta los navegadores directamente (WebRTC con PeerJS; su servicio público solo los presenta), `room.js` lleva la sala sin saber cómo viajan los mensajes (por eso se prueba sin red, y se podría cambiar `link.js` por un servidor) y `rooms.js` es la pantalla. Cada equipo simula su moto; quien crea la sala lleva el reloj y los rivales automáticos. Si cambian los mensajes, sube `PROTOCOL`.
- `src/sim/remote.js`: la moto de otra persona: misma física, corregida unas 15 veces por segundo hacia su estado real.
- `src/sim/duel.js`: los retos: comprime una carrera entera en unos 1.500 caracteres de enlace (`#reto=…`), sin servidor, y la reconstruye para correr contra ella. Si cambia el trazado de un circuito o el formato, sube `VERSION`.
- `src/sim/ghost.js`: el fantasma: graba cada vuelta y repite la mejor (una para la salida, otra lanzada), guardada en el navegador.
- `src/sim/cup.js`: el campeonato: orden de llegada de cada carrera, puntos y clasificación. El podio y los fuegos están en `src/gfx/podium.js`.
- `src/sim/race.js`: vueltas, rivales (`RIVALS`), premios y penalizaciones.
- `src/gfx/`: agua, cielo, terreno, modelos y salpicaduras. `src/dsp.js`: muestras de sonido generadas al cargar; `src/audio.js`: su mezcla en carrera.

El menú enseña el número de versión: es el primero de `version` en `package.json` y se sube con cada cambio publicado.

`public/miniatura.jpg` es la imagen que sale al compartir el enlace.

Parámetros de URL: `?webgl` fuerza WebGL 2, `?webgpu` prueba WebGPU en iPhone y iPad (allí se usa WebGL por un fallo de Safari), `?q=0..2` fija la calidad, `?auto` corre solo,
`?circuito=trueno` empieza en Cabo Trueno y `?circuito=luna`, en Puerto Luna.
