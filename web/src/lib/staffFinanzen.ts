import type { StaffModule } from './staffModuleTypes';

export const FINANZ_MODULES: StaffModule[] = [
  {
    href: '/leitendenbereich/kostenstellen',
    title: 'Kostenstellen',
    wrap: 'Kosten|stellen',
    description: 'Saldo je Kostenstelle und Kategorie',
    intro:
      '„Offen“ bedeutet, dass noch keine Zahlung zugeordnet ist, etwa bei ausstehenden Beiträgen oder Erstattungen.',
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
    description: 'Buchungen nach steuerlichem Bereich',
    intro:
      '„Ohne Sphäre“ umfasst Buchungen ohne Kategorie oder ohne zugeordnete Sphäre. Bei „Offen“ fehlt die zugehörige Zahlung.',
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
