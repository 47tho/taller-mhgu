import { memo, useDeferredValue, useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import type { Game } from '../app/use-game.ts';
import { useVisibleRows } from '../app/use-visible-rows.ts';
import { ARMOR, CATEGORIES, categoryName, plain, type CatalogItem } from '../game/catalog.ts';
import type { ThumbnailMaker } from '../viewer/thumbnails.ts';
import { Choice } from './Choice.tsx';
import { LibraryRow, rowId } from './LibraryRow.tsx';
import './Library.css';

interface Props {
  game: Game;
  selectedId: string | null;
  changedIds: ReadonlySet<string>;
  thumbnails: ThumbnailMaker | null;
  onSelect: (id: string) => void;
}

const EVERYTHING = 'all';
const WEAPONS = 'weapons';
const KINDS = [
  { id: EVERYTHING, name: 'Todo' },
  { id: WEAPONS, name: 'Armas' },
  { id: ARMOR, name: 'Armaduras' },
];
/** Alturas en píxeles. Las mismas que en `Library.css`. */
const HEADING_HEIGHT = 36;
const ROW_HEIGHT = 64;
const count = new Intl.NumberFormat('es');

type Row = { heading: string; total: number } | { item: CatalogItem; position: number };

/** `filter` es un tipo de arma, las armaduras, todas las armas o todo. */
function belongs({ category }: CatalogItem, filter: string): boolean {
  return filter === EVERYTHING || category === filter || (filter === WEAPONS && category !== ARMOR);
}

/** Cada palabra buscada tiene que ser el principio de alguna palabra del nombre. */
function matches(item: CatalogItem, words: string[]): boolean {
  return words.every((word) => ` ${item.search}`.includes(` ${word}`));
}

/** La lista con un título delante de cada tipo de arma. */
function toRows(items: CatalogItem[]): Row[] {
  return items.flatMap((item, position): Row[] => {
    if (items[position - 1]?.category === item.category) return [{ item, position }];
    const total = items.filter(({ category }) => category === item.category).length;
    return [{ heading: item.category, total }, { item, position }];
  });
}

function toOffsets(rows: Row[]): number[] {
  const offsets = [0];
  for (const row of rows) offsets.push(offsets.at(-1)! + ('item' in row ? ROW_HEIGHT : HEADING_HEIGHT));
  return offsets;
}

export const Library = memo(function Library({ game, selectedId, changedIds, thumbnails, onSelect }: Props) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(EVERYTHING);
  // Escribir va por delante, y la lista se pone al día en cuanto puede.
  const shownQuery = useDeferredValue(query);

  const items = useMemo(() => {
    const words = plain(shownQuery).split(/\s+/).filter(Boolean);
    return game.catalog.filter((item) => belongs(item, filter) && matches(item, words));
  }, [game, shownQuery, filter]);
  const rows = useMemo(() => toRows(items), [items]);
  const offsets = useMemo(() => toOffsets(rows), [rows]);
  const present = useMemo(() => new Set(game.catalog.map((item) => item.category)), [game]);
  const { list, rows: visible, onScroll } = useVisibleRows(offsets);

  // La pieza elegida siempre está a la vista, también al llegar a ella con las flechas o al volver a entrar.
  useEffect(() => {
    const at = rows.findIndex((row) => 'item' in row && row.item.id === selectedId);
    if (at < 0) return;
    const element = list.current!;
    const top = offsets[at] - HEADING_HEIGHT;
    const bottom = offsets[at + 1] - element.clientHeight;
    const isNear = element.scrollTop < top + 2 * ROW_HEIGHT && element.scrollTop > bottom - 2 * ROW_HEIGHT;
    // Con las flechas se mueve lo justo; si se llega de lejos, queda en el centro.
    if (!isNear) element.scrollTop = (top + bottom) / 2;
    else if (element.scrollTop > top) element.scrollTop = top;
    else if (element.scrollTop < bottom) element.scrollTop = bottom;
  }, [selectedId, rows, offsets, list]);

  const onKeyDown = (event: KeyboardEvent) => {
    const at = items.findIndex((item) => item.id === selectedId);
    const targets: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      PageDown: at + 8,
      PageUp: at - 8,
      Home: 0,
      End: items.length - 1,
    };
    const target = targets[event.key];
    if (target === undefined || !items.length) return;
    event.preventDefault();
    onSelect(items[Math.min(items.length - 1, Math.max(0, target))].id);
  };

  const topRow = rows[visible.top];
  const topCategory = topRow && ('item' in topRow ? topRow.item.category : topRow.heading);
  const kind = filter === EVERYTHING || filter === ARMOR ? filter : WEAPONS;
  const isSelectedDrawn = rows.slice(visible.first, visible.last + 1).some((row) => 'item' in row && row.item.id === selectedId);

  return (
    <div className="library">
      <div className="library__filters">
        <Choice legend="Qué se enseña" isLegendHidden name={`${id}-kind`} options={KINDS} value={kind} onChange={setFilter} />
        <label htmlFor={`${id}-query`} className="visually-hidden">
          Buscar por nombre
        </label>
        <input
          id={`${id}-query`}
          type="search"
          className="field"
          placeholder="Buscar por nombre"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {kind === WEAPONS && (
          <>
            <label htmlFor={`${id}-type`} className="visually-hidden">
              Tipo de arma
            </label>
            <select id={`${id}-type`} className="field" value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value={WEAPONS}>Todos los tipos</option>
              {CATEGORIES.filter((group) => group.id !== ARMOR && present.has(group.id)).map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      <div className="library__frame">
        {topCategory && (
          <div className="library__heading library__heading--top" aria-hidden="true">
            {categoryName(topCategory)} <span>{count.format(items.filter((item) => item.category === topCategory).length)}</span>
          </div>
        )}
        <div
          ref={list}
          className="library__list"
          role="listbox"
          tabIndex={0}
          aria-label="Armas y armaduras"
          aria-activedescendant={selectedId && isSelectedDrawn ? rowId(selectedId) : undefined}
          onKeyDown={onKeyDown}
          onScroll={onScroll}
        >
          <div className="library__rows" role="presentation" style={{ height: offsets.at(-1) }}>
            {rows.slice(visible.first, visible.last + 1).map((row, i) => {
              const top = offsets[visible.first + i];
              if ('heading' in row) {
                return (
                  <div key={row.heading} className="library__heading" style={{ top }} aria-hidden="true">
                    {categoryName(row.heading)} <span>{count.format(row.total)}</span>
                  </div>
                );
              }
              return (
                <LibraryRow
                  key={row.item.id}
                  item={row.item}
                  top={top}
                  position={row.position + 1}
                  total={items.length}
                  isSelected={row.item.id === selectedId}
                  isChanged={changedIds.has(row.item.id)}
                  thumbnails={thumbnails}
                  onSelect={onSelect}
                />
              );
            })}
          </div>
          {!items.length && (
            <p className="library__empty">Aquí nada se llama «{shownQuery}». Prueba con menos letras o busca en «Todo».</p>
          )}
        </div>
      </div>
    </div>
  );
});
