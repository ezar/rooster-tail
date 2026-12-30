# Carreras de motos de agua: diseño (aprobado)

**Intención.** Arcade de carreras en navegador, inspirado en Rapid Tide pero con motos de agua. El oleaje y
el comportamiento propio de la moto (chorro, saltos, piloto) son los protagonistas. Todo el contenido es original.

**Objetivos**
- Un circuito costero al atardecer, 2 vueltas, jugador + 5 rivales, boyas con lado correcto (fallar penaliza).
- La moto apenas gira sin gas. Inclinación del piloto. Las olas sirven de rampa.
- La misma función de oleaje dibuja el agua y mueve las motos. Las estelas persisten y desestabilizan.
- Turbo: buenos aterrizajes, pasar cerca de boyas, saltar estelas rivales, acrobacias. Caer mal = piloto al agua.
- 3 motos: ágil, equilibrada, rápida.
- Inicio, cuenta atrás, HUD (posición, vuelta, velocidad, turbo), resultados y mejor tiempo guardado.
- Teclado y mando.

**No objetivos (v1).** Multijugador, más circuitos, táctil, personalización.
**Anti-objetivo.** Que se sienta como un coche sobre un plano azul.

**Enfoques**
1. *Elegido:* Three.js WebGPURenderer + TSL (cae a WebGL2 solo), física propia a 120 Hz independiente del render.
2. WebGLRenderer + GLSL: más simple, pero pierde WebGPU.
3. Motor físico genérico (Rapier): no aporta flotación ni oleaje; peso sin beneficio.

**A criterio del constructor.** Modelos y audio por código (sustituibles), arte, valores de ajuste, IA.
