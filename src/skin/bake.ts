import type { Picture } from '../formats/bytes.ts';
import type { ItemTexture } from '../game/item.ts';
import { Recolorer } from './color.ts';
import type { Edits, SkinEdit } from './edits.ts';
import type { Tone } from './palette.ts';

/** Lo que cuesta calcular se guarda por imagen, y se borra solo cuando la imagen deja de usarse. */
const recolorers = new WeakMap<Picture, Recolorer>();
const finished = new WeakMap<SkinEdit, Picture>();

function recolorerOf(source: Picture, palette: Tone[]): Recolorer {
  let recolorer = recolorers.get(source);
  if (!recolorer) {
    recolorer = new Recolorer(source, palette);
    recolorers.set(source, recolorer);
  }
  return recolorer;
}

/** La textura terminada: la imagen propia (o la del juego) con los cambios de color. */
export function bake(edit: SkinEdit): Picture {
  let picture = finished.get(edit);
  if (!picture) {
    picture = recolorerOf(edit.image?.picture ?? edit.texture.picture, edit.item.palette).apply(edit.change);
    finished.set(edit, picture);
  }
  return picture;
}

/** Cómo está ahora una textura, tenga cambios o no. */
export function currentPicture(edits: Edits, texture: ItemTexture): Picture {
  const edit = edits.textures.get(texture.id);
  return edit ? bake(edit) : texture.picture;
}

/** La textura con todo apagado menos un color de la paleta: enseña qué zonas de la pieza son de ese color. */
export function spotlight(edits: Edits, texture: ItemTexture, palette: Tone[], tone: number): Picture {
  const source = edits.textures.get(texture.id)?.image?.picture ?? texture.picture;
  return recolorerOf(source, palette).spotlight(currentPicture(edits, texture), tone);
}
