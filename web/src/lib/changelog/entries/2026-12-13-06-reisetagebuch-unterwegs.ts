import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-13-06-reisetagebuch-unterwegs',
  date: '2026-12-13',
  title: 'Reisetagebuch: Beiträge „Unterwegs“, Strecken ziehen, Orte auf der Karte wählen',
  changes: [
    {
      text: 'Wähle beim Schreiben „Unterwegs“, wenn ihr zwischen zwei Orten wart, zum Beispiel auf der Fähre. Der Beitrag steht im Zeitstrahl zwischen den beiden Orten, mit Titel, Text und Fotos wie jeder andere, und auf der Karte als Linie vom Ort davor zum Ort danach.',
      href: '/leitendenbereich/reisetagebuch',
    },
    'Bisherige Angaben zur Anreise sind jetzt eigene Beiträge „Unterwegs“ direkt vor dem Ort. Du bearbeitest sie dort, wo sie im Zeitstrahl stehen.',
    'Im Beitrag „Unterwegs“ ziehst du die Linie auf der Karte an den weißen Punkten, damit sie richtig verläuft, zum Beispiel übers Meer statt quer durch Schweden. Mit Auto, Bus, Fahrrad oder zu Fuß folgt sie dabei den Straßen und Wegen.',
    'Mit „Reihenfolge am Tag“ legst du fest, an welcher Stelle ein Beitrag an seinem Tag steht.',
    'Mit „Auf Karte suchen“ wählst du den Ort eines Beitrags auf einer großen Karte: suchen, auf die Karte tippen oder deinen Standort nehmen und den Pin zurechtschieben.',
    'Tippst du auf der Karte des Reisetagebuchs auf eine Linie, springst du zum Beitrag „Unterwegs“.',
  ],
} satisfies ChangelogEntry;
