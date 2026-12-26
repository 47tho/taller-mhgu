import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Filas de más que se dibujan por arriba y por abajo, para que no asome un hueco al desplazarse. */
const MARGIN = 3;

interface VisibleRows {
  /** Primera fila que asoma por arriba. */
  top: number;
  /** Tramo que hay que dibujar, los dos incluidos. */
  first: number;
  last: number;
}

/** Última fila que empieza en `y` o antes. Las posiciones están en orden, así que basta partir la lista por la mitad. */
function rowAt(offsets: number[], y: number): number {
  let low = 0;
  let high = offsets.length - 2;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (offsets[middle] <= y) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, low);
}

/**
 * Con miles de filas, dibujarlas todas hace lento cualquier cambio. Esto dice cuáles se ven.
 * `offsets` es dónde empieza cada fila, con un valor de más al final: la altura total.
 */
export function useVisibleRows(offsets: number[]): { list: RefObject<HTMLDivElement | null>; rows: VisibleRows; onScroll: () => void } {
  const list = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<VisibleRows>({ top: 0, first: 0, last: -1 });

  const measure = useCallback(() => {
    const { scrollTop, clientHeight } = list.current!;
    const top = rowAt(offsets, scrollTop);
    const first = Math.max(0, top - MARGIN);
    const last = Math.min(offsets.length - 2, rowAt(offsets, scrollTop + clientHeight) + MARGIN);
    setRows((old) => (old.top === top && old.first === first && old.last === last ? old : { top, first, last }));
  }, [offsets]);

  useLayoutEffect(() => {
    measure();
    const resizes = new ResizeObserver(measure);
    resizes.observe(list.current!);
    return () => resizes.disconnect();
  }, [measure]);

  return { list, rows, onScroll: measure };
}
