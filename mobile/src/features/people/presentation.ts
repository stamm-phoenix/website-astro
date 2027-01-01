import type { Row } from '../model';

export const stufen = {
  woelflinge: 'Wölflinge',
  jupfis: 'Jungpfadfinder',
  pfadis: 'Pfadfinder',
  rover: 'Rover',
} as const;

export function details(values: [string, string | undefined | null][]): Row[] {
  return values.flatMap(([title, detail]) => (detail ? [{ title, detail }] : []));
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

export function dayLabel(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  return `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}`;
}

export function berlinToday(): string {
  const parts = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return ['year', 'month', 'day']
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join('-');
}

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function matches(query: string, values: string[]): boolean {
  const fold = (value: string): string =>
    value
      .toLocaleLowerCase('de')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const haystack = fold(values.join(' '));
  return fold(query)
    .trim()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

export function choices(values: string[]): { label: string; value: string }[] {
  return values.map((value) => ({ label: value, value }));
}
