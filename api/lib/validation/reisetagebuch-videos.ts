import { z } from 'zod';
import { choice, lenientObject, parseWith } from './zod';
import {
  REISE_VIDEO_MAX_BYTES,
  REISE_VIDEO_TYPEN,
  type ReiseVideoTyp,
} from '../reisetagebuch-model';

/** Validators of the video uploads of the Reisetagebuch. */

const MAX_MB = REISE_VIDEO_MAX_BYTES / (1024 * 1024);

const groesse = z
  .number({ error: 'Die Größe des Videos fehlt. Wähle es noch einmal aus.' })
  .int({ error: 'Die Größe des Videos fehlt. Wähle es noch einmal aus.' })
  .min(1, { error: 'Das Video ist leer.' })
  .max(REISE_VIDEO_MAX_BYTES, { error: `Das Video ist zu groß (höchstens ${MAX_MB} MB).` });

const startSchema = lenientObject({
  typ: choice(
    'das Format',
    REISE_VIDEO_TYPEN as unknown as readonly [ReiseVideoTyp, ...ReiseVideoTyp[]]
  ),
  bytes: groesse,
});

export interface ReiseVideoStart {
  typ: ReiseVideoTyp;
  bytes: number;
}

export function validateReiseVideoStart(body: unknown): ReiseVideoStart {
  return parseWith(startSchema, body);
}

const AUFNAHME = /^[12]\d{3}-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d:[0-5]\d$/;

/** Up to about 3 MB of still image as base64. */
const MAX_STANDBILD = 4 * 1024 * 1024;

const koordinate = (grenze: number) =>
  z
    .number()
    .min(-grenze)
    .max(grenze)
    .transform((value) => Math.round(value * 1e6) / 1e6)
    .nullable()
    .catch(null);

const fertigSchema = lenientObject({
  bytes: groesse,
  name: z
    .string()
    .transform((value) =>
      [...value]
        .filter((zeichen) => zeichen.charCodeAt(0) >= 32)
        .join('')
        .trim()
        .slice(0, 260)
    )
    .catch(''),
  // Camera data and length are suggestions; what makes no sense is dropped
  dauerMs: z
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 60 * 1000)
    .nullable()
    .catch(null),
  aufgenommenAm: z.string().regex(AUFNAHME).nullable().catch(null),
  lat: koordinate(90),
  lon: koordinate(180),
  standbild: z
    .string()
    .max(MAX_STANDBILD)
    .regex(/^[A-Za-z0-9+/=]*$/)
    .optional()
    .catch(undefined),
});

export interface ReiseVideoFertig {
  bytes: number;
  name: string;
  dauerMs: number | null;
  aufgenommenAm: string | null;
  lat: number | null;
  lon: number | null;
  standbild?: string;
}

export function validateReiseVideoFertig(body: unknown): ReiseVideoFertig {
  const value = parseWith(fertigSchema, body);
  // A position needs both coordinates
  return value.lat === null || value.lon === null ? { ...value, lat: null, lon: null } : value;
}
