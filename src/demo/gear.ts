// El equipo del ejemplo: una espada con su escudo, un mazo y una armadura de prácticas. Diseño propio.
import type { Picture } from '../formats/bytes.ts';
import type { PartId, Sex } from '../game/catalog.ts';
import type { DemoMesh } from './files.ts';
import { brass, cloth, mix, noise, paintTexture, scales, shade, steel, wood, wrap, type Paint, type Rgb } from './paint.ts';
import { loft, merge, mirrored, tube, type Section, type Vec3, type Zone } from './shapes.ts';

export interface DemoModel {
  name: string;
  meshes: DemoMesh[];
}
export interface DemoGear {
  models: DemoModel[];
  texture: Picture;
}

/** Los dos materiales de un modelo: el que se queda con su color y el que tiñe el juego. */
const PLAIN = 0;
export const TINTED = 1;

const RED: Rgb = [158, 38, 34];
const CREAM: Rgb = [214, 200, 168];
const LEATHER: Rgb = [112, 70, 40];

// --- Espada y escudo ---------------------------------------------------------------------------------------------

const BLADE: Zone = [0, 0, 0.5, 0.5];
const FACE: Zone = [0.5, 0, 1, 0.5];
const GRIP: Zone = [0, 0.5, 0.25, 0.75];
const GUARD: Zone = [0.25, 0.5, 0.5, 0.75];
const BACK: Zone = [0.5, 0.5, 1, 1];
const RIM: Zone = [0, 0.75, 0.5, 1];

/** Sección de la hoja: dos filos y un bisel a cada lado. `half` es media anchura y `thick` medio grosor. */
const bladeSection = (z: number, half: number, thick: number, shift = 0): Vec3[] => {
  const points: Vec3[] = [
    [half, 0, z],
    [half * 0.45, -thick, z],
    [-half * 0.45, -thick, z],
    [-half, 0, z],
    [-half * 0.45, thick, z],
    [half * 0.45, thick, z],
    [half, 0, z],
  ];
  return points.map(([x, y]) => [x + shift, y, z]);
};

const bladePaint: Paint = (u, v) => {
  const side = (u * 6) % 3;
  const bevel = side < 1 || side > 2;
  const base = steel(bevel ? [205, 209, 212] : [138, 143, 148])(u, v);
  // Muescas de haber entrenado mucho.
  return noise(u * 30, v * 46) > 0.86 && bevel ? shade(base, 0.6) : base;
};

/** Cara del escudo: cuarteles rojos y crema, con un remache dorado en el centro. */
const shieldPaint: Paint = (u, v) => {
  const [x, y] = [u * 2 - 1, v * 2 - 1];
  const radius = Math.hypot(x, y);
  if (radius < 0.24) return brass(u, v);
  if (radius > 0.86) return steel()(u, v);
  const seam = Math.min(Math.abs(x), Math.abs(y));
  const color = x * y > 0 ? RED : CREAM;
  const worn = noise(u * 16, v * 16) > 0.74 ? 0.78 : 1;
  return shade(color, (seam < 0.03 ? 0.4 : 0.86 + noise(u * 60, v * 9) * 0.2) * worn);
};

export function swordAndShield(): DemoGear {
  const blade = loft(
    [
      bladeSection(13, 4.6, 1.3),
      bladeSection(34, 4, 1.2),
      bladeSection(58, 4.6, 1.1, 0.6),
      bladeSection(74, 4.1, 0.9, 1.6),
      bladeSection(86, 2, 0.6, 3.2),
      bladeSection(92, 0.1, 0.1, 4.6),
    ],
    BLADE,
    { flat: true },
  );
  const guard = tube('x', 10, [[-11, 0.1], [-10.4, 1.7], [-6, 1.4], [0, 2.6, 2.2], [6, 1.4], [10.4, 1.7], [11, 0.1]], GUARD);
  guard.positions = guard.positions.map((value, i) => (i % 3 === 2 ? value + 12 : value));
  const grip = tube('z', 12, [[-9, 1.7], [-4, 2.1], [2, 1.8], [10.5, 1.9]], GRIP);
  const pommel = tube('z', 12, [[-14.5, 0.1], [-14, 1.8], [-12, 2.8], [-10, 2.2], [-9, 1.6]], GUARD);

  const flat = ([x, , z]: Vec3): [number, number] => [x / 50 + 0.5, z / 50 + 0.5];
  const front = tube('y', 28, [[-1.6, 24.5], [0, 25], [1.2, 24], [1.4, 21.6], [3.6, 12], [4.4, 6.2], [6.6, 5.4], [7.6, 3], [7.8, 0.01]], FACE, { map: flat });
  const back = tube('y', 28, [[1.6, 0.01], [1, 12], [-1.6, 24.5]], BACK, { map: flat });
  const strap = tube('x', 8, [[-9, 0.8, 1.6, 0, 0.4], [-7, 0.8, 1.6, 0, -4], [7, 0.8, 1.6, 0, -4], [9, 0.8, 1.6, 0, 0.4]], RIM);

  return {
    models: [
      { name: 'espada', meshes: [merge(PLAIN, blade, guard, grip, pommel)] },
      { name: 'escudo', meshes: [merge(PLAIN, front, back, strap)] },
    ],
    texture: paintTexture(256, 256, [
      [BLADE, bladePaint],
      [FACE, shieldPaint],
      [GRIP, wrap(LEATHER, 7)],
      [GUARD, brass],
      [BACK, wood],
      [RIM, wrap(LEATHER, 5)],
    ]),
  };
}

// --- Mazo --------------------------------------------------------------------------------------------------------

const HANDLE: Zone = [0, 0, 0.25, 1];
const HEAD: Zone = [0.25, 0, 1, 0.5];
const CAPS: Zone = [0.25, 0.5, 0.625, 1];
const BANDS: Zone = [0.625, 0.5, 1, 1];

const target: Paint = (u, v) => {
  const radius = Math.hypot(u * 2 - 1, v * 2 - 1);
  const color = Math.floor(radius * 4.4) % 2 ? CREAM : RED;
  return shade(color, 0.84 + noise(u * 14, v * 14) * 0.24);
};

export function mallet(): DemoGear {
  const handle = tube('z', 12, [[-26, 0.1], [-25.6, 2.6], [-23, 2.2], [0, 2.1], [40, 2.3], [58, 2.6]], HANDLE);
  const head = tube('x', 24, [[-19, 15.4], [-15, 16.6], [0, 17.4], [15, 16.6], [19, 15.4]], HEAD);
  const bands = [-13, 13].map((x) => tube('x', 24, [[x - 2.6, 16.6], [x - 2.4, 18.4], [x + 2.4, 18.4], [x + 2.6, 16.6]], BANDS));
  const flat = ([, y, z]: Vec3): [number, number] => [z / 32 + 0.5, y / 32 + 0.5];
  const left = tube('x', 24, [[-19.6, 0.01], [-19.6, 13], [-19, 15.4]], CAPS, { map: flat });
  const right = tube('x', 24, [[19, 15.4], [19.6, 13], [19.6, 0.01]], CAPS, { map: flat });
  const block = [head, ...bands, left, right];
  for (const shape of block) shape.positions = shape.positions.map((value, i) => (i % 3 === 2 ? value + 62 : value));
  return {
    models: [{ name: 'mazo', meshes: [merge(PLAIN, handle, ...block)] }],
    texture: paintTexture(256, 256, [
      [HANDLE, (u, v) => (v < 0.32 ? wrap(LEATHER, 9)(u, v * 3) : wood(u, v))],
      [HEAD, (u, v) => wood(v, u)],
      [CAPS, target],
      [BANDS, (u, v) => (Math.hypot(((u * 12) % 1) - 0.5, (v - 0.5) * 2) < 0.24 ? brass(u, v) : steel([120, 122, 126])(u, v))],
    ]),
  };
}

// --- Armadura ----------------------------------------------------------------------------------------------------

const ALL: Zone = [0, 0, 1, 1];
const TOP: Zone = [0, 0, 1, 0.5];
const BOTTOM: Zone = [0, 0.5, 1, 1];
const PLATE: Rgb = [150, 156, 160];
/** Lo que va a teñir el juego se pinta casi blanco: así el pigmento se ve tal cual. */
const UNDYED: Rgb = [226, 218, 204];
const UNDYED_TRIM: Rgb = [122, 104, 84];

/** Casco cerrado: rendija para los ojos y agujeros para respirar, delante (el ángulo de la cara es u = 0,25). */
const helmet: Paint = (u, v) => {
  const front = Math.abs(u - 0.25);
  if (front < 0.115 && v > 0.42 && v < 0.5) return [14, 13, 12];
  if (front < 0.09 && v < 0.33 && v > 0.12 && Math.hypot(((u * 44) % 1) - 0.5, ((v * 16) % 1) - 0.5) < 0.26) return [18, 17, 16];
  if (front < 0.012 || (v > 0.36 && v < 0.4) || v < 0.07) return brass(u, v);
  return steel(PLATE)(u, v);
};

const chest: Paint = (u, v) => {
  if (v < 0.1) return wrap(LEATHER, 2)(u * 8, v);
  const front = Math.abs(u - 0.25);
  // Peto rojo delante, con ribete, sobre una cota de escamas.
  if (front < 0.13 && v < 0.82) return front > 0.115 || v > 0.78 ? shade(CREAM, 0.9) : cloth(RED, RED)(u * 1.5, v);
  return scales(PLATE, 30, 16)(u, v);
};

const ellipse = (rows: Section[], zone: Zone) => tube('y', 24, rows, zone);

function armorShapes(part: PartId, sex: Sex): { meshes: DemoMesh[]; texture: Picture } {
  // La versión de mujer es más estrecha de hombros y de cintura.
  const k = sex === 'f' ? 0.86 : 1;
  switch (part) {
    case 'helm': {
      const shell = ellipse([[49, 11.5, 12], [53, 10.4, 11], [60, 10.8, 11.4], [67, 10.2, 10.8], [73, 7.4, 8], [76.5, 3, 3.2], [77, 0.01]], ALL);
      return { meshes: [merge(PLAIN, shell)], texture: paintTexture(128, 128, [[ALL, helmet]]) };
    }
    case 'body': {
      const torso = ellipse([[6, 12.5 * k, 9], [18, 14 * k, 10], [32, 18 * k, 12], [41, 17.5 * k, 10.5], [47, 9, 8], [51, 7.2, 7.2]], TOP);
      const sleeve = tube('x', 14, [[13 * k, 7.4, 8.4, 0, 39], [22, 7, 7.4, 0, 39.5], [40, 5, 5.2, 0, 38]], [0, 0.5, 0.5, 1]);
      const pad = tube('x', 14, [[14 * k, 9, 9.4, 0, 40], [21, 9.4, 9.8, 0, 41], [27, 6, 6.4, 0, 41], [28.6, 0.01, 0.01, 0, 41]], [0.5, 0.5, 1, 1]);
      return {
        meshes: [merge(PLAIN, torso, pad, mirrored(pad)), merge(TINTED, sleeve, mirrored(sleeve))],
        texture: paintTexture(256, 256, [
          [TOP, chest],
          [[0, 0.5, 0.5, 1], cloth(UNDYED, UNDYED_TRIM)],
          [[0.5, 0.5, 1, 1], (u, v) => (v < 0.16 ? brass(u, v) : steel(PLATE)(u, v))],
        ]),
      };
    }
    case 'arm': {
      const cuff = tube('x', 14, [[38, 6.2, 6.6, 0, 38], [42, 6.6, 7, 0, 38], [60, 4.4, 4.6, 0, 37.4], [64, 4.2, 4.2, 0, 37.4]], TOP);
      const fist = tube('x', 12, [[63, 3.4, 3, 0, 37.4], [68, 4.4, 3.4, 0, 37], [75, 4.6, 3, 0, 36.4], [80, 2.6, 1.6, 0, 36], [81, 0.01, 0.01, 0, 36]], BOTTOM);
      return {
        meshes: [merge(PLAIN, cuff, mirrored(cuff), fist, mirrored(fist))],
        texture: paintTexture(128, 128, [
          [TOP, (u, v) => (v < 0.12 || v > 0.88 ? brass(u, v) : steel(PLATE)(u, v))],
          [BOTTOM, wrap(LEATHER, 3)],
        ]),
      };
    }
    case 'wst': {
      const belt = ellipse([[2, 14.4 * k, 10.6], [3, 15 * k, 11], [8, 14.4 * k, 10.6], [9, 13.6 * k, 10]], [0, 0, 1, 0.25]);
      const skirt = ellipse([[-26, 20, 16.5], [-12, 18, 14], [0, 14.6 * k, 10.6], [4, 14 * k, 10.2]], [0, 0.25, 1, 1]);
      return {
        meshes: [merge(PLAIN, belt), merge(TINTED, skirt)],
        texture: paintTexture(128, 128, [
          [[0, 0, 1, 0.25], (u, v) => (Math.abs(u - 0.25) < 0.05 ? brass(u, v) : shade(LEATHER, 0.8 + noise(u * 40, v * 8) * 0.3))],
          [[0, 0.25, 1, 1], (u, v) => mix(cloth(UNDYED, UNDYED_TRIM)(u, v), [48, 40, 34], Math.abs(((u * 10) % 1) - 0.5) < 0.06 ? 0.6 : 0)],
        ]),
      };
    }
    case 'leg': {
      const x = 8.4;
      const trousers = tube('y', 14, [[-62, 5.4, 6, x], [-44, 6.4, 7, x], [-20, 8, 8.6, x], [-4, 7.6, 8.6, x * 0.86]], TOP);
      const boot = tube('y', 14, [[-104, 5, 9.4, x, 3.4], [-101, 5.4, 9.8, x, 3.4], [-96, 5, 7.6, x, 1.8], [-90, 4.8, 5.4, x], [-70, 6.2, 6.6, x], [-58, 7.2, 7.8, x], [-57, 5.8, 6.4, x]], BOTTOM);
      return {
        meshes: [merge(PLAIN, trousers, mirrored(trousers), boot, mirrored(boot))],
        texture: paintTexture(128, 128, [
          [TOP, cloth([92, 78, 58], [92, 78, 58])],
          [BOTTOM, (u, v) => (v > 0.62 ? steel(PLATE)(u, v) : shade(LEATHER, 0.62 + noise(u * 24, v * 24) * 0.4))],
        ]),
      };
    }
  }
}

export function practiceArmor(part: PartId, sex: Sex): DemoGear {
  const { meshes, texture } = armorShapes(part, sex);
  return { models: [{ name: part, meshes }], texture };
}
