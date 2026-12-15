/**
 * Schemas of the forms of a Planung of the Essensplanung (`essen-planung-model.ts` parses with
 * them). Errors are reported per field, with the messages the forms show.
 */
import { z } from 'zod';
import { MAX_TAGE, daysBetween, readDatum } from './essen-planung-datum';
import { FAKTOR_FEHLER, faktorGueltig, leseFaktor } from './essen-planung-faktor';
import { isRecord, lenientObject } from './validation/zod';

/** Runs a check even when fields of the same form are invalid, so every field reports. */
const ALWAYS = (): boolean => true;

const EMAIL = /^[^\s@]+@([a-z0-9-]+\.)+[a-z]{2,}$/;

const MAIL_INVALID = 'Bitte eine gültige E-Mail-Adresse eintragen, z. B. name@beispiel.de.';

/** A trimmed text of 1 to `max` characters; anything but a string counts as empty. */
function text(max: number, missing: string) {
  return z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''),
    z
      .string({ error: missing })
      .min(1, { error: missing })
      .max(max, { error: `Höchstens ${max} Zeichen.` })
  );
}

/** A lower-cased address that may be empty; `required` makes an empty one an error. */
function address(required: boolean) {
  return z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toLowerCase() : ''),
    z
      .string({ error: MAIL_INVALID })
      .min(required ? 1 : 0, { error: 'Bitte eine E-Mail-Adresse eintragen.' })
      .max(254, { error: MAIL_INVALID })
      .refine((value) => value === '' || EMAIL.test(value), { error: MAIL_INVALID })
  );
}

/** A required address. */
const email = address(true);

/** An address that may be left out; then it is `null`. */
const optionalEmail = address(false).transform((value) => value || null);

/** A calendar date `YYYY-MM-DD`. */
function datum(error: string) {
  return z.string({ error }).refine((value) => readDatum(value) !== undefined, { error });
}

/** Days from the first to the last day, counting both; 1 while a date is not valid. */
function tage(value: { ersterTag: unknown; letzterTag: unknown }): number {
  const erster = readDatum(value.ersterTag);
  const letzter = readDatum(value.letzterTag);
  return erster && letzter ? daysBetween(erster, letzter) + 1 : 1;
}

const planungName = text(
  150,
  'Bitte einen Namen für die Planung eintragen, z. B. „Sommerlager 2027“.'
);

interface Zeitraum {
  ersterTag: unknown;
  letzterTag: unknown;
}

/** Checks the days of a new Planung; the form reports at the last day. */
function mitZeitraum<T extends z.ZodRawShape>(shape: T) {
  return z.preprocess(
    (value) => (isRecord(value) ? value : {}),
    z
      .object({
        ...shape,
        planungName,
        ersterTag: datum('Bitte den ersten Tag wählen.'),
        letzterTag: datum('Bitte den letzten Tag wählen.'),
      })
      .refine((value) => tage(value as Zeitraum) >= 1, {
        error: 'Der letzte Tag liegt vor dem ersten.',
        path: ['letzterTag'],
        when: ALWAYS,
      })
      .refine((value) => tage(value as Zeitraum) <= MAX_TAGE, {
        error: `Höchstens ${MAX_TAGE} Tage.`,
        path: ['letzterTag'],
        when: ALWAYS,
      })
  );
}

export const anlegenSchema = mitZeitraum({
  email,
  name: text(100, 'Bitte deinen Namen eintragen.'),
});

/** Creating from the Leitendenbereich: name and address come from the login. */
export const leitungAnlegenSchema = mitZeitraum({});

export const mitgliedNameSchema = lenientObject({
  name: text(100, 'Bitte einen Namen eintragen.'),
});

export const beitrittSchema = lenientObject({
  name: text(100, 'Bitte deinen Namen eintragen.'),
  email: optionalEmail,
});

export const einladungSchema = lenientObject({
  name: text(100, 'Bitte einen Namen eintragen.'),
  email,
  // Anything but the owner role is the editing role
  rolle: z.preprocess(
    (value) => (value === 'besitzer' ? 'besitzer' : 'bearbeiten'),
    z.enum(['besitzer', 'bearbeiten'])
  ),
});

export const emailSchema = lenientObject({ email });

export const tagSchema = lenientObject({ datum: datum('Bitte ein Datum wählen.') });

/** A meal; a time (`uhrzeit`) sent by an older page is ignored, the plan has none any more. */
export const mahlzeitSchema = lenientObject({
  name: text(50, 'Bitte einen Namen eintragen.'),
});

/**
 * Only the changed fields are sent, with what the form showed before: a field changed by someone
 * else meanwhile is a conflict, fields left alone keep what others saved. `vorher` is missing
 * when the client sent none; then the field is simply set.
 */
export const planungEinstellungenSchema = z.preprocess(
  (value) => (isRecord(value) ? value : {}),
  z
    .object({
      name: z.optional(text(150, 'Bitte einen Namen eintragen.')),
      mitgliederVerwalten: z.optional(z.boolean({ error: 'Bitte ja oder nein wählen.' })),
      vorher: lenientObject({
        name: z.optional(z.unknown()),
        mitgliederVerwalten: z.optional(z.unknown()),
      }),
    })
    .refine((value) => value.name !== undefined || value.mitgliederVerwalten !== undefined, {
      error: 'Es gibt nichts zu speichern.',
      path: ['name'],
    })
    .transform(({ name, mitgliederVerwalten, vorher }) => ({
      ...(name !== undefined
        ? {
            name: {
              neu: name,
              ...(typeof vorher.name === 'string' ? { vorher: vorher.name } : {}),
            },
          }
        : {}),
      ...(mitgliederVerwalten !== undefined
        ? {
            mitgliederVerwalten: {
              neu: mitgliederVerwalten,
              ...(typeof vorher.mitgliederVerwalten === 'boolean'
                ? { vorher: vorher.mitgliederVerwalten }
                : {}),
            },
          }
        : {}),
    }))
);

/** A position (1-based) for moving a meal within its day. */
export const positionSchema = z
  .number({ error: 'Bitte eine Position von 1 bis 100 wählen.' })
  .int({ error: 'Bitte eine Position von 1 bis 100 wählen.' })
  .min(1, { error: 'Bitte eine Position von 1 bis 100 wählen.' })
  .max(100, { error: 'Bitte eine Position von 1 bis 100 wählen.' });

const positiveId = (message: string) =>
  z.number({ error: message }).refine((id) => Number.isInteger(id) && id > 0, { error: message });

const einplanungFelder = {
  mahlzeitId: positiveId('Bitte eine Mahlzeit wählen.'),
  faktor: z.preprocess(
    (value) => (value === undefined ? 1 : leseFaktor(value)),
    z.number({ error: FAKTOR_FEHLER }).refine(faktorGueltig, { error: FAKTOR_FEHLER })
  ),
  zustaendigId: z.preprocess(
    (value) => (value === undefined ? null : value),
    positiveId('Bitte aus der Liste wählen.').nullable()
  ),
  zustaendigText: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''),
    z.string()
  ),
};

/** A member and a free name exclude each other; that message wins over the length. */
function zustaendigPruefen(
  { zustaendigId, zustaendigText }: { zustaendigId: number | null; zustaendigText: string },
  ctx: z.RefinementCtx
): void {
  const message =
    zustaendigId != null && zustaendigText
      ? 'Entweder ein Mitglied oder einen Namen.'
      : zustaendigText.length > 100
        ? 'Höchstens 100 Zeichen.'
        : undefined;
  if (message) ctx.addIssue({ code: 'custom', path: ['zustaendigText'], message });
}

/** A dish at a meal, or moved or copied to one. */
export const einplanungSchema = lenientObject({
  ...einplanungFelder,
  gerichtId: positiveId('Bitte ein Gericht wählen.'),
}).superRefine(zustaendigPruefen, { when: ALWAYS });

/** Where a dish created in the plan goes: its meal, factor and who is responsible. */
export const gerichtEinplanungSchema = lenientObject(einplanungFelder).superRefine(
  zustaendigPruefen,
  { when: ALWAYS }
);
