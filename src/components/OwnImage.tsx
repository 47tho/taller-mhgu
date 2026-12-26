import { useEffect, useRef, useState } from 'react';
import type { Picture } from '../formats/bytes.ts';
import type { ItemTexture } from '../game/item.ts';
import type { OwnImage as Image } from '../skin/edits.ts';
import { download, pictureToPng, placeImage } from '../skin/images.ts';
import { messageOf } from '../app/use-game.ts';
import './OwnImage.css';

interface Props {
  texture: ItemTexture;
  /** La textura como está ahora, con los cambios puestos. */
  picture: Picture;
  image: Image | null;
  onChange: (image: Image | null) => void;
}

const fileNameOf = (texture: ItemTexture): string => `${texture.id.split('\\').at(-1)}.png`;

/** Descargar la textura para pintarla en otro programa, y poner la imagen de vuelta. */
export function OwnImage({ texture, picture, image, onChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // El canal de transparencia guarda el brillo: se enseña opaca, como se ve en el juego.
    const pixels = new ImageData(picture.data.slice(), picture.width, picture.height);
    for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = 255;
    canvas.current?.getContext('2d')?.putImageData(pixels, 0, 0);
  }, [picture]);

  const place = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      onChange(await placeImage(file, texture.picture));
    } catch (failure) {
      setError(messageOf(failure));
    }
  };

  return (
    <div className="own-image">
      <canvas
        ref={canvas}
        width={picture.width}
        height={picture.height}
        className="own-image__preview"
        role="img"
        aria-label="La textura extendida, como la guarda el juego"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void place(event.dataTransfer.files[0]);
        }}
      />
      <div className="own-image__actions">
        <p className="hint">
          {image ? `Dibujo puesto: ${image.fileName}` : `${picture.width} × ${picture.height} píxeles`}
        </p>
        <button
          type="button"
          className="button"
          onClick={async () => download(await pictureToPng(picture), fileNameOf(texture))}
        >
          Descargar textura
        </button>
        <button type="button" className="button" onClick={() => input.current?.click()}>
          {image ? 'Cambiar el dibujo' : 'Poner mi dibujo'}
        </button>
        {image && (
          <button type="button" className="button button--quiet" onClick={() => onChange(null)}>
            Quitar el dibujo
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            void place(event.target.files?.[0]);
            // Vacío, para poder elegir otra vez el mismo archivo después de retocarlo.
            event.target.value = '';
          }}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
