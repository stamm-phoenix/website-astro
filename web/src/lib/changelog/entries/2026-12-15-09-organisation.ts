import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-15-09-organisation',
  date: '2026-12-15',
  title: 'Anwesenheit, Anfragen, Abstimmungen und Aufgaben übersichtlicher',
  changes: [
    {
      text: 'In der Anwesenheit steht bei einer Gruppenstunde, in der noch niemand eingetragen ist, „Noch nichts erfasst“. Die Kinder stehen nicht mehr vorab auf „Abwesend“.',
      href: '/leitendenbereich/anwesenheit',
    },
    {
      text: 'Bei den Schnupperanfragen steht jetzt dabei, wer das Kind ist und wer der Kontakt. Im Dialog „Termin bestätigen“ bekommen Datum und Uhrzeit einen Hinweis, wenn sie fehlen, und im Dialog steht, dass die E-Mail sofort rausgeht.',
      href: '/leitendenbereich/schnupperanfragen',
    },
    {
      text: 'Problemmeldungen gibst du mit einem Knopf „An die Technik weitergeben“ weiter. „Text speichern“ erscheint nur, wenn du etwas geändert hast. Die Angaben in der Meldung sind in einfacheren Worten geschrieben.',
      href: '/leitendenbereich/problemmeldungen',
    },
    {
      text: 'Der Nami-Abgleich ordnet die Unterschiede nach ihrer Art: Name und Geburtsdatum, Mitgliedschaft, Adresse und Kontakt. Der Hinweis „Gefunden über …“ steht nur noch, wenn du prüfen musst, ob es dieselbe Person ist.',
      href: '/leitendenbereich/nami-abgleich',
    },
    {
      text: 'Bei den Mitgliedern heißen die Gruppen überall gleich, ohne Symbole: Wölflinge, Jungpfadfinder, Pfadfinder, Rover. „Neu laden“ steht jetzt auch hier, wie in den anderen Bereichen.',
      href: '/leitendenbereich/mitglieder',
    },
    {
      text: 'Bei den Aufgaben stehen „Aufgabe anlegen“, „Checkliste aus Vorlage“ und „PDF herunterladen“ in einem ordentlichen Raster. Auf den Seiten Projekte, Vorlagen und Vorschläge fehlen der doppelte Rücklink und die Erklärsätze. Bei den Vorschlägen steht dabei, wenn du zuerst ein Protokoll wählen musst.',
      href: '/leitendenbereich/aufgaben',
    },
    {
      text: 'Bei einer Abstimmung steht deine Antwort jetzt oben, danach das Ergebnis. „Bearbeiten“, „PDF herunterladen“ und „Abstimmung beenden“ stehen darunter. Nach dem Anlegen bekommst du eine Bestätigung. Die Antworten zur Frage „Wer sieht die Antworten?“ sind kürzer, den Rest erklärt das „(i)“.',
      href: '/leitendenbereich/abstimmungen',
    },
    'Die Seite nach einer neuen Anmeldung hat einen Knopf „Fenster schließen“ und keinen Link mehr, der von deinem Entwurf wegführt.',
  ],
} satisfies ChangelogEntry;
