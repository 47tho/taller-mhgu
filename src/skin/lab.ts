// OKLab: una forma de escribir colores pensada para el ojo. Separa lo clara que es una cosa (L, de 0 a 1) de su color
// (a: de verde a rojo; b: de azul a amarillo). Así, al pasar una hoja de amarillo a azul, los relieves pintados se
// siguen viendo igual. Con el HSL de toda la vida, el azul saldría mucho más oscuro.

export type Lab = readonly [L: number, a: number, b: number];

/** sRGB de 8 bits → luz lineal. */
const toLinear = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

/** Luz lineal → sRGB de 8 bits, con tabla: se consulta tres veces por píxel mientras se mueve un control. */
const STEPS = 16384;
const toSrgb = Uint8Array.from({ length: STEPS + 1 }, (_, i) => {
  const v = i / STEPS;
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
});
const encode = (linear: number): number => toSrgb[linear <= 0 ? 0 : linear >= 1 ? STEPS : (linear * STEPS + 0.5) | 0];

/** Escribe L, a, b en `out[at…]`. */
export function writeLab(r8: number, g8: number, b8: number, out: Float32Array, at: number): void {
  const r = toLinear[r8];
  const g = toLinear[g8];
  const b = toLinear[b8];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[at] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[at + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[at + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

/** Escribe R, G, B en `out[at…]`. Lo que se sale de lo que una pantalla puede enseñar se recorta. */
export function writeRgb(L: number, a: number, b: number, out: Uint8ClampedArray, at: number): void {
  let l = L + 0.3963377774 * a + 0.2158037573 * b;
  let m = L - 0.1055613458 * a - 0.0638541728 * b;
  let s = L - 0.0894841775 * a - 1.291485548 * b;
  // Multiplicar es mucho más rápido que `** 3`, y esto se hace una vez por píxel.
  l *= l * l;
  m *= m * m;
  s *= s * s;
  out[at] = encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  out[at + 1] = encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  out[at + 2] = encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}

/** `#rrggbb` → OKLab. */
export function fromHex(hex: string): Lab {
  const value = Number.parseInt(hex.slice(1), 16);
  const out = new Float32Array(3);
  writeLab((value >> 16) & 255, (value >> 8) & 255, value & 255, out, 0);
  return [out[0], out[1], out[2]];
}

/** OKLab → `#rrggbb`. */
export function toHex([L, a, b]: Lab): string {
  const rgb = new Uint8ClampedArray(3);
  writeRgb(L, a, b, rgb, 0);
  return `#${[...rgb].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}
