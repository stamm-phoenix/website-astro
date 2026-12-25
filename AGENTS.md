# AGENTS.md - Stamm Phoenix Website

Guidelines for AI agents working on this Astro 7 + Svelte 5 + Tailwind CSS 4 website for DPSG Stamm Phoenix.

## Read first

This file holds only what every task needs. Before you change a file, read the guide of its folder in full; tools do not always load it on their own. Brief delegated workers on the guides that apply.

| You change                                          | Read                                                 |
| --------------------------------------------------- | ---------------------------------------------------- |
| `web/`, any component, page, text or browser test   | `web/AGENTS.md`                                      |
| `api/`, database, migrations, validation            | `api/AGENTS.md`                                      |
| `app/`, `infrastructure/`, login, hosting           | `app/AGENTS.md`                                      |
| UI of the Leitendenbereich                          | also `docs/ui/leitfaden.md`                          |
| `.github/`, CI scripts                              | `docs/ci.md`                                         |
| One module                                          | its file under „Docs by topic“                       |

## Commands

```bash
# Repository root
bun run install:all    # Install dependencies of web/, api/ and app/
bun run dev:mock       # Frontend with demo API and simulated login at localhost:4321
bun run dev:full       # Frontend, Functions API and SWA login at localhost:4280 (needs api/local.settings.json)
bun run check          # All local checks: web, api and app

# web/
bun run build          # Production build
bun run check          # ESLint, astro check, svelte-check and unit tests
bun run test:unit      # Unit tests only; one file: bun test test/<name>.test.ts

# api/
bun run build          # Compile with tsc, then bundle main.ts into dist/bundle/ (loaded by the Functions host)
bun run lint           # ESLint
bun run test           # Tests; skips every database test without a SQL Server
bun run test:db        # Tests with a SQL Server in a container (Docker or Podman)

# app/
bun run check && bun run test
```

If `bun` is missing from `PATH`, prefix with `nix develop -c`.

## Project Structure

```
web/              # Astro frontend: components, pages, stores (src/lib/*Store.svelte.ts), demo API (dev/)
app/              # SvelteKit server of the Container App: Leitendenbereich pages, login, static files, runs api/
api/              # API (Azure Functions programming model, run in-process by app/)
└── migrations/   # SQL migrations of the Azure SQL database
infrastructure/   # Bicep of the Azure resources
docs/             # One file per topic
```

## Code Style

### TypeScript

- Use `interface` for object shapes (not `type`)
- Explicit return types for exported functions
- No `any` - use `unknown` with type guards
- Types of the API come from the module that owns them (`import type` from `api/lib`); only types of the frontend itself go to `web/src/lib/types/<domain>.ts`. Never copy an API type by hand. Values from `api/lib` are imported only from the modules listed in `BROWSER_SAFE_API_MODULES` (`web/eslint.config.mjs`), which import no zod
- Custom errors extend `Error` class (see `ApiError` in api.ts)

### File size

Keep files small. Split a file by domain before it passes about 400 lines, and never extend a file that is far above that: put new code into a new module named after its domain, and when you change a part of an oversized file, move that part out. Test files are split by topic. Do not make one module the single import point of many domains (the former `pflege-validation.ts` had 1,500 lines and 89 importers); import from the module that owns the symbol. Brief delegated workers on this rule. The unit test `file-size.test.ts` fails above 500 lines and when a listed long file grows.

### Naming Conventions

| Type             | Convention        | Example                                   |
| ---------------- | ----------------- | ----------------------------------------- |
| Components       | PascalCase        | `HeroSection.astro`, `EventFilter.svelte` |
| Pages            | kebab-case        | `gruppenstunden.astro`                    |
| Utilities        | camelCase         | `dateUtils.ts`, `resource.svelte.ts`      |
| Stores           | camelCase + Store | `aktionenStore.svelte.ts`                 |
| Tests            | kebab-case        | `aktion-art.test.ts`                      |
| Types/Interfaces | PascalCase        | `interface Aktion`                        |
| Constants        | UPPER_SNAKE       | `GROUP_CONFIG`, `STUFE_ORDER`             |

## Always

- **Data:** new data goes to Azure SQL through a new migration, never to browser storage (`api/AGENTS.md`, „Database“). Test data in the production database is named "TEST – bitte löschen" and deleted right away.
- **Access:** everything under `/leitendenbereich` and `/api/intern` is for Leitende only; new endpoints run in `staffHandler` or `publicHandler` (`api/AGENTS.md`).
- **Privacy:** no analytics, tracking, third-party widgets or cookies; a new third-party connection, storage key or public form must be described on `/datenschutz` (`web/AGENTS.md`, „Privacy“).
- **Changelog:** a PR that changes what leaders see or can do adds an entry in `web/src/lib/changelog/entries/` (`web/AGENTS.md`, „Changelog“).
- **Tests:** logic is tested with `bun test`, not in the browser. A new E2E test needs a reason in the PR, at most one per PR (`web/AGENTS.md`, „Welche Testebene?“).
- **Wording:** texts for leaders are plain German in the „du“ form without explaining sentences (`web/AGENTS.md`, „Usability for Leitende“).

## Known Limitations

- Without Azure access, public content comes from the mock data (`CONTENT_SOURCE=mock`, the default); `bun run dev:mock` (repository root) also serves `/api/*` and the login from `web/dev/mockApi.ts`.
- PR previews are built only when the PR has the label `preview` (`docs/ci.md`), also for PRs of the Claude remote manager. Agents cannot set labels: when a change needs a check on a preview, ask the user to set it.
- To check the Leitendenbereich on a PR preview with the real API, log in with the preview test account: `bun scripts/preview-login.ts <preview URL> --shot <path>` in `app/` (`docs/preview-testkonto.md`). The account is listed in `CONFIG.staff.previewOnlyLogins` and refused outside previews.
- PR previews call the production Playwright API, unless a playwright-api PR is named in the PR description (`playwright-api#12`): then the deploy points the preview at that PR's preview (that PR needs the label `preview` too; `api/scripts/playwright-preview.ts`). If its preview did not answer yet, re-run the deploy once it is up. playwright-api is private, so the deploy cannot look the PR up; a branch name alone does not link them.
- `bun run preview` (in `web/`, after `bun run build`) serves only the static pages: `/api/*` and the rewrites and routes of `staticwebapp.config.json` (e.g. `/leitendenbereich/abrechnung/<id>`, the login) are missing. Use `bun run start:mock` (the build with the demo API, the simulated login and those routes; `scripts/serve-built.ts`), `bun run dev:mock` or, against the real API, `bun run dev:full` (SWA CLI, port 4280). CI runs the browser tests against the build (`E2E_SERVER=built`, `docs/ci.md`); locally the dev server stays the default.

## Focused Verification

- Choose the smallest set of meaningful checks that covers the changed behavior and its real risks.
- Run browser/E2E tests only for affected user flows. Do not routinely run all browser projects,
  all states, or the entire E2E suite. One representative browser/viewport normally suffices;
  add mobile, desktop, or WebKit only when the change concerns their behavior.
- For timer, backend, infrastructure, documentation, or configuration changes without a UI
  effect, use focused unit/integration checks, type checking, or deployment validation rather
  than additional browser runs.
- Use a full browser/E2E suite only for broad shared UI, navigation, authentication, or other
  cross-cutting changes where targeted checks cannot provide sufficient confidence.
- Do not repeat passing checks without a relevant new change or unresolved failure. Existing
  CI runs may finish; avoid initiating redundant suites solely to repeat their results.
- Documentation-only updates do not need application or browser tests. State what was checked
  and any material unverified behavior clearly.

## Before Committing

### Reliable development checks

- Read the actual current component and nearby patterns before redesigning it.
  Keep functional changes from `main` when resolving styling conflicts.
- Run each command in its documented directory and check the runtime in the
  executing shell. A background process or an HTTP `000` does not establish
  a working dev server; inspect startup errors and actual readiness.
- Use an isolated environment when browser or service test setup could disrupt
  an active development or production session. Stop only test processes started
  for the current task, by exact PID or process group; broad process-name matching
  can terminate unrelated processes or the invoking shell.
- After a push, inspect PR mergeability and a workflow run for the pushed SHA
  before claiming Azure is rebuilding. Distinguish a ready preview from a queued
  or blocked build. Re-test affected behavior after merging upstream changes.
- Preserve each build/lint command's exit status when logging or filtering output.
  If a test or delegated task is interrupted, inspect its output and changes
  before treating it as complete.

1. For frontend/API changes, run the build in the affected package (`web/` or `api/`)
2. For frontend changes, `bunx astro check` passes (in `web/`)
3. For UI changes, verify only the affected flows in the dev server or focused browser tests
4. For responsive changes, check the relevant viewport(s); otherwise use a representative one
5. For UI changes, check accessibility (semantic HTML, ARIA attributes)
6. For changes in the Leitendenbereich, check them against "Usability for Leitende", including the walk-through on a phone viewport. Go through every visible sentence your diff adds (`git diff` of `.svelte`/`.astro` files): each one must be a label, a placeholder, a result, an error or a note for the state on screen; any other explaining sentence goes behind the (i) or away (see "No explaining prose")
7. For changes leaders notice in the Leitendenbereich, add or extend the entry file in `web/src/lib/changelog/entries/` and run `bun test test/changelog.test.ts` (see "Changelog"). Check this again after every rebase onto `main`

## CI and merging

Details: `docs/ci.md`. Read it before you change a workflow or a CI script.

- A pull request needs three green checks: `Build`, `Browser tests` and `E2E budget`. They always report, also when the plan skipped their jobs. Never require or depend on a single shard name.
- The plan skips what a diff cannot affect (documentation-only PRs run nothing); on a PR only the affected browser specs run.
- A check is red: read the failed job and the step summary "List failed and flaky tests", fix the cause, and re-run only failed jobs with `gh run rerun <run-id> --failed`. Do not raise timeouts to hide a flaky test.
- Merge with `gh pr merge <n> --auto --rebase`. If the queue run fails, fix and enqueue again.
- After the merge, check the push run of the head SHA before you say it is deployed.
- Never change rulesets or repository settings, and never set the label `e2e-ok`.
- Numbers about CI come from a run, with its ID; say when it is a single run. Without a browser on the dev machine, browser behavior is verified by the PR run, not locally.
- A flaky test blocks the merge queue for everybody: fix it first, in its own PR, by waiting for the right condition.
- Lessons from building the pipeline and from shrinking the browser suite: `docs/ci.md`, "Lessons from building this pipeline".

## Git History

Keep the history as linear as possible. Merge commits are allowed, but rebasing is the default whenever it works.

- To bring `main` into a PR branch (e.g. after a conflict or to pick up a fix), rebase the branch onto `origin/main` and push with `git push --force-with-lease`, instead of merging `main` into it. After the rebase, check that your changelog entry is still on top with the next free number, and that your migration still has the next free number.
- Merge PRs through the merge queue with `gh pr merge <n> --auto --rebase`: the queue tests the PR on top of `main` and merges it. Rebase only for a real conflict, not because `main` moved on (see "CI and merging").
- Fall back to a merge commit only when a rebase is not reasonable, e.g. when others have based work on the branch or resolving the same conflict across many commits would be error-prone.

## Docs by topic

- **Leitendenbereich:** `docs/berechtigungen.md`, `docs/leitendenbereich-app.md`, `docs/nutzungsstatistik.md`, `docs/problemmeldungen.md`
- **Protokolle, Aufgaben, Abstimmungen:** `docs/protokolle.md`, `docs/protokoll-editor.md`, `docs/aufgaben.md`, `docs/aufgaben-timer.md`, `docs/abstimmungen.md`
- **Money and orders:** `docs/abrechnung-eingaben.md`, `docs/belege-campflow.md`, `docs/belege-ki-pruefung.md`, `docs/sammelbestellung-campflow-zahlungen.md`, `docs/sammelbestellung-standardartikel.md`
- **People:** `docs/personen.md`, `docs/mitglieder.md`, `docs/anwesenheit.md`, `docs/nami-abgleich.md`, `docs/postfaecher.md`
- **Camps and photos:** `docs/essensplanung.md` (long, search it), `docs/reisetagebuch.md`, `docs/fotos.md`
- **Nikolausdienst:** `docs/nikolaus-betrieb.md`, `docs/nikolaus-planungen.md`, `docs/nikolaus-offline.md`
- **Public site and UI:** `docs/eingebackene-inhalte.md`, `docs/datenverbrauch.md`, `docs/ui/leitfaden.md`, `docs/ui/animationen.md`, `docs/ui/issue-278-nachweise.md` (past review)
- **Operations:** `docs/azure-sql.md`, `docs/ci.md`, `docs/ki-review.md`, `docs/preview-testkonto.md`, `docs/entra-preview-login.md`
