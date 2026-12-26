import { useEffect, useRef } from 'react';
import { PIGMENTS } from '../game/pigments.ts';
import { fromHex } from '../skin/lab.ts';
import { colorName } from '../skin/names.ts';
import './Palette.css';
import './PigmentPicker.css';

interface Props {
  /** El elegido para ver la armadura, o `null` si es el de fábrica. */
  pigment: string | null;
  factory: string;
  /** Cuántas de las partes que tiñe el juego se quedan sin teñir en el mod. */
  untinted: 'none' | 'some' | 'all';
  onPigment: (pigment: string | null) => void;
  onTint: (isTinted: boolean) => void;
}

/** El tono de armadura del juego: probar cómo queda con cada uno, o hacer que no la tiña. */
export function PigmentPicker({ pigment, factory, untinted, onPigment, onTint }: Props) {
  const checkbox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    checkbox.current!.indeterminate = untinted === 'some';
  }, [untinted]);

  const options = [
    { name: `De fábrica (${factory === '#ffffff' ? 'sin teñir' : colorName(fromHex(factory))})`, color: factory, value: null },
    ...PIGMENTS.map(({ name, color }) => ({ name, color, value: color })),
  ];
  const selected = options.find(({ value }) => value === pigment);

  return (
    <section className="group">
      <h3>
        Pigmento <small>{untinted === 'all' ? 'Sin teñir' : (selected?.name ?? 'Otro tono')}</small>
      </h3>
      <p className="hint">El juego tiñe algunas partes con el tono que elijas en casa, en «Cambiar tono armad.». Pruébalo aquí:</p>
      <fieldset className="pigments" disabled={untinted === 'all'}>
        <legend className="visually-hidden">Tono de la armadura</legend>
        {options.map(({ name, color, value }) => (
          <label key={name} className="swatch" title={name}>
            <input type="radio" name="pigment" checked={value === pigment} onChange={() => onPigment(value)} />
            <span className="swatch__now" style={{ background: color }} />
            <span className="visually-hidden">{name}</span>
          </label>
        ))}
        <label className={`swatch pigments__own${selected ? '' : ' pigments__own--selected'}`} title="Otro tono">
          <input type="color" value={pigment ?? factory} onChange={(event) => onPigment(event.target.value)} />
          <span className="swatch__now" style={{ background: selected ? undefined : (pigment ?? undefined) }} />
          <span className="visually-hidden">Otro tono</span>
        </label>
      </fieldset>
      <label className="check">
        <input ref={checkbox} type="checkbox" checked={untinted === 'all'} onChange={(event) => onTint(!event.target.checked)} />
        <span>
          Que el juego no la tiña <small>Se verán siempre tus colores, elijas el tono que elijas en casa.</small>
        </span>
      </label>
    </section>
  );
}
