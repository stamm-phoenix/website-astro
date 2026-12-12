import type { HttpResponseInit } from '@azure/functions';
import { NOT_FOUND } from './pflege-api';
import { encodeContentDisposition } from './response-utils';
import { leseFotoDatei } from './reisetagebuch-lesen';
import { leseReiseFoto } from './reisetagebuch-fotos';
import type { ReiseFotoGroesse } from './reisetagebuch-model';

const GROESSEN: readonly ReiseFotoGroesse[] = ['klein', 'gross', 'original'];

/**
 * A photo of the diary in the size of `?groesse=` (`&download=1` as file). A photo without post
 * is only shown to `login`, the person who uploaded it; guests pass no login.
 */
export async function reiseFotoAntwort(
  tagebuchId: number,
  fotoId: number,
  query: URLSearchParams,
  login?: string
): Promise<HttpResponseInit> {
  const datei = await leseFotoDatei(tagebuchId, fotoId);
  if (!datei) return NOT_FOUND;
  if (!datei.veroeffentlicht && (!login || datei.hochgeladenVon !== login)) return NOT_FOUND;
  const groesse = GROESSEN.find((g) => g === query.get('groesse')) ?? 'gross';
  const file = await leseReiseFoto(tagebuchId, datei.datei, datei.typ, groesse);
  if (!file) return NOT_FOUND;
  const headers: Record<string, string> = {
    'Content-Type': file.contentType,
    'Content-Length': String(file.bytes.length),
    'X-Content-Type-Options': 'nosniff',
    // A file never changes; the name of a new photo is new
    'Cache-Control': 'private, max-age=86400, immutable',
  };
  if (query.get('download')) {
    headers['Content-Disposition'] = encodeContentDisposition(
      datei.originalName || `foto-${fotoId}.${datei.typ}`
    );
  }
  return { status: 200, headers, body: new Uint8Array(file.bytes) };
}
