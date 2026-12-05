import type { ChangelogEntry } from '../../changelog';

const entry: ChangelogEntry = {
  id: '2026-12-05-01-nikolaus-angaben',
  date: '2026-12-05',
  title: 'Nikolausdienst: Angaben einer Familie ändern',
  changes: [
    {
      text: 'In den Details einer Anmeldung kannst du mit „Angaben ändern“ alles ändern, was die Familie selbst ändern kann, zum Beispiel eine andere Adresse für den Besuch. Das geht auch nach der Frist für die Familie.',
      href: '/leitendenbereich/nikolaus',
    },
    'Die Familie bekommt eine E-Mail mit allen Änderungen und dem aktuellen Stand. Änderst du die E-Mail-Adresse, bekommt nur die neue Adresse einen Link zum Termin, die bisherige einen Hinweis ohne Link.',
    'In den Details stehen die Knöpfe jetzt in zwei Spalten, „Nachricht schreiben“ heißt dort jetzt „Nachricht senden“.',
    'Hat die Familie in der Zwischenzeit selbst etwas geändert, bleibt ihre Änderung erhalten und deine Eingaben bleiben stehen, bis du noch einmal speicherst.',
  ],
};

export default entry;
