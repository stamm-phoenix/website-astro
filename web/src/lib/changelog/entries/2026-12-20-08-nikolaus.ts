import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-20-08-nikolaus',
  date: '2026-12-20',
  title: 'Nikolausdienst: Startpunkt per Adresse, Dispo-Karte lesbarer',
  changes: [
    {
      text: 'In der Steuerung findest du den Startpunkt der Teams jetzt auch über „Adresse suchen“. Wähle einen Treffer aus der Liste, der Punkt springt auf die Karte.',
      href: '/leitendenbereich/nikolaus-steuerung',
    },
    'In der Dispo-Karte liegen Besuche am selben Haus nicht mehr übereinander. Sie sind nebeneinander angeordnet und lassen sich einzeln antippen.',
    'In der Einteilung heißt der Link zum Benennen eines Teams jetzt „Team A benennen“, danach „Name von Team A ändern“.',
  ],
} satisfies ChangelogEntry;
