import './Choice.css';

interface Option {
  id: string;
  name: string;
  /** Lleva cambios: se marca con un punto. */
  isChanged?: boolean;
}

interface Props {
  legend: string;
  /** Oculta el título en pantalla (los lectores de pantalla lo siguen leyendo). */
  isLegendHidden?: boolean;
  name: string;
  options: Option[];
  value: string;
  onChange: (id: string) => void;
}

/** Elegir una opción entre pocas, todas a la vista. */
export function Choice({ legend, isLegendHidden = false, name, options, value, onChange }: Props) {
  return (
    <fieldset className="choice">
      <legend className={isLegendHidden ? 'visually-hidden' : undefined}>{legend}</legend>
      <div className="choice__options">
        {options.map((option) => (
          <label key={option.id} className="choice__option">
            <input type="radio" name={name} checked={option.id === value} onChange={() => onChange(option.id)} />
            {option.name}
            {option.isChanged && <span className="visually-hidden"> (con cambios)</span>}
            {option.isChanged && <span className="choice__mark" aria-hidden="true" />}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
