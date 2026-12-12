import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-12-03-reisetagebuch',
  date: '2026-12-12',
  title: 'Neues Modul: Reisetagebuch',
  changes: [
    {
      text: 'Im Reisetagebuch hältst du Fahrten und Lager mit Beiträgen und Fotos fest. Ein neues Reisetagebuch siehst erst einmal nur du.',
      href: '/leitendenbereich/reisetagebuch',
    },
    'Tag und Ort eines Beitrags übernimmt die Seite aus den Fotos. Du kannst beides ändern.',
    'Die Übersicht zeigt alle Beiträge im Zeitstrahl und ihre Orte auf einer Karte.',
    'Unter „Personen“ lädst du andere Leitende als Besitzer:in, Co-Autor:in oder Besucher:in ein und siehst, wer das Reisetagebuch sehen kann.',
    'Wer Beiträge schreibt, sieht unter jedem Beitrag, wer ihn schon gesehen hat.',
  ],
} satisfies ChangelogEntry;
