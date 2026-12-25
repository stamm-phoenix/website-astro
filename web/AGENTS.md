# web/AGENTS.md - Astro frontend and Svelte components

Read this before you change anything in `web/` or a page in `app/src/routes/`. The rules for the whole repository are in the root `AGENTS.md`. Paths without a folder are relative to `web/`, those starting with `api/`, `app/`, `web/` or `docs/` to the root.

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
  <h2 id="section-id" class="font-serif text-2xl text-brand-900">
    {title}
  </h2>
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
  import type { SomeType } from '../lib/types/some';

  interface Props {
    items: SomeType[];
  }
  let { items }: Props = $props();
  let selected = $state<string | null>(null);
  const filtered = $derived(items.filter((item) => item.id !== selected));
</script>

<ul class="flex gap-2">
  {#each filtered as item (item.id)}
    <li><button type="button" onclick={() => (selected = item.id)}>{item.name}</button></li>
  {/each}
</ul>

<style>
  /* Component-scoped styles, use CSS variables from global.css */
</style>
```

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

## Usability for Leitende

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

Stores in `web/src/lib/*Store.svelte.ts` load through `createResource`, which joins running requests, keeps the last data after an error and cancels replaced loads. Do not write `loading` and `error` flags by hand.

```typescript
import { createResource } from './resource.svelte';
import type { VerleihUebersicht } from '../../../api/lib/verleih-model';

export const verleihResource = createResource<VerleihUebersicht>('/intern/pflege/verleih', {
  loadError: 'Die Ausleihen konnten nicht geladen werden. …',
});
```

The page calls `load()`, reads `state` and shows it with `LoadState.svelte`. Data per key uses `createResourceMap` (`lib/resourceMap.svelte.ts`).

## Pages of the Leitendenbereich

New modules are registered in `STAFF_MODULES` (`web/src/lib/staffModules.ts`); modules of the Nikolausdienst go into `NIKOLAUS_MODULES`, shown by `NikolausStaffSection.svelte` in the section „Nikolausdienst“ while they are switched on. Pages without a tile of their own (detail pages) go into `STAFF_SUBPAGES`. Every page wraps its content in `layouts/StaffLayout.astro`, which takes the browser title, heading, intro, breadcrumb (`parent`) and the module menu of the header (`StaffHeader.astro`) from that entry and marks the page `privatePage`; a page missing from the registry fails the build.

- Put the logic of a page into Svelte components under `web/src/components/`. The `.astro` page only wraps the island in `StaffLayout.astro` and passes baked data; no page scripts, redirects or logic in the frontmatter beyond loading data. SvelteKit reuses the components as they are, while anything in an `.astro` page has to be rewritten by hand.
- Except for the Nikolausdienst, a page of the Leitendenbereich exists twice for now: as `.astro` page in `web/` (demo server, browser tests) and as route in `app/src/routes/leitendenbereich/`, registered in `app/src/lib/staffPages.ts`. Production serves the route in `app/`. Add or change both.

Forms in `web/src/components/pflege/` use `FormField`, `EditDialog` and `sendApi`.

What a page loads on opening is listed in `web/src/lib/staffPageRequests.ts`; keep it in step with the page, because the HTML starts these requests before the code has arrived.

The Leitendenbereich can be installed on the home screen: `StaffLayout.astro` links `web/public/leitendenbereich.webmanifest`. Only the explicitly saved Nikolaus route uses a service worker for its static shell (#382); other pages use only the browser's HTTP cache. Never cache API or authentication responses; details and platform limits in `docs/leitendenbereich-app.md`.

## Baked Content

Public content (Gruppenstunden, Vorstand, Aktionen, Blog incl. `/blog/<id>/` pages, Downloads, Q&A, Instagram) is baked into the HTML at build time and refreshed in the browser. Nikolaus data always stays live. Details and setup: `docs/eingebackene-inhalte.md`.

- Pages load it in their frontmatter from `web/src/lib/content/content.ts` (build-time only, never import it in islands) and pass `initial` (and `images`) to the island; islands render `withBaked(store, initial)` from `web/src/lib/storeView.ts`, so loading/error states only appear when nothing was baked.
- Image URLs go through `bakedUrl` (`web/src/lib/bakedImages.ts`); sanitizers must use `parseHtml` (`web/src/lib/html.ts`), not the global `document`, because islands are rendered during the build.
- `CONTENT_SOURCE` is `mock` by default (test data from `web/dev/mockApi.ts`), `live` on `main`; `CONTENT_STRICT=1` fails the build when a source is missing (or a comma-separated list of source names; the content refresh passes the sources the deployed site has).
- Aktionen: CampFlow is the main source. Calendar entries linked via `CampFlowId` get title, dates and link live from CampFlow in `getAktionen()` (`api/lib/aktionen-list.ts`); only Stufen and description are edited on the website.
- New public endpoints go into `CONTENT_SOURCES` (`web/src/lib/content/version.ts`); new Pflege areas with public content into `PUBLIC_CONTENT_AREAS` (`api/lib/site-rebuild.ts`), which triggers the content refresh (jobs `content-*` in the main workflow `.github/workflows/website.yml`).

## Images

Images are made automatically; do not commit hand-made derivatives. SVGs in `web/src/assets/` and `web/public/` are shrunk by SVGO in every build (`web/integrations/optimizeSvg.ts`), so keep the sources as drawn. Raster images in `web/src/assets/` go through `<Image>` from `astro:assets`, which scales them and writes WebP. Uploaded images (blog, Leitende) are scaled and stored as WebP by the API (`api/lib/blog-images.ts`, `api/lib/leitende-photos.ts`).

## Changelog

Every PR that changes what leaders see or can do in the Leitendenbereich adds or extends a changelog entry in `web/src/lib/changelog/entries/`. Each file is named after its ID (`<id>.ts`, default export of a `ChangelogEntry`). Pure refactorings, tests, CI, dependency updates and documentation need none. Say so in the PR description.

„Release erstellen“ bundles the new entry IDs and highlights in `web/src/lib/releases.json` under `YYYY.MM.DD.N`. The GitHub Release shows the same highlights above GitHub's list of merged pull requests, so write PR titles that a reader understands there. Leaders receive the highlights from the week's releases in the Sunday email. The public and staff footers read the version from the deployed build.

- **Entry:** an `id`, the `date`, a short `title` and `changes`, a list of whole German sentences. Add to the file of an entry of the same topic from today if there is one, otherwise create a new file; never edit a list.
- **ID:** `YYYY-MM-DD-NN-slug`: the day, a two-digit number that counts the entries of that day (`01` is the first), and a short slug, e.g. `2026-10-20-04-neuigkeiten`. Take today's date in Berlin (`TZ=Europe/Berlin date +%F`). Use the next free number for the day and preserve existing IDs, since the release manifest refers to them.
- **After a rebase or conflict:** two PRs only conflict when they take the same day number. Then rename your own file and its `id` to the next free number of its day; the other files stay untouched. Never drop your entry.
- **Checked by `test/changelog.test.ts`:** file name equal to the ID, valid IDs, a day number (`YYYY-MM-DD-NN`) used once, strictly descending order, no empty text, no date after today, and every link on a registered page. Run `bun test test/changelog.test.ts` in `web/` before you push.
- **Links:** write a change about a specific page as `{ text, href }` with the path of a page registered in `staffModules.ts`. General sentences stay plain strings.
- **Wording:** write for leaders, not for developers: plain German in the „du“ form, no commit messages, no IT terms, no file or function names. Say what a leader can do now or what works differently. Group related changes of one PR into one entry; do not write one entry per commit.
- **Missing earlier changes:** if you notice merged changes that leaders would notice and that have no entry, add them in your PR under the date they were merged.

## Welche Testebene?

Choose the test level before you write a test. The Playwright suite in `web/tests/` is large and slow, so a new E2E test must earn its place.

- Logic, validation, calculations, conflict resolution and drafts are tested with `bun test` (`web/test/`, `api/test/`) or a component test, not in the browser.
- A new E2E test exists only for a new or changed user flow across several pages, or for behavior that only occurs in a real browser (gestures, viewport, focus). The PR description justifies it in one sentence.
- At most one new E2E test per PR. Extend an existing spec on the topic instead of adding a file.
- Write a test for the `mobile` project only when the behavior is specific to phones.
- Prepare the state of a browser test through the demo API instead of clicking through pages; keep one test per flow that clicks through the creation. Every test starts with fresh demo data.
- When you remove or move a browser test, name what protects the behavior afterwards. If the wiring of a component would be left without any test, keep the shortest browser test that proves it.
- The check „E2E budget“ (`.github/workflows/e2e-budget.yml`, `web/scripts/ci/e2e-budget.ts`) parses `web/tests/` (nothing is executed) and fails a PR that raises the number of declared E2E tests, tests declared in loops, places where the count is uncertain (`test` passed to a function or used as `test[x]`), or spec files. It counts declared cases, not runs after expanding a loop, and a helper that declares tests counts once per call or argument reference to its name (imports under another name, methods and objects holding `test` are not followed; a maintainer reads the diff for those). Adding an entry to an existing loop's array stays your responsibility. Only the label `e2e-ok`, set by Hugo or a maintainer after reading the justification, releases it. Agents never set that label themselves and never dodge the check by hiding tests behind aliases, loops, helpers or by passing `test` around.

## Privacy

The site needs no cookie banner and must stay that way. Do not add analytics, tracking, ad or social widgets, or captchas from third parties (use self-hosted alternatives). The one deliberate exception is Cloudflare in front of the Container App: it injects its bot detection (`/cdn-cgi/…/jsd/main.js`, may set the strictly necessary `__cf_bm` cookie) and cookieless Web Analytics (`static.cloudflareinsights.com`). Both are configured in the Cloudflare dashboard, not in this repo, are described on `/datenschutz` and allowed in the CSP (`web/public/staticwebapp.config.json`); their Lighthouse warnings (deprecated APIs, legacy JS) are accepted. Fonts and images are served from our own origin. A third-party embed or script loads only after an explicit click, like the Campflow form (`MembershipApplication.astro`) and Instagram videos (`InstagramConsentDialog.svelte`). Browser storage is only for functions the visitor uses. Every new third-party connection, storage key or form of the public site must be described on `/datenschutz` (`web/src/pages/datenschutz.astro`). Keep that page short: it covers only what visitors of the public site meet (public pages, forms and links from our e-mails). Do not describe functions of the Leitendenbereich there and do not name a data protection officer.
