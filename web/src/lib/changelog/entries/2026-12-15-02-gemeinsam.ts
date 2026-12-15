import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-02-gemeinsam',
  date: '2026-12-15',
  title: 'Formulare: Fehler verschwinden beim Tippen, dunkler Modus lesbarer',
  changes: [
    'Hast du ein Feld falsch oder leer gelassen, verschwindet die rote Markierung, sobald du das Feld änderst. Du musst nicht mehr erneut speichern, um sie loszuwerden.',
    'Nach „Speichern“ springt der Cursor in das erste Feld, das noch fehlt. Darüber steht nur noch ein Satz, zum Beispiel „Bitte prüfe die 2 markierten Felder.“',
    'Im dunklen Modus sind Kästchen und runde Auswahlknöpfe jetzt immer gut zu sehen, auch wenn sie nicht gewählt sind.',
    'Karten: Die Quellenzeile unten und die Zoomknöpfe passen zum hellen und zum dunklen Modus. Die Zoomknöpfe sind größer und lassen sich auf dem Handy leichter treffen.',
    'Merkmale eintragen, zum Beispiel bei den Nikolaus-Helfenden: Das Feld hat nur noch einen Rahmen, und „Hinzufügen“ sieht nicht mehr abgeschaltet aus.',
  ],
} satisfies ChangelogEntry;
