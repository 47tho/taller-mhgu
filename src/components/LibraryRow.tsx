import { memo, useEffect, useState } from 'react';
import { categoryName, type CatalogItem } from '../game/catalog.ts';
import type { ThumbnailMaker } from '../viewer/thumbnails.ts';

interface Props {
  item: CatalogItem;
  /** Distancia al principio de la lista, en píxeles. */
  top: number;
  /** Puesto en la lista y cuántas hay, para los lectores de pantalla. */
  position: number;
  total: number;
  isSelected: boolean;
  isChanged: boolean;
  thumbnails: ThumbnailMaker | null;
  onSelect: (id: string) => void;
}

export const rowId = (id: string): string => `row-${id}`;

/** Una fila de la biblioteca. Solo existe mientras se ve, así que al aparecer pide su miniatura y al irse la retira. */
export const LibraryRow = memo(function LibraryRow(props: Props) {
  const { item, top, position, total, isSelected, isChanged, thumbnails, onSelect } = props;
  const [url, setUrl] = useState(() => thumbnails?.get(item.id) ?? null);

  useEffect(() => {
    if (!thumbnails) return;
    const known = thumbnails.get(item.id);
    setUrl(known);
    if (!known) return thumbnails.request(item, setUrl);
  }, [item, thumbnails]);

  return (
    <div
      id={rowId(item.id)}
      role="option"
      aria-selected={isSelected}
      aria-posinset={position}
      aria-setsize={total}
      className="library__row"
      style={{ top }}
      onClick={() => onSelect(item.id)}
    >
      <span className="library__thumbnail">{url && <img src={url} alt="" width={84} height={56} />}</span>
      <span className="library__names">
        <strong>{item.title}</strong>
        <span className="visually-hidden">, {categoryName(item.category)}</span>
        {isChanged ? (
          <small className="library__changed">Con cambios</small>
        ) : (
          item.otherNames.length > 0 && <small>{item.otherNames.join(' · ')}</small>
        )}
      </span>
    </div>
  );
});
