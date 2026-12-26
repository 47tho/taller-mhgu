// Paso entre las texturas y los archivos de imagen de la persona. Usa el lienzo del navegador.
import type { Picture } from '../formats/bytes.ts';
import type { OwnImage } from './edits.ts';

function canvasOf({ width, height, data }: Picture): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  // Se pinta sin transparencia: en el juego ese canal guarda el brillo, y en una imagen normal parecerían huecos.
  const opaque = new ImageData(data.slice(), width, height);
  for (let i = 3; i < opaque.data.length; i += 4) opaque.data[i] = 255;
  context.putImageData(opaque, 0, 0);
  return { canvas, context };
}

export function pictureToPng(picture: Picture): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvasOf(picture).canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo crear el PNG.'))));
  });
}

/**
 * Pone la imagen de la persona encima de la textura, estirada a su tamaño. Donde la imagen es transparente se sigue
 * viendo la del juego, así que vale tanto un dibujo completo como un logo suelto sobre fondo transparente.
 */
export async function placeImage(file: File, texture: Picture): Promise<OwnImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`«${file.name}» no es una imagen que el navegador sepa abrir. Prueba con PNG o JPG.`);
  }
  const { context } = canvasOf(texture);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, texture.width, texture.height);
  bitmap.close();
  const { data } = context.getImageData(0, 0, texture.width, texture.height);
  for (let i = 3; i < data.length; i += 4) data[i] = texture.data[i];
  return { fileName: file.name, picture: { width: texture.width, height: texture.height, data: new Uint8ClampedArray(data) } };
}

export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // El navegador necesita un momento para empezar la descarga antes de soltar el archivo.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
