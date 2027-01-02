import type { Field } from '../model';

export function choices<Key extends string>(
  labels: Record<Key, string>
): NonNullable<Field['choices']> {
  return (Object.keys(labels) as Key[]).map((value) => ({ value, label: labels[value] }));
}

export const yesNo = choices({ yes: 'Ja', no: 'Nein' });

export function whole(value: string | undefined, min: number, max: number, label: string): number {
  const input = value?.trim() ?? '';
  const count = Number(input);
  if (!/^\d+$/.test(input) || !Number.isSafeInteger(count) || count < min || count > max) {
    throw new Error(`${label}: Bitte eine ganze Zahl zwischen ${min} und ${max} eingeben.`);
  }
  return count;
}

export function stringValue(
  value: string | undefined,
  max: number,
  label: string,
  required = false
): string {
  const input = value?.trim() ?? '';
  if (required && !input) throw new Error(`${label}: Bitte etwas eingeben.`);
  if (input.length > max) throw new Error(`${label}: Höchstens ${max} Zeichen.`);
  return input;
}

export function dateValue(value: string | undefined, label: string): string {
  const input = value?.trim() ?? '';
  const date = new Date(`${input}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== input
  ) {
    throw new Error(`${label}: Bitte ein gültiges Datum im Format JJJJ-MM-TT eingeben.`);
  }
  return input;
}

export function day(value: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return parts ? `${parts[3]}.${parts[2]}.${parts[1]}` : value;
}

export function period(start: string | null, end: string | null): string {
  if (!start) return 'Kein Zeitraum';
  return end && end !== start ? `${day(start)} bis ${day(end)}` : day(start);
}

export function dateTime(value: string): string {
  return new Date(value).toLocaleString('de-DE', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Berlin',
  });
}

export function newRequestId(): string {
  // The key deduplicates retries of one user action. It is not a credential.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (part) => {
    const random = Math.floor(Math.random() * 16);
    return (part === 'x' ? random : (random & 3) | 8).toString(16);
  });
}

export function decimal(
  value: string | undefined, min: number, max: number, places: number, label: string
): number {
  const text = value?.trim().replace(',', '.') ?? '';
  const amount = Number(text);
  if (!/^\d+(?:\.\d+)?$/.test(text) || (text.split('.')[1]?.length ?? 0) > places
    || amount < min || amount > max) {
    throw new Error(`${label}: Bitte eine Zahl zwischen ${min} und ${max} mit höchstens ${places} Nachkommastellen eingeben.`);
  }
  return amount;
}
