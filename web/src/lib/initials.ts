/** Titles that come before a name and do not belong to the initials. */
const TITLES = new Set([
  'dr',
  'prof',
  'pfarrer',
  'pastor',
  'pater',
  'diakon',
  'kaplan',
  'frau',
  'herr',
]);

/** Up to two initials of a name, without leading titles: „Pfarrer Thomas Wimmer“ gives „TW“. */
export function initialsOf(name: string): string {
  const parts = name.split(/\s+/);
  const withoutTitles = parts.filter((part) => !TITLES.has(part.replace(/\.$/, '').toLowerCase()));
  return (withoutTitles.length > 0 ? withoutTitles : parts)
    .map((part) => /\p{L}/u.exec(part)?.[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}
