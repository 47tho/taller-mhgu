import { changedTone, type ColorChange } from '../skin/color.ts';
import { toHex } from '../skin/lab.ts';
import { colorName } from '../skin/names.ts';
import type { Tone } from '../skin/palette.ts';
import './Palette.css';

interface Props {
  palette: Tone[];
  change: ColorChange;
  selected: number | null;
  onSelect: (tone: number) => void;
  /** Al pasar por una muestra se señala en el modelo dónde está ese color. */
  onSpotlight: (tone: number | null) => void;
}

export const percent = (share: number): string => `${Math.max(1, Math.round(share * 100))} %`;

/** Los colores de la pieza, a su tamaño: el que más superficie ocupa tiene la muestra más ancha. */
export function Palette({ palette, change, selected, onSelect, onSpotlight }: Props) {
  return (
    <fieldset className="palette">
      <legend>Colores de la pieza</legend>
      <div className="palette__bar" onPointerLeave={() => onSpotlight(null)}>
        {palette.map((tone, i) => {
          const now = changedTone(tone, i, change);
          const isChanged = toHex(now) !== tone.hex;
          return (
            // La raíz reparte el ancho sin que un color pequeño quede imposible de pulsar.
            <label key={tone.hex} className="swatch" style={{ flexGrow: Math.sqrt(tone.share) }}>
              <input
                type="radio"
                name="tone"
                checked={i === selected}
                onChange={() => onSelect(i)}
                onPointerEnter={(event) => event.pointerType === 'mouse' && onSpotlight(i)}
              />
              <span className="swatch__now" style={{ background: toHex(now) }} />
              {isChanged && <span className="swatch__before" style={{ background: tone.hex }} />}
              <span className="visually-hidden">
                {colorName(tone.color)}, {percent(tone.share)}
                {isChanged && `, cambiado por ${colorName(now)}`}
              </span>
            </label>
          );
        })}
      </div>
      <p className="hint">Elige uno aquí o haz clic en el modelo.</p>
    </fieldset>
  );
}
