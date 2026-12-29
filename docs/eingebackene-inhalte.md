# Eingebackene Inhalte

Die öffentlichen Seiten enthalten ihre Inhalte schon im HTML: Gruppenstunden, Vorstand, Kalender, Blog (mit eigener Seite pro Beitrag unter `/blog/<id>/`), Downloads, Fragen & Antworten und Instagram. Der Build holt sie von der Live-API und kopiert die Bilder nach `/baked/`. Im Browser laden die Seiten danach im Hintergrund nach und ersetzen den Stand, falls sich etwas geändert hat. Ist die API gestört, bleibt der eingebackene Stand sichtbar.

Vom Nikolausdienst werden nur die Einstellungen der Steuerung eingebacken (Menüeintrag, Banner, Tage auf `/nikolaus`); freie Termine und Buchungen kommen immer live aus der API.

## Live gerenderte Seiten

Der Server kann Startseite, Kalender, Blog samt Beiträgen, Gruppenstunden, Downloads, Fragen & Antworten, Vorstand, Kontakt, Impressum und Datenschutz pro Anfrage aus der API rendern (`app/src/lib/server/livePages.ts`, zweiter Build mit `bun run build:live` nach `web/dist-live/`). Dev und PR-Vorschauen tun das immer. In der Produktion ist es aus. Der Schalter ist `livePublicPages` in `infrastructure/production.parameters.json`: Bicep setzt daraus `LIVE_PUBLIC_PAGES` an der Container App, und Releases übernehmen den Wert. Eine Änderung von Hand an der Container App hält nur bis zum nächsten Bicep-Lauf.

- **Aktualität:** Eine Änderung über ein Pflege-Formular verwirft die gerenderten Seiten sofort. Alles andere (Kalender, Instagram, Änderungen über eine andere Replik) erscheint nach etwa einer Minute. Cloudflare darf eine Seite behalten, bis sie eine Minute alt ist, und danach höchstens eine weitere Minute, während es die neue holt. Das steht im eigenen Header `Cloudflare-CDN-Cache-Control`, weil `s-maxage` Cloudflare [jede veraltete Antwort verbietet](https://developers.cloudflare.com/cache/concepts/revalidation/#controlling-stale-behavior). Cloudflare braucht dafür eine Cache-Regel, die HTML zulässt („Eligible for cache“) und die Laufzeit vom Server übernimmt. „Always Online“ muss aus sein, sonst gelten die Angaben zu veralteten Antworten nicht.
- **Rückfall:** Kann eine Seite nicht oder nicht in 2,5 Sekunden gerendert werden, antwortet die letzte gerenderte Fassung, sonst die eingebackene. Beide tragen `no-store` und werden nie mit 304 bestätigt. Nach einem Fehler wird dieselbe Seite 15 Sekunden lang nicht erneut versucht. Deshalb bleiben `bakedContent` und die Jobs `content-*`, bis sich die Live-Seiten in der Produktion bewährt haben.
- **Beiträge** (`livePosts.ts`)**:** Die Seite eines Beitrags wird für jede Anfrage neu gerendert. Danach liest der Server den Beitrag noch einmal aus der Datenbank und liefert die Seite nur aus, wenn er unverändert veröffentlicht ist. Es gibt keine Kopie auf dem Server, und `no-store` verbietet sie Browsern und Cloudflare. Ein zurückgezogener Beitrag ist damit auf allen Repliken weg. Was erst nach dieser letzten Prüfung zurückgezogen wird, während die Antwort schon unterwegs ist, lässt sich nicht mehr aufhalten. Gleichzeitige Anfragen teilen sich nur Arbeit, die nach ihnen begonnen hat. Je Beitrag läuft höchstens ein Rendern, insgesamt höchstens fünf, auch wenn niemand mehr darauf wartet. Lässt sich der Stand nicht rechtzeitig klären, kommt auch nach einem früheren 404 ein 503 mit `Retry-After` statt einer alten oder der eingebackenen Fassung, und die Seite leitet zur Live-Ansicht im Browser weiter.
- **Datenschutz:** Nur die Seiten aus der Liste `PAGES` in `livePages.ts` tragen `public`. Gerendert wird allein für die feste Adresse, ohne Query, Cookies und Header der Anfrage. Jede andere HTML-Seite bekommt mindestens `private, no-cache`, geschützte Seiten `no-store`.
- **CSP:** Live-Seiten tragen in jeder Antwort dieselbe Skript-Richtlinie wie der statische Build (`web/integrations/staticCsp.ts`), denn der ClientRouter führt die Skripte der nächsten Seite unter der Richtlinie der ersten aus. Ein Inline-Skript muss deshalb auch im statischen Build vorkommen. Das prüft `app/scripts/check-server.mjs`.
- **Bilder** kommen auf Live-Seiten von der API statt aus `/baked/`.

## Wann neu gebaut wird

- **Push auf `main`:** Der normale Deploy backt die Live-Inhalte ein. Schlägt dabei eine Quelle fehl, wird ohne sie gebaut, und die stündliche Prüfung holt sie nach.
- **Änderung über ein Pflege-Formular** (Blog, Downloads, Fragen & Antworten, Gruppenstunden, Leitende samt Foto, öffentliche Einstellungen der Nikolaus-Steuerung): Die API schickt einen `repository_dispatch` an GitHub (`api/lib/site-rebuild.ts`). Der Content-Refresh (Jobs `content-*` im Haupt-Workflow `website.yml`) wartet 90 Sekunden auf weitere Änderungen und baut dann neu. Mit Deploy sind die Änderungen nach etwa fünf bis zehn Minuten im HTML; im Browser sieht man sie schon vorher, weil die Seiten nachladen.
- **Stündlich** (Minute 17, von etwa 6 bis 23 Uhr; nachts ändert sich ohne Pflege-Formular nichts) vergleicht der Content-Refresh die Live-API mit `/content-version.json` der Seite und baut nur bei Abweichungen. Das deckt Listen ohne Pflege-Formular ab (Kalender, Vorstand) und Instagram. Ist der letzte Build älter als einen Tag, wird ebenfalls gebaut, damit vergangene Termine aus dem HTML verschwinden.
- **Von Hand:** In GitHub unter **Actions → Website CI/CD → Run workflow** (Branch `main`). Bei Ereignissen ohne Push laufen dort nur die Jobs „Check for new content“, „Build with current content“ und „Deploy content“.

Der Job „Check for new content“ liest den Commit aus `/content-version.json` der ausgelieferten Seite. Der Job „Build with current content“ baut diesen Commit, wenn er gültig und ein Vorfahr von `main` ist; andernfalls baut er `main`. Der Build läuft ohne Lint und Tests. Code kommt also nur über den normalen Workflow mit seinen Tests auf die Seite. Wurde in der Zwischenzeit neuer Code deployt, überspringt „Deploy content“ das Deployment, wenn der Commit des neuesten Push-Laufs mit erfolgreichem „Deploy“-Job vom gebauten Commit abweicht. Die Vorabprüfung in „Deploy content“ fragt `stamm-phoenix.de` nicht ab, weil Cloudflare Anfragen von GitHub-Runnern zufällig mit einer Bot-Prüfung beantwortet. Inhalts-Builds laufen im Strict-Modus: Fehlt eine Quelle, die die ausgelieferte Seite hat, bricht der Build ab, und die Seite bleibt, wie sie ist. Eine Quelle, die auch auf der Seite fehlt, blockiert die übrigen Inhalte nicht.

## Einrichtung des Tokens

Die API braucht einen GitHub-Token, um den Neubau auszulösen. Ohne Token wird nichts ausgelöst, und Änderungen kommen spätestens mit der nächsten stündlichen Prüfung (tagsüber) auf die Seite.

1. In GitHub unter **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Resource owner `stamm-phoenix`, **Only select repositories** → `website-astro`.
3. Repository permissions: **Contents: Read and write** (das verlangt die Dispatch-API), sonst nichts.
4. Ablaufdatum wählen (höchstens ein Jahr) und im Kalender eine Erinnerung zum Erneuern setzen.
5. Im Key Vault `stamm-phoenix-web-kv` das Secret `github-rebuild-token` mit dem Token anlegen.

Ob es funktioniert, zeigt eine Änderung über ein Pflege-Formular (Testeintrag „TEST – bitte löschen“, danach wieder löschen): Kurz darauf startet unter **Actions** ein Lauf von **Website CI/CD** mit dem Ereignis `repository_dispatch`. In den Logs der Container App steht `[rebuild] Content build requested …`; bei einem abgelaufenen Token `GitHub refused the content build … 401`.

## Für Entwickelnde

- `CONTENT_SOURCE` bestimmt, woher der Build die Inhalte nimmt: `mock` (Standard; Testdaten aus `web/dev/mockApi.ts`), `live` (Produktion, Adresse über `CONTENT_API_URL` änderbar) oder `none` (nichts einbacken). PR-Vorschauen bauen mit `mock`, damit sie keine Kopien echter Fotos enthalten. Nach dem Laden zeigen sie trotzdem die echten Daten aus ihrer eigenen API.
- `CONTENT_STRICT=1` lässt den Build bei einer fehlenden Quelle abbrechen; eine Liste wie `gruppenstunden,blog` nur bei diesen Quellen. Der Content-Refresh übergibt die Quellen, die die ausgelieferte Seite schon hat: Er entfernt nie Inhalte, baut aber weiter, wenn eine Quelle ausfällt, die auch live fehlt.
- Neue öffentliche Inhalte: Endpunkt in `web/src/lib/content/version.ts` (`CONTENT_SOURCES`) und einen Loader in `content.ts` ergänzen. Die Insel bekommt die Daten als Prop `initial` und zeigt sie über `withBaked` (`web/src/lib/storeView.ts`). Bild-URLs laufen über `bakedUrl` (`web/src/lib/bakedImages.ts`).
- Neue Pflege-Bereiche mit öffentlichem Inhalt kommen in `PUBLIC_CONTENT_AREAS` (`api/lib/site-rebuild.ts`).
