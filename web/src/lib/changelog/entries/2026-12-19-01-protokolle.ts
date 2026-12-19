import type { ChangelogEntry } from '../../changelog';

export default {
  id: '2026-12-19-01-protokolle',
  date: '2026-12-19',
  title: 'Protokolle: ruhigerer Prüfablauf, Bearbeiten und Präsentation auf dem Handy',
  changes: [
    {
      text: 'Nach „Zurückgeben“ zeigt das Protokoll sofort den neuen Stand. In „Zur Prüfung gegeben von …“, „Zuletzt gespeichert …“ und „Freigegeben von …“ steht jetzt der Name statt der Anmeldeadresse.',
      href: '/leitendenbereich/protokolle',
    },
    'Im Entwurf ist „Zur Prüfung geben“ der gefüllte Knopf, in der Prüfung „Freigeben“. „Zurückgeben“ und „Versionen“ stehen darunter. „Freigeben“ weist darauf hin, wenn Korrekturvorschläge noch offen sind.',
    'Beim Bearbeiten bleibt die Leiste mit „Bearbeitung beenden“ auch auf dem Handy oben stehen. Die Formatierungsleiste bricht auf dem Handy um, damit du alle Werkzeuge siehst.',
    'Jeder Punkt der Tagesordnung hat nur noch einen Knopf „+ Hinzufügen“: Danach wählst du Aufgabe, Termin, Datum, Unterpunkt oder Projekt.',
    'Die Präsentation hat oben „Zurück“ und „Vollbild“. Der Live-Hinweis steht dort statt über der Überschrift. Beim Mitlesen und in der Präsentation wird seltener nachgeladen.',
    'Im Dialog „Protokoll verschicken“ wählst du mit „Alle auswählen“ und „Keine auswählen“ die Empfänger*innen. Der Knopf sagt, solange die Liste lädt, „Empfänger werden geladen …“.',
    'In der Liste stehen die Daten einheitlich, zum Beispiel „Mi., 30.09.2026“. Die fünf neuesten Protokolle stehen zuerst, die übrigen blendest du ein.',
    '„Texte schreiben als“ nennt die Möglichkeiten jetzt „Formatiert“, „Mit Kürzeln je Punkt“ und „Mit Kürzeln, ein Text“. Gruppennamen aus CampFlow stehen ohne Emoji in der Empfängerliste.',
  ],
} satisfies ChangelogEntry;
