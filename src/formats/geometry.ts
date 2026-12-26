// Cuentas con puntos y triángulos que hacen falta en varios sitios.

/** Numera los puntos de unas mallas: los vértices que están en el mismo sitio reciben el mismo número. */
export function weld(lists: Float32Array[]): { ids: Uint32Array[]; total: number } {
  const numbers = new Map<string, number>();
  const ids = lists.map((positions) =>
    Uint32Array.from({ length: positions.length / 3 }, (_, v) => {
      const key = `${positions[v * 3]},${positions[v * 3 + 1]},${positions[v * 3 + 2]}`;
      const id = numbers.get(key) ?? numbers.size;
      numbers.set(key, id);
      return id;
    }),
  );
  return { ids, total: numbers.size };
}

/** Junta los puntos unidos por triángulos. Devuelve, para cada punto, el que representa a su grupo. */
export function connect(ids: Uint32Array[], total: number, triangles: Uint32Array[]): Uint32Array {
  const parent = Uint32Array.from({ length: total }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  triangles.forEach((list, m) => {
    for (let t = 0; t < list.length; t += 3) {
      const [a, b, c] = [ids[m][list[t]], ids[m][list[t + 1]], ids[m][list[t + 2]]];
      // Los triángulos aplastados solo sirven para seguir la tira: no unen piezas.
      if (a === b || b === c || a === c) continue;
      parent[root(a)] = root(b);
      parent[root(b)] = root(c);
    }
  });
  return parent.map((_, i) => root(i));
}

/** Un vértice de una lista de mallas. */
export interface VertexRef {
  mesh: number;
  vertex: number;
}

/** Prepara la búsqueda del vértice más cercano a un punto. Van ordenados por su eje más largo, para no mirarlos todos. */
export function nearestIn(lists: Float32Array[]): (x: number, y: number, z: number) => VertexRef {
  const refs = lists.flatMap((positions, mesh) => Array.from({ length: positions.length / 3 }, (_, vertex) => ({ mesh, vertex })));
  const coordinate = ({ mesh, vertex }: VertexRef, axis: number) => lists[mesh][vertex * 3 + axis];
  const spread = [0, 1, 2].map((axis) => {
    let [low, high] = [Infinity, -Infinity];
    for (const ref of refs) [low, high] = [Math.min(low, coordinate(ref, axis)), Math.max(high, coordinate(ref, axis))];
    return high - low;
  });
  const main = spread.indexOf(Math.max(...spread));
  refs.sort((a, b) => coordinate(a, main) - coordinate(b, main));
  const keys = Float64Array.from(refs, (ref) => coordinate(ref, main));

  return (x, y, z) => {
    const wanted = [x, y, z][main];
    let [from, to] = [0, keys.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if (keys[middle] < wanted) from = middle + 1;
      else to = middle;
    }
    let [below, above] = [from - 1, from];
    let best = refs[0];
    let closest = Infinity;
    for (;;) {
      const down = below >= 0 ? wanted - keys[below] : Infinity;
      const up = above < keys.length ? keys[above] - wanted : Infinity;
      if (Math.min(down, up) ** 2 >= closest) return best;
      const ref = refs[down < up ? below-- : above++];
      const distance = (coordinate(ref, 0) - x) ** 2 + (coordinate(ref, 1) - y) ** 2 + (coordinate(ref, 2) - z) ** 2;
      if (distance < closest) [best, closest] = [ref, distance];
    }
  };
}
