# Reisetagebuch

Das Modul „Reisetagebuch“ (`/leitendenbereich/reisetagebuch`) ersetzt Journi: Leitende halten
Fahrten und Lager als Tagebuch mit Beiträgen, Fotos, Zeitstrahl und Karte fest.

## Zugang und Rollen

Ein neues Tagebuch sieht nur, wer es angelegt hat (Rolle Besitzer:in). Wer Zugang hat, steht in
`reise.mitglied`; ohne Zeile gibt es keinen Zugang, und alle Routen unter dem Tagebuch antworten
mit 404, damit niemand erfährt, welche Tagebücher es gibt.

| Rolle       | Darf                                                                    |
| ----------- | ----------------------------------------------------------------------- |
| Besitzer:in | alles: Beiträge schreiben und ändern, Personen verwalten, Titel, Löschen |
| Co-Autor:in | Beiträge schreiben, die eigenen ändern und löschen                      |
| Besucher:in | lesen                                                                   |

Autor:in eines Beitrags ist, wer ihn geschrieben oder geändert hat (`reise.beitrag_autor`,
Migration 0098): Ändert eine Besitzerin einen fremden Beitrag, steht sie danach mit darunter.
„Die eigenen“ sind alle Beiträge, bei denen man Autor:in ist; `reise.beitrag.autor` bleibt die
Person, die ihn angelegt hat. Was Autor:innen sehen, zählt nicht als „gesehen“, auch wenn sie den Beitrag vor
dem Ändern gelesen haben.

Die Regeln stehen in `api/lib/reisetagebuch-model.ts` (auch im Browser genutzt). Jedes Tagebuch
behält mindestens eine Besitzerin oder einen Besitzer; Änderungen an den Personen eines
Tagebuchs laufen dafür nacheinander (`lockResource`, `reisetagebuch-personen.ts`). Jede Person
kann ein Tagebuch selbst verlassen.

Wer einen Beitrag gesehen hat (`reise.gesehen`), sehen Besitzer:innen und Co-Autor:innen unter
jedem Beitrag. Die Seite meldet Beiträge, die mindestens zu 40 % auf dem Bildschirm waren, gesammelt
nach 1,5 Sekunden; eigene Beiträge zählen nicht.

## Gäste ohne Konto

Besitzer:innen erstellen unter „Personen“ einen Einladungslink (`/reisetagebuch#link=<geheim>`,
`reise.tagebuch.gast_link`). Wer ihn öffnet, fragt auf der öffentlichen Seite `/reisetagebuch` mit
Name und E-Mail-Adresse an (ALTCHA und Honeypot wie bei den anderen Formularen). Die Anfrage
landet in `reise.gast` und geht per Mail an alle Besitzer:innen; nach der Freigabe bekommt der
Gast seinen persönlichen Link (`/reisetagebuch#t=<geheim>`) per Mail. Mit
„Anfragen automatisch freigeben“ (`gast_auto_freigabe`) kommt der Link sofort. Die Mail bestätigt
dabei immer die Adresse: Zugang hat nur, wer die Mail lesen kann.

- Beide Geheimnisse sind 32 Zufallsbytes (base64url), stehen nur im Fragment der URL und gehen
  im Body an `POST /api/reisetagebuch/{link,anfrage,ansehen,gesehen}`.
- Fotos und Kartenkacheln lädt der Browser als `<img>`; dafür hat jeder Gast einen zweiten
  Schlüssel (`bild_token`, Query `g`), der nur Bilder öffnet
  (`/api/reisetagebuch/fotos/{id}`, `/api/reisetagebuch/karte/…`).
- Fragt eine Adresse erneut an, bleibt ihre Zeile; hat sie Zugang, geht ihr Link noch einmal
  raus, höchstens alle zehn Minuten (`link_gesendet_am`, `LINK_ERNEUT_MS`). Ohne automatische
  Freigabe antwortet die Seite immer gleich, damit sie nicht verrät, ob eine Adresse Zugang hat
  (nur die Antwortzeit kann es, weil die Mail vorher rausgeht; dafür braucht es den geheimen
  Einladungslink und je Versuch eine ALTCHA, in Kauf genommen).
  Wird die automatische Freigabe eingeschaltet, bekommt eine wartende Anfrage beim nächsten
  Versuch Zugang.
- Gäste bekommen von Fotos nur die verkleinerten Fassungen ohne Kameradaten, nie die Originale,
  und auch in den Daten der Seite keine Aufnahmezeit und Position der Fotos; ihre Karte zeigt die
  Orte der Beiträge. Videos bekommen sie so, wie sie hochgeladen wurden, mit ihren Metadaten
  (siehe „Videos“).
- Ablehnen und Entfernen löschen die Zeile und was der Gast gesehen hat, beide Links gelten
  dann nicht mehr. Ein neuer
  Einladungslink macht den alten ungültig, bestehende Gäste behalten ihren Zugang.
- Höchstens 300 Gäste und 50 offene Anfragen je Tagebuch (`MAX_GAESTE`, `MAX_OFFENE_ANFRAGEN`).
- Gäste lesen, reagieren und kommentieren; Beiträge schreiben sie nicht. Sie sehen die Namen der Besitzer:innen und
  Co-Autor:innen, aber nicht, wer das Tagebuch sonst lesen darf: Besucher:innen und andere Gäste
  fehlen in ihren Daten (nur wer reagiert oder kommentiert, steht dort mit Namen). Keine Logins und
  keine Adressen. Was sie gesehen haben, steht wie bei Leitenden in `reise.gesehen` (Login `gast:<id>`).
- Besitzer:innen sehen Adressen, den persönlichen Link (zum Weitergeben, wenn eine Mail nicht
  ankam) und wann ein Gast zuletzt da war (`zuletzt_da`, höchstens stündlich aktualisiert).

## Reaktionen und Kommentare

Alle mit Zugang, auch Gäste, reagieren mit einem beliebigen Emoji und schreiben Kommentare,
auf einen Beitrag oder ein einzelnes Foto (`reise.reaktion`, `reise.kommentar`, Spalte
`foto_id`). Die Seite bietet eine Auswahl an (`web/src/lib/reiseEmojiAuswahl.ts`), jedes andere
Emoji lässt sich eintippen; die API nimmt genau ein Emoji aus Unicodes RGI-Liste an (ein Symbol
ohne U+FE0F bekommt es angehängt) und höchstens zehn verschiedene je Person und Ziel
(`REISE_REAKTIONEN_JE_PERSON`). Ein zweiter Tipp auf dasselbe Emoji nimmt die Reaktion zurück.
Besitzer:innen und Co-Autor:innen sehen unter „Wer hat reagiert?“ die Namen je Emoji. Kommentare löscht, wer
sie geschrieben hat, oder eine Besitzerin. Höchstens 500 Kommentare je Beitrag. Wird ein Foto oder
Beitrag gelöscht oder ein Gast entfernt, gehen seine Reaktionen und Kommentare mit. Gäste schicken
ihren persönlichen Link im Body an `POST /api/reisetagebuch/{reaktion,kommentar,kommentar-loeschen}`.

## Fotos

Ein Foto wird sofort nach der Auswahl hochgeladen, eins pro Anfrage als roher Body (JPEG, PNG
oder WebP, höchstens 30 MB, `REISE_FOTO_MAX_BYTES`). Es gehört dann noch zu keinem Beitrag und
ist nur für die Person sichtbar, die es hochgeladen hat; erst das Speichern des Beitrags hängt es
an. Fotos, die nach einem Tag noch keinen Beitrag haben, löscht der nächste Upload ins selbe
Tagebuch (`loescheLiegengebliebeneFotos`).

In Blob Storage liegen je Foto `reise/<tagebuch>/<datei>/`:

- `original.<jpg|png|webp>`: die Datei, wie sie hochgeladen wurde, mit Kameradaten (für Export
  und Fotobuch),
- `gross.webp` (2048 px) und `klein.webp` (640 px): neu kodiert, gedreht wie aufgenommen und ohne
  Kameradaten, für die Seiten.

`GET /api/intern/reisetagebuch/{id}/fotos/{fotoId}?groesse=klein|gross|original` liefert sie nach
der Rechteprüfung (`&download=1` als Datei mit dem Originalnamen).

Aufnahmezeit und Position liest der Browser mit exifr aus dem Foto und schickt sie mit dem Upload
mit; daraus schlägt das Formular Tag und Ort des Beitrags vor, solange man sie nicht selbst
gewählt hat. HEIC-Fotos wandelt der Browser in JPEG um, wo er sie anzeigen kann (Safari); sonst
erklärt die API, was zu tun ist.

## Videos

Videos sind Zeilen in `reise.foto` mit dem Typ der Datei (`mp4`, `mov`, `webm`, Migration 0096)
und ihrer Länge (`dauer_ms`). Sie gehen in Teilen zu 4 MB hoch (`POST …/videos`, `PUT
…/videos/{upload}/teile/{index}`, `POST …/videos/{upload}/fertig`; höchstens 500 MB), weil eine
Anfrage höchstens 40 MB groß sein darf. Beim Abschluss prüft die API, dass alle Teile da sind und
die Datei ein Video ist. Das Standbild zieht der Browser aus dem Video (nach etwa einer
Sekunde; ist das Bild leer oder fast schwarz, bei einem Viertel und der Hälfte des Videos, zuletzt
nach kurzem stummem Abspielen, weil Safari manche Videos erst dann dekodiert);
daraus macht die API `gross.webp` und `klein.webp`. Kann der Browser das Video nicht abspielen
(z. B. HEVC in Firefox: er liest die Länge aus dem Ton, meldet aber keine Bildgröße), steht ein
dunkles Bild darin, und das Formular zeigt „Kein Standbild“ mit einem Hinweis, das Video in einem
anderen Browser hochzuladen (nur wenn das Video lud, aber keine Bildgröße hat, `keinBild`). Videos
werden nacheinander gelesen, höchstens 20 Sekunden je Video; jede Datei geht hoch, sobald sie bereit ist. Die Aufnahmezeit ist die Zeit der Datei.

Gespeichert wird das Video so, wie es hochgeladen wurde: Es wird nicht umgewandelt, und auch
seine Metadaten bleiben drin (Handys schreiben oft den Ort hinein). Abgespielt wird es über
`?groesse=video` in Teilen (`Range`, höchstens 8 MB je Antwort), was Safari verlangt und jede
Antwort kurz hält. Gäste spielen Videos über ihren Bildschlüssel ab, bekommen also die Datei
mit ihren Metadaten.

## Orte

Die Ortssuche und der Name zu einer Position laufen über Azure Maps
(`GET /api/intern/reisetagebuch/orte?suche=` bzw. `?lat=&lon=`, `reisetagebuch-orte.ts`). Es wird
nichts zwischengespeichert; der Beitrag behält Namen und Position. Ohne Azure Maps bleibt der Ort
als Text ohne Punkt auf der Karte.

## Daten

Schema `reise` (Migrationen 0093 bis 0098): `tagebuch`, `mitglied`, `beitrag` (mit Art des Ortes,
Anreise und Land, 0097), `beitrag_autor` (0098), `foto`, `gesehen`, `gast`, `reaktion`, `kommentar`.
Die Vorschau bekommt ein erfundenes Tagebuch mit dem Testkonto als Besitzer
(`db-preview-reisetagebuch.ts`).

## Karte

Jeder Beitrag mit Position ist ein Pin; sein Symbol zeigt die Art des Ortes (`kategorie`,
`REISE_KATEGORIEN` in `api/lib/reisetagebuch-karte.ts`, Migration 0097). `verkehrsmittel` sagt,
wie die Reise vom letzten Beitrag mit Position davor hierher ging; ohne Verkehrsmittel gibt es
keine Linie (`reiseStrecken`). Flüge zeichnet der Browser als Großkreis, Zug, Schiff und
„Anderes“ gerade. Auto und Bus (`driving`), Fahrrad und zu Fuß (`walking`) routet Azure Maps über
`GET /api/intern/reisetagebuch/{id}/strecken` bzw. für Gäste `POST /api/reisetagebuch/strecken`
(`reisetagebuch-strecken.ts`): die API nimmt die Strecken aus dem Tagebuch, wie die Person es
sieht, routet höchstens 60 und nur bis 2500 km (Straße) bzw. 300 km (Weg), dünnt den Verlauf auf
höchstens 400 Punkte aus und hält ihn sechs Stunden im Speicher; gespeichert wird nichts. Bis
die Antwort da ist oder wenn Azure Maps keine Route findet, ist die Linie gerade. `land` (ISO-Code)
kommt mit dem gewählten Ort aus Azure Maps und füllt den Überblick oben („Länder“); ältere
Beiträge bekommen es, wenn ihr Ort neu gewählt wird. „Vollbild“ öffnet die Karte in einem
`<dialog>` über den ganzen Bildschirm.

Die Kacheln der Nikolauskarten (`/api/karte/…`) gibt es nur rund um den Startpunkt der Teams und
nur, solange der Nikolausdienst Karten zeigt. Die Karte des Reisetagebuchs nutzt deshalb
`/api/intern/karte/…` und `/api/intern/karte-quelle/…` (`api/endpoints/intern-karte.ts`,
`api/lib/map-tiles-welt.ts`): Kacheln der ganzen Welt mit Login, mit demselben Tageslimit
wie alle Karten (`CONFIG.mapTiles.maxRequestsPerDay`). Gäste laden sie mit ihrem Bildschlüssel
über `/api/reisetagebuch/karte/…`; sie haben davon einen eigenen, kleineren Anteil
(`maxGuestRequestsPerDay`), damit sie die Karten des Nikolausdienstes und der Leitenden nie
aufbrauchen. Im Browser wählt `createMap(…, { source: 'welt' })` bzw. `'gast'` diese Quelle.

## Präsentation

`/leitendenbereich/reisetagebuch/praesentation?id=` zeigt ein Tagebuch als Diashow für Fernseher
und Beamer (`ReisePraesentation.svelte`, Folien aus `web/src/lib/reisePraesentation.ts`): Titel,
je Tag eine Folie, je Beitrag eine Textfolie (wenn er Titel oder Text hat) und je Foto eine
Folie, am Ende „Ende“. Pfeiltasten, Bild auf/ab, Leertaste und Wischen blättern; „Automatisch
weiter“ wechselt nach einer Zeit, die von der Textlänge abhängt (`folienDauer`). Vollbild nutzt die
Fullscreen-API, wo der Browser sie für Seiten anbietet (nicht auf dem iPhone).

## Export

Unter „Mehr“ baut der Browser ein ZIP (`web/src/lib/reiseExportZip.ts`, Inhalte aus
`web/src/lib/reiseExport.ts`): `GET /api/intern/reisetagebuch/{id}/export` liefert die Dateien der
Beiträge in der Reihenfolge des Zeitstrahls mit Typ und Größe, der Browser lädt die Originale
(mit Kameradaten) und packt sie unkomprimiert nach `Dateien/`, benannt nach Nummer, Tag und
Titel des Beitrags. Dazu kommen `beitraege.csv` (eine Zeile je Beitrag, `;` für Excel),
`canva.csv` (eine Zeile je Datei, `,` für den Massenimport in Canva) und `reisetagebuch.json`
(Beiträge, Dateien und Kommentare, ohne Logins). Alle mit Zugang dürfen exportieren, Gäste nicht.
`reisetagebuch.json` enthält auch Land, Art des Ortes und Anreise. Wie im Modul „Fotos“ ist ein ZIP höchstens 1 GB groß, weil Handys es im Speicher halten; ist es
mit Videos größer, bietet die Seite das ZIP ohne Videos an.
