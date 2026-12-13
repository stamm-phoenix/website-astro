import { z } from 'zod';
import { lenientObject, parseWith } from './zod';
import {
  REISE_KOMMENTAR_MAX,
  type ReiseKommentarInput,
  type ReiseReaktionInput,
} from '../reisetagebuch-model';

/** Validators of the reactions and comments of the Reisetagebuch. */

const zielId = z
  .number({ error: 'Der Beitrag ist ungültig. Lade die Seite neu.' })
  .int({ error: 'Der Beitrag ist ungültig. Lade die Seite neu.' })
  .positive({ error: 'Der Beitrag ist ungültig. Lade die Seite neu.' });

/** One emoji of Unicode's recommended list (RGI), e.g. „🏕️“, „👍🏽“ or a flag. */
const EIN_EMOJI = new RegExp('^\\p{RGI_Emoji}$', 'v');
/** Longest emoji the column takes (UTF-16 units); flags of regions are 14. */
const EMOJI_MAX = 16;

/**
 * Phones often send symbols without the variation selector (U+FE0F) that makes them emojis,
 * e.g. „❤“; the version with it is stored, so both count as one reaction.
 */
function alsEmoji(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (EIN_EMOJI.test(text)) return text;
  const mitSelektor = `${text}\uFE0F`;
  return EIN_EMOJI.test(mitSelektor) ? mitSelektor : text;
}

const KEIN_EMOJI = 'Bitte wähle ein einzelnes Emoji.';

const emoji = z.preprocess(
  alsEmoji,
  z
    .string({ error: KEIN_EMOJI })
    .max(EMOJI_MAX, { error: KEIN_EMOJI })
    .refine((value) => EIN_EMOJI.test(value), { error: KEIN_EMOJI })
);

const reaktionSchema = lenientObject({
  beitragId: zielId,
  fotoId: zielId.nullable().default(null),
  emoji,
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
