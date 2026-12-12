import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-12-05-reisetagebuch-reaktionen',
  date: '2026-12-12',
  title: 'Reisetagebuch: Reaktionen und Kommentare',
  changes: [
    {
      text: 'Unter jedem Beitrag und in der Großansicht jedes Fotos reagierst du mit einem Emoji und schreibst Kommentare.',
      href: '/leitendenbereich/reisetagebuch',
    },
    'Gäste ohne Konto können auch reagieren und kommentieren. Wer einen Kommentar geschrieben hat, kann ihn löschen; Besitzer:innen können jeden Kommentar löschen.',
  ],
} satisfies ChangelogEntry;
