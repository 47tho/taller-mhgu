// Piezas 3D sencillas para el ejemplo. Todas salen de lo mismo: una pila de anillos de puntos unidos entre sí, como
// las secciones del casco de un barco.
import type { DemoMesh } from './files.ts';

export type Vec3 = [number, number, number];
/** Zona de la textura que ocupa una pieza, de 0 a 1: izquierda, arriba, derecha, abajo. */
export type Zone = [number, number, number, number];
export type Shape = Pick<DemoMesh, 'positions' | 'normals' | 'uvs' | 'strips'>;

const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/** Anillo de `count` puntos (el último repite el primero, para cerrar la textura). */
export function ring(count: number, point: (angle: number) => Vec3): Vec3[] {
  return Array.from({ length: count + 1 }, (_, i) => point((i / count) * 2 * Math.PI));
}

interface LoftOptions {
  /** Aristas marcadas (el filo de una hoja) en vez de una superficie suave. */
  flat?: boolean;
  /** Coordenada de textura a medida. Por defecto la textura se enrolla alrededor de la pieza. */
  map?: (point: Vec3) => [number, number];
}

/** Une los anillos uno tras otro. Los anillos deben girar en el mismo sentido; un anillo de radio cero cierra la punta. */
export function loft(rings: Vec3[][], [left, top, right, bottom]: Zone, { flat = false, map }: LoftOptions = {}): Shape {
  const columns = rings[0].length;
  const shape: Shape = { positions: [], normals: [], uvs: [], strips: [] };
  const uvOf = (r: number, c: number): [number, number] => {
    const [u, v] = map ? map(rings[r][c]) : [c / (columns - 1), r / (rings.length - 1)];
    return [left + (right - left) * u, top + (bottom - top) * v];
  };
  const add = (r: number, c: number, normal: Vec3): number => {
    shape.positions.push(...rings[r][c]);
    shape.normals.push(...normal);
    shape.uvs.push(...uvOf(r, c));
    return shape.positions.length / 3 - 1;
  };
  const faceNormal = (r: number, c: number): Vec3 => {
    const [a, b, d, e] = [rings[r][c], rings[r][c + 1], rings[r + 1][c], rings[r + 1][c + 1]];
    return normalize(cross(subtract(d, b), subtract(e, a)));
  };

  if (flat) {
    for (let r = 0; r + 1 < rings.length; r++) {
      for (let c = 0; c + 1 < columns; c++) {
        const normal = faceNormal(r, c);
        shape.strips.push([add(r, c, normal), add(r + 1, c, normal), add(r, c + 1, normal), add(r + 1, c + 1, normal)]);
      }
    }
    return shape;
  }

  const last = columns - 1;
  const smooth = (r: number, c: number): Vec3 => {
    const sum: Vec3 = [0, 0, 0];
    for (const row of [r - 1, r]) {
      if (row < 0 || row + 1 >= rings.length) continue;
      for (const column of [(c - 1 + last) % last, c % last]) {
        faceNormal(row, column).forEach((value, axis) => (sum[axis] += value));
      }
    }
    return normalize(sum);
  };
  rings.forEach((points, r) => points.forEach((_, c) => add(r, c, smooth(r, c))));
  for (let r = 0; r + 1 < rings.length; r++) {
    shape.strips.push(Array.from({ length: columns }, (_, c) => [r * columns + c, (r + 1) * columns + c]).flat());
  }
  return shape;
}

/** Tubo a lo largo de un eje: cada sección es [posición en el eje, radio 1, radio 2, desplazamiento 1, desplazamiento 2]. */
export type Section = [at: number, r1: number, r2?: number, d1?: number, d2?: number];

export function tube(axis: 'x' | 'y' | 'z', sides: number, sections: Section[], zone: Zone, options?: LoftOptions): Shape {
  const rings = sections.map(([at, r1, r2 = r1, d1 = 0, d2 = 0]) =>
    ring(sides, (angle) => {
      const p = d1 + r1 * Math.cos(angle);
      const q = d2 + r2 * Math.sin(angle);
      // El orden de los ejes es el que deja las caras mirando hacia fuera cuando `at` va creciendo.
      return axis === 'x' ? [at, q, p] : axis === 'y' ? [p, at, q] : [q, p, at];
    }),
  );
  return loft(rings, zone, options);
}

/** Copia reflejada en X, para la otra mitad del cuerpo. */
export function mirrored(shape: Shape): Shape {
  const flip = (value: number, i: number) => (i % 3 === 0 ? -value : value);
  return {
    positions: shape.positions.map(flip),
    normals: shape.normals.map(flip),
    uvs: shape.uvs,
    // Al reflejar, las caras quedan del revés: se repite el primer vértice de cada tira para girarlas.
    strips: shape.strips.map((strip) => [strip[0], ...strip]),
  };
}

/** Junta varias piezas en una sola malla. */
export function merge(material: number, ...shapes: Shape[]): DemoMesh {
  const mesh: DemoMesh = { material, positions: [], normals: [], uvs: [], strips: [] };
  for (const shape of shapes) {
    const offset = mesh.positions.length / 3;
    mesh.positions.push(...shape.positions);
    mesh.normals.push(...shape.normals);
    mesh.uvs.push(...shape.uvs);
    mesh.strips.push(...shape.strips.map((strip) => strip.map((index) => index + offset)));
  }
  return mesh;
}
