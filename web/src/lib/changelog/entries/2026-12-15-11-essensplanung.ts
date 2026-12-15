import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-11-essensplanung',
  date: '2026-12-15',
  title: 'Essensplanung: leichter am Handy, klarere Wörter',
  changes: [
    'Im Plan der Essensplanung sind am Handy alle Knöpfe, Felder und Häkchen groß genug für den Finger, auch die Reiter, die Pfeile und „Plan als PDF“.',
    'Mahlzeiten und Gerichte tragen keine Nummern wie „1_2_1“ mehr. Stattdessen steht dort „Tag 1, Mittagessen“. Portionen sind gerundet, zum Beispiel „47 Portionen“, und Datumsangaben stehen mit zwei Ziffern, zum Beispiel „So., 01.08.2027“.',
    'Die Knöpfe zum Prüfen und Schreiben von Rezepten heißen jetzt „Zutaten prüfen lassen“, „Doppelte Zutaten finden“, „Gericht prüfen lassen“ und „Gericht schreiben lassen“.',
    'Bei den Mitgliedern steht jetzt „Zu Besitzer*in machen“ und „Nur bearbeiten lassen“, und Besitzer*innen werden überall mit Stern geschrieben.',
    {
      text: 'In der Steuerung der Essensplanung sind „Externe dürfen Planungen anlegen“ und „Wartungsmodus“ jetzt Schalter mit „An“ und „Aus“. „Zu meinen Planungen“ führt zur Liste deiner Planungen.',
      href: '/leitendenbereich/essensplanung-steuerung',
    },
    'Öffnest du die Essensplanung mit einem abgelaufenen Link, sagt die Seite jetzt klar, was los ist und wo du einen neuen Link bekommst. Eine Planung, die du über zwei Links geöffnet hast, steht auf der Startseite nur noch einmal.',
  ],
} satisfies ChangelogEntry;
