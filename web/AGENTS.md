# Web frontend and shared Svelte components

Use this guide for `web/` and for pages in `app/src/routes/`. Paths below start at the repository root.

## Leitendenbereich pages

- Production uses the SvelteKit route when one matches and falls back to Astro for pages such as Nikolausdienst, Sphären and Verleih. For new staff pages outside Nikolausdienst and changes to pages with both versions, update `web/src/pages/leitendenbereich/` for the demo and browser tests and `app/src/routes/leitendenbereich/` for production. Register SvelteKit staff routes in `app/src/lib/staffPages.ts`.
- Put page logic in shared Svelte components under `web/src/components/`. The Astro wrapper renders the island in `StaffLayout.astro` and passes initial data. This lets SvelteKit use the same components.
- Register each page in the catalog used by `web/src/lib/staffModules.ts`. It supplies titles, intros and breadcrumbs to both versions. Add tiles to `STAFF_MODULES` via `web/src/lib/staffModuleList.ts`, Nikolaus tools to `NIKOLAUS_MODULES` in `web/src/lib/staffModulesNikolaus.ts` and detail pages to `STAFF_SUBPAGES` in `web/src/lib/staffSubpages.ts`. Add new tiles to the appropriate section in `web/src/lib/staffSections.ts` and give them a plain one-line description.
- Keep `web/src/lib/staffPageRequests.ts` in sync when initial requests change. The page starts them before the component loads.
- Only the explicitly saved Nikolaus route uses a service worker for its static shell. Keep API and authentication responses out of service-worker caches. [Installation and offline behavior](../docs/leitendenbereich-app.md)

## Usability for Leitende

Use the shared components and theme tokens in the [UI guide](../docs/ui/leitfaden.md). Leaders often use a phone and may open a module only once a year. Walk the changed task at 390 px and keep touch targets at least 44 px.

- **No explaining prose.** Use plain German in the „du“ form. Name actions consistently from the button to the result message. Use labels, placeholders and state-specific notes for what people need on screen. Put a rule or consequence that the screen cannot show behind the (i) using `InfoHint` or `FormField`'s `info` prop. Show „Wird sofort gespeichert.“ once per screen where applicable.
- **Buttons of a block.** Follow the `Aktionsraster` pattern in the UI guide. Show only the next step of a workflow as the primary action, put a shortcut behind „Mehr“ and place the result or error under the row that caused it. Check the labels fit at 390 px and the grid stays compact on a wide screen.
- **Forms.** Use `FormField`, `EditDialog` and `sendApi` in Pflege forms. Guard unsaved work and preserve inputs after failed saves or expired login. Defaults must never trigger actions with consequences, such as payouts. Optional fields must allow saving when empty. Use `errorMessage(error, fallback)` with a fallback specific to the module.
- **PDF downloads.** For a printable view with a browser-generated PDF, load jsPDF on click and reuse `web/src/lib/pdfBasis.ts`. Build the rows separately so they can be unit tested. Name the file after the view and subject and label the action „… als PDF“.

## Data and assets

- Use Svelte 5 runes. Load store data with `createResource` and per-key data with `createResourceMap`. Render the state with `LoadState`. Resources share running requests and keep the last data after a failed reload. Use `refresh()` on a refreshable resource when the server must read CampFlow again.
- For [baked public content](../docs/eingebackene-inhalte.md), keep `web/src/lib/content/content.ts` in Astro frontmatter. Pass `initial` and any baked images to the island, use `withBaked` for fallback data and `bakedUrl` for image URLs. Sanitizers must use `parseHtml` so they work during the build. Nikolaus availability and bookings always load live.
- Keep original image assets. Astro optimizes SVGs with SVGO and can resize raster assets with `Image` from `astro:assets`. The API scales uploaded blog and Leitende photos and stores them as WebP. Specify image dimensions to prevent layout shifts.

## Changelog

Default-export a `ChangelogEntry` from `web/src/lib/changelog/entries/`. Use `YYYY-MM-DD-NN-slug` for both ID and file stem. Take the date in Berlin and use the next two-digit number for that day. Reserve existing IDs because `web/src/lib/releases.json` refers to them. If a rebase creates a duplicate day number, give your entry the next free number and update its file name too.

Group related changes in one entry. Extend a same-day entry on the same topic if it has yet to be released. Use whole sentences in plain German that describe what leaders can do or what works differently. Use `{ text, href }` for a change tied to a registered staff page. Date a missing entry for a past change by its merge date. See [release and deployment notes](../docs/ci.md#after-the-merge) for how entries reach leaders.

## Welche Testebene?

- For the built Astro site with demo API, simulated login and rewrites, run `bun run start:mock` from `web/` after building. Astro preview serves static files only. The repository root's `bun run dev:mock` provides the same demo services during development.
- Add at most one Playwright case per PR, in an existing spec, for a multi-page flow or behavior specific to a browser. Explain why in the PR and name the replacement coverage for any case you remove. Write phone-only cases in the `mobile` project. Set up workflows through the demo API and keep one test per flow that proves creation through the UI. Each case must work independently of earlier cases.
- The E2E budget checks the declared cases and spec files. Never hide tests behind aliases, loops or helpers, or set `e2e-ok`. See [CI browser tests](../docs/ci.md#browser-tests) for focused runs, fixture isolation and the Bun preloads for Svelte runes.

## Privacy

Load public embeds only after an explicit click, as in `MembershipApplication.astro` and `InstagramConsentDialog.svelte`. Serve fonts and site images from our own origin. Keep browser storage limited to features the visitor uses. Cloudflare’s dashboard-managed bot detection and cookieless Web Analytics are the existing exception. They are disclosed in `web/src/pages/datenschutz.astro` and accounted for in the CSP in `web/public/staticwebapp.config.json`. Lighthouse warnings from those scripts are accepted. Keep `/datenschutz` focused on public pages, forms and links in our emails. Leave out staff features and data protection officer names.
