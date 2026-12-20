import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-20-10-aktionen',
  date: '2026-12-20',
  title: 'Aktionen und Fahrten',
  changes: [
    {
      text: 'Auf der Seite einer Aktion änderst du Stufen und Beschreibung jetzt direkt über „Stufen und Text“.',
      href: '/leitendenbereich/aktionen',
    },
    'In der Liste der Fahrten steht bei jeder Aktion, ob schon Autos geplant sind.',
  ],
} satisfies ChangelogEntry;
