import type { ChangelogEntry } from '../../changelog';

const entry: ChangelogEntry = {
  id: '2026-11-30-01-teams-verringern',
  date: '2026-11-30',
  title: 'Nikolaus: Weniger Teams auch bei vollen Tagen',
  changes: [
    {
      text: 'Du kannst die Zahl der Teams an einem Tag jetzt auch verringern, wenn dort schon Termine gebucht und Dispo oder Einteilung geplant sind. Die Steuerung zeigt dir, was dann nicht mehr passt, und speichert nach „Trotzdem speichern“.',
      href: '/leitendenbereich/nikolaus-steuerung',
    },
    {
      text: 'Die Termine, die nicht mehr passen, stehen danach unter „Termine, die geklärt werden müssen“. Sprich mit der Familie und verlege den Termin dann; die Familie bekommt dazu eine E-Mail.',
      href: '/leitendenbereich/nikolaus',
    },
    {
      text: 'Helfende aus einem weggefallenen Team sind in der Einteilung wieder frei und werden oben aufgelistet, damit du sie neu einteilen und ihnen Bescheid geben kannst. Das weggefallene Team sieht keine Route mehr; die Dispo verteilt seine Familien beim Öffnen auf die übrigen Teams. Speichere die Dispo danach.',
      href: '/leitendenbereich/nikolaus-helfende',
    },
  ],
};

export default entry;
