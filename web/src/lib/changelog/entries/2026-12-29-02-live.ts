import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-29-02-live',
  date: '2026-12-29',
  title: 'Änderungen anderer erscheinen schneller',
  changes: [
    {
      text: 'Beim Mitlesen eines Protokolls und in der Präsentation siehst du neue Texte meist nach etwa zwei Sekunden.',
      href: '/leitendenbereich/protokolle',
    },
    {
      text: 'Auf der Nikolaus-Fahrt erscheinen Änderungen der Dispo und abgehakte Besuche nach wenigen Sekunden statt nach bis zu einer Minute.',
      href: '/leitendenbereich/nikolaus-fahrt',
    },
    'Auch in der Essensplanung siehst du Änderungen der anderen schneller.',
  ],
} satisfies ChangelogEntry;
