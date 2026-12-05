import type { ChangelogEntry } from '../../changelog';

const entry: ChangelogEntry = {
  id: '2026-12-05-05-fahrt-weiter',
  date: '2026-12-05',
  title: 'Nikolaus-Route: wann ihr weiter müsst',
  changes: [
    {
      text: 'Beim nächsten Besuch steht jetzt, bis wann ihr fertig sein müsst, um den Besuch danach pünktlich zu erreichen, und wie lange die Fahrt dorthin dauert. Nach dem letzten Besuch steht die Fahrzeit zurück.',
      href: '/leitendenbereich/nikolaus-fahrt',
    },
    'Der nächste Besuch steht auch in der Liste aller Besuche, mit einem Pfeil markiert, damit die Reihenfolge vollständig bleibt.',
    {
      text: 'In der Dispo steht oben bei jedem Team der Knopf „Route öffnen“, statt eines kleinen Links unter der Liste.',
      href: '/leitendenbereich/nikolaus-dispo',
    },
  ],
};

export default entry;
