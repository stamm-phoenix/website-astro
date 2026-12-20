/**
 * Mentioning people with `@` in the text of the minutes (#547): what is being searched for at the
 * cursor and which people match. Shared by the Markdown fields and the formatting editor; the
 * syntax itself is in `api/lib/protokoll-markdown.ts`.
 */
import { erwaehnbar } from '../../../api/lib/protokoll-markdown';
import type { PersonOption } from '../../../api/lib/protokoll-editor-model';

export { erwaehnbar, erwaehnungMarkdown } from '../../../api/lib/protokoll-markdown';

/** People offered at most; typing more letters narrows the list. */
export const MAX_TREFFER = 8;

/** An `@` being typed: the letters after it and where the `@` is in the text before the cursor. */
export interface ErwaehnungSuche {
  query: string;
  /** Offset of the `@` from the start of the text passed to `erwaehnungSuche`. */
  start: number;
}

/**
 * `@` at the start or after a space or bracket, then up to two words: first and last name. An
 * `@` inside a word (an e-mail address) starts no search.
 */
const SUCHE = /(?:^|[\s(])@([\p{L}\p{N}.'-]{0,30}(?: [\p{L}\p{N}.'-]{0,30})?)$/u;

/** The search at the end of `textBefore` (the text up to the cursor), or `null`. */
export function erwaehnungSuche(textBefore: string): ErwaehnungSuche | null {
  const match = SUCHE.exec(textBefore);
  if (!match) return null;
  return { query: match[1], start: textBefore.length - match[1].length - 1 };
}

function normalize(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss');
}

/**
 * The people matching the letters after the `@`: names starting with them first, then names
 * with a word starting with them, then names containing them; only people with a login, as only
 * they can be notified. Keeps the order of `personen` (leaders first) within each rank.
 */
export function erwaehnungTreffer(
  personen: readonly PersonOption[],
  query: string,
  max = MAX_TREFFER
): PersonOption[] {
  const q = normalize(query.trim());
  const ranked: PersonOption[][] = [[], [], []];
  const seen = new Set<string>();
  for (const person of personen) {
    if (!erwaehnbar(person)) continue;
    const key = person.login.trim().toLowerCase();
    if (seen.has(key)) continue;
    const name = normalize(person.name);
    let rank: number;
    if (name.startsWith(q)) rank = 0;
    else if (name.split(/[\s-]+/).some((word) => word.startsWith(q))) rank = 1;
    else if (q.length >= 2 && (name.includes(q) || normalize(person.login).startsWith(q))) {
      rank = 2;
    } else continue;
    seen.add(key);
    ranked[rank].push(person);
  }
  return ranked.flat().slice(0, max);
}

/** The one person a typed `@Name` stands for, or `null` for no or several matches. */
export function erwaehnungEindeutig(
  personen: readonly PersonOption[],
  query: string
): PersonOption | null {
  if (query.trim().length < 2) return null;
  const treffer = erwaehnungTreffer(personen, query, 2);
  return treffer.length === 1 ? treffer[0] : null;
}

/**
 * A space typed right after `@Lea` without picking from the list: the person, if exactly one
 * matches, and where the `@` starts in `textBefore` (the text up to the cursor, with the space).
 */
export function erwaehnungAufloesen(
  textBefore: string,
  personen: readonly PersonOption[]
): { person: PersonOption; start: number } | null {
  if (!textBefore.endsWith(' ')) return null;
  const suche = erwaehnungSuche(textBefore.slice(0, -1));
  const person = suche && erwaehnungEindeutig(personen, suche.query);
  return suche && person ? { person, start: suche.start } : null;
}

/** Names typed after an `@` that stay plain text: no mention link around them. */
const OFFEN = /(?:^|[\s(])@([\p{L}][\p{L}\p{N}.'-]*)/gu;

/** A name at the very end of the text is still being typed and not listed. */
export function offeneErwaehnungen(text: string): string[] {
  return [...text.matchAll(OFFEN)]
    .filter((match) => match.index + match[0].length < text.length)
    .map((match) => match[1]);
}
