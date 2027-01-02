import type { AnwesenheitMeeting } from 'api/lib/anwesenheit-model';
import type { Row } from '../model';

interface Month {
  held: number;
  cancelled: number;
  members: number;
  excused: number;
  guests: number;
}

export function guestCount(count: number): string {
  return count === 1 ? '1 Gast' : count + ' Gäste';
}

export function attendanceMonths(meetings: AnwesenheitMeeting[], today?: string): Row[] {
  let minimum = '';
  if (today) {
    const oldest = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    oldest.setUTCMonth(oldest.getUTCMonth() - 11);
    minimum = oldest.toISOString().slice(0, 7);
  }
  const months = new Map<string, Month>();

  for (const meeting of meetings) {
    const key = meeting.date.slice(0, 7);
    if (key < minimum) continue;
    const month = months.get(key) ?? { held: 0, cancelled: 0, members: 0, excused: 0, guests: 0 };
    if (meeting.cancelled) month.cancelled += 1;
    else {
      month.held += 1;
      month.members += meeting.members;
      month.excused += meeting.excused;
      month.guests += meeting.guests;
    }
    months.set(key, month);
  }

  const peak = Math.max(0, ...[...months.values()].map(({ held, members }) => held ? members / held : 0));
  return [...months.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, month]) => {
      const average =
        month.held === 0
          ? '–'
          : (month.members / month.held).toLocaleString('de-DE', { maximumFractionDigits: 1 });
      return {
        title: new Intl.DateTimeFormat('de-DE', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(`${key}-01T00:00:00Z`)),
        bar: month.held && peak ? month.members / month.held / peak : 0,
        subtitle: `${month.held} stattgefunden · ${month.cancelled} ausgefallen`,
        detail: `Ø ${average} ${average === '1' ? 'Kind' : 'Kinder'} · ${month.excused} entschuldigt · ${guestCount(month.guests)}`,
      };
    });
}
