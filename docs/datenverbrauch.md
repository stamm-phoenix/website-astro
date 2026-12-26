# Datenverbrauch messen (#175)

`web/scripts/measure-transfer.ts` misst, was die öffentlichen Seiten übertragen. Damit lassen sich die Maßnahmen aus #175 vorher und nachher vergleichen.

```bash
cd web
bun run build
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=… bun scripts/measure-transfer.ts --serve dist --blog /blog/14/ --label nachher --out nachher.json
bun scripts/measure-transfer.ts --url https://www.stamm-phoenix.de --label live --out live.json
bun scripts/measure-transfer.ts --compare vorher.json nachher.json
```

## Was gemessen wird

- Seiten: Startseite, Gruppenstunden, Blogübersicht, ein Beitrag und die Nikolausseite. Der Beitrag ist der erste der Blogübersicht; `--blog <Pfad>` legt ihn fest, damit zwei Berichte dieselbe Seite vergleichen. `--compare` nennt Seiten, die nur ein Bericht enthält, und lässt sie aus der Summe.
- Geräte: Pixel 7 (Handy) und ein Desktop-Fenster mit 1536 × 960.
- Je Seite ein frischer Browser ohne Cache („kalt“): Laden, dann Scrollen bis ans Ende, damit Bilder mit `loading="lazy"` mitzählen. Danach ein Neuladen mit dem Cache des ersten Besuchs („warm“).
- Bytes sind die Netzwerkbytes laut Browser (mit Headern, nach Komprimierung, Weiterleitungen eingeschlossen); aus dem Cache beantwortete Anfragen zählen 0. „Kalt“ ist die Summe aus Laden und Scrollen desselben Besuchs. Ausgewiesen wird jeweils der Median aus `--runs` Läufen (Standard 3), auch für die Kaltsumme.
- LCP ist der Wert des ersten Ladens. CLS ist das größte Fenster aufeinanderfolgender Layoutsprünge (höchstens 5 s lang, eine Pause von 1 s beendet es) des ersten Besuchs, also vor dem Neuladen.
- `--serve <Ordner>` liefert einen Build lokal mit Brotli/gzip aus. `Cache-Control` kommt von der ersten passenden Route der `staticwebapp.config.json` des Builds, ohne Treffer gibt es keinen Header. `/api/*` antwortet 404, die Seiten zeigen also ihre eingebackenen Inhalte.
- Der Commit im Bericht steht im Footer der Seiten (Build-Commit); so gehört er zu den gemessenen Dateien und nicht zum Checkout, in dem das Skript läuft.

## Grenzen

- Die lokale Messung nutzt die Testdaten (`CONTENT_SOURCE=mock`) und hat darum kaum Blogbilder, Leitendenfotos oder Instagram-Kacheln. Die Wirkung von WebP für hochgeladene Bilder (Blog, Leitende) und der Instagram-Karussells zeigt sie nicht. Das geht nur mit `--url` gegen eine Vorschau mit Testbildern oder die produktive Seite.
- Lokal gibt es weder Cloudflare noch Azure; Header und Kompression der Produktion prüft `curl -I -H 'Accept-Encoding: br' <URL>`.
- LCP schwankt lokal um bis zu 100 ms zwischen Läufen und Builds (Rechnerlast, ungedrosselt). Für den Vergleich taugen die Bytes, LCP nur als grober Hinweis. Auch CLS ist ungedrosselt gemessen.
- Bekannter Layoutsprung (CLS) auf dem Desktop bei der Messung vom 28.10.2026: `/blog/14/` mit 0,43 und `/nikolaus/` mit 0,09. Ab 0,1 gilt ein Wert als nicht mehr gut.
