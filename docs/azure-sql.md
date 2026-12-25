# Datenbank (Azure SQL) und Dateien (Blob Storage)

In einer Azure-SQL-Datenbank liegen (#165) die Daten des Nikolausdienstes (Schema `nikolaus`:
Buchungen, Helfende, Einteilung, Dispo, die Einstellungen der Steuerung und der gemeinsame
Zustand), Blog, Fragen & Antworten, Gruppenstunden, Leitende, Kalender (Aktionen) und das
Instagram-Token (Schema `content`), die Belege (Schema `organisation`) sowie die
Sammelbestellungen (Schema `sammel`: Aktionen mit Katalog, Einladungsversand, Bestellungen mit
Artikeln, CampFlow-Zahlungen und ihr Protokoll). Dateien wie die Bilder der Blogbeiträge und die
Fotos der Leitenden und der Belege sowie die Downloads liegen in Azure Blob Storage
([Blob Storage](#blob-storage)). In SharePoint bleiben nur die Protokolle. PR-Previews haben je eine eigene Datenbank und einen
eigenen Blob-Container mit Testdaten ([Previews](#previews)).

| Was | Wo |
| --- | --- |
| Server und Datenbankname | `CONFIG.database` in `api/lib/config.ts` |
| Schema | `api/migrations/*.sql`, Typen für den Code in `api/lib/db-schema.ts` |
| Zugriff im Code | `api/lib/db.ts` (Kysely mit tedious, Anmeldung mit dem Zertifikat der App-Registrierung) |
| Migrationen ausführen | `api/scripts/db-migrate.ts`, im Workflow „Deploy website release“ |
| Datenbanken der Previews | `api/scripts/db-preview.ts`, im Deploy-Job eines PRs |
| Tests | gegen einen SQL-Server-Container, siehe [Tests](#tests) |
| Blob Storage | `CONFIG.storage` in `api/lib/config.ts`, Zugriff in `api/lib/blob-storage.ts` |

## Ressourcen anlegen

Einmalig, im Azure-Portal mit einem Konto, das in der Subscription Ressourcen anlegen darf.
Alles kommt in die Ressourcengruppe `website-astro`, in der auch die Container App liegt.

### 1. Gruppe für die Datenbank-Admins

In Entra ID eine Sicherheitsgruppe anlegen, z. B. **Website SQL Admins**, und die Personen
aufnehmen, die das Schema verwalten dürfen (zunächst Nico). Eine Gruppe statt einer Person als
Admin erlaubt später Wechsel ohne Änderung am Server.

### 2. Logischen SQL-Server anlegen

Portal → **SQL servers** → **Create**:

- **Resource group:** `website-astro`
- **Server name:** `stamm-phoenix-website` (der Name ist weltweit eindeutig; ist er vergeben,
  einen anderen wählen und `CONFIG.database.server` anpassen)
- **Location:** Germany West Central (Daten in Deutschland; die Functions in West Europe
  brauchen dadurch pro Abfrage nur wenige Millisekunden länger)
- **Authentication method:** *Use Microsoft Entra-only authentication*
- **Microsoft Entra admin:** die Gruppe aus Schritt 1

Reiter **Networking**:

- **Connectivity method:** Public endpoint
- **Allow Azure services and resources to access this server:** **Yes**. Die Container App hat
  keine festen ausgehenden IP-Adressen, deshalb
  geht es nicht enger. Geschützt ist die Datenbank durch die Entra-Anmeldung: Ohne Benutzer in
  der Datenbank kommt niemand hinein, auch nicht aus Azure.
- **Add current client IP address:** Yes, damit du lokal migrieren und Daten ansehen kannst.
  Weitere Adressen später unter *Networking* des Servers.
- **Minimum TLS version:** 1.2

### 3. Datenbank anlegen

Am neuen Server → **Create database**:

- **Database name:** `website` (`CONFIG.database.name`)
- **Want to use SQL elastic pool?** No
- **Workload environment:** Production
- **Compute + storage:** *Configure database* → **Standard S1** (DTU-Modell, 20 DTU). Läuft
  ständig, also ohne Kaltstart, und reicht für unsere Datenmenge mit viel Reserve. Kein
  Serverless mit Auto-Pause: Der erste Zugriff nach einer Pause dauert bis zu einer Minute,
  das Buchungsformular würde so lange hängen.
- **Backup storage redundancy:** Geo-redundant (Kopien in der gepaarten Region Germany North,
  also ebenfalls in Deutschland)

Nach dem Anlegen unter **Data management → Backups → Retention policies** die
Point-in-Time-Aufbewahrung auf **7 Tage** prüfen und keine Langzeitaufbewahrung einrichten.
Die 7 Tage stehen so in der Datenschutzerklärung (`/datenschutz#nikolaus`): Gelöschte
Buchungen sind danach auch aus den Sicherungen verschwunden.


### 4. Zugriff der Website
Die Website meldet sich mit ihrer App-Registrierung an (Client-ID
`5dd5864b-e2c3-4c21-9ef2-8bb3290cd374`). In Azure tauscht die Container App dafür das Token ihrer
SharePoint). Sie darf nur lesen und schreiben, nicht das Schema ändern.

Portal → Datenbank `website` → **Query editor**, mit deinem Entra-Konto anmelden (du bist über
die Gruppe Admin) und ausführen, mit dem Anzeigenamen der App-Registrierung:

```sql
CREATE USER [<Anzeigename der App-Registrierung>] FROM EXTERNAL PROVIDER;
ALTER ROLE db_datareader ADD MEMBER [<Anzeigename der App-Registrierung>];
ALTER ROLE db_datawriter ADD MEMBER [<Anzeigename der App-Registrierung>];
```

Meldet der Server, er könne den Namen nicht auflösen, den Benutzer über die Objekt-ID der
*Enterprise Application* (nicht der App-Registrierung) anlegen:

```sql
CREATE USER [website-astro] FROM EXTERNAL PROVIDER
  WITH OBJECT_ID = '<Objekt-ID der Enterprise Application>';
```

### 5. Identität für Migrationen (GitHub Actions)

Produktionsmigrationen laufen im Release-Workflow auf `main` mit einer eigenen Identität, die
das Schema ändern darf. GitHub meldet sich per OIDC an.

1. Entra ID → **App registrations** → **New registration**, Name z. B.
   `website-astro-db-migrations`, sonst Standardwerte. Die **Application (client) ID** notieren.
2. In der neuen Registrierung → **Certificates & secrets** → **Federated credentials** →
   **Add credential** → *GitHub Actions deploying Azure resources*:
   - Organization `stamm-phoenix`, Repository `website-astro`
   - Entity type **Branch**, Branch `main`
3. Im Query editor der Datenbank:

   ```sql
   CREATE USER [website-astro-db-migrations] FROM EXTERNAL PROVIDER;
   ALTER ROLE db_owner ADD MEMBER [website-astro-db-migrations];
   ```

4. GitHub → Repository → **Settings → Secrets and variables → Actions → Variables**:
   - `SQL_MIGRATION_CLIENT_ID` = Client-ID aus Schritt 1
   - `ENTRA_TENANT_ID` = `0e650e3e-3da0-4a47-bf6c-df3dd3980caa`, falls noch nicht vorhanden
     (wird schon für die Preview-Anmeldung verwendet)

5. Der Identität erlauben, die Firewall des Produktionsservers zu ändern: GitHub betreibt
   gehostete Runner auch außerhalb Azures, deshalb gibt der Deploy-Job vor den Migrationen die
   IP-Adresse seines Runners frei und entfernt die Regel danach wieder
   (`.github/scripts/sql-firewall.sh`). Die Rolle „SQL-Firewall für GitHub-Runner“ legt Schritt 6
   der Einrichtung unter „Previews“ an; mit `az login` als Owner:

   ```bash
   az role assignment create --role "SQL-Firewall für GitHub-Runner" \
     --assignee <Client-ID aus Schritt 1> \
     --scope "$(az sql server show -g website-astro -n stamm-phoenix-website --query id -o tsv)"
   ```

Fehlt `SQL_MIGRATION_CLIENT_ID`, bricht der Release-Workflow vor dem Umschalten des Traffics ab.
Die bisherige Version bleibt online.

### 6. Erste Migration von Hand

Vor dem Merge einmal lokal ausführen, damit Preview und Produktion das Schema schon haben
(dafür braucht deine IP-Adresse die Firewall-Regel aus Schritt 2):

```bash
az login                      # mit deinem Konto aus der Admin-Gruppe
cd api
bun install
bun scripts/db-migrate.ts --dry-run   # zeigt, was angewendet würde
bun scripts/db-migrate.ts
```

Danach gibt es das Schema `nikolaus` mit seinen Tabellen und `dbo.schema_migrations`, in der
jede angewendete Migration mit Prüfsumme steht.

### 7. Prüfen

Die Online-Anmeldung ist in der Steuerung noch aus, deshalb mit den Testdaten prüfen. Der
Wartungsmodus der Steuerung muss aus sein. Lokal mit `api/local.settings.json` (braucht
`AZURE_CLIENT_CERT`):

```bash
cd api
bun scripts/nikolaus-testdata.ts             # füllt alle Slots mit erfundenen Familien
bun scripts/nikolaus-testdata.ts --helfende  # etwa 30 erfundene Helfende
```

Ohne `local.settings.json`, z. B. in der Azure Cloud Shell (angemeldet als Datenbank-Admin):

```bash
bun scripts/nikolaus-testdata.ts --azure-cli
bun scripts/nikolaus-testdata.ts --azure-cli --helfende
```

Dann in der Preview dieses PRs im Leitendenbereich Buchungen, Dispo (speichern), Fahrtansicht
(Besuch abhaken), Helfende und Einteilung (speichern) öffnen, eine Buchung verlegen und eine
absagen. Im Query editor lässt sich der Stand nachsehen:

```sql
SELECT status, COUNT(*) FROM nikolaus.booking GROUP BY status;
SELECT * FROM nikolaus.dispo_visit;
```

Zum Schluss alles wieder entfernen:

```bash
bun scripts/nikolaus-testdata.ts --delete
bun scripts/nikolaus-testdata.ts --helfende --delete
```

(in der Cloud Shell wieder mit `--azure-cli`)

### 8. Aufräumen nach dem Umzug

Die SharePoint-Listen „Nikolaus“, „Nikolaus-Dispo“, „Nikolaus-Helfende“, „Nikolaus-Einteilung“
und „NikolausZustand“ verwendet der Code nicht mehr. Sie enthalten nur Testdaten und können
gelöscht werden. Das App Setting `NIKOLAUS_STATE_SECRET` (Schlüssel für die Adress-Hashes im
Geocoding-Cache) bleibt.

Seit der Nikolaus-Steuerung im Leitendenbereich ([nikolaus-betrieb.md](nikolaus-betrieb.md))
werden außerdem nicht mehr gebraucht: das App Setting `NIKOLAUS_WRITES_ENABLED` (jetzt der
Wartungsmodus), die Repository-Variablen `NIKOLAUS_RETENTION_ENABLED` und
`NIKOLAUS_RETENTION_TARGET_DIGEST` sowie das GitHub-Environment `nikolaus-retention` mit seinem
Secret `AZURE_CLIENT_CERT` (der tägliche Löschlauf ist durch die Knöpfe der Steuerung ersetzt).

### 9. Blog und Fragen & Antworten

Die Migration `0003_blog_faq.sql` legt das Schema `content` an. Die SharePoint-Listen „Blog“
und „Fragen & Antworten“ waren in der Produktion leer und werden nicht mehr verwendet; sie
können gelöscht werden. Die Blog-Bilder brauchen außerdem das Storage-Konto aus
[Blob Storage](#blob-storage), und zwar bevor der Code ausgerollt wird.

### 10. Sammelbestellungen

Die Migration `0021_sammelbestellung.sql` legt das Schema `sammel` an. Die SharePoint-Listen
„sammelbestellungen“ und „sammelbestellungenOrders“ werden nicht mehr verwendet und können
gelöscht werden; Daten werden keine übernommen, weil es noch keine produktive Sammelbestellung gab.

### 11. Gruppenstunden und Leitende

Die Migration `0024_gruppenstunden_leitende.sql` legt die Tabellen für die Gruppenstunden und
die Leitenden mit ihren Teams an. Anders als Blog und FAQ enthielten diese SharePoint-Listen
echte Daten. Die Website hat sie beim ersten Zugriff nach dem Deploy selbst übertragen, mit
ihren bisherigen IDs (#318); der Vermerk dazu steht in `content.sharepoint_import`. Der Code für
die Übernahme ist seitdem entfernt.

- Neue Einträge bekommen ihre ID von einem Zähler (`content.id_counter`), der nur steigt; die
  ID einer gelöschten Person geht nie an jemand anderen. IDENTITY-Spalten gehen nicht, weil die
  übernommenen Zeilen ihre IDs behalten haben und die Website mit ihren Rechten kein
  `SET IDENTITY_INSERT` ausführen darf.
- Die Fotos der Leitenden liegen im Blob Storage (`leitende/<id>/<foto>`, höchstens 300 px).
  Foto-Dateien, auf die keine Person mehr verweist (z. B. weil das Aufräumen beim Löschen
  scheiterte), entfernt die Website bei der nächsten Änderung einer Person, sobald sie älter als
  10 Minuten sind (`deleteOrphanedPhotos`).
- Vorstand und Stufen legt die Migration fest an. Ein neues Team kommt mit einer Migration
  (`INSERT INTO content.team`).

### 12. Kalender, Belege und Instagram-Token

Die Migration `0026_aktionen_belege_instagram.sql` legt die Tabellen für die letzten
SharePoint-Listen an: `content.aktion` mit `content.aktion_stufe` (Liste „Kalender“),
`organisation.beleg` (Liste „Belege“) und `content.instagram_token` (Liste „InstagramToken“).
Die Website hat sie wie in Abschnitt 11 beim ersten Zugriff selbst übertragen (#324).

- **Kalender:** Eine CampFlow-Aktion gehört höchstens zu einem Eintrag (eindeutiger Index auf
  `campflow_id`, binär verglichen). Neue Stufen zur Auswahl kommen mit einer Migration
  (`content.aktion_stufe_option`).
- **Belege:** Die Fotos (bei Scans samt Original) liegen im Blob Storage (`belege/<id>/…`). Die
  Vorschau in der Liste entsteht beim ersten Abruf. Verwaiste Dateien entfernt die nächste
  Änderung wie bei den Leitenden.
  Die Übertragung nach CampFlow hält `organisation.beleg_campflow` fest (Migration
  `0039_beleg_campflow.sql`): eine Zeile je Beleg mit Versuch, Ergebnis, CampFlow-Nummer und
  Löschung, ohne Fremdschlüssel, damit sie den gelöschten Beleg überdauert; siehe
  [belege-campflow.md](belege-campflow.md).
- **Instagram-Token:** eine Zeile mit dem Zeitpunkt der letzten Erneuerung. Fehlt sie, beginnt
  die Website mit `INSTAGRAM_ACCESS_TOKEN`. Previews bekommen kein Token als Testdaten: Sie legen
  beim ersten Abruf des Feeds `INSTAGRAM_ACCESS_TOKEN` in ihrer eigenen Datenbank ab.

Seitdem verwendet die Website keine SharePoint-Liste mehr. Die fünf Listen in SharePoint werden
nicht mehr gelesen und können gelöscht werden.

### 13. Downloads

Die Migration `0027_downloads.sql` legt `content.download` an; die Dateien liegen im Blob Storage
unter `downloads/<Schlüssel>/datei`, daneben `vorschau-klein.jpg` und `vorschau-gross.jpg`
(`api/lib/downloads.ts`). Jede hochgeladene Fassung bekommt einen neuen zufälligen Schlüssel;
die alte Fassung wird erst gelöscht, wenn die Zeile auf die neue zeigt. Verwaiste Dateien
entfernt die nächste Änderung wie bei den Leitenden. Das Thema (`category`, Migration
`0068_download_kategorie.sql`) ist frei gewählter Text, `Allgemein` ohne eigenes; die öffentliche
Seite filtert danach und sucht im Dateinamen. Ersetzen einer Datei behält das Thema.

- **Hochladen:** Der Browser schickt die Datei in Teilen von 4 MB über die API
  (`/api/intern/pflege/downloads/upload…`), die sie als Blöcke im Blob Storage ablegt und beim
  Abschluss zusammensetzt. So braucht das Storage-Konto weder CORS noch SAS, und Previews
  funktionieren ohne Einrichtung. Nie zusammengesetzte Teile verfallen nach 7 Tagen von selbst.
- **Vorschau:** SharePoint hat Vorschaubilder selbst erzeugt; jetzt zeichnet der Browser beim
  Hochladen die erste Seite eines PDFs (pdf.js) oder das Bild selbst und schickt es mit
  (`web/src/lib/downloadPreview.ts`). Andere Dateien (Word, Excel, ZIP …) haben keine Vorschau,
  die Liste zeigt dann die Dateiendung.
- **Dateityp:** Die API liefert jede Datei als Anhang und mit einem Typ aus ihrer Endung aus
  (`downloadMimeType`), nie mit dem Typ, den der Browser meldet; unbekannte Endungen kommen als
  `application/octet-stream`.
- **Übernahme:** Die Website hat die Dateien der SharePoint-Bibliothek nach dem Deploy selbst
  kopiert, mit ihren IDs, damit geteilte Links `/api/downloads/<id>/file` gültig bleiben (#326);
  der Vermerk dazu steht in `content.sharepoint_import` (`list = 'downloads'`). Der Code für die
  Übernahme ist seitdem entfernt, und die Bibliothek in SharePoint wird nicht mehr gelesen. Sie
  kann gelöscht werden; in SharePoint liegen danach nur noch die Protokolle.

## Blob Storage

Dateien liegen in Azure Blob Storage, im Storage-Konto `stammphoenixwebsite` (Container
`website`) für die Produktion und `stammphoenixpreviews` für die Previews (ein Container
`pr-<Nummer>` je PR). Bisher sind das die Bilder der Blogbeiträge unter
`blog/<Beitrag>/<Datei>/<Breite>.webp` (ältere Bilder noch `.jpg`), die Fotos der Leitenden unter `leitende/<ID>/<Datei>` und
die Fotos der Belege unter `belege/<ID>/<Datei>` und die Downloads unter `downloads/<Schlüssel>/…`.

- Kein öffentlicher Zugriff und keine Kontoschlüssel: Die Website meldet sich wie bei der
  Datenbank mit dem Zertifikat ihrer App-Registrierung an und liefert die Dateien selbst aus,
  nachdem sie geprüft hat, ob sie gezeigt werden dürfen (z. B. nur Bilder veröffentlichter
  Beiträge).
- Gelöschte Dateien bleiben 7 Tage wiederherstellbar (Soft Delete für Blobs und Container),
  wie die Sicherungen der Datenbank.

### Einrichtung (einmalig)

Mit einem Konto, das in der Subscription Rollen vergeben darf (Owner), z. B. in der Azure
Cloud Shell:

```bash
az provider register -n Microsoft.Storage --wait

for account in stammphoenixwebsite stammphoenixpreviews; do
  az storage account create -g website-astro -n "$account" -l germanywestcentral \
    --sku "$([ "$account" = stammphoenixwebsite ] && echo Standard_ZRS || echo Standard_LRS)" \
    --kind StorageV2 --min-tls-version TLS1_2 --https-only true \
    --allow-blob-public-access false --allow-shared-key-access false
done
az storage account blob-service-properties update -g website-astro -n stammphoenixwebsite \
  --enable-delete-retention true --delete-retention-days 7 \
  --enable-container-delete-retention true --container-delete-retention-days 7
az storage container-rm create -g website-astro --storage-account stammphoenixwebsite -n website

scope() { az storage account show -g website-astro -n "$1" --query id -o tsv; }
# Die Website (auch in Previews mit demselben Zertifikat) liest und schreibt in beiden Konten
for account in stammphoenixwebsite stammphoenixpreviews; do
  az role assignment create --role "Storage Blob Data Contributor" \
    --assignee 5dd5864b-e2c3-4c21-9ef2-8bb3290cd374 --scope "$(scope "$account")"
done
# Die Identität der Previews (SQL_PREVIEW_CLIENT_ID) legt Container an und löscht sie, nur
# im Konto der Previews
az role assignment create --role "Storage Blob Data Contributor" \
  --assignee <Client-ID von website-astro-previews> --scope "$(scope stammphoenixpreviews)"
```

Rollen wirken nach einigen Minuten. Zum Ansehen der Dateien braucht auch ein Admin eine
Datenrolle (z. B. „Storage Blob Data Reader“); danach im Portal unter Storage-Konto →
**Storage browser** oder mit dem Azure Storage Explorer.

## Schema ändern

Das Schema gehört dem Repository. Niemand ändert Tabellen von Hand im Portal.

1. Eine neue Datei `api/migrations/NNNN_beschreibung.sql` anlegen, mit der nächsten Nummer.
   Bereits angewendete Dateien nie ändern; der Migrator bricht ab, wenn sich die Prüfsumme einer
   angewendeten Migration geändert hat. `GO` auf einer eigenen Zeile trennt Batches wie in
   sqlcmd (`CREATE SCHEMA` braucht z. B. einen eigenen).
2. `api/lib/db-schema.ts` an die neuen Spalten anpassen.
3. Rückwärtskompatibel ändern (*expand/contract*). Bei der Migration läuft noch die vorige
   Version. Nach einer Rücknahme arbeitet sie ebenfalls mit dem aktualisierten Schema. Neue
   Spalten brauchen daher einen Default oder `NULL`. Spalten dürfen erst in einem späteren
   Release wegfallen, wenn auch die Version für eine Rücknahme sie nicht mehr braucht.
4. Die Tests laufen gegen alle Migrationen; damit ist die neue Datei vor dem Merge geprüft.

Jede Migration läuft in einer eigenen Transaktion. Schlägt ein Batch fehl, bleibt die Datenbank
auf dem alten Stand und der Deploy bricht ab.

## Daten ansehen

Portal → Datenbank → **Query editor** (Entra-Anmeldung) oder Azure Data Studio / die
VS-Code-Erweiterung *SQL Server (mssql)* mit Server `stamm-phoenix-website.database.windows.net`,
Authentifizierung *Microsoft Entra ID*. Wer nur lesen soll, bekommt einen eigenen Benutzer mit
`db_datareader`. Daten nur über die Website ändern; Ausnahmen sind Testdaten und die
Wiederherstellung unten.

## Wiederherstellen

Azure SQL sichert automatisch und stellt jeden Zeitpunkt der letzten 7 Tage wieder her
(Portal → Datenbank → **Restore**). Die Wiederherstellung legt eine **neue** Datenbank an, z. B.
`website-restore-2026-12-06`; die laufende bleibt unverändert. Aus der Kopie dann die
benötigten Zeilen per SQL zurückholen und die Kopie wieder löschen. Eine wiederhergestellte
Kopie enthält personenbezogene Daten und darf nicht länger als nötig bestehen.

## Tests

Die API-Tests der Nikolaus-Daten laufen gegen einen echten SQL Server, weil es gerade um
Sperren und Transaktionen geht. Jede Testdatei legt eine eigene Datenbank an, wendet alle
Migrationen an und löscht sie am Ende (`api/test/fixtures/database.ts`).

```bash
cd api
bun run test:db                                # alle API-Tests
bun run test:db dist/test/anwesenheit.test.js  # nur einzelne Dateien
```

Der Befehl startet mit Docker oder Podman einen SQL Server auf einem freien Port und löscht ihn
danach wieder (`api/scripts/test-db.mjs`). Mit einem eigenen Server geht auch
`TEST_SQL_PASSWORD=… bun run test` (Adresse und Port über `TEST_SQL_SERVER` und `TEST_SQL_PORT`).

Ohne `TEST_SQL_PASSWORD` werden diese Tests lokal übersprungen; in CI (`CI=true`) ist die
Variable Pflicht, der Job „Check API tests“ startet dafür einen SQL-Server-Container.

## Previews

Jede PR-Preview hat eine eigene Datenbank `website-pr-<Nummer>` auf dem eigenen logischen Server
`stamm-phoenix-previews` (`CONFIG.database.previewServer`) und einen Blob-Container `pr-<Nummer>` im Storage-Konto `stammphoenixpreviews`, mit erfundenen Testdaten
statt der echten Daten. Eine Preview gibt es nur auf Anfrage mit dem Label `preview` am PR, auch für PRs von
Bots wie dem Claude Remote Manager; Dependabot-PRs und PRs aus Forks bekommen keine (`docs/ci.md`).

- **PR mit Label `preview` geöffnet, aktualisiert oder neu markiert:** Der Deploy-Job legt die Datenbank an, falls es sie noch
  nicht gibt (Stufe *Basic*, lokale Sicherungen), wendet alle Migrationen an, gibt der Website
  Lese- und Schreibrechte und füllt eine neue Datenbank mit Testdaten
  (`scripts/nikolaus-testdata.ts`: Familien in allen Terminen, etwa 30 Helfende; dazu die
  vorgeschlagene Einteilung und eine Dispo je Tag aus `seedPreviewPlans` in
  `api/lib/db-preview.ts`; in der Steuerung sind Online-Anmeldung und Verwaltung an; dazu
  erfundene Fragen & Antworten und Blogbeiträge mit Testbildern im Container). Spätere Pushes
  behalten, was in der Preview geändert wurde, und wenden nur neue Migrationen an. Die
  Container App der Preview bekommt die Namen als `PREVIEW_DATABASE` und `PREVIEW_CONTAINER`
  (`.github/scripts/isolated-preview.sh`). Fehlen sie oder passen sie nicht zum PR, startet die
  Preview nicht (`api/lib/runtime-deployment.ts`).
- **Neue Tabellen** (z. B. wenn eine SharePoint-Liste nach Azure SQL umzieht) bekommen in
  derselben PR Testdaten für die Previews: das Befüllen in `scripts/db-preview.ts` ergänzen
  und die Zahl in `SEEDED_KEY` (`api/lib/db-preview.ts`) erhöhen, damit bestehende Previews
  nachgefüllt werden. Jeder Schritt füllt nur, was fehlt.
- **Zurücksetzen:** Das Label `reset-preview-db` am PR leert den Container (er bleibt bestehen),
  löscht die Datenbank, legt sie neu an und füllt beide mit frischen Testdaten
  (`scripts/db-preview.ts reset`, Workflow `.github/workflows/preview-db-reset.yml`, etwa
  2 Minuten, ohne neuen Deploy).
  Danach entfernt der Workflow das Label wieder, auch wenn es fehlschlug; für einen neuen
  Versuch es einfach erneut setzen. Er wartet, bis ein laufender Deploy des PRs fertig ist.
- **PR geschlossen oder gemergt:** Der Job „Close Pull Request“ löscht Datenbank und Container.
  Falls der Job ausfällt, versucht der tägliche Workflow „Clean up orphaned preview data“ es erneut.
- **Migrationen eines PRs** laufen zuerst an seiner Preview-Datenbank, vor dem Merge also schon
  einmal gegen Azure SQL. Nach dem Merge laufen sie in Dev, in Produktion mit dem nächsten Release.
- **Firewall:** Der Preview-Server lässt nur Azure herein, GitHub betreibt gehostete Runner aber
  auch außerhalb Azures (z. B. `3.42.157.0/24` bei AWS). Deshalb gibt jeder Job, der die
  Datenbank anlegt, zurücksetzt oder löscht, vorher die öffentliche IP-Adresse seines Runners in
  der Firewall frei und entfernt die Regel danach wieder
  (`.github/scripts/sql-firewall.sh`, Regeln `github-actions-<Lauf>-<Versuch>-<Job>`). Bleibt
  eine Regel nach einem abgebrochenen Lauf übrig, lässt sie sich am Preview-Server unter
  **Networking** löschen.

Das alles macht `api/scripts/db-preview.ts` mit einer eigenen Identität
`website-astro-previews`. Sie hat die Rolle `dbmanager` in `master` **des Preview-Servers**: Sie
darf dort Datenbanken anlegen und ist Eigentümerin der Datenbanken, die sie angelegt hat. Auf
dem Produktionsserver hat sie keinen Benutzer. Ein eigener Server ist nötig, weil `dbmanager`
jede Datenbank seines Servers löschen darf und der Workflow das Skript aus dem Checkout des PRs
ausführt; auf einem gemeinsamen Server könnte ein PR so `website` löschen (#228). Die Website selbst meldet sich in Previews weiter mit
ihrem Zertifikat an; das schützt die echten Daten vor Versehen, nicht vor Absicht (Code eines
PRs könnte sich gezielt mit `website` verbinden). PRs aus Forks bekommen keine Preview.

Ohne die Variable `SQL_PREVIEW_CLIENT_ID` schlägt der Deploy einer Preview fehl, statt auf die
Produktionsdaten zurückzufallen.

Kosten: Eine Datenbank der Stufe *Basic* kostet rund 5 € im Monat, anteilig nur, solange der PR
offen ist.

### Einrichtung (einmalig)

0. Den Preview-Server anlegen, mit denselben Einstellungen wie der Produktionsserver (nur
   Entra-Anmeldung, gleicher Entra-Admin, Zugriff für Azure-Dienste, TLS 1.2). Der Server
   selbst kostet nichts. Mit `az login` als Owner, z. B. in der Azure Cloud Shell:

   ```bash
   admin=$(az sql server show -g website-astro -n stamm-phoenix-website \
     --query administrators -o json)
   az sql server create -g website-astro -n stamm-phoenix-previews -l germanywestcentral \
     --enable-ad-only-auth --minimal-tls-version 1.2 \
     --external-admin-principal-type "$(jq -r .principalType <<<"$admin")" \
     --external-admin-name "$(jq -r .login <<<"$admin")" \
     --external-admin-sid "$(jq -r .sid <<<"$admin")"
   az sql server firewall-rule create -g website-astro -s stamm-phoenix-previews \
     -n AllowAllWindowsAzureIps --start-ip-address 0.0.0.0 --end-ip-address 0.0.0.0
   ```

   Für Schritt 3 von außerhalb Azures braucht die eigene IP-Adresse vorübergehend eine
   Firewall-Regel (`az sql server firewall-rule create … -n Admin --start-ip-address <IP>
   --end-ip-address <IP>`, danach wieder löschen); die Cloud Shell braucht keine.
1. Entra ID → **App registrations** → **New registration**, Name `website-astro-previews`,
   sonst Standardwerte. Die **Application (client) ID** notieren.
2. In der neuen Registrierung → **Certificates & secrets** → **Federated credentials** →
   **Add credential** → *GitHub Actions deploying Azure resources*: Organization
   `stamm-phoenix`, Repository `website-astro`, Entity type **Pull request**. Der Antragsteller
   (Subject) muss `repo:stamm-phoenix/website-astro:pull_request` lauten, wie beim Credential
   der Preview-Anmeldung ([entra-preview-login.md](entra-preview-login.md)).
3. Der Identität das Anlegen von Datenbanken erlauben. Als Datenbank-Admin (Mitglied der Gruppe
   aus Schritt 1), z. B. in der Azure Cloud Shell:

   ```bash
   cd website-astro/api && git pull && bun install
   bun scripts/db-preview.ts grant-creator <Client-ID aus Schritt 1>
   ```

   Das legt in `master` des Preview-Servers den Benutzer `website-astro-previews` an (ohne
   Namenssuche im Entra ID, über die Client-ID) und nimmt ihn in die Rolle `dbmanager` auf.
   Kein Benutzer auf dem Produktionsserver, keine Admin-Gruppe.
4. GitHub → Repository → **Settings → Secrets and variables → Actions → Variables**:
   `SQL_PREVIEW_CLIENT_ID` = Client-ID aus Schritt 1.
5. Sicherstellen, dass die Identität auf dem **Produktionsserver** keinen Benutzer hat, bevor
   die erste Preview läuft: Die Previews führen Code aus dem PR aus, und ein verbliebenes
   `dbmanager` dort könnte `website` löschen. Bis #228 lagen die Previews auf dem
   Produktionsserver; dort also in `master` als Entra-Admin (Query editor oder `sqlcmd`):

   ```sql
   IF DATABASE_PRINCIPAL_ID('website-astro-previews') IS NOT NULL
   BEGIN
     ALTER ROLE dbmanager DROP MEMBER [website-astro-previews];
     DROP USER [website-astro-previews];
   END;
   ```

   Übrig gebliebene `website-pr-*` auf dem Produktionsserver im Portal löschen.
6. Der Identität erlauben, die Firewall des Preview-Servers zu ändern (Schritt „Firewall“ oben),
   mit der eigenen Rolle „SQL-Firewall für GitHub-Runner“, die nur Firewall-Regeln lesen, anlegen
   und löschen darf. Der Release-Workflow nutzt dieselbe Rolle am Produktionsserver
   (Abschnitt „Identität für Migrationen“, Schritt 5). Mit `az login` als Owner, z. B. in der
   Azure Cloud Shell; die Rolle wird nur einmal angelegt:

   ```bash
   rg=$(az group show -n website-astro --query id -o tsv)
   az role definition create --role-definition "{
     \"Name\": \"SQL-Firewall für GitHub-Runner\",
     \"Description\": \"Firewall-Regeln eines SQL-Servers lesen, anlegen und löschen (GitHub-Runner außerhalb Azures)\",
     \"Actions\": [\"Microsoft.Sql/servers/read\", \"Microsoft.Sql/servers/firewallRules/*\"],
     \"AssignableScopes\": [\"$rg\"]
   }"
   az role assignment create --role "SQL-Firewall für GitHub-Runner" \
     --assignee <Client-ID aus Schritt 1> \
     --scope "$(az sql server show -g website-astro -n stamm-phoenix-previews --query id -o tsv)"
   ```

   Die Rolle wirkt nach einigen Minuten. Weil sie in der Subscription liegt, meldet sich
   `azure/login` danach mit dieser Subscription an; die Workflows brauchen dafür keine Variable.

Danach bekommt der nächste Push auf einen PR seine Datenbank. Preview-Datenbanken zu PRs, die
vor der Einrichtung geschlossen wurden, gibt es nicht; vorhandene Datenbanken
`website-pr-<Nummer>` lassen sich bei Bedarf im Portal am Preview-Server unter
**SQL databases** sehen und löschen.
