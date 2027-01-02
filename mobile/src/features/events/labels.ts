const dayLabel = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeZone: 'Europe/Berlin',
});

const timestampLabel = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Berlin',
});

export function day(value: string | null): string {
  const parsed = value ? new Date(value) : null;
  return parsed && Number.isFinite(parsed.getTime()) ? dayLabel.format(parsed) : '';
}

export function timestamp(value: string): string {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? timestampLabel.format(parsed) : '';
}

export function dayRange(start: string | null, end: string | null): string {
  const from = day(start);
  const to = day(end);
  return from && to && from !== to ? `${from} – ${to}` : from || to;
}

export function join(values: readonly (string | null | undefined)[]): string {
  return values.filter(Boolean).join(' · ');
}

export function count(value: number, singular: string, plural: string): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

export function teamLabel(team: { name: string; label?: string }): string {
  return team.label ? `Team ${team.name} – ${team.label}` : `Team ${team.name}`;
}

export function plainTextHtml(value = ''): string {
  return value.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '<br>');
}
