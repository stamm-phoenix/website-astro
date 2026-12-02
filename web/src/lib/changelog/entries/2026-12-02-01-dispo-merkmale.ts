import type { ChangelogEntry } from '../../changelog';

const entry: ChangelogEntry = {
  id: '2026-12-02-01-dispo-merkmale',
  date: '2026-12-02',
  title: 'Nikolaus: Merkmale gelten in der Dispo fest',
  changes: [
    {
      text: 'Passt ein Merkmal einer Familie nicht zu jemandem in einem Team, bekommt dieses Team den Termin bei „Neu berechnen“ nie mehr – auch wenn der Termin dort festgehalten war. Die Dispo plant die übrigen Termine dann so gut wie möglich um.',
      href: '/leitendenbereich/nikolaus-dispo',
    },
    'In der Team-Auswahl eines Termins sind Teams, zu denen ein Merkmal nicht passt, gesperrt. Steht eine Familie noch bei so einem Team, zeigt die Dispo das oben unter „Passt nicht zu den Merkmalen“.',
    'Passt eine Familie zu keinem Team, weil alle Teams das Merkmal haben, bekommt sie das Team mit den wenigsten betroffenen Personen. Die Dispo nennt sie dann oben, damit du das klären kannst.',
    {
      text: 'In der Einteilung steht bei jedem Team, zu welchen Familien es wegen seiner Leute nicht passt („Nicht zu Familien mit: …“). Haben alle Teams eines Tages dasselbe Merkmal, warnt die Einteilung dich.',
      href: '/leitendenbereich/nikolaus-helfende',
    },
  ],
};

export default entry;
