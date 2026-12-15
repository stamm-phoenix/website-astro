import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-10-reise-email-fotos',
  date: '2026-12-15',
  title: 'Reisetagebuch, Postfächer und Fotos: übersichtlicher',
  changes: [
    {
      text: 'Ein neuer Beitrag im Reisetagebuch beginnt am letzten Tag der Reise statt an einem „heute“, das lange danach liegt. Wählst du einen Tag weit außerhalb der Reise, fragt dich ein Hinweis, ob das Datum stimmt.',
      href: '/leitendenbereich/reisetagebuch',
    },
    'Nach „Beitrag veröffentlichen“ steht „Beitrag veröffentlicht.“ direkt unter den Knöpfen des Reisetagebuchs.',
    'Kann das Reisetagebuch nicht geladen werden, steht dort ein Hinweis mit „Neu laden“ statt einer leeren Seite.',
    'Links von Gästen kopierst du im Fenster „Personen“ mit einem Knopf, ohne die lange Adresse zu sehen. Das Fenster heißt jetzt „Personen“, und „Gäste ohne Konto“ heißt „Gäste von außerhalb“.',
    'Rollen heißen jetzt „Besitzer*in“, „Co-Autor*in“ und „Besucher*in“. Im Zeitstrahl stehen „Reagieren“ und „Kommentieren“ untereinander, und „Noch von niemandem gesehen“ ist Text statt eines grauen Knopfes.',
    {
      text: 'In den Postfächern bleibt die Leiste mit den Knöpfen für mehrere E-Mails am oberen Rand sichtbar, auch wenn du weit unten in der Liste ankreuzt. Der Punkt bei neuen E-Mails ist im dunklen Modus besser zu sehen, und beim Öffnen einer E-Mail erscheint kein dicker Rahmen mehr um die Überschrift.',
      href: '/leitendenbereich/email',
    },
    {
      text: 'Bei den Fotos heißt der Reiter jetzt „Fotos hochladen“. Der Knopf zum Hochladen ist grau, solange du noch keine Fotos gewählt hast, und der Rahmen um „Schließen“ in der Großansicht ist auf Schwarz gut zu sehen.',
      href: '/leitendenbereich/fotos',
    },
  ],
} satisfies ChangelogEntry;
