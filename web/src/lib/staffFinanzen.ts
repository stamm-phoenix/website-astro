import type { StaffModule } from './staffModuleTypes';

export const FINANZ_MODULES: StaffModule[] = [
  {
    href: '/leitendenbereich/kostenstellen',
    title: 'Kostenstellen',
    wrap: 'Kosten|stellen',
    description:
      'Einnahmen, Ausgaben und Saldo je Kostenstelle und Kategorie aus CampFlow.',
    intro:
      'Summen aller Buchungen in CampFlow über den gesamten Zeitraum, je Kostenstelle und je Kategorie; ist ein Jahr gewählt, gelten alle Zahlen nur für dieses Jahr. „Offen“ ist der Teil, der noch keiner Zahlung auf dem Konto zugeordnet ist: bei Einnahmen zum Beispiel unbezahlte Beiträge, bei Ausgaben noch nicht erstattete Auslagen.',
    roles: ['team_kasse', 'team_vorstand'],
    keywords: [
      'kasse',
      'vorstand',
      'kategorie',
      'saldo',
      'einnahmen',
      'ausgaben',
      'haushalt',
      'budget',
      'statistik',
      'auswertung',
      'geld',
    ],
    icon: 'M21 12a9 9 0 1 1-9-9v9zM15 3.5A9 9 0 0 1 20.5 9H15z',
  },
  {
    href: '/leitendenbereich/sphaeren',
    title: 'Sphären',
    description: 'Einnahmen, Ausgaben und Saldo je Sphäre aus CampFlow.',
    intro:
      'Summen aller Buchungen in CampFlow, aufgeteilt nach der Sphäre, die ihre Kategorie in CampFlow hat. Ist ein Jahr gewählt, gelten alle Zahlen nur für dieses Jahr. „Ohne Sphäre“ sammelt Buchungen ohne Kategorie und Kategorien, denen in CampFlow keine Sphäre zugeordnet ist. „Offen“ ist der Teil, der noch keiner Zahlung auf dem Konto zugeordnet ist.',
    roles: ['team_kasse', 'team_vorstand'],
    keywords: [
      'kasse',
      'vorstand',
      'sphäre',
      'ideeller bereich',
      'zweckbetrieb',
      'vermögensverwaltung',
      'wirtschaftlicher geschäftsbetrieb',
      'steuer',
      'gemeinnützigkeit',
      'saldo',
      'einnahmen',
      'ausgaben',
      'auswertung',
    ],
    icon: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
  },
];
