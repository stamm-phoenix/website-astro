import { sendApi } from './api';
import { exifAngaben, type FotoAngaben } from './reisetagebuch';
import { REISE_FOTO_MAX_BYTES, type ReiseFoto } from '../../../api/lib/reisetagebuch-model';

/** Reading the camera data and uploading a photo of the Reisetagebuch, in the browser. */

const OHNE_ANGABEN: FotoAngaben = { aufgenommenAm: null, lat: null, lon: null };

/** Time and position from the camera data; nothing if the file has none or cannot be read. */
export async function leseFotoAngaben(file: File): Promise<FotoAngaben> {
  try {
    const { default: exifr } = await import('exifr');
    const exif: unknown = await exifr.parse(file, {
      tiff: true,
      exif: true,
      gps: true,
      ifd1: false,
      interop: false,
      xmp: false,
      icc: false,
      iptc: false,
      jfif: false,
      ihdr: false,
    });
    return exifAngaben(exif);
  } catch {
    return OHNE_ANGABEN;
  }
}

function istHeic(file: File): boolean {
  return /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/**
 * HEIC photos (iPhone) are turned into a JPEG where the browser can show them (Safari); the
 * camera data was read before. Elsewhere the file goes as it is and the API explains.
 */
async function alsHochladbar(file: File): Promise<Blob> {
  if (!istHeic(file)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    bitmap.close();
    const jpeg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.92)
    );
    return jpeg ?? file;
  } catch {
    return file;
  }
}

export class FotoZuGross extends Error {
  constructor() {
    super('Das Foto ist zu groß (höchstens 30 MB).');
    this.name = 'FotoZuGross';
  }
}

/** Uploads one photo; it belongs to no post until the post is saved with it. */
export async function ladeReiseFotoHoch(
  tagebuchId: number,
  file: File,
  angaben: FotoAngaben,
  signal?: AbortSignal
): Promise<ReiseFoto> {
  const blob = await alsHochladbar(file);
  if (blob.size > REISE_FOTO_MAX_BYTES) throw new FotoZuGross();
  const query = new URLSearchParams({ name: file.name.replace(/\.hei[cf]$/i, '.jpg') });
  if (angaben.aufgenommenAm) query.set('aufgenommen', angaben.aufgenommenAm);
  if (angaben.lat !== null && angaben.lon !== null) {
    query.set('lat', String(angaben.lat));
    query.set('lon', String(angaben.lon));
  }
  return sendApi<ReiseFoto>('POST', `/intern/reisetagebuch/${tagebuchId}/fotos?${query}`, blob, {
    signal,
  });
}
