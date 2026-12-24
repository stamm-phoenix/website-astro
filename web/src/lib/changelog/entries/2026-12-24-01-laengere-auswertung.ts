import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-24-01-laengere-auswertung',
  date: '2026-12-24',
  title: 'Automatische Vorschläge brechen seltener ab',
  changes: [
    {
      text: 'Wenn du dir ein Gericht für die Essensplanung vorschlagen lässt, darf das jetzt länger dauern und bricht seltener ab.',
      href: '/leitendenbereich/essensplanungen',
    },
    {
      text: 'Dasselbe gilt für die Korrekturvorschläge zu langen Protokollen.',
      href: '/leitendenbereich/protokolle',
    },
    {
      text: 'Auch lange Zeitpläne werden in der Abrechnung zuverlässiger ausgelesen.',
      href: '/leitendenbereich/abrechnung',
    },
  ],
} satisfies ChangelogEntry;
