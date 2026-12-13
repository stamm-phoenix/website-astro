import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-13-05-reisetagebuch-loeschen',
  date: '2026-12-13',
  title: 'Reisetagebuch: Löschen unter „Mehr“',
  changes: [
    {
      text: 'Ein Reisetagebuch löschst du jetzt unter „⋯ Mehr“ und nicht mehr bei „Titel und Beschreibung“. Zur Bestätigung tippst du den Namen des Reisetagebuchs ein.',
      href: '/leitendenbereich/reisetagebuch',
    },
  ],
} satisfies ChangelogEntry;
