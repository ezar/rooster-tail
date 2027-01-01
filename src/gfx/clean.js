import { bitcast, float, select, uint, vec3 } from 'three/tsl';

// Se miran los bits del exponente porque los compiladores de Apple dan por hecho que no hay valores inválidos y eliminan «c == c»
const ok = (x) => bitcast(x, 'uint').bitAnd(uint(0x7f800000)).notEqual(uint(0x7f800000));

/** Color sin valores inválidos, negativos ni desbordados: un solo píxel malo se extendería en bloques al difuminarlo. */
export const clean = (rgb, top = 1000) => {
  const c = vec3(rgb).toVar(), one = (x) => select(ok(x), x.clamp(0, top), float(0));
  return vec3(one(c.x), one(c.y), one(c.z));
};
