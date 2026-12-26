# Stamm Phoenix website

## Where to start

Read the relevant guides before editing. A session started at the repository root may only load this file. Give delegated workers the same paths.

- Astro pages, Svelte components, content, mocks and browser tests → `web/AGENTS.md`
- Azure Functions, validation and SQL migrations → `api/AGENTS.md`
- SvelteKit server, login, hosting and `infrastructure/` → `app/AGENTS.md`
- Leitendenbereich UI → also read `docs/ui/leitfaden.md`. For production routes, also read `app/AGENTS.md`.
- Workflows and CI scripts → `docs/ci.md`
- Module changes → read the matching topic below. Search long guides by feature.

## Shared rules

- Reserve `/leitendenbereich` and `/api/intern` for Leitende. Use `staffHandler` for internal endpoints and `publicHandler` for public ones.
- Persist new application data in Azure SQL via a new migration. Never edit applied migrations or use browser storage as a database. Name any production test data “TEST – bitte löschen” and remove it immediately.
- Add no analytics, tracking, third-party widgets or cookies. Document new third-party connections, storage keys and public forms on `/datenschutz`.
- For changes visible to leaders, add or extend an entry as described under Changelog in `web/AGENTS.md` and run `bun test test/changelog.test.ts` in `web/`, including after a rebase.
- Use TypeScript interfaces for object shapes, explicit return types on exported functions and narrowed `unknown` instead of `any`.
- Import API types directly from the owning module in `api/lib` with `import type`. Keep frontend-only types in `web/src/lib/types/`. Browser runtime imports from the API must be on the `BROWSER_SAFE_API_MODULES` list in `web/eslint.config.mjs`.

### File size

Split by domain around 400 lines. Extract the part you touch from oversized files and split tests by topic. Avoid shared entry points spanning unrelated domains. `web/test/file-size.test.ts` enforces 500 lines or a legacy ceiling. Never raise a ceiling to pass.

## Development and verification

From the root, use `bun run install:all` for dependencies and `bun run dev:mock` for the demo API and login (port 4321). `bun run dev:full` uses Functions and the SWA CLI (port 4280, configure `local.settings.json` from `api/local.settings.example.json`). If Bun is missing, prefix commands with `nix develop -c`.

Run focused checks in the affected package before committing. Root `bun run check` runs checks across all three packages.

- `web/` — `bun run build`, `bunx astro check` and relevant `bun test test/<name>.test.ts` tests.
- `api/` — `bun run lint` and `bun run test` (includes build). SQL tests need a server. Use `bun run test:db` with Docker or Podman.
- `app/` — `bun run check`, `bun run test` and `bun run format:check`.
- Guides only — run `bun test test/agent-guides.test.ts` in `web/`. Other documentation changes need no application or browser tests.

Test logic with unit tests. For UI changes, check accessibility and walk the affected flow in one representative viewport (phone for Leitendenbereich). Add browsers or sizes only for relevant risks. Reserve full E2E runs for cross-cutting changes. See `web/AGENTS.md` for the E2E budget.

## PRs and deployment

- Follow `docs/ci.md` for failures and previews. Required checks are `Build`, `Browser tests` and `E2E budget`. Fix flaky tests in a separate PR by waiting for the right condition. Never change repository settings, rulesets or labels.
- Ask the user for the `preview` label when needed. See `docs/preview-testkonto.md` for login. Previews use the production Playwright API unless the PR description links a reachable preview (e.g. `playwright-api#12`, see `api/scripts/playwright-preview.ts`).
- Rebase onto `origin/main` for conflicts or a needed fix, then push with `--force-with-lease`. Recheck migration and changelog numbering and retest affected behavior. Avoid rebasing shared branches if it would disrupt others.
- When authorized, merge through the queue with `gh pr merge <n> --auto --rebase`. Verify the workflow for the exact pushed or merged SHA before reporting deployment. Cite run IDs for CI measurements.

## Docs by topic

- **Leitendenbereich:** `docs/berechtigungen.md`, `docs/leitendenbereich-app.md`, `docs/nutzungsstatistik.md`, `docs/problemmeldungen.md`
- **Protokolle, Aufgaben, Abstimmungen:** `docs/protokolle.md`, `docs/protokoll-editor.md`, `docs/aufgaben.md`, `docs/aufgaben-timer.md`, `docs/abstimmungen.md`
- **Money and orders:** `docs/abrechnung-eingaben.md`, `docs/belege-campflow.md`, `docs/belege-ki-pruefung.md`, `docs/sammelbestellung-campflow-zahlungen.md`, `docs/sammelbestellung-standardartikel.md`
- **People:** `docs/personen.md`, `docs/mitglieder.md`, `docs/anwesenheit.md`, `docs/nami-abgleich.md`, `docs/postfaecher.md`
- **Camps and photos:** `docs/essensplanung.md` (long, search it), `docs/reisetagebuch.md`, `docs/fotos.md`
- **Nikolausdienst:** `docs/nikolaus-betrieb.md`, `docs/nikolaus-planungen.md`, `docs/nikolaus-offline.md`
- **Public site and UI:** `docs/eingebackene-inhalte.md`, `docs/datenverbrauch.md`, `docs/ui/leitfaden.md`, `docs/ui/animationen.md`
- **Operations:** `docs/azure-sql.md`, `docs/ci.md`, `docs/ki-review.md`, `docs/preview-testkonto.md`, `docs/entra-preview-login.md`
