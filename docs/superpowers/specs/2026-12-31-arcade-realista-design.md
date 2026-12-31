# Salto gráfico «arcade realista»: diseño (aprobado)

**Intención.** Que Rooster Tail deje de parecer un prototipo. Materiales y luz creíbles con color vivo. El manejo base se conserva; la física del agua se amplía (petición posterior).

**Enfoque elegido.** Modelos generados con Blender (scripts `bpy` reproducibles en `blender/`), con texturas horneadas en Cycles,
cargados en el juego actual. Descartados: Unity/Unreal (rehacer todo, peso en móvil) y fondos prerrenderizados (la cámara es libre).

**Fases.** 1) Motos, piloto y luz en el juego. 2) Escenario: rocas, pinos, casas, boyas. 3) Renders de portada y menú.
Cada fase se enseña antes de pasar a la siguiente.

**Restricciones.** Sigue en un único HTML (< 16 MB). Móvil con versiones ligeras. Los `.blend` quedan disponibles para retocar.
Los colores de cada piloto se aplican en el juego con máscaras: un solo juego de texturas por moto.

**Ampliación pedida: escenario, física del agua y texturas.**
- Agua: el casco roza contra agua en movimiento (corriente de las olas), joroba de planeo, morro clavado al caer mal, canto que
  muerde al inclinar, anillos al aterrizar, estelas que rebotan y rompen en la orilla, boyas que flotan sobre todo ello.
- Aspecto del agua: fondo de arena con cáusticas, absorción por color, rachas de viento y espuma nueva.
- Luz: el sol no se mueve, así que la visibilidad y la oclusión de la cala se hornean en Cycles (`assets/luz.webp`) y las usan
  terreno, agua y motos. Las motos conservan siempre parte del sol para que se lean bien.
