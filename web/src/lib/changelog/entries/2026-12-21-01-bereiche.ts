import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-21-01-bereiche',
  date: '2026-12-21',
  title: 'Bereiche, Aufgaben und Protokolle schneller finden',
  changes: [
    'Bei Aufgaben, Belegen, Mitgliedern und im Verleih kannst du Suche und Filter auf einmal zurücksetzen.',
    'Auf der Übersicht kannst du direkt zu „Für dich“ und „Alle Bereiche“ springen. Im Menü siehst du schon vor dem Aufklappen, welche Bereiche zu einem Thema gehören.',
    'In der Bereichssuche kannst du mit den Pfeiltasten einen Treffer auswählen und ihn mit der Eingabetaste öffnen.',
    {
      text: 'Du kannst Aufgaben nach Titel oder Beschreibung durchsuchen und die Suche mit deinen Filtern kombinieren.',
      href: '/leitendenbereich/aufgaben',
    },
    {
      text: 'Du findest auch ältere Protokolle im Editor über den Titel oder das Sitzungsdatum.',
      href: '/leitendenbereich/protokolle',
    },
  ],
} satisfies ChangelogEntry;
