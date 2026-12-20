import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-20-04-protokolle',
  date: '2026-12-20',
  title: 'Protokolle: Präsentation folgt dem Cursor, Tab springt zwischen Punkten',
  changes: [
    'In der Präsentation bleibt bei langen Texten die Stelle, an der gerade geschrieben wird, in der Bildmitte, nicht die Mitte des ganzen Punkts.',
    'Eine leere Zeile im Protokolltext ist in Präsentation, Ansicht und PDF eine leere Zeile und zeigt nicht mehr „&nbsp;“.',
    {
      text: 'Beim Schreiben springst du mit Tab zum nächsten Tagesordnungspunkt und mit Umschalt+Tab zum vorigen. In Listen und Tabellen rückt Tab weiterhin ein oder wechselt die Zelle.',
      href: '/leitendenbereich/protokolle',
    },
  ],
} satisfies ChangelogEntry;
