import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-03-abrechnung-belege',
  date: '2026-12-15',
  title: 'Abrechnung und Belege: Beträge auf dem Handy, Prüfen im festen Fuß',
  changes: [
    'In der Abrechnung stehen Einzelnachweise und Leihgebühren auf dem Handy als Zeilen untereinander. Den Betrag siehst du jetzt immer, auch ohne seitlich zu wischen.',
    'Bei den Leihgebühren trägst du Anzahl und Tage direkt in der Zeile ein und siehst den Betrag dazu.',
    'Ein langer Titel der Aktion bricht in der Abrechnung um, statt abgeschnitten zu werden.',
    'Wer Belege prüft, findet „Annehmen“ und „Ablehnen“ jetzt unten im Dialog. „Bearbeiten“ und „Löschen“ stehen unter „Mehr“.',
    {
      text: 'Bei den Belegen zeigt „Filter“ wieder einen Pfeil zum Aufklappen. „Beleg einreichen“ und „Eigenbeleg erstellen“ stehen nebeneinander, und die Angaben zu einem Beleg stehen in einer Zeile statt in mehreren Kästchen.',
      href: '/leitendenbereich/belege',
    },
    'Meldet die Prüfung eines Fotos „vollständig und lesbar“, ist das grün. Positionen, die die Kasse prüft, stehen extra darunter.',
    'Fehlt beim Eigenbeleg eine Angabe, springt die Seite beim Herunterladen zum ersten markierten Feld.',
  ],
} satisfies ChangelogEntry;
