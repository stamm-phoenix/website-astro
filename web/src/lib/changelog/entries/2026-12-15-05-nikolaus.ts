import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-05-nikolaus',
  date: '2026-12-15',
  title: 'Nikolausdienst: übersichtlicher auf dem Handy',
  changes: [
    {
      text: 'Die Helfenden stehen auf dem Handy untereinander, mit Tagen und Posten unter dem Namen. Tippe auf den Namen, um die Person zu bearbeiten. Im Fenster zur Person hast du pro Tag einen Block mit seinen Posten.',
      href: '/leitendenbereich/nikolaus-helfende',
    },
    'In der Dispo zeigt das Label „Tag gesperrt“ den gespeicherten Stand, solange die Rückfrage offen ist. Es wechselt erst, wenn du bestätigst.',
    {
      text: 'In der Steuerung sind die Einstellungen Schalter mit „An“ und „Aus“. Den Startpunkt der Teams setzt du mit einem Tipp auf die Karte, ohne Koordinaten einzutippen.',
      href: '/leitendenbereich/nikolaus-steuerung',
    },
    'Nach „Termin verbindlich anfragen“ springt die Seite zur Bestätigung oder Fehlermeldung.',
    'In der Fahrt meldet eine Nachricht, wenn ein Besuch abgehakt ist und wer als Nächstes dran ist. Die geöffnete Karte schiebt Kinder und Versteck nicht mehr aus dem Bild.',
    'Die Einteilung bietet „PDF herunterladen“ und „Bild exportieren“ unter „Mehr“ an. Aus „Namen geben“ wurde „Teamnamen festlegen“.',
    'In den Details einer Anmeldung stehen die drei Aktionen in einem Raster, und Karte und E-Mail lassen sich leichter antippen. Erklärungen stehen hinter dem (i).',
  ],
} satisfies ChangelogEntry;
