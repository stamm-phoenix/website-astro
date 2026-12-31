import { isLeitendeOnly } from './aktion-stufen';
import type { Aktion } from './aktionen-model';

function formatDateToICS(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

function escapeICS(str: string | undefined): string {
  if (!str) return '';
  return str
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n?|\n/g, '\\n');
}

function foldContentLine(line: string): string {
  let folded = '';
  let bytes = 0;
  for (const character of line) {
    const characterBytes = Buffer.byteLength(character, 'utf8');
    if (bytes + characterBytes > 75) {
      folded += '\r\n ';
      bytes = 1; // The leading space counts toward the continuation line's limit.
    }
    folded += character;
    bytes += characterBytes;
  }
  return folded;
}

export function buildIcs(aktionen: Aktion[], calendarName: string, timestamp = Date.now()): string {
  const ICS_CONTENT = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DPSG Stamm Phoenix//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${calendarName}`,
    'X-WR-TIMEZONE:Europe/Berlin',
  ];

  const now = new Date(timestamp).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  for (const aktion of aktionen) {
    if (!aktion.start || !aktion.end) continue;

    const start = formatDateToICS(aktion.start);

    // ICS all-day events: DTEND is exclusive (day after the last day)
    const endDate = new Date(aktion.end);
    endDate.setUTCDate(endDate.getUTCDate() + 1);
    const end = endDate.toISOString().split('T')[0].replace(/-/g, '');

    ICS_CONTENT.push('BEGIN:VEVENT');
    ICS_CONTENT.push(`UID:${aktion.id}@dpsg-phoenix.de`);
    ICS_CONTENT.push(`DTSTAMP:${now}`);
    ICS_CONTENT.push(`DTSTART;VALUE=DATE:${start}`);
    ICS_CONTENT.push(`DTEND;VALUE=DATE:${end}`);
    ICS_CONTENT.push(`SUMMARY:${escapeICS(aktion.title)}`);

    // The staff calendar is also accessible without signing in.
    if (aktion.meetingPoint && !isLeitendeOnly(aktion)) {
      ICS_CONTENT.push(`LOCATION:${escapeICS(aktion.meetingPoint)}`);
    }

    if (aktion.campflow_link) {
      ICS_CONTENT.push(`URL:${aktion.campflow_link}`);
    }

    ICS_CONTENT.push('END:VEVENT');
  }

  ICS_CONTENT.push('END:VCALENDAR');

  return `${ICS_CONTENT.map(foldContentLine).join('\r\n')}\r\n`;
}
