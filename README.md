# Rooster Tail

Carreras de motos de agua en el navegador: dos vueltas a Cala Brava contra cinco rivales.
Three.js (WebGPU, con WebGL 2 como alternativa), física propia a 120 Hz y sonido sintetizado con Web Audio.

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
hacerlo en el script y volver a hornear (Python 3.13 con `pip install bpy pillow scikit-image fonttools brotli`):

    cd blender && python bake.py equilibrada   # agil | equilibrada | rapida | piloto

## Dónde tocar

- `src/sim/ski.js`: manejo y las tres motos (`MODELS`).
- `src/sim/waves.js`: oleaje. La física y el shader del agua leen los mismos valores.
- `src/sim/track.js`: trazado (`POINTS`) y boyas (`BUOYS`).
- `src/sim/race.js`: vueltas, rivales (`RIVALS`), premios y penalizaciones.
- `src/gfx/`: agua, cielo, terreno, modelos y salpicaduras. `src/audio.js`: sonido.

Parámetros de URL: `?webgl` fuerza WebGL 2, `?q=0..2` fija la calidad, `?auto` corre solo.
