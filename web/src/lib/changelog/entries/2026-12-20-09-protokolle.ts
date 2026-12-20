import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-20-09-protokolle',
  date: '2026-12-20',
  title: 'Protokolle: Präsentation zum Blättern, @Namen werden erkannt',
  changes: [
    'In der Präsentation springst du mit ‹ und › zum vorigen und nächsten Tagesordnungspunkt.',
    'Tippst du „@Lea “ und nur eine Person passt, wird daraus die Erwähnung. Bleibt ein @Name ohne Person im Text stehen, weist dich das Protokoll darauf hin, dass niemand benachrichtigt wird.',
    {
      text: 'In der Liste zeigen Protokolle im Editor und Word-Dateien zuerst die drei neuesten. Bei Word-Dateien liegt „PDF herunterladen“ hinter „Mehr“.',
      href: '/leitendenbereich/protokolle',
    },
    'Auf dem Handy stehen Griff, Pfeile und Löschen eines Tagesordnungspunkts in einer Zeile mit großen Tippflächen, der Titel darunter.',
  ],
} satisfies ChangelogEntry;
