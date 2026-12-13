import { z } from 'zod';
import { choice, isRecord, labeledText, lenientObject, parseWith } from './zod';
import { ValidationError } from './errors';
import {
  REISE_BEITRAG_ARTEN,
  REISE_FOTOS_PRO_BEITRAG,
  REISE_ROLLEN,
  type ReiseBeitragArt,
  type ReiseBeitragInput,
  type ReisePersonInput,
  type ReiseRolle,
  type ReiseTagebuchInput,
} from '../reisetagebuch-model';
import {
  REISE_KATEGORIE_IDS,
  REISE_MAX_WEGPUNKTE,
  REISE_VERKEHRSMITTEL_IDS,
  type ReiseWegpunkt,
} from '../reisetagebuch-karte';

/** Validators of the Reisetagebuch; the rules of access are in `reisetagebuch-model.ts`. */

const TEXT_MAX = 10_000;

const datum = z
  .string({ error: 'Bitte ein Datum eintragen.' })
  .refine(
    (s) =>
      /^[12]\d{3}-\d{2}-\d{2}$/.test(s) &&
      Number.isFinite(Date.parse(`${s}T00:00:00Z`)) &&
      new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s,
    { error: 'Bitte ein gültiges Datum eintragen.' }
  );

/** Text with paragraphs: trimmed, line breaks kept, at most two empty lines in a row. */
const mehrzeilig = z.preprocess(
  (value) =>
    typeof value === 'string'
      ? value
          .replace(/\r\n?/g, '\n')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim()
      : value === undefined || value === null
        ? ''
        : value,
  z
    .string({ error: 'Der Text ist ungültig.' })
    .max(TEXT_MAX, { error: `Der Text darf höchstens ${TEXT_MAX} Zeichen lang sein.` })
);

function koordinate(min: number, max: number) {
  return z
    .number({ error: 'Der Ort ist ungültig. Bitte wähle ihn erneut.' })
    .min(min, { error: 'Der Ort ist ungültig. Bitte wähle ihn erneut.' })
    .max(max, { error: 'Der Ort ist ungültig. Bitte wähle ihn erneut.' })
    .transform((value) => Math.round(value * 1e6) / 1e6)
    .nullable()
    .default(null);
}

const fotoId = z
  .number({ error: 'Ein Foto ist ungültig. Bitte lade es erneut hoch.' })
  .int({ error: 'Ein Foto ist ungültig. Bitte lade es erneut hoch.' })
  .positive({ error: 'Ein Foto ist ungültig. Bitte lade es erneut hoch.' });

const tagebuchSchema = lenientObject({
  titel: labeledText('den Titel', 200, true),
  beschreibung: labeledText('die Beschreibung', 2000),
});

export function validateReiseTagebuch(body: unknown): ReiseTagebuchInput {
  return parseWith(tagebuchSchema, body);
}

/** An empty choice means none. */
const leerIstNull = (value: unknown) => (value === '' || value === undefined ? null : value);

const WEGPUNKT_FEHLER = 'Die Strecke ist ungültig. Bitte setz sie zurück und zieh sie neu.';

const wegpunkt = z
  .tuple(
    [
      z.number({ error: WEGPUNKT_FEHLER }).min(-90, { error: WEGPUNKT_FEHLER }).max(90, {
        error: WEGPUNKT_FEHLER,
      }),
      // Lines may run past ±180° (over the date line), as the map draws them
      z.number({ error: WEGPUNKT_FEHLER }).min(-540, { error: WEGPUNKT_FEHLER }).max(540, {
        error: WEGPUNKT_FEHLER,
      }),
    ],
    { error: WEGPUNKT_FEHLER }
  )
  .transform(([lat, lon]): ReiseWegpunkt => [
    Math.round(lat * 1e5) / 1e5,
    Math.round(lon * 1e5) / 1e5,
  ]);

const beitragSchema = lenientObject({
  art: z.preprocess(
    (value) => (value === undefined || value === null || value === '' ? 'ort' : value),
    choice(
      'die Art des Beitrags',
      REISE_BEITRAG_ARTEN as unknown as readonly [ReiseBeitragArt, ...ReiseBeitragArt[]]
    )
  ),
  datum,
  nach: z
    .number({ error: 'Die Reihenfolge ist ungültig. Bitte wähle sie erneut.' })
    .int({ error: 'Die Reihenfolge ist ungültig. Bitte wähle sie erneut.' })
    .positive({ error: 'Die Reihenfolge ist ungültig. Bitte wähle sie erneut.' })
    .nullable()
    .optional(),
  titel: labeledText('den Titel', 200),
  text: mehrzeilig,
  ort: labeledText('den Ort', 200),
  lat: koordinate(-90, 90),
  lon: koordinate(-180, 180),
  land: z.preprocess(
    leerIstNull,
    z
      .string({ error: 'Das Land des Ortes ist ungültig. Bitte wähle den Ort erneut.' })
      .regex(/^[A-Z]{2}$/, {
        error: 'Das Land des Ortes ist ungültig. Bitte wähle den Ort erneut.',
      })
      .nullable()
  ),
  kategorie: z.preprocess(leerIstNull, choice('die Art des Ortes', REISE_KATEGORIE_IDS).nullable()),
  verkehrsmittel: z.preprocess(
    leerIstNull,
    choice('das Verkehrsmittel', REISE_VERKEHRSMITTEL_IDS).nullable()
  ),
  wegpunkte: z
    .array(wegpunkt, { error: WEGPUNKT_FEHLER })
    .max(REISE_MAX_WEGPUNKTE, {
      error: `Eine Strecke hat höchstens ${REISE_MAX_WEGPUNKTE} Zwischenpunkte. Entferne einige.`,
    })
    .nullable()
    .default([])
    .transform((value) => value ?? []),
  fotos: z
    .array(fotoId, { error: 'Die Fotos sind ungültig. Bitte lade sie erneut hoch.' })
    .max(REISE_FOTOS_PRO_BEITRAG, {
      error: `Ein Beitrag hat höchstens ${REISE_FOTOS_PRO_BEITRAG} Fotos.`,
    })
    .default([]),
})
  .superRefine((value, ctx) => {
    if ((value.lat === null) !== (value.lon === null)) {
      ctx.addIssue({ code: 'custom', path: ['ort'], message: 'Bitte wähle den Ort erneut.' });
    }
    if (new Set(value.fotos).size !== value.fotos.length) {
      ctx.addIssue({ code: 'custom', path: ['fotos'], message: 'Ein Foto ist doppelt.' });
    }
    if (value.art === 'unterwegs' && !value.verkehrsmittel) {
      ctx.addIssue({
        code: 'custom',
        path: ['verkehrsmittel'],
        message: 'Bitte wähle, wie ihr unterwegs wart.',
      });
    }
    if (value.art === 'ort' && !value.titel && !value.text && value.fotos.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['text'],
        message: 'Bitte schreib einen Text oder füge Fotos hinzu.',
      });
    }
  })
  // A post on the way has no place, a post at a place no line; the country belongs to the point
  .transform((value): ReiseBeitragInput => {
    if (value.art === 'unterwegs') {
      return { ...value, ort: '', lat: null, lon: null, land: null, kategorie: null };
    }
    return {
      ...value,
      verkehrsmittel: null,
      wegpunkte: [],
      land: value.lat === null ? null : value.land,
    };
  });

/**
 * A form from before posts „Unterwegs“ (still open during the deploy) sends an Anreise without
 * `art`; it is refused with a note instead of dropping the means of travel without a word.
 */
export const ALTE_ANREISE =
  'Die Anreise ist jetzt ein eigener Beitrag „Unterwegs“. Lade die Seite neu und trag sie dort ein. Der Beitrag ist noch nicht gespeichert.';

export function validateReiseBeitrag(body: unknown): ReiseBeitragInput {
  if (isRecord(body) && body.art === undefined && body.verkehrsmittel) {
    throw new ValidationError({ verkehrsmittel: ALTE_ANREISE });
  }
  return parseWith(beitragSchema, body);
}

const rolle = choice(
  'die Rolle',
  REISE_ROLLEN as unknown as readonly [ReiseRolle, ...ReiseRolle[]]
);

const personSchema = lenientObject({
  login: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
    z
      .email({ error: 'Bitte wähle eine Person aus der Liste.' })
      .max(254, { error: 'Bitte wähle eine Person aus der Liste.' })
  ),
  name: labeledText('den Namen', 200, true),
  rolle,
});

export function validateReisePerson(body: unknown): ReisePersonInput {
  return parseWith(personSchema, body);
}

export function validateReiseRolle(body: unknown): ReiseRolle {
  return parseWith(lenientObject({ rolle }), body).rolle;
}

const gesehenSchema = lenientObject({
  beitraege: z
    .array(z.number().int().positive(), { error: 'Ungültige Beiträge.' })
    .max(500, { error: 'Zu viele Beiträge.' }),
});

export function validateReiseGesehen(body: unknown): number[] {
  return [...new Set(parseWith(gesehenSchema, body).beitraege)];
}

/** What the browser read from the camera data of a photo, sent with the upload. */
export interface ReiseFotoAngaben {
  aufgenommenAm: string | null;
  lat: number | null;
  lon: number | null;
  name: string;
}

const AUFNAHME = /^[12]\d{3}-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d:[0-5]\d$/;

/**
 * Reads the query of an upload. Camera data is only a suggestion, so values that make no sense
 * are dropped instead of refusing the photo.
 */
export function readReiseFotoAngaben(query: URLSearchParams): ReiseFotoAngaben {
  const aufnahme = query.get('aufgenommen') ?? '';
  const lat = Number(query.get('lat'));
  const lon = Number(query.get('lon'));
  const hatPosition =
    query.has('lat') &&
    query.has('lon') &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0);
  const name = [...(query.get('name') ?? '')]
    .filter((zeichen) => zeichen.charCodeAt(0) >= 32)
    .join('')
    .trim()
    .slice(0, 260);
  return {
    aufgenommenAm: AUFNAHME.test(aufnahme) ? aufnahme : null,
    lat: hatPosition ? Math.round(lat * 1e6) / 1e6 : null,
    lon: hatPosition ? Math.round(lon * 1e6) / 1e6 : null,
    name,
  };
}

/** The place to search for, or a position to name. */
export type ReiseOrtAnfrage = { suche: string } | { lat: number; lon: number };

export function readReiseOrtAnfrage(query: URLSearchParams): ReiseOrtAnfrage {
  const suche = (query.get('suche') ?? '').trim().replace(/\s+/g, ' ');
  if (suche) {
    if (suche.length > 200) {
      throw new ValidationError({ suche: 'Die Suche darf höchstens 200 Zeichen lang sein.' });
    }
    return { suche };
  }
  const lat = Number(query.get('lat'));
  const lon = Number(query.get('lon'));
  if (
    !query.has('lat') ||
    !query.has('lon') ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    throw new ValidationError({ suche: 'Bitte gib einen Ort ein.' });
  }
  return { lat, lon };
}

/** A course to route while a leg is pulled on the map: start, points pulled to, end. */
export interface ReiseRoutenAnfrage {
  art: 'strasse' | 'weg';
  punkte: { lat: number; lon: number }[];
}

/** Reads `?art=strasse|weg&punkte=lat,lon;lat,lon;…`. */
export function readReiseRoutenAnfrage(query: URLSearchParams): ReiseRoutenAnfrage {
  const art = query.get('art');
  if (art !== 'strasse' && art !== 'weg') {
    throw new ValidationError({ art: 'Bitte wähle ein Verkehrsmittel mit Straßen oder Wegen.' });
  }
  const punkte = (query.get('punkte') ?? '').split(';').map((paar) => {
    const teile = paar.split(',');
    // Exactly two numbers; an empty part would read as 0
    if (teile.length !== 2 || teile.some((t) => t.trim() === '')) return { lat: NaN, lon: NaN };
    return { lat: Number(teile[0]), lon: Number(teile[1]) };
  });
  const gueltig =
    punkte.length >= 2 &&
    punkte.length <= REISE_MAX_WEGPUNKTE + 2 &&
    punkte.every(
      (p) =>
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lon) &&
        Math.abs(p.lat) <= 90 &&
        Math.abs(p.lon) <= 540
    );
  if (!gueltig) throw new ValidationError({ punkte: WEGPUNKT_FEHLER });
  return { art, punkte };
}
