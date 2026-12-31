import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-31-03-zeitplan-csv',
  date: '2026-12-31',
  title: 'Umlaute beim Zeitplanimport aus CSV',
  changes: [
    {
      text: 'Beim Übernehmen eines Zeitplans aus älteren Excel-CSV-Dateien bleiben Umlaute und Sonderzeichen erhalten.',
      href: '/leitendenbereich/abrechnung',
    },
  ],
} satisfies ChangelogEntry;
