# Berechtigungen über Microsoft Teams

Wer was im Leitendenbereich darf, richtet sich nach der Mitgliedschaft in unseren Teams in
Microsoft Teams (den Microsoft-365-Gruppen dahinter). Ein Microsoft-Konto des Stammes allein
reicht nicht: Gäste, die aus anderen Gründen ein Konto haben, kommen nicht hinein.

## Teams und Rollen

| Team (Mail-Alias) | Rolle           | Erlaubt                                                                                                                           |
| ----------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `team-leitende`   | `team_leitende` | Leitendenbereich (`/leitendenbereich/*`, `/api/intern/*`); Kontakt-Postfach                                                       |
| `team-kasse`      | `team_kasse`    | Belege: alle sehen und ändern, annehmen, ablehnen, nach CampFlow übertragen; Kostenstellen                                        |
| `team-vorstand`   | `team_vorstand` | Belege: alle sehen und ändern; Kostenstellen (Summen aus CampFlow); Steuerung der Essensplanung; Nami-Abgleich; Vorstand-Postfach |
| `team-admin`      | `team_admin`    | Steuerung der Essensplanung (Gruppe „IT-Administratoren“); Nami-Abgleich; Admin-Postfach                                          |
| `team-verein`     | `team_verein`   | Verein-Postfach (Gruppe „Förderverein“)                                                                                           |

Die Gruppen-IDs stehen in `CONFIG.staff.teams` (`api/lib/config.ts`). Rollennamen enthalten nur
Buchstaben, Ziffern und `_`, deshalb `team_leitende` statt `team-leitende`.

## Ablauf

1. Bei Anfragen des Leitendenbereichs liest der Server die Rollen der Person (`app/src/lib/server/principal.ts`,
   Code in `api/lib/staff-roles.ts`) und merkt sie sich 5 Minuten. Die Anmeldung selbst liegt in
   `app/src/lib/server/login.ts`; `/.auth/me` zeigt die Rollen.
2. Dafür fragt der Server mit der App-Registrierung der API bei Microsoft Graph
   (`POST /users/{id}/checkMemberGroups`), in welchen der Teams die Person ist, auch über
   verschachtelte Gruppen, und ob das Konto aktiv ist (`accountEnabled`). Dafür braucht die App
   `GroupMember.Read.All` und `User.Read.All` (Anwendungsberechtigungen, vorhanden). Die passenden Rollen gehen als `x-ms-client-principal` an die API.
3. Seiten unter `/leitendenbereich/*` und `/api/intern/*` verlangen `team_leitende`
   (`app/src/lib/server/access.ts`, `app/src/hooks.server.ts`). Wer nicht angemeldet ist, kommt zur Anmeldung;
   wer angemeldet ist, aber die Rolle nicht hat, sieht `/kein-zugang` mit einem Knopf zum Ab- und Neuanmelden.
4. Die API prüft zusätzlich: `requireStaff` verlangt `team_leitende` (sonst `403 NOT_IN_TEAM`),
   die Belege prüfen ihre Regeln in `api/lib/beleg-rechte.ts` (Kasse, Vorstand und die Person,
   die einen Beleg eingereicht hat, ändern ihn, solange er nicht angenommen ist; annehmen und
   ablehnen nur `kasse`), die Kostenstellen
   (`GET /api/intern/kostenstellen/summen`) `kasse` oder `vorstand`. Menü, Suche und Startseite zeigen
   die Seiten `/leitendenbereich/kostenstellen` und `/leitendenbereich/sphaeren` (dieselben Summen nach Sphären) nur mit einer der beiden Rollen (`roles` in
   `staffModules.ts`); wer sie ohne aufruft, sieht nur die Fehlermeldung der API. Die Gruppenpostfächer im Modul „Postfächer“ stehen mit ihren
   Teams in `api/lib/postfach-liste.ts`, weil Graph die Berechtigungen eines Postfachs nicht
   lesen kann ([postfaecher.md](postfaecher.md)).

## Was man wissen muss

- **Teamänderungen gelten nach höchstens 5 Minuten, ohne neue Anmeldung.** Wer neu in ein Team
  kommt oder eins verlässt, bekommt die neuen Rollen, sobald der Zwischenspeicher des Servers abläuft.
- **Ein gesperrtes Konto** verliert seine Rollen ebenso nach höchstens 5 Minuten, auch wenn es noch
  in den Teams steht und die Anmeldung im Browser noch gilt.
- **Die Anmeldung gilt nur für die Adresse, auf der sie entstanden ist**: Ein kopierter Cookie von Dev
  oder einer Vorschau öffnet die Produktion nicht.
- **Antwortet Graph nicht**, bekommt die Person keine Rollen und sieht „Kein Zugang“. Die nächste
  Anfrage versucht es noch einmal. Der Fehler steht im Log der Website.
- **Das Preview-Testkonto** (`CONFIG.staff.previewOnlyLogins`) bekommt auf PR-Previews alle
  Rollen, ohne in einem Team zu sein, und auf der Produktion keine
  ([preview-testkonto.md](preview-testkonto.md)).
- **Lokal:** `dev:mock` meldet als Leitende, Kasse und Vorstand an (`web/dev/mockApi.ts`). Bei `dev:full`
  gibt es keine Teamabfrage; die Rollen trägt man im simulierten Login der SWA CLI selbst ein.

## Neues Team oder neue Prüfung

1. Team mit Gruppen-ID und Rolle in `CONFIG.staff.teams` eintragen (der Typ `StaffTeam` in
   `api/lib/config.ts` bekommt den neuen Namen).
2. In der API mit `hasTeam(principal, '<team>')` prüfen. Die Oberfläche fragt die API, ob sie
   die Bedienelemente zeigen soll (wie `GET /api/intern/pflege/belege/rolle`), statt selbst
   Rollen zu lesen.
3. Ist ein ganzes Modul nur für ein Team, bekommt es in `staffModuleList.ts` `roles`, damit es nur
   sieht, wer es öffnen darf. Keine eigene Route mit `allowedRoles` in
   `staticwebapp.config.json`: Die Container App liest sie nicht, die Zugangsprüfung steht in
   `app/src/lib/server/access.ts`. Die Daten schützt die API-Prüfung.
4. Die Tabelle oben ergänzen.
