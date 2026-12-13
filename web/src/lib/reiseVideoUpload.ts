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

/**
 * What pixels (RGBA) show: `leer` when transparent, because the browser had no frame decoded yet
 * (Safari after a jump), `dunkel` when almost black, like the first second of many videos.
 */
export function bildInhalt(pixel: Uint8ClampedArray): 'leer' | 'dunkel' | 'bild' {
  const anzahl = pixel.length / 4;
  let deckend = 0;
  let hell = 0;
  for (let i = 0; i < pixel.length; i += 4) {
    if (pixel[i + 3] === 0) continue;
    deckend++;
    if (pixel[i] + pixel[i + 1] + pixel[i + 2] > 48) hell++;
  }
  if (deckend < anzahl / 2) return 'leer';
  return hell < anzahl / 50 ? 'dunkel' : 'bild';
}

/** Points in time to try for the still image: about a second in, then further into the video. */
export function standbildZeiten(dauer: number): number[] {
  if (!(dauer > 0)) return [0];
  const zeiten = [Math.min(1, dauer / 2), dauer * 0.25, dauer * 0.5];
  return zeiten.filter(
    (zeit, index) => zeiten.findIndex((z) => Math.abs(z - zeit) < 0.1) === index
  );
}

/** Resolves when the browser has shown the frame of the current time, or after `ms`. */
function frameGezeigt(video: HTMLVideoElement, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const fertig = () => resolve();
    setTimeout(fertig, ms);
    if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(fertig);
  });
}

function springe(video: HTMLVideoElement, zeit: number): Promise<void> {
  return mitFrist(
    new Promise<void>((resolve, reject) => {
      video.onseeked = () => resolve();
      video.onerror = () => reject(new Error('Video nicht lesbar'));
      video.currentTime = zeit;
    }),
    8000
  );
}

function pruefe(canvas: HTMLCanvasElement): 'leer' | 'dunkel' | 'bild' {
  const probe = document.createElement('canvas');
  probe.width = 32;
  probe.height = 32;
  const p = probe.getContext('2d', { willReadFrequently: true });
  if (!p) return 'bild';
  p.drawImage(canvas, 0, 0, 32, 32);
  return bildInhalt(p.getImageData(0, 0, 32, 32).data);
}

/**
 * Draws the current frame and tells what it shows. Where drawing the video itself leaves the
 * canvas empty (Safari with some iPhone videos), the frame is taken as an ImageBitmap instead.
 */
async function zeichne(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): Promise<'leer' | 'dunkel' | 'bild'> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 'leer';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const inhalt = pruefe(canvas);
  if (inhalt !== 'leer' || typeof createImageBitmap !== 'function') return inhalt;
  const bitmap = await createImageBitmap(video).catch(() => null);
  if (!bitmap) return inhalt;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return pruefe(canvas);
}

/**
 * Safari shows frames only of a video in the page; one outside of it stays empty on the canvas
 * (the earlier black still images). It sits in a corner, invisible and too small to notice.
 */
function versteckeImDokument(video: HTMLVideoElement): void {
  video.setAttribute('aria-hidden', 'true');
  video.tabIndex = -1;
  Object.assign(video.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '2px',
    height: '2px',
    opacity: '0.01',
    pointerEvents: 'none',
    zIndex: '-1',
  });
  document.body.append(video);
}

/** Videos are read one after another: phones decode only a few at once and then show no frame. */
let videoReihe: Promise<unknown> = Promise.resolve();

/**
 * Takes a still image about a second in; if that frame is empty or black, further into the video,
 * and at last after playing it silently for a moment (Safari decodes some videos only then).
 */
export function videoInfo(file: File): Promise<VideoInfo> {
  const info = videoReihe.then(() => leseVideoInfo(file));
  videoReihe = info.catch(() => undefined);
  return info;
}

async function leseVideoInfo(file: File): Promise<VideoInfo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  versteckeImDokument(video);
  try {
    await mitFrist(
      new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error('Video nicht lesbar'));
        video.src = url;
      }),
      8000
    );
    const dauer = Number.isFinite(video.duration) ? video.duration : 0;
    const dauerMs = dauer > 0 ? Math.round(dauer * 1000) : null;
    const breite = video.videoWidth;
    const hoehe = video.videoHeight;
    // Without a frame the length is still worth keeping
    if (!breite || !hoehe) return { standbild: null, dauerMs };
    const faktor = Math.min(1, 1920 / Math.max(breite, hoehe));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(breite * faktor);
    canvas.height = Math.round(hoehe * faktor);
    const alsJpeg = () =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    // A dark frame is kept in case no brighter one comes (a video of a campfire at night)
    let dunkel: Blob | null = null;
    for (const zeit of standbildZeiten(dauer)) {
      const gesprungen = await springe(video, zeit).then(
        () => true,
        () => false
      );
      if (!gesprungen) continue;
      await frameGezeigt(video, 500);
      const inhalt = await zeichne(video, canvas);
      if (inhalt === 'bild') return { standbild: await alsJpeg(), dauerMs };
      if (inhalt === 'dunkel' && !dunkel) dunkel = await alsJpeg();
    }
    if (!dunkel) {
      await mitFrist(video.play(), 3000).catch(() => undefined);
      await frameGezeigt(video, 1000);
      video.pause();
      if ((await zeichne(video, canvas)) !== 'leer') return { standbild: await alsJpeg(), dauerMs };
    }
    return { standbild: dunkel, dauerMs };
  } catch {
    // e.g. HEVC in a browser without it: the server takes a plain still image
    return { standbild: null, dauerMs: null };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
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
