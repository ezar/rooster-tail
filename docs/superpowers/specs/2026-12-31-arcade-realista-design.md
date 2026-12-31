# Salto gráfico «arcade realista»: diseño (aprobado)

**Intención.** Que Rooster Tail deje de parecer un prototipo. Materiales y luz creíbles con color vivo. Agua y física se conservan.

**Enfoque elegido.** Modelos generados con Blender (scripts `bpy` reproducibles en `blender/`), con texturas horneadas en Cycles,
cargados en el juego actual. Descartados: Unity/Unreal (rehacer todo, peso en móvil) y fondos prerrenderizados (la cámara es libre).

**Fases.** 1) Motos, piloto y luz en el juego. 2) Escenario: rocas, pinos, casas, boyas. 3) Renders de portada y menú.
Cada fase se enseña antes de pasar a la siguiente.

**Restricciones.** Sigue en un único HTML (< 16 MB). Móvil con versiones ligeras. Los `.blend` quedan disponibles para retocar.
Los colores de cada piloto se aplican en el juego con máscaras: un solo juego de texturas por moto.
