// El juego guarda los triángulos en tiras: cada vértice nuevo hace un triángulo con los dos anteriores.

/** Marca de fin de tira. */
export const RESTART = 0xffff;

/** Pasa las tiras a triángulos sueltos. En una tira, uno de cada dos triángulos va al revés. */
export function toTriangles(strips: ArrayLike<number>): Uint32Array {
  const out: number[] = [];
  let a = -1;
  let b = -1;
  let flip = false;
  for (let i = 0; i < strips.length; i++) {
    const c = strips[i];
    if (c === RESTART) {
      a = b = -1;
      flip = false;
      continue;
    }
    if (a >= 0 && b >= 0) {
      if (a !== b && b !== c && a !== c) out.push(...(flip ? [b, a, c] : [a, b, c]));
      flip = !flip;
    }
    a = b;
    b = c;
  }
  return Uint32Array.from(out);
}

const edgeKey = (from: number, to: number): number => from * 0x10000 + to;

/**
 * Pasa triángulos sueltos a tiras, sin darle la vuelta a ninguno. Desde cada triángulo libre prueba las tres salidas y se
 * queda con la que da la tira más larga.
 */
export function toStrips(all: Uint32Array): number[] {
  // Con dos vértices iguales no hay triángulo que dibujar.
  const triangles = all.filter((_, i) => {
    const [a, b, c] = all.subarray(i - (i % 3), i - (i % 3) + 3);
    return a !== b && b !== c && a !== c;
  });
  const count = triangles.length / 3;
  // Qué triángulos recorren cada lado, y en qué sentido.
  const byEdge = new Map<number, number[]>();
  for (let t = 0; t < count; t++) {
    for (let i = 0; i < 3; i++) {
      const key = edgeKey(triangles[t * 3 + i], triangles[t * 3 + ((i + 1) % 3)]);
      const list = byEdge.get(key);
      if (list) list.push(t);
      else byEdge.set(key, [t]);
    }
  }
  const isUsed = new Uint8Array(count);

  function follow(start: number, turn: number): { strip: number[]; used: number[] } {
    const strip = [0, 1, 2].map((i) => triangles[start * 3 + ((i + turn) % 3)]);
    const used = [start];
    isUsed[start] = 1;
    for (;;) {
      const [a, b] = strip.slice(-2);
      const [from, to] = used.length % 2 ? [b, a] : [a, b];
      const next = byEdge.get(edgeKey(from, to))?.find((t) => !isUsed[t]);
      if (next === undefined) break;
      const corner = [0, 1, 2].find((i) => triangles[next * 3 + i] === from && triangles[next * 3 + ((i + 1) % 3)] === to)!;
      strip.push(triangles[next * 3 + ((corner + 2) % 3)]);
      isUsed[next] = 1;
      used.push(next);
    }
    for (const t of used) isUsed[t] = 0;
    return { strip, used };
  }

  const out: number[] = [];
  for (let t = 0; t < count; t++) {
    if (isUsed[t]) continue;
    const best = [0, 1, 2].map((turn) => follow(t, turn)).reduce((a, b) => (b.strip.length > a.strip.length ? b : a));
    for (const used of best.used) isUsed[used] = 1;
    if (out.length) out.push(RESTART);
    out.push(...best.strip);
  }
  return out;
}
