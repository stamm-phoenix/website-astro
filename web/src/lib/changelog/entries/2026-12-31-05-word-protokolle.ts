import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-31-05-word-protokolle',
  date: '2026-12-31',
  title: 'Verschobene Aufgaben in Word-Protokollen',
  changes: [
    {
      text: 'Wenn du in Word mit aktivierter Änderungsverfolgung Text verschiebst, liest der Import ihn nur noch an der neuen Stelle.',
      href: '/leitendenbereich/protokolle',
    },
  ],
} satisfies ChangelogEntry;
