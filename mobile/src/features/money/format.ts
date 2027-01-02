let euroFormat: Intl.NumberFormat | undefined;
let calendar: Intl.DateTimeFormat | undefined;
const berlinDate = () => calendar ??= new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function euro(cent: number): string {
  euroFormat ??= new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
  return euroFormat.format(cent / 100);
}

export function date(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value.split('-').reverse().join('.')
    : berlinDate().format(parsed);
}

export function today(): string {
  const values = Object.fromEntries(berlinDate().formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function validDay(value: string, lastDay: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '2000-01-01' || value > lastDay) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function join(...parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(' · ');
}

export function campflowStand(value: string | null): string | undefined {
  const day = date(value);
  return day ? `Stand aus CampFlow vom ${day}` : undefined;
}
