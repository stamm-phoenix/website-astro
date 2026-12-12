import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-12-04-reisetagebuch-gaeste',
  date: '2026-12-12',
  title: 'Reisetagebuch: Gäste ohne Konto',
  changes: [
    {
      text: 'Unter „Personen“ erstellst du einen Einladungslink für Familie und Freunde ohne Konto. Wer ihn öffnet, fragt mit Name und E-Mail-Adresse an und bekommt nach deiner Freigabe einen persönlichen Link per E-Mail.',
      href: '/leitendenbereich/reisetagebuch',
    },
    'Mit „Anfragen automatisch freigeben“ bekommen Gäste ihren Link sofort, ohne dass jemand freigibt.',
    'Neue Anfragen kommen per E-Mail an alle Besitzer:innen und stehen oben im Reisetagebuch.',
    'Gäste lesen nur. Unter „Personen“ siehst du, wer Zugang hat und wann jemand zuletzt da war, und kannst einen Zugang jederzeit entfernen.',
  ],
} satisfies ChangelogEntry;
