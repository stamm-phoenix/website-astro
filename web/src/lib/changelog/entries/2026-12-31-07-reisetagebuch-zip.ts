import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-31-07-reisetagebuch-zip',
  date: '2026-12-31',
  title: 'Reisetagebuch prüft Fotos und Videos beim ZIP-Export',
  changes: [
    {
      text: 'Wenn sich Fotos oder Videos seit dem Öffnen des Reisetagebuchs geändert haben, bittet dich der ZIP-Export, die Seite neu zu laden.',
      href: '/leitendenbereich/reisetagebuch/tagebuch',
    },
  ],
} satisfies ChangelogEntry;
