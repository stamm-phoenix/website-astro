import { fetchApi, sendApi } from './api';
import { confirmAction } from './confirm';
import { formatShortDate } from './nikolausAdmin';
import { applyTeamCount, teamsText, visitsText } from './nikolausTeamzahl';
import type { StaffNikolausSteuerung } from './types/nikolaus';

/** A notice for the Einteilung. */
export interface TeamCountNotice {
  text: string;
  kind: 'warning' | 'error';
}

const STEUERUNG = {
  load: () => fetchApi<StaffNikolausSteuerung>('/intern/nikolaus/steuerung'),
  save: (body: Record<string, unknown>) =>
    sendApi('PUT', '/intern/pflege/nikolaus-steuerung', body),
  confirm: confirmAction,
};

/**
 * Asks and writes a number of teams tried out in the Einteilung into the Steuerung. Returns
 * `saved`, `cancelled` when the user kept the old number at the first question, or the notice
 * saying why it was not saved; errors of the request are thrown.
 */
export async function takeOverTeamCount(
  date: string,
  count: number,
  official: number
): Promise<'saved' | 'cancelled' | TeamCountNotice> {
  const before = `Bisher ${official === 1 ? 'ist es' : 'sind es'} ${teamsText(official)}.`;
  const shortDate = formatShortDate(date).replace(/\.$/, '');
  if (
    !(await confirmAction({
      title: `${teamsText(count)} am ${formatShortDate(date)} anbieten?`,
      message:
        count < official
          ? `${before} Familien können dann pro Termin nur noch ${visitsText(count)} buchen. Schon gebuchte Termine bleiben; passen sie nicht mehr, verlegst du sie danach.`
          : `${before} Familien können dann pro Termin ${visitsText(count)} buchen.`,
      confirmLabel: 'In die Steuerung übernehmen',
      tone: 'neutral',
    }))
  ) {
    return 'cancelled';
  }
  const applied = await applyTeamCount(STEUERUNG, date, count, {
    teams: teamsText(count),
    day: shortDate,
  });
  switch (applied.status) {
    case 'saved':
      return 'saved';
    case 'missing':
      return {
        text: `Den ${shortDate} gibt es in der Steuerung nicht mehr; die Teamzahl wurde nicht übernommen. Lade die Einteilung neu.`,
        kind: 'error',
      };
    case 'declined':
      return { text: `Die Teamzahl am ${shortDate} wurde nicht übernommen.`, kind: 'warning' };
    case 'blocked':
      return {
        text: `Die Teamzahl am ${shortDate} wurde nicht übernommen. ${applied.conflicts.join(' ')}`,
        kind: 'error',
      };
    case 'changed':
      return {
        text: 'Inzwischen hat sich noch etwas geändert; die Teamzahl wurde nicht übernommen. Bitte noch einmal übernehmen.',
        kind: 'error',
      };
  }
}
