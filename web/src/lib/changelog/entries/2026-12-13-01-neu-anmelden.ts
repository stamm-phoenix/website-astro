import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-13-01-neu-anmelden',
  date: '2026-12-13',
  title: 'Anmelden und Abmelden im Leitendenbereich',
  changes: [
    'Beim Abmelden löscht die Website auch im neuen Leitendenbereich die auf dem Gerät gespeicherte Nikolausroute und gesicherte Formulareingaben.',
    'Wenn du dich in der App auf dem iPhone neu anmeldest, fragt die Website bei gesicherten Eingaben nicht mehr zusätzlich, ob du sie verwerfen willst.',
  ],
} satisfies ChangelogEntry;
