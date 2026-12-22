import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-21-01-bereiche',
  date: '2026-12-21',
  title: 'Im Leitendenbereich schneller finden und bearbeiten',
  changes: [
    'Unter „Oft genutzt“ siehst du nur die Namen der Bereiche. Im Verzeichnis steht kurz dabei, was du dort tun kannst.',
    'Bei Schnupperanfragen siehst du direkt am Knopf, wann du eine E-Mail an die Familie schickst.',
    {
      text: 'Du kannst im Posteingang nach Betreff, Name oder E-Mail-Adresse suchen. Wenn ausgewählte E-Mails ausgeblendet sind, siehst du vor einer gemeinsamen Änderung, wie viele das sind.',
      href: '/leitendenbereich/email',
    },
    {
      text: 'Unter „Meine Stimme fehlt“ findest du die laufenden Abstimmungen, bei denen du noch nicht abgestimmt hast.',
      href: '/leitendenbereich/abstimmungen',
    },
    {
      text: 'Du kannst einen Hinweis direkt bei der Gruppenstunde deiner Stufe anlegen oder ändern.',
      href: '/leitendenbereich/gruppenstunden',
    },
    'Bei der Anwesenheit in großen Gruppen, den Schnupperanfragen und den Personen findest du Namen über die Suche.',
    {
      text: 'Bei der Abrechnung kannst du mit deinem Suchbegriff zu den Treffern im Archiv wechseln.',
      href: '/leitendenbereich/abrechnung',
    },
    {
      text: 'Beim Eigenbeleg springst du zum fehlerhaften Betrag oder zur fehlenden Beschreibung.',
      href: '/leitendenbereich/eigenbeleg',
    },
    'Du kannst Beiträge, Kostenstellen, Sphären, Inventur und Sammelbestellungen nach dem Filtern wieder auf die Ausgangsansicht zurücksetzen.',
    'Du kannst Fahrten, Fotoordner, Reisetagebücher, Downloads und Problemmeldungen durchsuchen und Blogbeiträge nach Veröffentlichung filtern.',
    {
      text: 'In der Redaktionsübersicht kannst du einen Titel suchen und Blogbeiträge und Fragen direkt öffnen.',
      href: '/leitendenbereich/redaktion',
    },
    {
      text: 'Du kannst den QR-Code direkt herunterladen und bei Bedarf Farbe, Form und Logo anpassen.',
      href: '/leitendenbereich/qr-code',
    },
    {
      text: 'Wenn es zu deiner Suche weitere Aktionen außerhalb des gewählten Jahres gibt, kannst du sie direkt einblenden.',
      href: '/leitendenbereich/aktionen',
    },
    {
      text: 'Auf dem Handy siehst du beim Nikolausdienst für jeden Tag alle Posten und die Zahl der Meldungen ohne seitliches Scrollen.',
      href: '/leitendenbereich/nikolaus-helfende',
    },
    'Bei Aktionen, Aufgaben, Belegen, Mitgliedern und im Verleih kannst du Suche und Filter auf einmal zurücksetzen.',
    'Auf der Übersicht kannst du direkt zu „Für dich“ und „Alle Bereiche“ springen. Im Menü siehst du schon vor dem Aufklappen, welche Bereiche zu einem Thema gehören.',
    'In der Bereichssuche kannst du mit den Pfeiltasten einen Treffer auswählen und ihn mit der Eingabetaste öffnen.',
    {
      text: 'Du kannst Aufgaben nach Titel oder Beschreibung durchsuchen und die Suche mit deinen Filtern kombinieren.',
      href: '/leitendenbereich/aufgaben',
    },
    {
      text: 'Du findest auch ältere Protokolle im Editor über den Titel oder das Sitzungsdatum.',
      href: '/leitendenbereich/protokolle',
    },
  ],
} satisfies ChangelogEntry;
