# Agua levantada, moto y piloto más realistas: diseño

**Intención.** «Le falta realismo y más calidad». Se empieza por lo que está siempre delante: chorro, estela, moto y piloto.

**Enfoque elegido.** Mantener el motor y las mallas, y cambiar lo que delata: dibujos de salpicadura renderizados en Blender
(gotas, láminas, espuma y niebla, con luz de frente y a contraluz), partículas orientadas por su velocidad, espuma con relieve,
mapas de relieve para moto y piloto, y agua sobre las superficies. Descartado: simular el fluido (no cabe en un móvil) y
modelos de terceros (licencias, y romperían la librea y los huesos).

**Límites.** Un único HTML por debajo de 16 MB. Las físicas y los rivales no cambian: solo se toca lo que se dibuja.
En calidad baja se reducen partículas y texturas.
