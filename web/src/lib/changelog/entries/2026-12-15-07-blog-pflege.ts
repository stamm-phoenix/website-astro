import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-07-blog-pflege',
  date: '2026-12-15',
  title: 'Blog, Redaktion, Leitende, Downloads und Fragen: klarere Rückmeldungen',
  changes: [
    {
      text: 'Hast du einen Beitrag selbst zur Prüfung eingereicht, siehst du „Freigeben“ und „Zurückgeben“ nicht mehr. Dort steht, dass eine andere Person den Beitrag prüfen muss. Fehler eines Knopfs erscheinen direkt unter dem Knopf.',
      href: '/leitendenbereich/blog',
    },
    'Im Blog-Editor springt der Cursor nach einem Fehler ins erste Feld, das du noch ausfüllen musst. „Löschen“ steht neben „Als Entwurf speichern“, die Bilder erscheinen, sobald der Beitrag angelegt ist. Eingereicht und geprüft zeigen den Namen der Person und Datum mit Uhrzeit ohne Sekunden.',
    {
      text: 'In der Redaktionsübersicht steht die Meldung nach „Als geprüft markieren“ an der Stelle des Knopfs, die Liste springt nicht mehr, und der Knopf verschwindet, sobald der Inhalt geprüft ist.',
      href: '/leitendenbereich/redaktion',
    },
    {
      text: 'Bei den Leitenden steht „Foto gespeichert.“ direkt unter den Foto-Knöpfen. Die Team-Filter und die Teams im Dialog stehen in gleichmäßigen Spalten, und jede Person in der Liste hat einen Pfeil.',
      href: '/leitendenbereich/leitende',
    },
    {
      text: 'Bei den Downloads sagt der Lösch-Dialog nicht mehr zweimal dasselbe, „Umbenannt in …“ steht über der Liste, und die Upload-Zeile zeigt nach dem Umbenennen den neuen Namen. Größe und Sichtbarkeit findest du hinter dem (i) beim Hochladen.',
      href: '/leitendenbereich/downloads',
    },
    {
      text: 'Bei den Fragen und Antworten schaltest du „Auf der Website veröffentlichen“ mit einem Schalter. Der Link zur öffentlichen Seite ist leichter zu treffen, und der Stand der Liste steht dabei.',
      href: '/leitendenbereich/fragen-und-antworten',
    },
    'Bei den Personen heißt es jetzt „Keine Person in CampFlow zugeordnet“ und „Im Protokoll wählbar“.',
  ],
} satisfies ChangelogEntry;
