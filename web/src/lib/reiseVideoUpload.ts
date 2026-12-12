import { sendApi } from './api';
import type { FotoAngaben } from './reisetagebuch';
import {
  REISE_VIDEO_MAX_BYTES,
  type ReiseFoto,
  type ReiseVideoTyp,
} from '../../../api/lib/reisetagebuch-model';

/** Videos of the Reisetagebuch in the browser: still image, length and the upload in parts. */

/** The format of a chosen file if it is a video the Reisetagebuch takes. */
export function videoTyp(file: { type: string; name: string }): ReiseVideoTyp | undefined {
  if (file.type === 'video/mp4' || /\.(mp4|m4v)$/i.test(file.name)) return 'mp4';
  if (file.type === 'video/quicktime' || /\.mov$/i.test(file.name)) return 'mov';
  if (file.type === 'video/webm' || /\.webm$/i.test(file.name)) return 'webm';
  return undefined;
}

export function istVideo(file: { type: string; name: string }): boolean {
  return file.type.startsWith('video/') || videoTyp(file) !== undefined;
}

const zwei = (n: number): string => String(n).padStart(2, '0');

/** Videos carry no camera data the browser can read; the time of the file stands in. */
export function videoAngaben(file: { lastModified: number }): FotoAngaben {
  const zeit = new Date(file.lastModified);
  const gueltig = Number.isFinite(zeit.getTime()) && file.lastModified > 0;
  return {
    aufgenommenAm: gueltig
      ? `${zeit.getFullYear()}-${zwei(zeit.getMonth() + 1)}-${zwei(zeit.getDate())}T${zwei(zeit.getHours())}:${zwei(zeit.getMinutes())}:${zwei(zeit.getSeconds())}`
      : null,
    lat: null,
    lon: null,
  };
}

export interface VideoInfo {
  /** A still image from the video, or null if the browser cannot play it. */
  standbild: Blob | null;
  dauerMs: number | null;
}

/** Waits for `warten` at most `ms`; a video that stalls must not hold up the other files. */
function mitFrist<T>(warten: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    warten,
    new Promise<T>((_resolve, reject) =>
      setTimeout(() => reject(new Error('Video antwortet nicht')), ms)
    ),
  ]);
}

/** Takes a still image after about a second (or from the middle of a short video). */
export async function videoInfo(file: File): Promise<VideoInfo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  try {
    await mitFrist(
      new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('Video nicht lesbar'));
        video.src = url;
      }),
      8000
    );
    const dauer = Number.isFinite(video.duration) ? video.duration : 0;
    const dauerMs = dauer > 0 ? Math.round(dauer * 1000) : null;
    const gesprungen = await mitFrist(
      new Promise<void>((resolve, reject) => {
        video.onseeked = () => resolve();
        video.onerror = () => reject(new Error('Video nicht lesbar'));
        video.currentTime = Math.min(1, dauer / 2);
      }),
      8000
    ).then(
      () => true,
      () => false
    );
    // Without a frame the length is still worth keeping
    if (!gesprungen) return { standbild: null, dauerMs };
    const breite = video.videoWidth;
    const hoehe = video.videoHeight;
    if (!breite || !hoehe) return { standbild: null, dauerMs };
    const faktor = Math.min(1, 1920 / Math.max(breite, hoehe));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(breite * faktor);
    canvas.height = Math.round(hoehe * faktor);
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const standbild = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    );
    return { standbild, dauerMs };
  } catch {
    // e.g. HEVC in a browser without it: the server takes a plain still image
    return { standbild: null, dauerMs: null };
  } finally {
    video.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

export class VideoZuGross extends Error {
  constructor() {
    super(`Das Video ist zu groß (höchstens ${REISE_VIDEO_MAX_BYTES / (1024 * 1024)} MB).`);
    this.name = 'VideoZuGross';
  }
}

export class KeinVideoFormat extends Error {
  constructor() {
    super('Dieses Video lässt sich nicht hochladen. Erlaubt sind MP4, MOV und WebM.');
    this.name = 'KeinVideoFormat';
  }
}

/**
 * Uploads a video in parts and records it; `onFortschritt` gets the share sent (0 to 1).
 * Like a photo it belongs to no post until the post is saved with it.
 */
export async function ladeReiseVideoHoch(
  tagebuchId: number,
  file: File,
  angaben: FotoAngaben,
  info: VideoInfo,
  onFortschritt: (anteil: number) => void,
  signal?: AbortSignal
): Promise<ReiseFoto> {
  const typ = videoTyp(file);
  if (!typ) throw new KeinVideoFormat();
  if (file.size > REISE_VIDEO_MAX_BYTES) throw new VideoZuGross();
  const basis = `/intern/reisetagebuch/${tagebuchId}/videos`;
  const { upload, teilBytes } = await sendApi<{ upload: string; teilBytes: number }>(
    'POST',
    basis,
    { typ, bytes: file.size },
    { signal }
  );
  const anzahl = Math.ceil(file.size / teilBytes);
  for (let index = 0; index < anzahl; index++) {
    const teil = file.slice(index * teilBytes, (index + 1) * teilBytes, 'application/octet-stream');
    await sendApi('PUT', `${basis}/${upload}/teile/${index}`, teil, { signal });
    onFortschritt((index + 1) / anzahl);
  }
  return sendApi<ReiseFoto>(
    'POST',
    `${basis}/${upload}/fertig`,
    {
      bytes: file.size,
      name: file.name,
      dauerMs: info.dauerMs,
      aufgenommenAm: angaben.aufgenommenAm,
      lat: angaben.lat,
      lon: angaben.lon,
      ...(info.standbild ? { standbild: await base64(info.standbild) } : {}),
    },
    { signal }
  );
}

/** „1:05“ */
export function dauerText(dauerMs: number | null): string {
  if (dauerMs === null) return '';
  const sekunden = Math.round(dauerMs / 1000);
  return `${Math.floor(sekunden / 60)}:${zwei(sekunden % 60)}`;
}
