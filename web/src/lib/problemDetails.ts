import { formatDateTime } from './format';
import type { StaffProblemMeldung } from './problemMelden';

/**
 * The technical details of a report as the dialog shows them, without empty rows. The version of
 * the website is left out: leaders cannot read a commit hash, and the issue text carries it.
 */
export function problemDetails(meldung: StaffProblemMeldung): [name: string, value: string][] {
  const { context } = meldung;
  const rows: [string, string][] = [
    ['Meldung', `PM-${meldung.id}`],
    ['Eingang', formatDateTime(meldung.createdAt)],
    ['Bearbeitet von', meldung.reviewedBy],
    ['Bearbeitet am', meldung.reviewedAt ? formatDateTime(meldung.reviewedAt) : ''],
    ['Gemeldet über', meldung.entry === 'fehler' ? 'Fehleranzeige' : 'Link „Problem melden“'],
    ['Seite', context.page],
    ['Bereich', context.module],
    ['Fehlercode', context.errorCode],
    ['Status', context.httpStatus === null ? '' : String(context.httpStatus)],
    ['Aktion', context.action],
    ['Nummer der Anfrage', context.correlationId],
    ['Gemeldet auf', meldung.environment === 'vorschau' ? 'Testseite' : 'Echte Seite'],
    ['Browser', context.browser],
    ['Fenstergröße', context.viewport],
  ];
  return rows.filter(([, value]) => value !== '');
}
