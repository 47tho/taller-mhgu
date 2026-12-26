import { useId, useState } from 'react';
import type { Tone } from '../skin/palette.ts';
import { colorName } from '../skin/names.ts';
import { hexToHsl, hslToHex, type Hsl } from '../skin/hsl.ts';
import { percent } from './Palette.tsx';
import { Slider } from './Slider.tsx';
import './TonePicker.css';

interface Props {
  tone: Tone;
  /** Cómo se ve ahora, en `#rrggbb`. */
  current: string;
  isChanged: boolean;
  /** `null` para volver al color del juego. */
  onChange: (color: string | null) => void;
}

const HUE_STOPS = [0, 60, 120, 180, 240, 300, 360];
const css = ({ h, s, l }: Hsl): string => `hsl(${h} ${s}% ${l}%)`;
const gradient = (...colors: Hsl[]): string => `linear-gradient(to right, ${colors.map(css).join(', ')})`;

/** Cambia un color de la paleta por otro. */
export function TonePicker({ tone, current, isChanged, onChange }: Props) {
  const id = useId();
  const [hsl, setHsl] = useState(() => hexToHsl(current));
  // El color puede cambiar desde fuera (deshacer, los ajustes generales). Si no, se conservan los controles tal como están:
  // en un gris el tono no se puede sacar del color, y la barra saltaría a 0.
  if (hslToHex(hsl) !== current) setHsl(hexToHsl(current));

  const update = (values: Partial<Hsl>) => {
    const next = { ...hsl, ...values };
    setHsl(next);
    onChange(hslToHex(next));
  };
  const name = colorName(tone.color);

  return (
    <div className="tone-picker">
      <div className="tone-picker__head">
        <h3>
          Cambiar el {name} <small>{percent(tone.share)}</small>
        </h3>
        <label htmlFor={id} className="visually-hidden">
          Color nuevo
        </label>
        <input id={id} type="color" value={current} onChange={(event) => onChange(event.target.value)} />
      </div>
      <Slider
        label="Tono"
        value={hsl.h}
        min={0}
        max={360}
        unit="°"
        track={gradient(...HUE_STOPS.map((h) => ({ h, s: Math.max(hsl.s, 45), l: 50 })))}
        onChange={(h) => update({ h, s: hsl.s < 5 ? 60 : hsl.s })}
      />
      <Slider
        label="Saturación"
        value={hsl.s}
        min={0}
        max={100}
        unit=" %"
        track={gradient({ ...hsl, s: 0 }, { ...hsl, s: 100 })}
        onChange={(s) => update({ s })}
      />
      <Slider
        label="Claridad"
        value={hsl.l}
        min={0}
        max={100}
        unit=" %"
        track={gradient({ ...hsl, l: 0 }, { ...hsl, l: 50 }, { ...hsl, l: 100 })}
        onChange={(l) => update({ l })}
      />
      <button type="button" className="button button--quiet" disabled={!isChanged} onClick={() => onChange(null)}>
        Volver al color del juego
      </button>
    </div>
  );
}
