import type { ChangelogEntry } from '../../changelog';

const entry: ChangelogEntry = {
  id: '2026-12-05-04-tag-sperren',
  date: '2026-12-05',
  title: 'Nikolausdienst: fertig geplanten Tag sperren',
  changes: [
    {
      text: 'In der Dispo kannst du einen Besuchstag sperren, wenn er fertig geplant ist. Dann ändert niemand mehr aus Versehen Termine, Helfende, Einteilung oder Dispo dieses Tages, und Familien können ihn nicht mehr buchen. Abhaken geht weiter.',
      href: '/leitendenbereich/nikolaus-dispo',
    },
    'Musst du an einem gesperrten Tag doch etwas ändern, entsperre ihn zuerst in der Dispo und sperre ihn danach wieder.',
    'In der Einteilung steht bei einem gesperrten Tag „Gesperrt – fertig geplant“; „Neu berechnen“ plant nur die übrigen Tage. Bei den Helfenden sind die Haken eines gesperrten Tages ausgegraut.',
    'Abgehakte Besuche machen die Dispo nicht mehr „nicht gespeichert“. Du kannst die Seite also verlassen, ohne nach dem Abhaken noch einmal speichern zu müssen.',
  ],
};

export default entry;
