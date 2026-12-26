import { useEffect, useRef, useState } from 'react';
import type { OpenedItem } from '../app/use-opened-item.ts';
import type { Preview } from '../app/use-preview.ts';
import { ARMOR, categoryName, type Sex } from '../game/catalog.ts';
import { Stage, type Hit } from '../viewer/stage.ts';
import { Choice } from './Choice.tsx';
import './StageView.css';

interface Props {
  opened: OpenedItem | null;
  isLoading: boolean;
  error: string | null;
  sex: Sex | null;
  preview: Preview;
  isComparing: boolean;
  canCompare: boolean;
  /** Aviso pasajero, por ejemplo al pulsar en algo que no se puede cambiar. */
  notice: string | null;
  onSex: (sex: Sex) => void;
  onCompare: (isComparing: boolean) => void;
  onPick: (hit: Hit) => void;
}

const SEXES: { id: Sex; name: string }[] = [
  { id: 'm', name: 'Hombre' },
  { id: 'f', name: 'Mujer' },
];

/** Por debajo de este ancho, el título y los botones cruzan el visor de lado a lado y taparían el modelo. */
const NARROW = 640;

/** El visor 3D con el nombre de la pieza y sus botones encima. */
export function StageView(props: Props) {
  const { opened, isLoading, error, sex, preview, isComparing, canCompare, notice, onSex, onCompare, onPick } = props;
  const { pictures, tints, shapes, selection } = preview;
  const canvas = useRef<HTMLCanvasElement>(null);
  const title = useRef<HTMLElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [isBroken, setIsBroken] = useState(false);

  useEffect(() => {
    const element = canvas.current!;
    let created: Stage;
    try {
      created = new Stage(element);
    } catch {
      setIsBroken(true);
      return;
    }
    stage.current = created;
    // El gris del fondo sale de la hoja de estilos, y cambia con el modo claro u oscuro del sistema.
    const paint = () => created.setBackground(getComputedStyle(element).backgroundColor);
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    paint();
    scheme.addEventListener('change', paint);
    return () => {
      scheme.removeEventListener('change', paint);
      created.dispose();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    const [view, top, bottom] = [canvas.current!, title.current!, tools.current!];
    const resizes = new ResizeObserver(() => {
      if (view.clientWidth >= NARROW) stage.current?.setCovered(0, 0);
      else stage.current?.setCovered(top.offsetTop + top.offsetHeight, view.clientHeight - bottom.offsetTop);
    });
    for (const element of [view, top, bottom]) resizes.observe(element);
    return () => resizes.disconnect();
  }, []);

  useEffect(() => {
    if (opened) stage.current?.show(opened.loaded.models, opened.item.category === ARMOR ? 'armor' : 'weapon', opened.item.id);
  }, [opened]);

  useEffect(() => {
    stage.current?.filter((model) => model.sex === sex);
  }, [opened, sex]);

  useEffect(() => {
    stage.current?.setPictures(pictures);
  }, [opened, pictures]);

  useEffect(() => {
    stage.current?.setTints(tints);
  }, [opened, tints]);

  useEffect(() => {
    stage.current?.setShapes(shapes);
  }, [opened, shapes]);

  useEffect(() => {
    stage.current?.setSelection(selection);
  }, [opened, selection]);

  useEffect(() => {
    if (stage.current) stage.current.onPick = onPick;
  }, [onPick]);

  const item = opened?.item;
  return (
    <main className="stage" aria-busy={isLoading}>
      <canvas
        ref={canvas}
        className="stage__canvas"
        role="application"
        tabIndex={0}
        aria-label={item ? `Vista 3D de ${item.title}` : 'Vista 3D'}
        aria-describedby="stage-help"
      />
      <header ref={title} className="stage__title">
        {item && (
          <>
            <h2>{item.title}</h2>
            <p>{[categoryName(item.category), ...item.otherNames].join(' · ')}</p>
          </>
        )}
      </header>

      <div ref={tools} className="stage__tools">
        {opened && opened.sexes.length > 1 && (
          <Choice legend="Cuerpo" isLegendHidden name="sex" options={SEXES} value={sex ?? 'm'} onChange={(id) => onSex(id as Sex)} />
        )}
        <button
          type="button"
          className="button"
          aria-pressed={isComparing}
          disabled={!canCompare}
          onClick={() => onCompare(!isComparing)}
        >
          Ver original
        </button>
        <button type="button" className="button" disabled={!item} onClick={() => stage.current?.resetView()}>
          Centrar
        </button>
      </div>

      <p id="stage-help" className={notice ? 'visually-hidden' : 'stage__help'}>
        Arrastra para girar y usa la rueda para acercarte. Con el teclado: flechas, + y −.
      </p>
      <p className="stage__notice" role="status">
        {notice}
      </p>

      {isLoading && <p className="stage__message stage__message--late">Abriendo…</p>}
      {error && (
        <p className="stage__message" role="alert">
          {error}
        </p>
      )}
      {isBroken && (
        <p className="stage__message" role="alert">
          Este navegador no puede enseñar 3D porque tiene WebGL apagado. Puedes cambiar los colores igualmente: la textura se ve
          en «Tu propio dibujo».
        </p>
      )}
    </main>
  );
}
