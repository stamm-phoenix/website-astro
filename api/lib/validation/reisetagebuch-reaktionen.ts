import { z } from 'zod';
import { choice, lenientObject, parseWith } from './zod';
import {
  REISE_EMOJIS,
  REISE_KOMMENTAR_MAX,
  type ReiseKommentarInput,
  type ReiseReaktionInput,
} from '../reisetagebuch-model';

/** Validators of the reactions and comments of the Reisetagebuch. */

const zielId = z
  .number({ error: 'Der Beitrag ist ungültig. Lade die Seite neu.' })
  .int({ error: 'Der Beitrag ist ungültig. Lade die Seite neu.' })
  .positive({ error: 'Der Beitrag ist ungültig. Lade die Seite neu.' });

const reaktionSchema = lenientObject({
  beitragId: zielId,
  fotoId: zielId.nullable().default(null),
  emoji: choice('das Emoji', REISE_EMOJIS),
});

export function validateReiseReaktion(body: unknown): ReiseReaktionInput {
  return parseWith(reaktionSchema, body);
}

const kommentarSchema = lenientObject({
  beitragId: zielId,
  fotoId: zielId.nullable().default(null),
  text: z.preprocess(
    (value) =>
      typeof value === 'string'
        ? value
            .replace(/\r\n?/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
        : value,
    z
      .string({ error: 'Bitte schreib einen Kommentar.' })
      .min(1, { error: 'Bitte schreib einen Kommentar.' })
      .max(REISE_KOMMENTAR_MAX, {
        error: `Ein Kommentar darf höchstens ${REISE_KOMMENTAR_MAX} Zeichen lang sein.`,
      })
  ),
});

export function validateReiseKommentar(body: unknown): ReiseKommentarInput {
  return parseWith(kommentarSchema, body);
}
