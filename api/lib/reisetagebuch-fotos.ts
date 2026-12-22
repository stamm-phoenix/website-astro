import { randomInt } from 'node:crypto';
import { deleteBlob, deleteBlobs, getBlob, putBlob } from './blob-storage';
import type { ReiseFotoGroesse, ReiseFotoTyp } from './reisetagebuch-model';

/**
 * The files of the photos of the Reisetagebuch in Blob Storage, one folder per photo:
 * `reise/<tagebuch>/<datei>/original.<jpg|png|webp>` as uploaded (with the camera data, for
 * exports and photo books), `gross.webp` (2048 px) and `klein.webp` (640 px) for the pages.
 * The scaled versions are encoded anew, which drops the camera data and applies the rotation.
 */

const GROSS = 2048;
const KLEIN = 640;
// The upload accepts at most 30 MB; more pixels than a 100 MP camera makes is a decompression bomb
const MAX_INPUT_PIXELS = 12_000 * 12_000;

const CONTENT_TYPES: Record<ReiseFotoTyp, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};

/** The type a stored original is served with. */
export function reiseContentType(typ: ReiseFotoTyp): string {
  return CONTENT_TYPES[typ];
}

/** The format of an uploaded file from its first bytes; `heic` and others are refused. */
export function erkenneFotoTyp(bytes: Uint8Array): ReiseFotoTyp | 'heic' | undefined {
  if (bytes.length < 12) return undefined;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a
  ) {
    return 'png';
  }
  const text = (from: number, to: number): string =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  if (text(4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|mif1|msf1|heim|heis)$/.test(text(8, 12))) {
    return 'heic';
  }
  return undefined;
}

/** A new folder name per photo: the time and a random part, so uploads never collide. */
export function neueFotoDatei(): string {
  return `f${Date.now()}${String(randomInt(1_000_000_000)).padStart(9, '0')}`;
}

function ordner(tagebuchId: number, datei: string): string {
  return `reise/${tagebuchId}/${datei}/`;
}

export function reiseFotoBlobName(
  tagebuchId: number,
  datei: string,
  groesse: ReiseFotoGroesse,
  typ: ReiseFotoTyp
): string {
  return `${ordner(tagebuchId, datei)}${groesse === 'original' ? `original.${typ}` : `${groesse}.webp`}`;
}

export interface GespeichertesFoto {
  breite: number;
  hoehe: number;
}

/**
 * Stores the original and its scaled versions. Returns the size as shown (after the rotation
 * of the camera), or `undefined` if the file is no image sharp can read. On a failure the files
 * already written are deleted again.
 */
export async function speichereReiseFoto(
  tagebuchId: number,
  datei: string,
  typ: ReiseFotoTyp,
  bytes: Uint8Array
): Promise<GespeichertesFoto | undefined> {
  const { default: sharp } = await import('sharp');
  let breite: number;
  let hoehe: number;
  let gross: Buffer;
  let klein: Buffer;
  try {
    const bild = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();
    const scale = (edge: number) =>
      bild
        .clone()
        .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
    const grossErgebnis = await scale(GROSS);
    gross = grossErgebnis.data;
    breite = grossErgebnis.info.width;
    hoehe = grossErgebnis.info.height;
    klein = (await scale(KLEIN)).data;
  } catch {
    return undefined;
  }
  const geschrieben: string[] = [];
  const schreibe = async (groesse: ReiseFotoGroesse, data: Uint8Array, type: string) => {
    const name = reiseFotoBlobName(tagebuchId, datei, groesse, typ);
    geschrieben.push(name);
    await putBlob(name, data, type);
  };
  const ergebnisse = await Promise.allSettled([
    schreibe('original', bytes, CONTENT_TYPES[typ]),
    schreibe('gross', gross, 'image/webp'),
    schreibe('klein', klein, 'image/webp'),
  ]);
  const fehler = ergebnisse.find((ergebnis) => ergebnis.status === 'rejected');
  if (fehler) {
    // Only now, when no write can still arrive after its deletion
    await Promise.allSettled(geschrieben.map((name) => deleteBlob(name)));
    throw fehler.reason;
  }
  return { breite, hoehe };
}

/** The file of a photo in one size with its type, or `undefined` if it is missing. */
export async function leseReiseFoto(
  tagebuchId: number,
  datei: string,
  typ: ReiseFotoTyp,
  groesse: ReiseFotoGroesse
): Promise<{ bytes: Buffer; contentType: string } | undefined> {
  const bytes = await getBlob(reiseFotoBlobName(tagebuchId, datei, groesse, typ));
  if (!bytes) return undefined;
  return { bytes, contentType: groesse === 'original' ? CONTENT_TYPES[typ] : 'image/webp' };
}

export async function loescheReiseFoto(tagebuchId: number, datei: string): Promise<void> {
  await deleteBlobs(ordner(tagebuchId, datei));
}

export async function loescheReiseTagebuchFotos(tagebuchId: number): Promise<void> {
  await deleteBlobs(`reise/${tagebuchId}/`);
}
