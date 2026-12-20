# AGENTS.md - Stamm Phoenix Website

Guidelines for AI agents working on this Astro 7 + Svelte 5 + Tailwind CSS 4 website for DPSG Stamm Phoenix.

## Commands

Frontend commands run in `web/`, API commands in `api/`, the combined ones from the repository root.

```bash
# Repository root
bun run install:all             # Install dependencies of web/ and api/
bun run dev:mock                # Frontend with demo API and simulated login at localhost:4321
bun run dev:full                # Frontend, Functions API and SWA login at localhost:4280 (needs api/local.settings.json)
bun run check                   # Lint, astro check, svelte-check and API tests

# Frontend (cd web)
bun install                     # Install dependencies (~5s)
bun run dev                     # Dev server at localhost:4321
bun run build                   # Production build (~5s)
bunx astro check                # TypeScript validation
bun run lint                    # ESLint

# API (cd api)
bun install                     # Install dependencies
bun run build                   # Compile with tsc, then bundle main.ts into dist/bundle/ (loaded by the Functions host)
bun run lint                    # ESLint
TEST_SQL_PASSWORD=… bun run test  # Tests; database tests need a SQL Server (docs/azure-sql.md)

# Android app (nix develop .#android, then cd android)
./gradlew assembleDebug         # Debug APK
./gradlew lint bundleRelease    # Lint and the App Bundle for Google Play (signed with ANDROID_UPLOAD_* only)
```

The Android app has no code of its own: it opens the Leitendenbereich in the phone's browser. Features of the Leitendenbereich are built in `web/` and `api/` as before and reach the app without a release. Change `android/` only for the shell (icon, colours, links, Android versions) and keep `web/public/.well-known/assetlinks.json` in sync with its package name and signing keys.

## Project Structure

```
web/                  # Astro frontend
├── src/
│   ├── components/   # .astro (static) and .svelte (interactive) components
│   ├── layouts/      # BaseLayout.astro wraps all pages
│   ├── pages/        # File-based routing (kebab-case filenames)
│   ├── styles/       # global.css with Tailwind v4 @theme tokens
│   └── lib/          # Utilities, types, Svelte stores (*Store.svelte.ts)
└── public/           # Static assets served at root (incl. staticwebapp.config.json)
android/              # Android app for Google Play: Trusted Web Activity around the Leitendenbereich (docs/android-app.md)
api/                  # Azure Functions backend (deployed via SWA api_location)
└── migrations/       # SQL migrations of the Azure SQL database (Nikolaus, Blog, FAQ, Anwesenheit, Aufgaben, Protokolle, Sammelbestellungen, Abstimmungen, Essensplanung, Postfächer, Reisetagebuch)
```

## Code Style

### Astro Components (.astro)

```astro
---
// 1. Imports (components, then utilities)
import Button from '../components/Button.astro';
import { formatDate } from '../lib/dateUtils';

// 2. Props interface (always use `interface`, not `type`)
interface Props {
  title: string;
  description?: string;
}

// 3. Destructure with defaults
const { title, description } = Astro.props;
---

<!-- 4. Template with semantic HTML -->
<section aria-labelledby="section-id">
  <h2 id="section-id" class="font-serif text-2xl text-brand-900">{title}</h2>
  {description && <p class="text-neutral-700">{description}</p>}
  <slot />
</section>

<style>
  /* Scoped styles only when Tailwind is insufficient */
</style>
```

### Svelte Components (.svelte)

```svelte
<script lang="ts">
  // Svelte 5 runes syntax
  import { untrack } from 'svelte';
  import { someStore, fetchData } from '../lib/someStore.svelte';
  import type { SomeType } from '../lib/types';

  interface Props {
    items: string[];
  }
  let { items }: Props = $props();
  let selected = $state<string | null>(null);
  const filtered = $derived(items.filter((i) => i !== selected));

  $effect(() => {
    untrack(() => fetchData());
  });
</script>

<ul class="flex gap-2">
  {#each items as item (item)}
    <li><button onclick={() => (selected = item)}>{item}</button></li>
  {/each}
</ul>

<style>
  /* Component-scoped styles, use CSS variables from global.css */
</style>
```

### TypeScript

- Use `interface` for object shapes (not `type`)
- Explicit return types for exported functions
- No `any` - use `unknown` with type guards
- Types of the API come from the module that owns them (`import type` from `api/lib`); only types of the frontend itself go to `web/src/lib/types/<domain>.ts`. Never copy an API type by hand. Values from `api/lib` are imported only from the modules listed in `BROWSER_SAFE_API_MODULES` (`web/eslint.config.mjs`), which import no zod
- Custom errors extend `Error` class (see `ApiError` in api.ts)

### File size

Keep files small. Split a file by domain before it passes about 400 lines, and never extend a file that is far above that: put new code into a new module named after its domain, and when you change a part of an oversized file, move that part out. Test files are split by topic. Do not make one module the single import point of many domains (the former `pflege-validation.ts` had 1,500 lines and 89 importers); import from the module that owns the symbol. Brief delegated workers on this rule.

### Naming Conventions

| Type             | Convention        | Example                                   |
| ---------------- | ----------------- | ----------------------------------------- |
| Components       | PascalCase        | `HeroSection.astro`, `EventFilter.svelte` |
| Pages            | kebab-case        | `gruppenstunden.astro`                    |
| Utilities        | camelCase         | `formatDate.ts`, `dateUtils.ts`           |
| Stores           | camelCase + Store | `aktionenStore.svelte.ts`                 |
| Tests            | kebab-case        | `navigation.cy.ts`                        |
| Types/Interfaces | PascalCase        | `interface Aktion`                        |
| Constants        | UPPER_SNAKE       | `GROUP_CONFIG`, `STUFE_ORDER`             |

### Tailwind CSS

Design tokens defined in `web/src/styles/global.css` via `@theme`:

```css
/* Colors */
text-brand-900              /* Primary text (DPSG blue) */
text-neutral-700            /* Secondary text */
bg-[var(--color-dpsg-red)]  /* DPSG red #810a1a */
bg-[var(--color-dpsg-blue)] /* DPSG blue #003056 */

/* Scout group colors */
bg-[var(--color-dpsg-woelflinge)]    /* Orange */
bg-[var(--color-dpsg-jupfis)]        /* Blue */
bg-[var(--color-dpsg-pfadfinder)]    /* Green */
bg-[var(--color-dpsg-rover)]         /* Red */

/* Utility classes (defined in global.css) */
.surface         /* Theme-aware panel with a border */
.surface-muted   /* Theme-aware muted panel */
.card            /* Theme-aware card without lift effects */
.badge           /* Plain status text */
.grid-overlay    /* Legacy class, hidden */
```

### Leitfaden UI

Use the shared UI components and semantic colors documented in `docs/ui/leitfaden.md`. Svelte action buttons use `components/ui/ActionButton.svelte`, blocks of several actions lay them out with `Aktionsraster.svelte` and `MehrAktionen.svelte` (see „Buttons of a block“), on/off settings use `Schalter.svelte`, filter/view selectors use `FilterTabs.svelte`, and status labels use `StatusLabel.svelte`. Loading, load errors and empty states of loaded data use `LoadState.svelte`, and stores load through `createResource` (`lib/resource.svelte.ts`; `createResourceMap` in `lib/resourceMap.svelte.ts` for data per key; `refresh()` instead of a flag when the server should read CampFlow again). Formatted text is written with `components/ui/TextEditor.svelte` (Tiptap; `format` Markdown for the minutes or HTML for the other fields, which run its output through the place's sanitizer; tools per place via `features`, configured in `lib/textEditor.ts`). Dialogs and list pages use `LazyTextEditor.svelte`, which loads the editor chunk only when the field is shown; only the blog editor, where the editor is the page, imports `TextEditor` directly. The agenda of the minutes is one Tiptap document (`protokolle/ProtokollDokument.svelte`, nodes and conversion in `lib/protokollDokument.ts`, views in `lib/protokollDokumentViews.svelte.ts`) that is written back into `ProtokollInhalt`; the toolbar of both editors is `ui/TextEditorToolbar.svelte`. Confirmations use `ConfirmDialog.svelte` or `confirmAction()` (`lib/confirm.ts`), never `window.confirm`; edit dialogs get their delete button through `EditDialog`'s `ondelete`. Keep explicit button types and existing ARIA/tab keyboard behavior. Surfaces, field borders and status text must support the automatic dark theme; preserve fixed DPSG colors only for brands and group markers.

### Accessibility

- Link sections to headings: `<section aria-labelledby="id"><h2 id="id">`
- Decorative images: `<img alt="" aria-hidden="true" width="X" height="Y">`
- Loading states: `<div role="status" aria-live="polite">`
- Interactive elements need `aria-expanded`, `aria-pressed` where applicable
- Skip link exists in BaseLayout for keyboard navigation
- Always include `width` and `height` attributes on images to prevent CLS

### Usability for Leitende

The Leitendenbereich is used by volunteer leaders aged about 18 to 60+. Many use a phone, some open a module once a year (Nikolausdienst in December, Abrechnung after a camp), and nobody gets training or IT support. Every screen must work for a first-time, non-technical user without help.

- **Wording:** plain German in the „du“ form, sentence case, no IT terms. Avoid words such as Login, API, Cache, KI or Tag in the technical sense. Name things by the user's task, not by the system. A button says what it does („Beleg einreichen“, not „Absenden“), the action keeps its name through the flow, and the success message repeats it („Beleg eingereicht.“).
- **No explaining prose:** do not add a sentence to explain a control, a decision from development („ohne fremden Dienst“, where data comes from or is stored) or what the data, the result or a status label already show. Make the label say what happens, put examples into placeholders, states into labels or `StatusLabel`, rules into the column header, and show a note only in the situation it describes. A rule or consequence the screen cannot show goes behind the „(i)“ (`ui/InfoHint.svelte`, `FormField` `info`); the module intro in `staffModuleList.ts` sits behind the (i) next to the heading and says only what the page does not show. „Wird sofort gespeichert.“ once per screen.
  - This rule is broken most often by a standing sentence above a list or in a dialog. Typical offenders, all forbidden as visible text: „Nur zum Nachschauen. Buchen geht weiterhin in CampFlow.“, „Ändern geht nur in CampFlow.“, „Die Daten kommen aus …“, „Lädt das Foto hoch und … Danach wird … gelöscht.“ above a button. Instead: an action („In CampFlow öffnen“), a label or placeholder that says it, or the (i) / module intro.
  - A paragraph of `text-neutral-700` that is always shown and neither a result, an error nor a state of this very item is almost always such a sentence. Delete it or move it behind the (i).
- **Feedback:** every action shows its result next to the control or as a popup. Anything that saves on its own says so („Häkchen werden sofort gespeichert.“). A toggle states its state in words, not only by colour or an icon.
- **Buttons of a block:** a page or item with several actions gets one calm, ordered block, not a wrapping row of equal-looking buttons (learned from the actions of the minutes, #622):
  - **Grid:** the buttons stand in fixed rows of two equal-width buttons (`ui/Aktionsraster.svelte`, capped at `max-w-xl` on wide screens). Buttons that fit side by side share a row instead of taking one each. Labels fit half the width at 390px without wrapping („Präsentation“, not „Präsentation öffnen“).
  - **One main button:** per state exactly one button is filled (`variant="primary"`): the action that matters most right now. The others are outlined or a text link. Rarely used actions go behind „⋯ Mehr“ (`ui/MehrAktionen.svelte`, which shows a single entry as its own button instead of a menu with one line).
  - **Only the next step:** stages of one workflow („Zur Prüfung geben“, „Freigeben“, „Verschicken“) never stand side by side as if they were alternatives. Show the step that comes next, across the full width (`col-span-2`) at the top of the block; a deliberate shortcut such as approving without a review goes behind „Mehr“.
  - **Grouped by purpose:** the next step first, then views (PDF, Präsentation, Vorschau), then tools and history. A heading over the block names what is in it; drop a heading that only frames the buttons or promises an action the block does not have.
  - **Settings are not actions:** an on/off setting („Mitlesen“) is a `ui/Schalter.svelte` in its own row at the top or bottom of the block, never a checkbox between buttons.
  - **Status at the top:** the state of the object (Entwurf, In Prüfung, Freigegeben) is a `StatusLabel` at the top of the block next to its main action, not an addition to a section heading.
  - **Result under its button:** a result or error appears directly under the row of the button that caused it.
  - Check the block at 390px and on a wide screen; on a wide screen the grid stays at its handy width while lists and results use the full width.
- **Errors:** say what failed, whether anything was saved and what to do next. Pass a module-specific fallback to `errorMessage(error, fallback)`, and never show only „Bitte erneut versuchen“. Where retrying cannot help, name the help contact: admin@stamm-phoenix.de for technical problems, kontakt@stamm-phoenix.de for everything else.
- **No lost work:** guard unsaved input (`EditDialog` `dirty`, `guardUnsavedChanges`). Inputs survive a failed save and an expired login. A confirmation names the object („Gruppenstunde Wölflinge löschen?“). Defaults never trigger something with consequences, such as a payout. An optional field never blocks saving.
- **Phones first:** check every change at 390px. Content that is wider than the screen needs a visible hint or a stacked layout; never hide columns or tabs silently. Touch targets are at least 44px, also for checkboxes and radio buttons. The main content and the main action sit near the top, and long filter lists collapse.
- **Findability:** every module has a plain one-line description in `staffModuleList.ts`, and the menu and the start page show where each module lives.
- **Printing:** a view people want on paper gets a PDF download built in the browser instead of `window.print()` and print styles: jsPDF and jspdf-autotable, loaded only on click, with the shared parts in `web/src/lib/pdfBasis.ts` (examples: `abrechnungPdf.ts`, `essensplanungPdf.ts`). Build the rows in a module without jsPDF so they can be unit-tested, name the file after the view and its subject („Einkaufsliste Sommerlager.pdf“), and label the button „… als PDF“.
- **Check it like a user:** for a new or changed flow, walk the task once on a phone viewport as someone who has never seen it. Note every place where you would hesitate, misread a label or wonder whether it worked, and fix those before committing.

## Svelte Stores Pattern

Stores in `web/src/lib/*Store.svelte.ts` follow this pattern:

```typescript
import { fetchApi } from "./api";
import type { DataType } from "./types";

interface StoreState {
  data: DataType[] | null;
  loading: boolean;
  error: boolean;
}

export const dataStore = $state<StoreState>({
  data: null,
  loading: false,
  error: false,
});

export async function fetchData(): Promise<void> {
  if (dataStore.data !== null) return;
  dataStore.loading = true;
  dataStore.error = false;
  try {
    dataStore.data = await fetchApi<DataType[]>("/endpoint");
  } catch {
    dataStore.error = true;
  } finally {
    dataStore.loading = false;
  }
}
```

## Shared Config

`api/lib/nikolaus-config.ts` (helpers for the Nikolaus settings, without values) and `api/lib/campflow-groups.ts` (CampFlow group → Stufe) are imported by both the API and the frontend (via `web/src/lib/nikolausConfig.ts` and `web/src/lib/campflowGroups.ts`). It lives in `api/` because only that folder is deployed as the SWA API. Keep them free of imports and Node/browser-specific APIs.

## API Configuration

Non-secret values (tenant and client ID, database server and name, SharePoint site and drive IDs, mail senders, limits, Azure Maps endpoint and account) live in `CONFIG` in `api/lib/config.ts`. Only secrets and operational switches are read from the environment via `EnvironmentVariable` (`api/lib/environment.ts`); never add an environment override for a `CONFIG` value. In tests, change values with `overrideConfig` (`api/test/fixtures/config.ts`).

Operational switches stay environment variables so they can be flipped without a deployment; a missing or non-`"true"` value is the safe state. The Nikolausdienst has none: its days, times, switches (online booking, staff modules, maintenance mode) and the deletion after the season are controlled in the Leitendenbereich (module „Steuerung“, `api/lib/nikolaus-settings.ts`, `docs/nikolaus-betrieb.md`). Never add Nikolaus settings to `CONFIG` or the environment; read them with `getNikolausSettings()` and pass them on.

The App Settings `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` are read by the SWA login (`staticwebapp.config.json`) and must stay in Azure.

## Database

The Nikolaus data (bookings, helpers, Einteilung, Dispo, shared state, settings and their log), the blog, the FAQ, the Gruppenstunden, the Leitende (with their photos in Blob Storage), the Aktionen of the public calendar, the Instagram token, the Anwesenheit of the Gruppenstunden and the minutes written in the Protokoll-Editor (`docs/protokoll-editor.md`) live in Azure SQL (schemas `nikolaus`, `content`, `gruppenstunde` and `protokoll`), files such as blog images in Azure Blob Storage (`api/lib/blob-storage.ts`, `CONFIG.storage`); the Aufgaben data, the Protokoll workflow metadata, the Personen (links of the leaders' accounts to their CampFlow person, Altleitende and others to pick in the minutes; `docs/personen.md`), the CampFlow Aktionen without KJR grant and the CampFlow events that are no real Aktion (e.g. orders of jumpers, `api/lib/aktion-art.ts`; lists and choices of Aktionen filter with `web/src/lib/aktionArt.ts`), the favorites of the Leitendenbereich start page, the settings per person (`organisation.staff_settings`, `api/lib/staff-settings-model.ts`), the Schnupperstunden-Anfragen of /mitmachen (`organisation.schnupper_anfrage`, `api/lib/schnupperanfragen.ts`) and the Belege (with their photos in Blob Storage) use the schema `organisation`; the public Downloads are rows in `content.download` with their files and previews in Blob Storage; the Sammelbestellungen (campaigns, orders, CampFlow payments and their history) use the schema `sammel`; the Abstimmungen (questions, options, invitations and votes; `docs/abstimmungen.md`) use the schema `abstimmung`; the Problemmeldungen of „Problem melden“ (reports, KI assessment, issue draft, GitHub reference; `docs/problemmeldungen.md`) use the schema `problem`; the Reisetagebuch (diaries, access, posts, photos and who has seen a post, the photos with their originals in Blob Storage; `docs/reisetagebuch.md`) uses the schema `reise`; the module „E-Mail“ keeps nothing of its own: the mails, their status and the responsible person are folders (inbox, archive), flags and categories in Exchange, read and written through Graph (`docs/postfaecher.md`; the schema `postfach` is a leftover to be removed); only the protocol files and the photo library of the module „Fotos“ (`docs/fotos.md`, no database) remain in SharePoint; there are no SharePoint lists any more (#165). Setup, restore and tests: `docs/azure-sql.md`.

- New data that must be stored, including settings and choices per user, goes to Azure SQL by default. SharePoint lists, browser storage (`localStorage`, `sessionStorage`, IndexedDB) or other places only when that is explicitly required. The rule in „Privacy“ that browser storage is only for functions the visitor uses still applies on top; it is no reason to pick browser storage over Azure SQL.
- The schema belongs to the repo: a change is a new file `api/migrations/NNNN_name.sql` (never edit an applied one) plus the types in `api/lib/db-schema.ts`. Migrations run in the deploy job on `main` before the code ships, so changes must be backwards compatible (add first, remove in a later PR). Never change tables by hand.
- Each PR preview has its own database `website-pr-<number>` on the separate preview server (`CONFIG.database.previewServer`, never the production server) and blob container `pr-<number>` (in the separate preview storage account) with test data, created, migrated and seeded by `api/scripts/db-preview.ts` in the deploy job and dropped when the PR closes; the workflow writes their names into `api/lib/deployment.ts`, which must stay `null` in the repo.
- Every table in Azure SQL has test data in the previews. A PR that adds tables also extends the seeding in `api/scripts/db-preview.ts` (invented data only, never copied from production; every step fills only what is missing) and raises the number in `SEEDED_KEY` (`api/lib/db-preview.ts`), so existing previews are filled up.
- Data access goes through `api/lib/db.ts` (Kysely). Conditional writes compare the `rowversion` (`etag` in DTOs, `VersionConflictError` → 412); rules across rows (capacity, one plan) run in `inTransaction` with `lockResource`, never as write-then-verify.
- API tests that need the database use `dbTest` from `api/test/fixtures/database.ts`; each file gets its own database with all migrations. Locally they are skipped without `TEST_SQL_PASSWORD`, in CI they are required.

## Leitendenbereich

Pages under `web/src/pages/leitendenbereich/` and API routes under `/api/intern/*` are only for members of the Microsoft Team „Leitende“ (role `team_leitende`, see `web/public/staticwebapp.config.json` and `docs/berechtigungen.md`). Checks for other teams use `hasTeam(principal, team)` from `api/lib/staff-auth.ts`; new teams go into `CONFIG.staff.teams`. Every endpoint runs in one of the two pipelines of `api/lib/handler.ts`: `publicHandler` for anonymous routes and `staffHandler(area, handler, options)` for every new `intern/*` endpoint, which checks the login with `requireStaff` (`api/lib/staff-auth.ts`), maps the shared errors, logs successful writes with the acting user and starts the website build for public content. Rules of one area are passed in as a gate from the area's own module, never as a check of the area name: the Nikolaus edit areas use `nikolausGate` (`api/lib/nikolaus-staff.ts`), which refuses them while the staff modules are switched off and stops their writes in maintenance mode (the Steuerung goes without it), the Protokolle use `protokollGate`. POSTs that change nothing pass `readOnly`, autosaves `quiet`. Opened modules and successful writes go to Application Insights as pseudonymous usage events (`api/lib/usage-telemetry.ts`, `docs/nutzungsstatistik.md`); never put names, e-mail addresses, entry IDs or input into their properties. They use `USAGE_INSIGHTS_CONNECTION_STRING`, because `APPLICATIONINSIGHTS_CONNECTION_STRING` would also send the host's log lines, which name the acting users. The Nikolaus reads (`intern/nikolaus/*` GET and the route paths) still start with `requireNikolausStaff(request)` or `readAsNikolausStaff` inside `publicHandler` until the Nikolausaktion ends (#636). New modules are registered in `STAFF_MODULES` (`web/src/lib/staffModules.ts`); modules of the Nikolausdienst go into `NIKOLAUS_MODULES`, shown by `NikolausStaffSection.svelte` in the section „Nikolausdienst“ while they are switched on. Pages without a tile of their own (detail pages) go into `STAFF_SUBPAGES`. Every page wraps its content in `layouts/StaffLayout.astro`, which takes the browser title, heading, intro, breadcrumb (`parent`) and the module menu of the header (`StaffHeader.astro`) from that entry and marks the page `privatePage`; a page missing from the registry fails the build.

The Leitendenbereich can be installed on the home screen: `StaffLayout.astro` links `web/public/leitendenbereich.webmanifest`. Only the explicitly saved Nikolaus route uses a service worker for its static shell (#382); other pages use only the browser's HTTP cache. Never cache API or authentication responses; details and platform limits in `docs/leitendenbereich-app.md`.

Write endpoints for the edit modules (the `content` and `organisation` tables, the Downloads) live under `/api/intern/pflege/*` and run in `staffHandler`, which maps validation errors to 400, missing entries to `404 NOT_FOUND` and version conflicts (412) to `409 CONFLICT`; the shared answers (`ok`, `CONFLICT`, `requireEtag` for the `etag` a client sends) are in `api/lib/pflege-api.ts`, the database's own version check is `requireRowversion` (`api/lib/db.ts`). Validate input with zod schemas, one module per domain in `api/lib/validation/` (`content`, `blog`, `beleg`, `nikolaus-*`, `protokoll-*`, `staff`, …; the Aufgaben in `api/lib/aufgaben-validation.ts`, other modules next to their code, e.g. `abstimmung-schema.ts`). `parseWith` and the shared schemas (`labeledText`, `choice`, `choices`, `lenientObject`) are in `api/lib/validation/zod.ts`; they turn zod issues into the `ValidationError` field errors (`validation/errors.ts`) the forms show next to their inputs. Give every constraint and type a German `error` message, so zod's English text never reaches a user, and give a new validator a test for its field keys and messages (`api/test/validation-*.test.ts`). Parse untyped data from outside (CampFlow, Azure Maps, stored JSON) the same way, but keep the old leniency (`.catch`, `.default`, skip bad entries). Types that the web frontend shares with the API are inferred from the schema (`aufgaben-schema.ts`) or checked against it (`z.ZodType<ProtokollInhalt>`) and imported with `import type` only: zod must never reach the browser bundle, so files that the web runs (`kontakt-validation.ts`, `nikolaus-validation.ts`, `abrechnung-session.ts`, `staff-settings-model.ts`, `*-model.ts`) stay free of zod, and a model never re-exports a validator. In zod 4 a key typed `z.unknown()` is required; write `.optional()` where it may be missing. forms in `web/src/components/pflege/` use `FormField`, `EditDialog` and `sendApi`. When testing against the production database, name test data "TEST – bitte löschen" and delete it again right away — they hold production data.

## Planned Move to Azure Container Apps

From 7 December 2026 (right after the Nikolausaktion) the whole site moves from the Static Web App to one Azure Container App, and the code of the SvelteKit prototype [leitenden-website](https://github.com/stamm-phoenix/leitenden-website) (archived, read-only; its Azure resources are removed) moves into this repo as `app/`. SvelteKit becomes the server; the public site stays Astro and is served as a static build; `/api/*` keeps running through an adapter. Plan and checklist: #528. Until then, build so that the move stays small:

- New features of the Leitendenbereich are built here, in `web/` and `api/`. Never change leitenden-website or rely on its Azure resources.
- Put the logic of a page into Svelte components under `web/src/components/`. The `.astro` page only wraps the island in `StaffLayout.astro` and passes baked data; no page scripts, redirects or logic in the frontmatter beyond loading data. SvelteKit reuses the components as they are, while anything in an `.astro` page has to be rewritten by hand.
- API endpoints stay in `api/` with `app.http()`; the adapter serves them unchanged. Read the user only through `api/lib/staff-auth.ts` (`getClientPrincipal`, `requireStaff`, `hasTeam`) and, in the browser, `/.auth/me`: the container provides exactly these.
- Links to the site (mails, calendar entries) go through `api/lib/site-url.ts`; never hard-code a host.
- Every new rule in `web/public/staticwebapp.config.json` (route, header, role, rewrite, response override) has to be rebuilt in the container's route table. Add it to the checklist of #528 in the same PR, and prefer a solution that needs no new rule.
- Workarounds for the 45-second limit of the Static Web App are removed after the move (list in #528, „Danach“). Keep new ones minimal, or design long work so it can later run as a Container Apps Job.
- No changes to hosting, DNS or login before the Nikolausaktion ends on 6 December.

Remove this section when #528 is done.

## Baked Content

Public content (Gruppenstunden, Vorstand, Aktionen, Blog incl. `/blog/<id>/` pages, Downloads, Q&A, Instagram) is baked into the HTML at build time and refreshed in the browser. Nikolaus data always stays live. Details and setup: `docs/eingebackene-inhalte.md`.

- Pages load it in their frontmatter from `web/src/lib/content/content.ts` (build-time only, never import it in islands) and pass `initial` (and `images`) to the island; islands render `withBaked(store, initial)` from `web/src/lib/storeView.ts`, so loading/error states only appear when nothing was baked.
- Image URLs go through `bakedUrl` (`web/src/lib/bakedImages.ts`); sanitizers must use `parseHtml` (`web/src/lib/html.ts`), not the global `document`, because islands are rendered during the build.
- `CONTENT_SOURCE` is `mock` by default (test data from `web/dev/mockApi.ts`), `live` on `main`; `CONTENT_STRICT=1` fails the build when a source is missing (or a comma-separated list of source names; the content refresh passes the sources the deployed site has).
- Aktionen: CampFlow is the main source. Calendar entries linked via `CampFlowId` get title, dates and link live from CampFlow in `getAktionen()` (`api/lib/aktionen-list.ts`); only Stufen and description are edited on the website.
- New public endpoints go into `CONTENT_SOURCES` (`web/src/lib/content/version.ts`); new Pflege areas with public content into `PUBLIC_CONTENT_AREAS` (`api/lib/site-rebuild.ts`), which triggers the content refresh (jobs `content-*` in the main workflow `.github/workflows/azure-static-web-apps-zealous-water-04f606303.yml`; it must stay in that file, because the Static Web App accepts OIDC deploys only from the workflow file named after it).

## Images

Images are made automatically; do not commit hand-made derivatives. SVGs in `web/src/assets/` and `web/public/` are shrunk by SVGO in every build (`web/integrations/optimizeSvg.ts`), so keep the sources as drawn. Raster images in `web/src/assets/` go through `<Image>` from `astro:assets`, which scales them and writes WebP. Uploaded images (blog, Leitende) are scaled and stored as WebP by the API (`api/lib/blog-images.ts`, `api/lib/leitende-photos.ts`).

## Changelog

The Leitendenbereich shows its changes under „Neuigkeiten“ (`web/src/pages/leitendenbereich/neuigkeiten.astro`). Each entry is its own file in `web/src/lib/changelog/entries/`, named after its ID (`<id>.ts`, default export of a `ChangelogEntry`); `web/src/lib/changelogEntries.ts` collects them and sorts them newest first. Keep this changelog up to date: every PR that changes what leaders see or can do in the Leitendenbereich adds or extends an entry in the same PR, and a PR without one is not finished. Before you commit, ask yourself: would a leader notice this change or have to do something differently? If yes, it needs a sentence. That covers new modules and pages, changed flows, wording or layout that leaders see, behavior fixes they noticed, and removed features. Pure refactorings, tests, CI, dependency updates and documentation need none; say in the PR description that none is needed.

- **Entry:** an `id`, the `date`, a short `title` and `changes`, a list of whole German sentences. Add to the file of an entry of the same topic from today if there is one, otherwise create a new file; never edit a list.
- **ID:** `YYYY-MM-DD-NN-slug`: the day, a two-digit number that counts the entries of that day (`01` is the first), and a short slug, e.g. `2026-10-20-04-neuigkeiten`. Take today's date in Berlin (`TZ=Europe/Berlin date +%F`), never a guessed one. The next number of a day is the highest one in the file plus one. IDs compare as text, so the newest entry has the largest ID and the list stays sorted from newest to oldest. Never rename the ID of an existing entry and never add an entry whose ID is smaller than the newest one: people who already read the newest entry would not get yours as unread.
- **After a rebase or conflict:** two PRs only conflict when they take the same day number. Then rename your own file and its `id` to the next free number of its day; the other files stay untouched. Never drop your entry.
- **Checked by `test/changelog.test.ts`:** file name equal to the ID, valid IDs, a day number (`YYYY-MM-DD-NN`) used once, strictly descending order, no empty text, no date after today, and every link on a registered page. Run `bun test test/changelog.test.ts` in `web/` before you push.
- **Links:** link the page when a sentence is about something specific, such as a new module or page: write the change as `{ text, href }` with the path of a page registered in `staffModules.ts`. The page shows „<Name> öffnen“ after the sentence. General sentences stay plain strings.
- **Wording:** write for leaders, not for developers: plain German in the „du“ form, no commit messages, no IT terms, no file or function names. Say what a leader can do now or what works differently. Group related changes of one PR into one entry; do not write one entry per commit.
- **Missing earlier changes:** if you notice merged changes that leaders would notice and that have no entry, add them in your PR under the date they were merged.
- **Unread bubble:** the newest entry shows a bubble with the number of unread entries in the menu and on the start page. Each person's newest seen ID is stored in `organisation.staff_changelog_seen` (`api/lib/staff-changelog.ts`, `/api/intern/neuigkeiten`).

## Privacy

The site needs no cookie banner and must stay that way. Do not add analytics, tracking, ad or social widgets, or captchas from third parties (use self-hosted alternatives). The one deliberate exception is Cloudflare in front of the Static Web App: it injects its bot detection (`/cdn-cgi/…/jsd/main.js`, may set the strictly necessary `__cf_bm` cookie) and cookieless Web Analytics (`static.cloudflareinsights.com`). Both are configured in the Cloudflare dashboard, not in this repo, are described on `/datenschutz` and allowed in the CSP (`web/public/staticwebapp.config.json`); their Lighthouse warnings (deprecated APIs, legacy JS) are accepted. Fonts and images are served from our own origin. A third-party embed or script loads only after an explicit click, like the Campflow form (`MembershipApplication.astro`) and Instagram videos (`InstagramConsentDialog.svelte`). Browser storage is only for functions the visitor uses. Every new third-party connection, storage key or form of the public site must be described on `/datenschutz` (`web/src/pages/datenschutz.astro`). Keep that page short: it covers only what visitors of the public site meet (public pages, forms and links from our e-mails). Do not describe functions of the Leitendenbereich there and do not name a data protection officer.

## Known Limitations

- Without Azure access, public content comes from the mock data (`CONTENT_SOURCE=mock`, the default); `bun run dev:mock` (repository root) also serves `/api/*` and the login from `web/dev/mockApi.ts`.
- PR previews are built only when the PR has the label `preview` (`docs/ci.md`), also for PRs of the Claude remote manager. Agents cannot set labels: when a change needs a check on a preview, ask the user to set it.
- To check the Leitendenbereich on a PR preview with the real API, log in with the preview test account: `bun scripts/preview-login.ts <preview URL> --shot <path>` in `web/` (`docs/preview-testkonto.md`). The account is listed in `CONFIG.staff.previewOnlyLogins` and refused outside previews.
- PR previews call the production Playwright API, unless a playwright-api PR is named in the PR description (`playwright-api#12`): then the deploy points the preview at that PR's preview (that PR needs the label `preview` too; `api/scripts/playwright-preview.ts`, `PREVIEW_PLAYWRIGHT_API` in `deployment.ts`). If its preview did not answer yet, re-run the deploy once it is up. playwright-api is private, so the deploy cannot look the PR up; a branch name alone does not link them.
- `bun run preview` (in `web/`, after `bun run build`) serves only the static pages: `/api/*` and the rewrites and routes of `staticwebapp.config.json` (e.g. `/leitendenbereich/abrechnung/<id>`, the login) are missing. Use `bun run start:mock` (the build with the demo API, the simulated login and those routes; `scripts/serve-built.ts`), `bun run dev:mock` or, against the real API, `bun run dev:full` (SWA CLI, port 4280). CI runs the browser tests against the build (`E2E_SERVER=built`, `docs/ci.md`); locally the dev server stays the default.

## Welche Testebene?

Choose the test level before you write a test. The Playwright suite in `web/tests/` is large and slow, so a new E2E test must earn its place.

- Logic, validation, calculations, conflict resolution and drafts are tested with `bun test` (`web/test/`, `api/test/`) or a component test, not in the browser.
- A new E2E test exists only for a new or changed user flow across several pages, or for behavior that only occurs in a real browser (gestures, viewport, focus). The PR description justifies it in one sentence.
- At most one new E2E test per PR. Extend an existing spec on the topic instead of adding a file.
- Write a test for the `mobile` project only when the behavior is specific to phones.
- Prepare the state of a browser test through the demo API instead of clicking through pages; keep one test per flow that clicks through the creation. Every test starts with fresh demo data.
- When you remove or move a browser test, name what protects the behavior afterwards. If the wiring of a component would be left without any test, keep the shortest browser test that proves it.
- The check „E2E budget“ (`.github/workflows/e2e-budget.yml`, `web/scripts/ci/e2e-budget.ts`) parses `web/tests/` (nothing is executed) and fails a PR that raises the number of declared E2E tests, tests declared in loops, places where the count is uncertain (`test` passed to a function or used as `test[x]`), or spec files. It counts declared cases, not runs after expanding a loop, and a helper that declares tests counts once per call or argument reference to its name (imports under another name, methods and objects holding `test` are not followed; a maintainer reads the diff for those). Adding an entry to an existing loop's array stays your responsibility. Only the label `e2e-ok`, set by Hugo or a maintainer after reading the justification, releases it. Agents never set that label themselves and never dodge the check by hiding tests behind aliases, loops, helpers or by passing `test` around.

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
- The plan skips what a diff cannot affect (PRs that only change documentation or `android/` run nothing; the app has its own workflow); on a PR only the affected browser specs run.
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
