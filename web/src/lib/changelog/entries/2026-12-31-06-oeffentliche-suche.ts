import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-31-06-oeffentliche-suche',
  date: '2026-12-31',
  title: 'Downloads und häufige Fragen leichter finden',
  changes: [
    'Bei den öffentlichen Downloads kannst du nach Dateiname und Thema zusammen suchen. Du kannst Umlaute auch innerhalb eines Worts unterschiedlich schreiben, etwa „Türschloesser“.',
    {
      text: 'In den Fragen und Antworten findest du „Zuschüsse“ jetzt auch mit „Zuschuesse“. Das funktioniert auch beim Bearbeiten der Fragen und bei den Vorschlägen im Kontaktformular.',
      href: '/leitendenbereich/fragen-und-antworten',
    },
  ],
} satisfies ChangelogEntry;
