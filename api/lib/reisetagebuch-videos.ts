import type { HttpResponseInit } from '@azure/functions';
import type { Sharp } from 'sharp';
import {
  blobSize,
  commitStagedBlob,
  deleteBlobs,
  listStagedParts,
  openBlobPart,
  putBlob,
  stageBlobPart,
} from './blob-storage';
import { neueFotoDatei, reiseContentType, reiseFotoBlobName } from './reisetagebuch-fotos';
import {
  REISE_VIDEO_MAX_BYTES,
  REISE_VIDEO_TEIL_BYTES,
  type ReiseVideoTyp,
} from './reisetagebuch-model';

/**
 * Videos of the Reisetagebuch (docs/reisetagebuch.md). They are uploaded in parts of
 * `REISE_VIDEO_TEIL_BYTES` into `reise/<tagebuch>/<datei>/original.<typ>`, stored as uploaded
 * (nothing is converted), and played in parts (`Range`), which Safari needs and which keeps each
 * answer short. The still image the browser takes from the video becomes `gross.webp` and
 * `klein.webp`, like the scaled versions of a photo.
 */

const MAX_TEILE = Math.ceil(REISE_VIDEO_MAX_BYTES / REISE_VIDEO_TEIL_BYTES);
/** Most bytes of one answer when playing; the browser asks for the next part itself. */
const ABSCHNITT_BYTES = 8 * 1024 * 1024;
const GROSS = 2048;
const KLEIN = 640;
const MAX_INPUT_PIXELS = 12_000 * 12_000;

const ISO_BOXEN = new Set(['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot']);

/** Whether the first bytes fit the announced type, to refuse a wrong file at its first part. */
export function passtZuVideoTyp(bytes: Uint8Array, typ: ReiseVideoTyp): boolean {
  return erkenneVideoTyp(bytes) === (typ === 'webm' ? 'webm' : 'iso');
}

/** The ID of an upload: the folder of the video and its type, `f<digits>.<typ>`. */
const UPLOAD = /^(f\d{10,25})\.(mp4|mov|webm)$/;

export interface VideoUpload {
  datei: string;
  typ: ReiseVideoTyp;
}

export function neuerVideoUpload(typ: ReiseVideoTyp): string {
  return `${neueFotoDatei()}.${typ}`;
}

export function leseVideoUpload(id: string): VideoUpload | undefined {
  const match = UPLOAD.exec(id);
  return match ? { datei: match[1], typ: match[2] as ReiseVideoTyp } : undefined;
}

function videoBlob(tagebuchId: number, upload: VideoUpload): string {
  return reiseFotoBlobName(tagebuchId, upload.datei, 'original', upload.typ);
}

export function istVideoTeil(index: number, bytes: number): boolean {
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < MAX_TEILE &&
    bytes > 0 &&
    bytes <= REISE_VIDEO_TEIL_BYTES
  );
}

export async function speichereVideoTeil(
  tagebuchId: number,
  upload: VideoUpload,
  index: number,
  bytes: Uint8Array
): Promise<void> {
  await stageBlobPart(videoBlob(tagebuchId, upload), index, bytes);
}

/** The container of a video from its first bytes: ISO media (MP4, MOV) or WebM. */
export function erkenneVideoTyp(bytes: Uint8Array): 'iso' | 'webm' | undefined {
  // MP4 starts with ftyp; older QuickTime files also with moov, mdat, wide, free, skip or pnot
  if (bytes.length >= 12 && ISO_BOXEN.has(String.fromCharCode(...bytes.subarray(4, 8)))) {
    return 'iso';
  }
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)
    return 'webm';
  return undefined;
}

export type VideoAbschluss =
  | { status: 'fertig'; breite: number; hoehe: number }
  /** Parts are missing, too large or were used already: upload the video again. */
  | { status: 'unvollstaendig' }
  /** The file is no video of the announced type; it is deleted. */
  | { status: 'kein-video' };

async function lies(stream: NodeJS.ReadableStream): Promise<Uint8Array> {
  const teile: Buffer[] = [];
  for await (const teil of stream) teile.push(Buffer.from(teil as Uint8Array));
  return new Uint8Array(Buffer.concat(teile));
}

/** Puts the parts together and makes the still images; `bytes` is the size the browser sent. */
export async function schliesseVideoAb(
  tagebuchId: number,
  upload: VideoUpload,
  bytes: number,
  standbild: Uint8Array | undefined
): Promise<VideoAbschluss> {
  const name = videoBlob(tagebuchId, upload);
  const teile = await listStagedParts(name);
  const summe = teile.reduce((total, teil) => total + teil.size, 0);
  const vollstaendig =
    teile.length > 0 &&
    summe === bytes &&
    summe <= REISE_VIDEO_MAX_BYTES &&
    teile.every(
      (teil, index) =>
        teil.index === index &&
        (index === teile.length - 1
          ? teil.size <= REISE_VIDEO_TEIL_BYTES
          : teil.size === REISE_VIDEO_TEIL_BYTES)
    );
  if (!vollstaendig) return { status: 'unvollstaendig' };
  if (!(await commitStagedBlob(name, teile.length, reiseContentType(upload.typ)))) {
    return { status: 'unvollstaendig' };
  }
  const ordner = `reise/${tagebuchId}/${upload.datei}/`;
  try {
    const kopf = await openBlobPart(name, 0, 16);
    const art = kopf ? erkenneVideoTyp(await lies(kopf.stream)) : undefined;
    if (art !== (upload.typ === 'webm' ? 'webm' : 'iso')) {
      await deleteBlobs(ordner);
      return { status: 'kein-video' };
    }
    const groesse = await speichereStandbild(tagebuchId, upload.datei, standbild);
    return { status: 'fertig', ...groesse };
  } catch (error: unknown) {
    // Without a row nothing would ever delete the committed video
    await deleteBlobs(ordner).catch(() => undefined);
    throw error;
  }
}

/**
 * The still image in two sizes; without one (the browser could not play the video) a plain dark
 * picture stands in.
 */
async function speichereStandbild(
  tagebuchId: number,
  datei: string,
  standbild: Uint8Array | undefined
): Promise<{ breite: number; hoehe: number }> {
  const { default: sharp } = await import('sharp');
  const ersatz = () =>
    sharp({ create: { width: 1280, height: 720, channels: 3, background: '#1f2933' } }).png();
  let quelle: Sharp;
  try {
    quelle = standbild
      ? sharp(standbild, { limitInputPixels: MAX_INPUT_PIXELS }).rotate()
      : ersatz();
    await quelle.clone().metadata();
  } catch {
    quelle = ersatz();
  }
  const scale = (edge: number) =>
    quelle
      .clone()
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
  let gross = await scale(GROSS).catch(() => undefined);
  if (!gross) {
    quelle = ersatz();
    gross = await scale(GROSS);
  }
  const klein = await scale(KLEIN);
  await putBlob(reiseFotoBlobName(tagebuchId, datei, 'gross', 'jpg'), gross.data, 'image/webp');
  await putBlob(reiseFotoBlobName(tagebuchId, datei, 'klein', 'jpg'), klein.data, 'image/webp');
  return { breite: gross.info.width, hoehe: gross.info.height };
}

/** `bytes=a-b`, `bytes=a-` or `bytes=-n` within `size`; undefined if it cannot be served. */
export function leseBereich(
  range: string,
  size: number
): { start: number; ende: number } | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match || (match[1] === '' && match[2] === '')) return undefined;
  let start: number;
  let ende: number;
  if (match[1] === '') {
    start = Math.max(0, size - Number(match[2]));
    ende = size - 1;
  } else {
    start = Number(match[1]);
    ende = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (start > ende || start >= size) return undefined;
  // Short answers; the browser asks for the rest
  return { start, ende: Math.min(ende, start + ABSCHNITT_BYTES - 1) };
}

/** The video, or the part of it the `Range` header asks for. */
export async function streameVideo(
  tagebuchId: number,
  upload: VideoUpload,
  range: string | null,
  extraHeaders: Record<string, string>
): Promise<HttpResponseInit | undefined> {
  const name = videoBlob(tagebuchId, upload);
  const size = await blobSize(name);
  if (size === undefined) return undefined;
  const headers: Record<string, string> = {
    ...extraHeaders,
    'Content-Type': reiseContentType(upload.typ),
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=86400, immutable',
  };
  if (!range) {
    const teil = await openBlobPart(name, 0);
    if (!teil) return undefined;
    return {
      status: 200,
      headers: { ...headers, 'Content-Length': String(teil.size) },
      body: teil.stream as unknown as AsyncIterable<Uint8Array>,
    };
  }
  const bereich = leseBereich(range, size);
  if (!bereich) {
    return {
      status: 416,
      headers: { 'Content-Range': `bytes */${size}`, 'Cache-Control': 'no-store' },
    };
  }
  const teil = await openBlobPart(name, bereich.start, bereich.ende - bereich.start + 1);
  if (!teil) return undefined;
  return {
    status: 206,
    headers: {
      ...headers,
      'Content-Length': String(teil.length),
      'Content-Range': `bytes ${bereich.start}-${bereich.start + teil.length - 1}/${size}`,
    },
    body: teil.stream as unknown as AsyncIterable<Uint8Array>,
  };
}
