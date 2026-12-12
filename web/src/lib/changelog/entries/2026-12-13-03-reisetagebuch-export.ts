import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-13-03-reisetagebuch-export',
  date: '2026-12-13',
  title: 'Reisetagebuch als ZIP herunterladen',
  changes: [
    {
      text: 'Unter „Mehr“ lädst du ein Reisetagebuch als ZIP herunter: alle Fotos und Videos in voller Qualität, nach Tag sortiert und benannt, dazu alle Beiträge als Tabelle.',
      href: '/leitendenbereich/reisetagebuch',
    },
    'Die Datei „canva.csv“ im ZIP passt zum Massenimport in Canva: eine Zeile je Foto mit Tag, Titel, Ort und Text.',
  ],
} satisfies ChangelogEntry;
