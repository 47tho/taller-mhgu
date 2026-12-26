import type { ColorChange } from '../skin/color.ts';
import { Slider } from './Slider.tsx';

type Values = Omit<ColorChange, 'tones'>;

interface Props {
  change: ColorChange;
  onChange: (values: Partial<Values>) => void;
}

const CONTROLS: { key: keyof Values; label: string; limit: number; unit?: string }[] = [
  { key: 'hue', label: 'Girar el tono', limit: 180, unit: '°' },
  { key: 'saturation', label: 'Saturación', limit: 100 },
  { key: 'light', label: 'Claridad', limit: 100 },
  { key: 'contrast', label: 'Contraste', limit: 100 },
];

/** Ajustes para toda la pieza de una vez. */
export function AdjustAll({ change, onChange }: Props) {
  return (
    <section className="group">
      <h3>Todos los colores a la vez</h3>
      {CONTROLS.map(({ key, label, limit, unit }) => (
        <Slider
          key={key}
          label={label}
          value={change[key]}
          min={-limit}
          max={limit}
          unit={unit}
          isRelative
          onChange={(value) => onChange({ [key]: value })}
        />
      ))}
    </section>
  );
}
