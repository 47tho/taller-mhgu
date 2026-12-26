import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ColorPanel } from '../components/ColorPanel.tsx';
import { Library } from '../components/Library.tsx';
import { LibraryDialog } from '../components/LibraryDialog.tsx';
import { ModBar } from '../components/ModBar.tsx';
import { ModDialog } from '../components/ModDialog.tsx';
import { SourcePanel } from '../components/SourcePanel.tsx';
import { StageView } from '../components/StageView.tsx';
import type { Picture } from '../formats/bytes.ts';
import type { Sex } from '../game/catalog.ts';
import { factoryPigment, NO_PIGMENT } from '../game/pigments.ts';
import { currentPicture, spotlight } from '../skin/bake.ts';
import { nearestTone } from '../skin/palette.ts';
import { editedItems } from '../skin/summary.ts';
import { ThumbnailMaker } from '../viewer/thumbnails.ts';
import type { Hit } from '../viewer/stage.ts';
import { useEditorView, WHOLE } from './use-editor-view.ts';
import { useGame, type Game } from './use-game.ts';
import { useMediaQuery } from './use-media-query.ts';
import { useOpenedItem } from './use-opened-item.ts';
import { useSelectedId } from './use-selected-id.ts';
import { useSkin } from './use-skin.ts';
import './App.css';

function useThumbnails(game: Game | null): ThumbnailMaker | null {
  const [maker, setMaker] = useState<ThumbnailMaker | null>(null);
  useEffect(() => {
    if (!game) return;
    const created = new ThumbnailMaker(game.openArc);
    setMaker(created);
    return () => created.close();
  }, [game]);
  return maker;
}

export function App() {
  const state = useGame();
  const { game } = state;
  const skin = useSkin(game?.isDemo ?? true);
  const [selectedId, select] = useSelectedId(game);
  const { opened, isLoading, error } = useOpenedItem(game, selectedId);
  const [view, updateView] = useEditorView(opened);
  const thumbnails = useThumbnails(game);
  const [wantedSex, setSex] = useState<Sex>('m');
  const [isComparing, setIsComparing] = useState(false);
  const [spotlit, setSpotlit] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isModOpen, setIsModOpen] = useState(false);
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const isWide = useMediaQuery('(min-width: 1100px)');

  // Al abrir otro juego, los cambios hechos sobre el anterior ya no valen.
  const { startOver } = skin;
  useEffect(() => startOver(), [game, startOver]);
  useEffect(() => {
    setNotice(null);
    if (opened) document.title = `${opened.item.title} · Taller de skins`;
  }, [opened]);

  const sex = opened?.sexes.length ? (opened.sexes.includes(wantedSex) ? wantedSex : opened.sexes[0]) : null;
  const visible = useMemo(
    () => (opened ? opened.loaded.textures.filter((texture) => texture.sex === sex) : []),
    [opened, sex],
  );
  // Mover un control va por delante; las texturas se recalculan en cuanto hay un hueco.
  const edits = useDeferredValue(skin.edits);
  const pictures = useMemo(() => {
    const palette = opened?.edited.palette ?? [];
    return new Map<string, Picture>(
      visible.map((texture) => {
        if (isComparing) return [texture.id, texture.picture];
        if (spotlit === null || !palette[spotlit]) return [texture.id, currentPicture(edits, texture)];
        return [texture.id, spotlight(edits, texture, palette, spotlit)];
      }),
    );
  }, [opened, visible, edits, isComparing, spotlit]);
  const factory = opened ? factoryPigment(opened.item, sex) : NO_PIGMENT;
  const pigment = view.pigment ?? factory;
  const { untinted } = edits;
  const tints = useMemo(() => {
    const files = (opened?.loaded.tinted ?? []).filter(({ id }) => isComparing || !untinted.has(id));
    return new Map(files.map(({ id }) => [id, pigment]));
  }, [opened, untinted, isComparing, pigment]);
  // Mientras se mueve un control cambian los valores, pero no la lista de piezas cambiadas: así la biblioteca no se repasa.
  const changedKey = editedItems(skin.edits)
    .map(({ id }) => id)
    .join(' ');
  const changedIds = useMemo(() => new Set(changedKey.split(' ')), [changedKey]);

  const pick = useCallback(
    ({ texture, x, y, isTinted }: Hit) => {
      if (!opened) return;
      if (!texture.editable) {
        setNotice('Esa parte no se puede cambiar: su textura la usan muchas otras piezas.');
        return;
      }
      setNotice(isTinted ? 'Esa parte la tiñe el pigmento. Para que mande tu color, marca «Que el juego no la tiña».' : null);
      const { data, width } = texture.picture;
      const at = (y * width + x) * 4;
      const tone = nearestTone(opened.edited.palette, data[at], data[at + 1], data[at + 2]);
      const piece = opened.pieces.find(({ textures }) => textures.includes(texture));
      // Si se estaba cambiando una sola pieza, el clic pasa a la que se ha pulsado.
      updateView(view.scope === WHOLE || !piece ? { tone } : { tone, scope: piece.id });
    },
    [opened, updateView, view.scope],
  );

  const library = game && (
    <>
      <Library game={game} selectedId={selectedId} changedIds={changedIds} thumbnails={thumbnails} onSelect={select} />
      <SourcePanel state={state} hasUnsaved={skin.hasUnsaved} />
    </>
  );

  return (
    <div className="app">
      <header className="app__bar">
        <h1>
          Taller de skins <small>Monster Hunter Generations Ultimate</small>
        </h1>
        {!isWide && (
          <button type="button" className="button" disabled={!game} onClick={() => setIsLibraryOpen(true)}>
            Elegir pieza
          </button>
        )}
      </header>
      {isWide && <aside className="app__library">{library}</aside>}

      <StageView
        opened={opened}
        isLoading={isLoading || (state.isLoading && !game)}
        error={error}
        sex={sex}
        pictures={pictures}
        tints={tints}
        isComparing={isComparing}
        canCompare={opened !== null && changedIds.has(opened.item.id)}
        notice={notice}
        onSex={setSex}
        onCompare={setIsComparing}
        onPick={pick}
      />

      <aside className="app__panel" aria-label="Cambios">
        <div className="app__controls">
          {opened && (
            <ColorPanel
              opened={opened}
              skin={skin}
              view={view}
              visible={visible}
              pictures={pictures}
              factory={factory}
              onView={updateView}
              onSpotlight={setSpotlit}
            />
          )}
        </div>
        <ModBar skin={skin} onOpen={() => setIsModOpen(true)} />
      </aside>

      {!isWide && isLibraryOpen && <LibraryDialog onClose={() => setIsLibraryOpen(false)}>{library}</LibraryDialog>}
      {isModOpen && (
        <ModDialog
          edits={skin.edits}
          isDemo={game?.isDemo ?? false}
          onRemove={(itemId) => skin.edit({ type: 'remove-item', itemId })}
          onDownloaded={skin.markSaved}
          onClose={() => setIsModOpen(false)}
        />
      )}
    </div>
  );
}
