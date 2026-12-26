import type { EditorMode, EditorView } from '../app/use-editor-view.ts';
import type { OpenedItem } from '../app/use-opened-item.ts';
import type { Skin } from '../app/use-skin.ts';
import type { Picture } from '../formats/bytes.ts';
import type { Sex } from '../game/catalog.ts';
import type { ItemTexture } from '../game/item.ts';
import { isRecolored, isReshaped } from '../skin/summary.ts';
import { BlenderPanel } from './BlenderPanel.tsx';
import { Choice } from './Choice.tsx';
import { ColorPanel } from './ColorPanel.tsx';
import { ShapePanel } from './ShapePanel.tsx';

interface Props {
  opened: OpenedItem;
  skin: Skin;
  view: EditorView;
  sex: Sex | null;
  visible: ItemTexture[];
  pictures: ReadonlyMap<string, Picture>;
  tints: ReadonlyMap<string, string>;
  factory: string;
  onView: (change: Partial<EditorView>) => void;
  onSpotlight: (tone: number | null) => void;
}

/** Los controles de la pieza abierta: su color o su forma. */
export function EditPanel({ opened, skin, view, sex, visible, pictures, tints, factory, onView, onSpotlight }: Props) {
  const { edits } = skin;
  return (
    <>
      <Choice
        legend="Qué retocas"
        isLegendHidden
        name="mode"
        value={view.mode}
        options={[
          { id: 'color', name: 'Color', isChanged: isRecolored(edits, opened.item.id) },
          { id: 'shape', name: 'Forma', isChanged: isReshaped(edits, opened.item.id) },
        ]}
        onChange={(mode) => onView({ mode: mode as EditorMode })}
      />
      {view.mode === 'color' ? (
        <ColorPanel
          opened={opened}
          skin={skin}
          view={view}
          visible={visible}
          pictures={pictures}
          factory={factory}
          onView={onView}
          onSpotlight={onSpotlight}
        />
      ) : (
        <>
          <ShapePanel opened={opened} skin={skin} view={view} sex={sex} onView={onView} />
          <BlenderPanel key={opened.item.id} opened={opened} skin={skin} sex={sex} pictures={pictures} tints={tints} onView={onView} />
        </>
      )}
    </>
  );
}
