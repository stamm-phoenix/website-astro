import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-27-02-fahrtenplanung',
  date: '2026-12-27',
  title: 'Schnellere Fahrtenplanung',
  changes: [
    {
      text: 'Bei großen Aktionen wird die Einteilung der Mitfahrenden schneller berechnet.',
      href: '/leitendenbereich/aktionen/fahrten',
    },
  ],
} satisfies ChangelogEntry;
