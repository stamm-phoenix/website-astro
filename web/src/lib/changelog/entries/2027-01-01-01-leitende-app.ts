import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2027-01-01-01-leitende-app',
  date: '2027-01-01',
  title: 'Leitendenbereich für Android und iPhone testen',
  changes: [
    {
      text: 'In der Testversion der App meldest du dich direkt in der App mit deinem Microsoft-Konto an und kannst nach den Bereichen suchen, die für dich freigeschaltet sind. Wenn die Anmeldung nicht lädt, kannst du sie direkt erneut versuchen.',
      href: '/leitendenbereich',
    },
    {
      text: 'Zwischen „Übersicht“ und „Menü“ findest du die gleichen drei Bereiche wie auf der Website. Unter „Einstellungen“ kannst du deine Favoriten für alle Geräte ändern.',
      href: '/leitendenbereich',
    },
    {
      text: 'Auf Android folgt die App dem Gerät. Unter „Darstellung“ kannst du selbst zwischen One UI und Material wechseln. Auf dem iPhone verwenden die Bedienelemente ab iOS 26 Liquid Glass.',
      href: '/leitendenbereich',
    },
    {
      text: 'Du kannst unterwegs Aufgaben anlegen, Zuständige auswählen und Aufgaben als erledigt markieren oder wieder öffnen.',
      href: '/leitendenbereich/aufgaben',
    },
  ],
} satisfies ChangelogEntry;
