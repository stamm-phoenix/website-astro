import { z } from 'zod';
import { choice, labeledText, lenientObject, parseWith } from './zod';

/** Validators of the guests of the Reisetagebuch (`docs/reisetagebuch.md`). */

/** A secret of a link: 32 random bytes, base64url without padding. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The secret of a link from a body, or `undefined` if it cannot be one. */
export function readReiseToken(body: unknown, key: string): string | undefined {
  const value = (body as Record<string, unknown> | null)?.[key];
  return typeof value === 'string' && TOKEN.test(value) ? value : undefined;
}

const anfrageSchema = lenientObject({
  name: labeledText('deinen Namen', 200, true),
  email: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
    z
      .email({ error: 'Bitte gib eine gültige E-Mail-Adresse ein.' })
      .max(254, { error: 'Die E-Mail-Adresse ist zu lang.' })
  ),
});

export interface ReiseAnfrageInput {
  name: string;
  email: string;
}

export function validateReiseAnfrage(body: unknown): ReiseAnfrageInput {
  return parseWith(anfrageSchema, body);
}

const linkSchema = lenientObject({
  link: choice('den Link', ['neu', 'aus'] as const).optional(),
  autoFreigabe: z
    .boolean({ error: 'Bitte wähle, ob Anfragen automatisch Zugang bekommen.' })
    .optional(),
});

export interface ReiseGastLinkAenderung {
  /** `neu`: a new secret (the old link stops working); `aus`: no link. */
  link?: 'neu' | 'aus';
  autoFreigabe?: boolean;
}

export function validateReiseGastLinkAenderung(body: unknown): ReiseGastLinkAenderung {
  return parseWith(linkSchema, body);
}

export type ReiseGastAktion = 'freigeben' | 'erneut-senden';

export function validateReiseGastAktion(body: unknown): ReiseGastAktion {
  return parseWith(
    lenientObject({ aktion: choice('die Aktion', ['freigeben', 'erneut-senden'] as const) }),
    body
  ).aktion;
}
