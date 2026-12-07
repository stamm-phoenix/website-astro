# Nikolaus-Planungen zuverlässig speichern

Dispo und Helfendeneinteilung liegen in der Datenbank (siehe [azure-sql.md](azure-sql.md)):

| Planung | Tabelle | Eine Zeile pro |
| --- | --- | --- |
| Dispo | `nikolaus.dispo_visit` | Buchung und Tag (Team, Reihenfolge, geplante Ankunft, Besuchszeit) |
| Einteilung | `nikolaus.assignment` | Person und Tag (Team oder Küche, Posten) |

Beide verweisen per Fremdschlüssel auf Buchung bzw. Person. Wird eine Buchung oder eine Person
gelöscht, verschwinden ihre Zeilen mit. Verlegt eine Familie ihren Termin, behält die Buchung
ihre ID; die Zeile im alten Plan zeigt dann den Slot von damals, und die Fahrtansicht markiert
den Besuch als verlegt.

## Speichern und Konflikte

Gespeichert wird immer ein ganzer Plan: die Dispo eines Tages bzw. die Einteilung aller Tage.
Die API löscht die alten Zeilen und schreibt die neuen in **einer Transaktion**; ein Fehler
hinterlässt den bisherigen vollständigen Stand. Eine Sperre pro Plan (`sp_getapplock`) lässt
gleichzeitige Speicherungen nacheinander laufen.

Gegen das Überschreiben fremder Änderungen schickt der Browser die Version mit, die er geladen
hat. Sie ist ein Fingerabdruck der Planungsfelder. Hat inzwischen jemand anderes gespeichert,
antwortet die API mit HTTP 409; dann den aktuellen Stand neu laden und die Änderungen dort
erneut vornehmen. Abgehakte Besuche verändern die Version der Dispo nicht und bleiben beim
Neuplanen erhalten. Kommt derselbe Plan nach einer verlorenen Antwort noch einmal, erkennt die
API ihn und schreibt nichts.

Besuche in der Fahrtansicht tragen eine Vorgangs-ID und die Version der Zeile. Eine Wiederholung
desselben Vorgangs (z. B. aus der Offline-Warteschlange) gibt den gespeicherten Stand zurück;
ein Vorgang auf Grundlage einer älteren Version wird abgelehnt.

## Umplanen am Besuchsabend

Abgehakte Besuche gelten in der Dispo als erledigt (`done` im `DispoProblem`,
`api/lib/nikolaus-dispo.ts`). Sie stehen am Anfang der Route ihres Teams, in der Reihenfolge,
in der sie abgehakt wurden, und werden weder von Hand noch durch „Neu berechnen“ verschoben.
Bei ihnen gibt es keine Teamauswahl mehr. Die übrigen Termine eines Teams plant die Dispo ab
dem zuletzt abgehakten Besuch, und zwar ab dem Zeitpunkt des Abhakens. Ein Termin, der einem
anderen Team gegeben wird, kommt also immer hinter dessen erledigte Besuche. Die aktuelle Uhrzeit
zählt dabei nicht: Hakt ein Team länger nicht ab, rechnet die Dispo weiter mit dem letzten
Abhaken.

Ein abgehakter Besuch endet in der Planung beim Abhaken. Beim Speichern bekommt er als geplante
Ankunft deshalb die Zeit des Abhakens minus Besuchsdauer. So zählt der Fortschritt der Familien
(Verspätung beim letzten Abhaken plus geplante Ankunft) die Verspätung nicht doppelt, wenn die
übrigen Termine neu geplant gespeichert werden.

Die Dispo lädt Abhaken nicht von selbst nach. Beim Speichern schickt sie deshalb mit, welche
Besuche beim Laden wann abgehakt waren. Hat ein Team seitdem abgehakt, ein Häkchen
zurückgenommen oder einen Besuch neu abgehakt, lehnt die API den Plan mit HTTP 400 ab und speichert nichts, denn er wäre auf
einem veralteten Stand gerechnet. Abhaken ändert die Version der Dispo nicht, die
Versionsprüfung allein fängt das also nicht ab.

Der Zeitpunkt eines abgehakten Besuchs zählt für die Löschfrist der Steuerung
([nikolaus-betrieb.md](nikolaus-betrieb.md#verantwortung-und-frist)).

## Nachweis

`cd api && TEST_SQL_PASSWORD=… bun run test` mit einem lokalen SQL Server (siehe
[azure-sql.md](azure-sql.md#tests)). `test/nikolaus-planning-save.test.ts` prüft konkurrierende
Erst-Speicherungen, veraltete Versionen, gelöschte Buchungen und Personen, identische
Wiederholungen und erhaltene Besuchsmarkierungen. Die Tests
legen eigene Datenbanken an und berühren keine echten Daten.

## Einteilung und Teamzahl

Ein Team ist einsatzfähig, wenn es Nikolaus und Fahrer*in hat; Krampus und Engerl sind willkommen,
aber nicht nötig. Die Einteilung (`api/lib/nikolaus-einteilung.ts`) besetzt deshalb zuerst so viele
einsatzfähige Teams wie möglich (Team A vor B), danach Krampus und Engerl, bevorzugt in
einsatzfähigen Teams, dann die Verteilung der Arbeit und zuletzt positive Merkmale. Pro Tag zeigt
sie, für wie viele einsatzfähige und komplette Teams die Gemeldeten höchstens reichen
(`teamCapacity`); diese Zahl rechnet ohne Merkmale, die Familien eines Teams können weniger erlauben.
Ob Teams besetzt werden können, hängt nur an ihrem Tag (jede Person übernimmt einen Posten pro Tag),
und ein Tag hat höchstens vier Teams. Deshalb prüft ein exakter Fluss jede Kombination, die größte
zuerst; die kompletten Teams werden innerhalb der größten einsatzfähigen Kombination gesucht.

Die Teamzahl eines Tages lässt sich in der Einteilung ausprobieren. Das ändert nur die Planung im
Browser; Familien buchen weiter mit der Zahl der Steuerung, bis sie mit „… Teams in die Steuerung
übernehmen“ (mit Rückfrage) gespeichert wird. Mehr Teams als in der Steuerung lassen sich erst nach
dem Übernehmen speichern. Weniger Teams lehnt die Steuerung ab, solange Anmeldungen, Dispo oder die
gespeicherte Einteilung das wegfallende Team noch brauchen; sie nennt dann die Termine.

Die Dispo rechnet pro Besuch 12 Minuten plus 2 je Kind, höchstens 35 Minuten. Das ist aus den
Abhak-Zeiten der Nikolausaktion 2026 abgeleitet (25 Besuche): Ein Besuch braucht eine feste Zeit
fürs Klingeln, Begrüßen und Verabschieden, und jedes weitere Kind deutlich weniger als die bis
dahin angenommenen 5 Minuten. Familien mit zwei oder drei Kindern brauchten 15 bis 21 Minuten,
also mehr als die bisher geplanten 10 bis 15. Ob der Krampus mitkommt, machte keinen messbaren
Unterschied. Dieselbe Dauer nutzt die Terminseite der Familien für die erwartete Ankunft
(`api/lib/nikolaus-progress.ts`). Eine vor der Umstellung gespeicherte Dispo behält ihre geplanten
Ankunftszeiten, bis sie neu gespeichert wird.

Ab sechs Kindern weist das Formular Familien darauf hin, dass der Besuch nicht wesentlich länger
wird: Jedes weitere Kind plant die Dispo nur mit 2 Minuten.

## Verteilung der Dispo

`solveDispo` (`api/lib/nikolaus-dispo.ts`) sucht die günstigste Verteilung; die Kosten einer
Route rechnet `api/lib/nikolaus-dispo-route.ts`: 1 je Minute Fahrt (inklusive Rückfahrt zum
Pfarrheim), 3 je Minute nach Beginn und 25 je Minute nach Ende des gebuchten Termins, 1 je Minute,
die vor einem Besuch an 5 Minuten Luft fehlt (nicht vor dem ersten Besuch eines Teams, dafür
fährt es früher los), und 0,005 × (Minuten über dem fairen Anteil)² je Team. Gezählt wird die
Arbeit eines Teams: Fahrt und Besuche, auch schon abgehakte, aber keine Wartezeit. Der faire Anteil ist die Dauer aller Besuche
plus die kürzeste Anfahrt jedes Besuchs, geteilt durch die Zahl der Teams, plus die kürzeste
Rückfahrt.

Ohne diesen Teil bekam ein Team leicht doppelt so viel Arbeit wie das andere, wenn das ein paar
Minuten Fahrt sparte (Dispo vom 5.12.2026: 215 gegen 101 Minuten). Weil nur die Arbeit über dem
Anteil kostet, wiegen Fahrzeit und Pünktlichkeit für ein Team im Soll (und für ein einzelnes
Team fast immer) wie vorher. Eine Minute Arbeit, die von 50 Minuten über dem Anteil zu einem
Team darunter wandert, ist etwa eine halbe Minute Fahrt wert. Bei wenigen Terminen und mehreren
Teams bleibt deshalb seltener ein Team zu Hause; das kostet insgesamt ein paar Minuten Fahrt mehr.

Die Luft vor einem Besuch kam nach der Nikolausaktion 2026 dazu: Einzelne Besuche dauerten 10 bis
15 Minuten länger als geplant, und ein Team ohne Luft zwischen den Terminen holte die Verspätung
den ganzen Abend nicht mehr auf (Team A am 6.12.: bis 19 Minuten nach Terminbeginn, während Team B
fast überall zu früh war). Die Dispo gibt enge Übergänge deshalb lieber dem Team, das Zeit hat.
Gegen einzelne sehr lange Besuche hilft das nur begrenzt; dafür gibt es das Neuberechnen nach dem
Abhaken.
