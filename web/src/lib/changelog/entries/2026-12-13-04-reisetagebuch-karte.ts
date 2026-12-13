import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-13-04-reisetagebuch-karte',
  date: '2026-12-13',
  title: 'Reisetagebuch: Karte mit Pins und Strecken, freie Emojis',
  changes: [
    {
      text: 'Auf der Karte steht jeder Ort als Pin mit Symbol. Wähle beim Beitrag die Art des Ortes, zum Beispiel Zeltplatz, Hütte, Unterkunft, Essen oder Sehenswert.',
      href: '/leitendenbereich/reisetagebuch',
    },
    'Mit „Anreise“ gibst du an, wie ihr zum Ort gekommen seid. Die Karte zeichnet dann die Strecke vom Ort davor: mit Auto, Bus, Fahrrad oder zu Fuß entlang der Straßen und Wege, mit dem Flugzeug als Flugbogen. Ohne Anreise gibt es keine Linie.',
    'Das Symbol der Anreise steht in der Mitte der Strecke, auch bei geraden Linien, und nicht mehr unter dem Pin.',
    'Mit „Vollbild“ öffnest du die Karte über den ganzen Bildschirm.',
    'Du reagierst jetzt mit jedem Emoji: aus der Auswahl oder über „Anderes Emoji“ von der Tastatur deines Handys.',
    'Wer Beiträge schreibt, sieht unter „Wer hat reagiert?“, wer mit welchem Emoji reagiert hat.',
    'Oben im Reisetagebuch steht ein Überblick: besuchte Länder, wie viele Tage, Beiträge und Fotos, wer schreibt und mit wem es geteilt ist.',
    'Wer einen Beitrag einer anderen Person bearbeitet, steht danach mit als Autor:in darunter, zum Beispiel „Von Anna und Ben“.',
    'Gäste sehen nicht mehr, wer das Reisetagebuch sonst noch lesen darf.',
    'Das Fenster „Wer das Reisetagebuch sieht“ lässt sich auf dem Handy wieder scrollen, und die Links der Gäste passen in die Breite.',
  ],
} satisfies ChangelogEntry;
