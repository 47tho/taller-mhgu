import { useId, type CSSProperties } from 'react';
import './Slider.css';

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  /** El control parte del centro: se enseña el signo y con doble clic vuelve a 0. */
  isRelative?: boolean;
  /** Cómo se lee el valor, si no es el número tal cual. */
  describe?: (value: number) => string;
  /** Fondo de la barra, para enseñar qué color hay en cada punto. */
  track?: string;
  onChange: (value: number) => void;
}

const signed = new Intl.NumberFormat('es', { signDisplay: 'exceptZero', maximumFractionDigits: 0 });
const plain = new Intl.NumberFormat('es', { maximumFractionDigits: 0 });

export function Slider({ label, value, min, max, unit = '', isRelative = false, describe, track, onChange }: Props) {
  const id = useId();
  const text = describe ? describe(value) : `${(isRelative ? signed : plain).format(value)}${unit}`;
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{text}</output>
      <input
        id={id}
        type="range"
        className={track ? 'slider__input slider__input--color' : 'slider__input'}
        style={track ? ({ '--track': track } as CSSProperties) : undefined}
        min={min}
        max={max}
        value={value}
        aria-valuetext={text}
        title={isRelative ? 'Doble clic para dejarlo como estaba' : undefined}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        onDoubleClick={isRelative ? () => onChange(0) : undefined}
      />
    </div>
  );
}
