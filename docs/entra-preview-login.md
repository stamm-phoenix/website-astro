# Login auf Preview-Umgebungen (Entra)

Jeder PR mit dem Label `preview` bekommt eine eigene Container App `stamm-phoenix-pr-<PR-Nummer>` (Ressourcengruppe `website-astro-previews`, auch PRs von Bots wie dem Claude Remote Manager, außer Dependabot-PRs und PRs aus Forks; `docs/ci.md`) unter `https://stamm-phoenix-pr-<PR-Nummer>.salmonhill-08cedb45.germanywestcentral.azurecontainerapps.io`. Damit der Login dort funktioniert, muss `<Adresse>/.auth/login/aad/callback` als Redirect-URI in der App-Registrierung für die Previews (Client-ID `9061dde6-d6f4-4f7c-b047-54795c00f607`) stehen. Entra erlaubt dafür keine Wildcards.

Deshalb trägt der Workflow `.github/workflows/container-preview.yml` die Callback-URL beim Deploy einer Preview per Microsoft Graph ein und entfernt sie wieder, wenn der PR geschlossen wird. Die Logik steckt in `.github/scripts/entra-preview-redirect.sh`. Der Workflow meldet sich per OIDC (Federated Credential) an, es gibt kein Client-Secret.

## Einmalige Einrichtung

Dafür brauchst du ein Konto, das im Tenant App-Registrierungen anlegen und Admin-Consent erteilen darf (z. B. Globaler Administrator oder Privileged Role Administrator).

### 1. App-Registrierung für GitHub Actions anlegen

1. Im [Entra Admin Center](https://entra.microsoft.com) zu **Anwendungen → App-Registrierungen → Neue Registrierung**.
2. Name: `GitHub Actions website-astro`, Kontotyp: **Nur Konten in diesem Organisationsverzeichnis**, keine Redirect-URI.
3. Nach dem Anlegen auf der Übersichtsseite notieren:
   - **Anwendungs-ID (Client)** → wird `ENTRA_DEPLOY_CLIENT_ID`
   - **Verzeichnis-ID (Mandant)** → wird `ENTRA_TENANT_ID`

### 2. Federated Credential auf das Repo

1. In der neuen App: **Zertifikate & Geheimnisse → Verbundanmeldeinformationen → Anmeldeinformationen hinzufügen**.
2. Szenario: **GitHub Actions, die Azure-Ressourcen bereitstellen**.
3. Organisation `stamm-phoenix`, Repository `website-astro`, Entitätstyp **Pull Request**.
4. Prüfen, dass der Antragsteller (Subject) `repo:stamm-phoenix/website-astro:pull_request` lautet und die Zielgruppe `api://AzureADTokenExchange`.
5. Name z. B. `pull-requests`, speichern.

Ein Credential reicht: Sowohl der Deploy als auch das Aufräumen beim Schließen laufen im Event `pull_request`.

### 3. Graph-Berechtigung mit Admin-Consent

1. In der neuen App: **API-Berechtigungen → Berechtigung hinzufügen → Microsoft Graph → Anwendungsberechtigungen**.
2. `Application.ReadWrite.OwnedBy` auswählen und hinzufügen.
3. **Administratorzustimmung für <Tenant> erteilen** klicken. Der Status muss danach grün „Gewährt“ zeigen.

`OwnedBy` erlaubt nur Änderungen an App-Registrierungen, deren Besitzer die App selbst ist. Im nächsten Schritt wird sie Besitzer genau der Preview-App.

### 4. GitHub-Actions-App als Besitzer der Preview-App eintragen

Besitzer muss der **Service Principal** (Unternehmensanwendung) der GitHub-Actions-App sein, nicht die App-Registrierung. Das Portal bietet im Besitzer-Dialog meist nur Benutzer an, deshalb am einfachsten in der [Azure Cloud Shell](https://shell.azure.com) (Bash):

```bash
# Client-ID der GitHub-Actions-App aus Schritt 1
GH_APP_ID=<ENTRA_DEPLOY_CLIENT_ID>
# Client-ID der App-Registrierung für die Previews
WEBSITE_APP_ID=9061dde6-d6f4-4f7c-b047-54795c00f607

SP_ID=$(az ad sp show --id "$GH_APP_ID" --query id -o tsv)
az ad app owner add --id "$WEBSITE_APP_ID" --owner-object-id "$SP_ID"

# Kontrolle: die GitHub-Actions-App sollte jetzt in der Liste stehen
az ad app owner list --id "$WEBSITE_APP_ID" --query "[].displayName" -o tsv

# Objekt-ID der Preview-App (fest in `entra-preview-redirect.sh` eingetragen)
az ad app show --id "$WEBSITE_APP_ID" --query id -o tsv
```

### 5. Repo-Variablen setzen

In GitHub unter **Settings → Secrets and variables → Actions → Variables → New repository variable** zwei Variablen anlegen (Variablen, keine Secrets, weil nichts davon geheim ist):

| Variable | Wert |
| --- | --- |
| `ENTRA_TENANT_ID` | Verzeichnis-ID (Mandant) aus Schritt 1 |
| `ENTRA_DEPLOY_CLIENT_ID` | Anwendungs-ID (Client) der GitHub-Actions-App aus Schritt 1 |

### 6. Testen

Einen PR mit dem Label `preview` öffnen oder neu pushen. Im Lauf von `container-preview.yml` steht in der Zusammenfassung der Link „Container-Preview“. In der App-Registrierung der Previews erscheint unter **Authentifizierung → Web → Umleitungs-URIs** die Callback-URL der Preview, und der Login auf der Preview funktioniert. Beim Schließen des PRs entfernt derselbe Workflow sie wieder (`MODE=close`).

Für bereits offene PRs reicht ein neuer Push, damit ihre Preview eingetragen wird.

## Hinweise

- Die Prod-URL und alle anderen Redirect-URIs bleiben unberührt. Entfernt wird nur die Callback-URL des geschlossenen PRs (`.../.auth/login/aad/callback` auf `stamm-phoenix-pr-<PR-Nummer>`).
- Entra erlaubt pro App höchstens 256 Redirect-URIs. Bei normal vielen offenen PRs ist das kein Thema.
- PRs aus Forks bekommen kein OIDC-Token; für sie schlägt schon der Preview-Deploy fehl.
