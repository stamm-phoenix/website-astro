# Android-App für Leitende

Die App „Leitende“ in `android/` bringt den Leitendenbereich als eigene App auf Android-Telefone, später über Google Play. Sie ist eine **Trusted Web Activity (TWA)**: Die App öffnet `https://www.stamm-phoenix.de/leitendenbereich-app/` bildschirmfüllend im Browser des Telefons (Chrome, Edge, Firefox, Samsung Internet …), ohne Adressleiste. Alles, was man sieht, ist der Leitendenbereich der Website.

Warum so und nicht komplett nativ:

- Jedes Modul ist sofort dabei, und jede Änderung an der Website ist ohne neue App-Version in der App. Ein neues Release bei Google Play braucht es nur für Änderungen an der Hülle selbst (Icon, Farben, Android-Version).
- Die Anmeldung läuft wie im Browser über Microsoft und das Anmelde-Cookie der Website. Die API kennt keine andere Anmeldung; eine native App bräuchte Tokens im Backend.
- Android teilt die Cookies zwischen App und Browser: Wer im Browser angemeldet ist, ist es auch in der App.

Die installierbare Web-App (`docs/leitendenbereich-app.md`) bleibt daneben bestehen, vor allem für iPhones.

## Bausteine

| Datei                                      | Aufgabe                                                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `android/app/src/main/AndroidManifest.xml` | Startadresse, Farben, Startbild, App-Links auf `/leitendenbereich…`. Die Activity ist `LauncherActivity` aus android-browser-helper, eigener Code fehlt |
| `android/app/build.gradle.kts`             | Paketname `de.stammphoenix.leitende`, SDK-Versionen, Host (`siteHost`), Versionsnummer und Signatur                                                     |
| `android/gradle/libs.versions.toml`        | Versionen von Android Gradle Plugin und android-browser-helper                                                                                          |
| `android/app/src/main/res/`                | Name („Leitende“), Farben, Icons. Die PNGs erzeugt `bun scripts/app-icons.ts` (in `web/`) aus `src/assets/stammeslilie.svg`, nicht von Hand bearbeiten  |
| `web/public/.well-known/assetlinks.json`   | Bestätigt dem Browser, dass die App zur Website gehört (siehe unten)                                                                                    |
| `.github/workflows/android.yml`            | Lint, Debug-APK und unsignierter Release-Build bei Änderungen in `android/`. Die Debug-APK liegt als Artefakt am Lauf                                   |
| `flake.nix`, Shell `android`               | JDK 21 und Android-SDK für lokale Builds                                                                                                                |

Die Website-Jobs der CI überspringen Diffs, die nur `android/` und Doku ändern (`web/scripts/ci/job-plan.ts`).

## Bauen

```bash
nix develop .#android           # Repository-Wurzel: JDK und Android-SDK
cd android
./gradlew assembleDebug         # app/build/outputs/apk/debug/app-debug.apk
./gradlew lint bundleRelease    # app/build/outputs/bundle/release/app-release.aab
```

Ohne Nix reichen JDK 21 und ein Android-SDK in `ANDROID_HOME` (oder `sdk.dir` in `android/local.properties`). Gradle selbst kommt über den Wrapper.

Gradle-Eigenschaften:

- `-PversionCode=…`: Jede Datei, die zu Google Play geht, braucht eine höhere Zahl als die vorige. Standard ist `1`.
- `-PversionName=…`: die Version, die Google Play anzeigt. Standard ist `1.0.0`.
- `-PsiteHost=…`: ein anderer Host als `www.stamm-phoenix.de`, z. B. die Testdomain der Container App. Dieser Host braucht dann eine eigene `/.well-known/assetlinks.json` mit dem Fingerabdruck der App, die ohne Anmeldung abrufbar ist. Das Dev-Deployment der Container App verlangt für fast jede Adresse eine Anmeldung (`requestAccess` in `app/src/hooks.server.ts`), dort zeigt die App also immer die Adressleiste.

## Ohne Adressleiste: Digital Asset Links

Der Browser zeigt die App nur ohne Adressleiste, wenn die Website die App bestätigt. Dazu listet `web/public/.well-known/assetlinks.json` den Paketnamen und die SHA-256-Fingerabdrücke der Zertifikate, mit denen die App signiert ist. Solange die Liste leer ist, funktioniert die App trotzdem, zeigt aber oben eine Leiste mit der Adresse wie ein Custom Tab.

Einzutragen sind:

1. der Fingerabdruck des **App-Signaturschlüssels** von Google Play (Play Console → App → Testen und veröffentlichen → App-Integrität → App-Signatur). Mit diesem Schlüssel signiert Google die Apps, die Nutzer installieren.
2. der Fingerabdruck des **Upload-Schlüssels** (gleiche Seite, oder `keytool -list -v -keystore upload.jks`). Damit läuft auch eine selbst signierte Release-APK ohne Leiste.

Die Datei kommt mit dem normalen Deploy der Website raus; die Static Web App und die Container App liefern sie aus `web/dist` als `application/json` aus, ohne eigene Regel in `staticwebapp.config.json`. Prüfen:

```bash
curl -s https://www.stamm-phoenix.de/.well-known/assetlinks.json
# Prüfung durch Google:
curl -s "https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://www.stamm-phoenix.de&relation=delegate_permission/common.handle_all_urls"
```

Cloudflare darf die Datei nicht mit einer Bot-Prüfung beantworten, sonst scheitert die Bestätigung. Danach liefert die zweite Abfrage den Paketnamen samt Fingerabdruck.

Zum Testen einer Debug-APK ohne eingetragenen Fingerabdruck: in Chrome unter `chrome://flags` „Enable command line on non-rooted devices“ einschalten und dann

```bash
adb shell "echo '_ --disable-digital-asset-link-verification-for-url=\"https://www.stamm-phoenix.de\"' > /data/local/tmp/chrome-command-line"
```

## Signieren und hochladen

Google Play nimmt nur signierte App Bundles (`.aab`) an. Der Ablauf mit **Play App Signing**:

1. Einmal einen Upload-Schlüssel erzeugen und sicher aufbewahren (nicht ins Repository, `*.jks` steht in `android/.gitignore`):

   ```bash
   keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
   ```

2. Den Release mit diesen Umgebungsvariablen bauen. Ohne sie bleibt der Release unsigniert:

   | Variable                           | Inhalt                                                    |
   | ---------------------------------- | --------------------------------------------------------- |
   | `ANDROID_UPLOAD_KEYSTORE`          | Pfad zu `upload.jks` (relativ zu `android/` oder absolut) |
   | `ANDROID_UPLOAD_KEYSTORE_PASSWORD` | Passwort des Keystores                                    |
   | `ANDROID_UPLOAD_KEY_ALIAS`         | Alias, oben `upload`                                      |
   | `ANDROID_UPLOAD_KEY_PASSWORD`      | Passwort des Schlüssels                                   |

   ```bash
   ./gradlew bundleRelease -PversionCode=2 -PversionName=1.0.1
   ```

3. Das Bundle in der Play Console hochladen. Beim ersten Upload verwaltet Google den App-Signaturschlüssel.
4. Beide Fingerabdrücke in `assetlinks.json` eintragen (siehe oben).

Ein automatischer Upload aus GitHub Actions ist noch nicht eingerichtet. Dafür gehören der Keystore (Base64) und die Passwörter als Secrets in ein geschütztes Environment und ein Dienstkonto der Play Console dazu.

## Vor der ersten Veröffentlichung in Google Play

- **Entwicklerkonto:** Ein Konto als Organisation braucht eine D-U-N-S-Nummer, dafür entfällt der Pflicht-Test. Ein privates Konto, das nach November 2023 angelegt wurde, muss die App vor der Produktion geschlossen testen (Stand der Regel beim Schreiben: 12 Testende, 14 Tage; in der Play Console nachsehen).
- **Datenschutzerklärung:** Google Play verlangt eine Adresse, die auch die App abdeckt. `/datenschutz` beschreibt bisher nur die öffentliche Website (`AGENTS.md`, „Privacy“); das ist vorher zu klären.
- **Datensicherheit:** Die App selbst sammelt nichts und hat keine Analyse. Die Angaben richten sich nach dem, was der Leitendenbereich verarbeitet (Name, E-Mail, Fotos von Belegen …).
- **Zugang für die Prüfung:** Google prüft Apps mit Anmeldung nur mit Zugangsdaten. Das Testkonto der Previews (`docs/preview-testkonto.md`) ist in Produktion gesperrt; es braucht ein eigenes Konto im Team „Leitende“ mit wenig Rechten.
- **Store-Eintrag:** Kurzbeschreibung, Beschreibung, Icon 512 × 512 (`web/public/app-icon-512.png`), Vorlagenbild 1024 × 500 und Bildschirmfotos vom Telefon.
- **Verteilung:** Die App ist nur für Leitende. Ein interner oder geschlossener Test mit einer Liste von E-Mail-Adressen reicht dafür vielleicht schon; eine öffentliche Veröffentlichung ist nicht nötig.

## Grenzen

- Die Anmeldung bei Microsoft (`login.microsoftonline.com`) liegt außerhalb der Website. Während der Anmeldung zeigt der Browser deshalb oben kurz eine Leiste mit der Adresse.
- Die App braucht einen Browser auf dem Telefon. Kann er keine Trusted Web Activity, öffnet sich ein Custom Tab mit Adressleiste.
- Ein Link aus einer Mail auf eine Seite des Leitendenbereichs öffnet die App direkt auf dieser Seite, sobald Android die App-Links bestätigt hat (dafür braucht es ebenfalls den Fingerabdruck in `assetlinks.json`; prüfen mit `adb shell pm get-app-links de.stammphoenix.leitende`). Ist man nicht angemeldet, gilt dasselbe wie im Browser.
- Mitteilungen aufs Telefon (Push) gibt es noch nicht. Die Hülle kann sie später über Web Push des Browsers zeigen.

## Auf Geräten prüfen

1. APK installieren (`adb install app-debug.apk` oder das Artefakt des Workflows „Android app“ auf dem Telefon öffnen).
2. Icon „Leitende“ auf dem Startbildschirm prüfen, auch mit eingeschalteten Design-Icons (Android 13+).
3. App starten: Startbild mit der Lilie, danach Anmeldung oder direkt die Übersicht.
4. Anmelden, ein Modul öffnen, die App schließen und neu starten: Die Anmeldung besteht noch.
5. Mit eingetragenem Fingerabdruck: Es gibt keine Adressleiste.
6. Einen Link auf `https://www.stamm-phoenix.de/leitendenbereich/aufgaben` aus einer Mail antippen: Er öffnet sich in der App.
7. **Abmelden** antippen und die App neu starten: Sie fragt wieder nach der Anmeldung.
