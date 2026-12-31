import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-31-02-kalenderexport',
  date: '2026-12-31',
  title: 'Kalenderexport mit langen Titeln und Links',
  changes: [
    {
      text: 'Der Kalenderexport formatiert auch lange Aktionstitel und Anmeldelinks so, dass Kalender-Apps sie vollständig einlesen können.',
      href: '/leitendenbereich/aktionen',
    },
  ],
} satisfies ChangelogEntry;
