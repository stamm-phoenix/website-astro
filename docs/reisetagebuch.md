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

Die Regeln stehen in `api/lib/reisetagebuch-model.ts` (auch im Browser genutzt). Jedes Tagebuch
behält mindestens eine Besitzerin oder einen Besitzer; Änderungen an den Personen eines
Tagebuchs laufen dafür nacheinander (`lockResource`, `reisetagebuch-personen.ts`). Jede Person
kann ein Tagebuch selbst verlassen.

Wer einen Beitrag gesehen hat (`reise.gesehen`), sehen Besitzer:innen und Co-Autor:innen unter
jedem Beitrag. Die Seite meldet Beiträge, die mindestens zu 40 % auf dem Bildschirm waren, gesammelt
nach 1,5 Sekunden; eigene Beiträge zählen nicht.

Externe Besucher:innen ohne Konto (geheimer Link, persönlicher Zugangslink per Mail) folgen in
einem eigenen PR.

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

## Orte

Die Ortssuche und der Name zu einer Position laufen über Azure Maps
(`GET /api/intern/reisetagebuch/orte?suche=` bzw. `?lat=&lon=`, `reisetagebuch-orte.ts`). Es wird
nichts zwischengespeichert; der Beitrag behält Namen und Position. Ohne Azure Maps bleibt der Ort
als Text ohne Punkt auf der Karte.

## Daten

Schema `reise` (`api/migrations/0093_reisetagebuch.sql`): `tagebuch`, `mitglied`, `beitrag`,
`foto`, `gesehen`. Die Vorschau bekommt ein erfundenes Tagebuch mit dem Testkonto als Besitzer
(`db-preview-reisetagebuch.ts`).

## Karte

Die Kacheln der Nikolauskarten (`/api/karte/…`) gibt es nur rund um den Startpunkt der Teams und
nur, solange der Nikolausdienst Karten zeigt. Die Karte des Reisetagebuchs nutzt deshalb
`/api/intern/karte/…` und `/api/intern/karte-quelle/…` (`api/endpoints/intern-karte.ts`,
`api/lib/map-tiles-welt.ts`): Kacheln der ganzen Welt, nur mit Login, mit demselben Tageslimit
wie alle Karten (`CONFIG.mapTiles.maxRequestsPerDay`). Im Browser wählt `createMap(…, { source:
'welt' })` diese Quelle.
