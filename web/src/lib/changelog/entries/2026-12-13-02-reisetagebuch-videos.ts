import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-13-02-reisetagebuch-videos',
  date: '2026-12-13',
  title: 'Reisetagebuch: Videos',
  changes: [
    {
      text: 'In einem Beitrag kannst du jetzt auch Videos hochladen, bis 500 MB pro Video. Während des Hochladens siehst du, wie weit es ist.',
      href: '/leitendenbereich/reisetagebuch',
    },
    'Videos stehen mit Standbild und Länge im Zeitstrahl und spielen in der Großansicht und in der Präsentation ab.',
    'Beginnt ein Video dunkel, nimmt das Standbild eine hellere Stelle. Zeigt ein schon hochgeladenes Video nur Schwarz, entferne es im Beitrag und lade es noch einmal hoch.',
    'Auch Videos, die in Safari hochgeladen werden, bekommen jetzt ein Standbild statt einer dunklen Fläche. Steht bei einem Video nur eine dunkle Fläche, entferne es im Beitrag und lade es noch einmal hoch.',
  ],
} satisfies ChangelogEntry;
