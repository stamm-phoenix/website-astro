import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-04-sammel-inventur-verleih',
  date: '2026-12-15',
  title: 'Sammelbestellungen, Inventur, Verleih und Beiträge: übersichtlicher',
  changes: [
    {
      text: 'Bei jeder Bestellung einer Sammelbestellung steht nur noch „Bezahlung verwalten“ als Knopf. „Status bearbeiten“, „Nachricht schreiben“ und „Nicht mitbestellen“ für einzelne Artikel findest du hinter „Mehr“. Der Shop-Link eines Artikels heißt „Im Shop ansehen“, und Status, Bezahlung und Auslieferung stehen in einer Zeile.',
      href: '/leitendenbereich/sammelbestellungen',
    },
    'Im Dialog „Bestellstatus bearbeiten“ steht der Betrag jetzt mit zwei Nachkommastellen, zum Beispiel „55,40“. Ist „Sammelbestellung freigeben“ gesperrt, steht darunter der Grund.',
    'Öffnet jemand den Einladungslink einer beendeten Sammelbestellung, steht gleich „Bestellen ist bei dieser Sammelbestellung nicht mehr möglich“. Eine E-Mail anzufordern ist nicht mehr nötig, um das zu erfahren.',
    {
      text: 'In der Inventur steht bei jedem Artikel „Zählen“ und dahinter „Mehr“ mit „Bearbeiten“ und „Schild als PDF“. Fehlende oder defekte Teile stehen als Text unter dem Artikel.',
      href: '/leitendenbereich/inventur',
    },
    {
      text: 'Im Verleih steht „Materialwart festlegen“ als Link und nicht mehr als zweiter Knopf neben „Ausleihe eintragen“. Zeiträume und Verlauf stehen mit Datum wie „01.12.2026 bis 03.12.2026“.',
      href: '/leitendenbereich/verleih',
    },
    {
      text: 'Bei den Beiträgen zählen Liste und Filter gleich: Eine Sammlung zeigt „7 von 11 bezahlt“, passend zum Filter „Bezahlt (7)“. Die Beitragsliste nennt nur noch die Beiträge, die noch fällig sind, und wiederholt gleiche Angaben nicht in jeder Zeile. „Alle Beiträge“ und „PDF herunterladen“ stehen nebeneinander.',
      href: '/leitendenbereich/beitraege',
    },
    'Der Knopf zum Aktualisieren heißt in Beiträgen, Kostenstellen und Sphären „Neu laden“, wie in den anderen Bereichen.',
  ],
} satisfies ChangelogEntry;
