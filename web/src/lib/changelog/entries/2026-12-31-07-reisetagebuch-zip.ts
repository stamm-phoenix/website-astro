import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-31-07-reisetagebuch-zip',
  date: '2026-12-31',
  title: 'Reisetagebuch prüft Fotos und Videos beim ZIP-Export',
  changes: [
    {
      text: 'Wenn jemand Fotos oder Videos hinzufügt, entfernt oder umsortiert, bittet dich der ZIP-Export, das Reisetagebuch neu zu laden. So passen die Dateinummern zu den Tabellen.',
      href: '/leitendenbereich/reisetagebuch/tagebuch',
    },
  ],
} satisfies ChangelogEntry;
