import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-08-start-menue-qr-aktionen',
  date: '2026-12-15',
  title: 'Startseite, Menü, QR-Code und Aktionen übersichtlicher',
  changes: [
    'Entfernst du einen Bereich aus „Deine Bereiche“, verschwindet seine Kachel sofort. Mit „Rückgängig“ holst du ihn zurück. Im Bearbeiten-Modus bleiben die Kacheln so groß wie sonst.',
    'Die Neuigkeiten zeigen zuerst nur die letzten Einträge. Ältere findest du über „Ältere Neuigkeiten anzeigen“.',
    {
      text: 'Im QR-Code-Generator steht auf dem Handy erst das Feld für Link oder Text, direkt darunter die Vorschau. Ist der Download grau, steht darunter, was noch fehlt.',
      href: '/leitendenbereich/qr-code',
    },
    {
      text: 'In der Liste der Aktionen steht jede Veranstaltung nur einmal. Passt ein Kalendereintrag vermutlich zu einer CampFlow-Aktion, verknüpfst du beide mit „Verknüpfen“. Jede Zeile zeigt weniger Hinweise.',
      href: '/leitendenbereich/aktionen',
    },
    'Im Menü auf dem Handy steht „Abmelden“ jetzt unten bei „Hilfe & Kontakt“, nicht mehr neben dem Schließen-Knopf. Ein offener Hinweis (i) der Seite schließt sich, wenn du das Menü öffnest.',
    'Kachelnamen werden nicht mehr mitten im Wort getrennt. Die Zeilenlinks, das Suchfeld und der Kopierknopf für den Verwendungszweck sind auf dem Handy größer. In der Seitenleiste bleiben „Einklappen“ und „Bereich finden“ sichtbar.',
    'In den Beschreibungen der Bereiche steht jetzt, dass der QR-Code auch als PDF zum Drucken geht, und was bei den Aktionen alles geht. „NaMi-Abgleich“ ist überall gleich geschrieben.',
  ],
} satisfies ChangelogEntry;
