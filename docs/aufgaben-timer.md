# Aufgaben-Erinnerungen in Azure

Die Timer laufen als Container Apps Jobs `web-<name>` (Definition in `infrastructure/timers.json`
und `infrastructure/timer-jobs.bicep`). Jeder Job startet dasselbe Image wie die Website und führt genau einen
Timer aus: `taskReminders`, `newsletter`, `leitendenrundeReminders` oder `essensplanungAufbewahrung`
(Code in `api/timers/*.ts`, Einstieg `app/src/lib/server/functions/timers.ts`, gebündelt von `app/vite.jobs.config.ts`).
GitHub Actions führt den Versand nie aus; jede Veröffentlichung setzt nur das Image der Jobs.

## Einschalten und Betrieb

Ob ein Timer läuft, steht unter `enabledTimers` in `infrastructure/production.parameters.json`.
Eine Änderung geht als PR durch die Prüfung und wird vom Lauf von `.github/workflows/infrastructure.yml`
nach Freigabe angewendet. Ein eingeschalteter Job läuft nach dem Zeitplan aus `timers.json`; ein
ausgeschalteter hat keinen Zeitplan, startet nur von Hand und prüft dann nur die Anmeldung
bei Azure SQL und Graph (`check-identity`), ohne etwas zu versenden. Die Jobs melden sich mit der
Managed Identity an. Ihre Geheimnisse (z. B. `campflow-api-token`) stehen im Key Vault `stamm-phoenix-web-kv`
und werden in `infrastructure/timer-jobs.bicep` als Referenz eingebunden; der Name ist der kleingeschriebene
Variablenname mit `-` statt `_`.

1. `taskReminders` läuft stündlich zur Minute 17 in UTC. Die Anwendung prüft das
   Berliner Datum und die Berliner Stunde; damit beginnt der Versand ganzjährig normalerweise um 9:17 Uhr.
2. In Application Insights fehlgeschlagene Ausführungen der Jobs überwachen. Logs enthalten
   Ergebniszähler, keine Empfänger oder Aufgaben.

Zum Pausieren den Timer in `production.parameters.json` auf `false` setzen. Das stoppt neue
Ausführungen; bereits begonnene Transporte können noch abschließen. SQL-Reservierungen schützen auch bei mehreren
Instanzen und verspäteten Läufen vor Doppelversand. Ein Job startet nicht beim Hochfahren und hat keinen
automatischen Retry nach einer unklaren Mailannahme (`replicaRetryLimit: 0`).
429 wird durch die vorhandene SQL-Retryregel frühestens im nächsten stündlichen Lauf wieder
versucht. Andere unklare Ergebnisse müssen im Absenderpostfach geprüft werden.

Die Jobs verwenden dieselbe Produktionsdatenbank und dieselbe Entra-App wie die Website.
Keine Datenbankkopie, neue Graph-Berechtigung oder öffentliche Versandroute
ist erforderlich. Vorschau-Datenbank und Vorschau-Server bleiben zusätzlich im Transport gesperrt.

## Erinnerungen an die Leitendenrunde

Die Leitenden werden per Mail an die nächste Leitendenrunde erinnert (#184). Dafür läuft ein zweiter
Timer, `leitendenrundeReminders` (`api/timers/leitendenrunde-reminders.ts`), stündlich zur Minute 47 in UTC.
Sein Schalter `LEITENDENRUNDE_REMINDERS_ENABLED` folgt `enabledTimers`, unabhängig vom Timer der Aufgaben.
Alle Timer teilen sich Datenbank, Entra-App und Graph-Zugang.

**Welcher Termin zählt.** Maßgeblich ist das neueste freigegebene Protokoll der Leitendenrunde
(`api/lib/leitendenrunde-termin.ts`):

- Editor-Protokoll: das Feld „Nächste Leitendenrunde“ (Datum, Uhrzeit, Ort), sobald das Protokoll
  freigegeben oder verschickt ist.
- Word-Protokoll: nur ein von Reviewenden **bestätigter** Termin der freigegebenen Fassung, nie
  ein Vorschlag. Das gilt, solange der Word-Weg besteht (#284). Vor dem Versand prüft der Timer in
  SharePoint, ob die Datei noch existiert; gelöschte Protokolle zählen nicht (aus dem Papierkorb
  wiederhergestellte wieder). Schlägt die Prüfung fehl, bricht der Lauf ab.
- Entwürfe und Protokolle im Review erzeugen nichts. Hat das neueste freigegebene Protokoll
  keinen Termin (leer, abgelehnt, nur vorgeschlagen), gibt es keine Erinnerung; ein Termin aus
  einem älteren Protokoll kehrt nicht zurück.

**Wann erinnert wird.** Sieben Tage und einen Tag vor dem Termin, jeweils ab 9:00 Uhr Berliner
Zeit (`CONFIG.leitendenrundeReminders`); die Zeitumstellung ist berücksichtigt, weil die Zeitpunkte
aus Berliner Datum und Uhrzeit berechnet werden. Es gilt immer genau die Stufe, deren Zeit zuletzt
gekommen ist: Wird ein Termin spät bestätigt (z. B. drei Tage vorher), geht einmal sofort die
Erinnerung der gerade gültigen Stufe hinaus, nie mehrere auf einmal. Ab dem Beginn des Termins
(ohne Uhrzeit ab dem Ende des Tages) wird nichts mehr versendet.

**Termin geändert oder abgesagt.** Der Plan wird bei jedem Lauf aus dem aktuellen Protokoll
abgeleitet und vor jeder einzelnen Mail mit der aktuellen Uhrzeit erneut geprüft; ein Termin, der
während des Laufs beginnt, bekommt keine weiteren Mails. Ein anderes Datum oder eine andere Uhrzeit
ist ein anderer Termin mit eigenen Erinnerungen: Die Leitenden bekommen für den neuen Termin die
Erinnerung, die gerade gilt (das ist zugleich die Nachricht über die Änderung). Wird der Termin
gelöscht oder das Protokoll nicht mehr freigegeben, entfallen alle offenen Erinnerungen; bereits
reservierte, aber noch nicht gesendete Mails werden verworfen. Eine eigene Absage-Mail gibt es nicht.

**Empfänger.** Vor jedem Lauf werden die aktuellen Leitenden wie beim Protokollversand frisch aus
CampFlow geladen (`CONFIG.protokolle.campflowGroups`, Ein- und Austrittsdatum, geprüfte und
doppelfreie Adressen, aber ohne das Label „Protokollempfang“). Fällt CampFlow aus, bricht der Lauf ab; es
wird keine alte Liste verwendet. Leitende ohne brauchbare Adresse bekommen keine Mail und lassen die
Ausführung als Fehler enden (Zähler `missingAddress`), damit sie in den Alarmen auftauchen. Jede
Person bekommt eine eigene Mail, die Adressen sind für andere nicht sichtbar. Die Mail enthält Tag,
Uhrzeit und Ort und einen geschützten Link auf das Protokoll (bei Word-Protokollen auf die Liste).

**Zuverlässigkeit.** Pro Termin, Stufe und Person gibt es höchstens eine Zeile in
`protokoll.erinnerung` (Migration 0047, eindeutiger Schlüssel), die vor dem Versand reserviert
wird; parallele Läufe senden deshalb nicht doppelt. Gespeichert wird nur der Hash der Adresse.
Ein Timeout oder ein anderer unklarer Fehler setzt `uncertain` und wird nie automatisch wiederholt
(Graph `202` bestätigt Annahme, nicht Zustellung); das Ergebnis lässt sich im Postfach
`kontakt@stamm-phoenix.de` unter „Gesendete Elemente“ klären. Nur 429 wird nach 45 Minuten erneut versucht, andere
4xx-Fehler gelten als endgültig (`failed`). Verpasste Läufe holt der nächste stündliche Lauf nach, solange die
Stufe gilt. Eine Mailquote ergibt sich aus dem eindeutigen Schlüssel plus `maxMailsPerRun`; der Rest
bleibt für den nächsten Lauf. Reservierungen ohne Ergebnis nach fünf Minuten zählen als `uncertain`. Zeilen
werden 120 Tage nach dem Termin gelöscht. Die Logs enthalten nur Ergebniszähler.

**Previews und Tests** senden nie echte Mails (`taskReminderMailAllowed()`), und kein Timer läuft
in einer Preview-Umgebung.

### Einschalten

Ausgeschaltet protokolliert der Timer nur „disabled“. Zum Einschalten `leitendenrundeReminders` in
`infrastructure/production.parameters.json` auf `true` setzen (Migration 0047 muss in Produktion
sein) und den Lauf von `infrastructure.yml` freigeben. Zum Pausieren wieder `false`.

Bei einer fehlgeschlagenen Ausführung (Alarm in Application Insights) nennt die Fehlermeldung nur
Zähler. `failed` und `uncertain` im Postfach prüfen, `missingAddress` in CampFlow beheben; nach
`uncertain` entscheiden Menschen, ob nachgesendet wird. Einen Termin korrigiert man im Protokoll
(Editor-Feld bzw. Termin bestätigen), nicht in der Datenbank.

## Aufbewahrung abgelaufener Daten

Der dritte Timer, `essensplanungAufbewahrung` (`api/timers/essensplanung-aufbewahrung.ts`), läuft
täglich um 03:23 UTC und räumt die [Essensplanung](essensplanung.md) auf: Er löscht alte
Anlage-Anfragen, schickt den Besitzer:innen 14 Tage vor dem Löschdatum einer Planung eine Warnmail
von `kontakt@stamm-phoenix.de` und löscht abgelaufene Planungen mit allen Daten. Danach entfernt er
die Namen aus alten Terminen der [Anwesenheit](anwesenheit.md) und löscht Schnupperanfragen und
Problemmeldungen nach den Fristen in `CONFIG`. Scheitert ein Schritt, laufen die anderen trotzdem.
Not-Aus für alle ist
`ESSENSPLANUNG_AUFBEWAHRUNG_ENABLED` (folgt `enabledTimers`); ausgeschaltet protokolliert er nur „disabled“.

Einschalten erst, wenn die Migrationen 0049, 0050, 0053 und 0054 in Produktion sind
und der Job das Image mit dem Timer-Code hat; dann prüfen, dass die Entra-App von dort aus Mails als `kontakt@stamm-phoenix.de` senden darf,
und `essensplanungAufbewahrung` in `production.parameters.json` einschalten. Das Protokoll nennt nur Zähler.
