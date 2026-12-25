# app/AGENTS.md - SvelteKit server and hosting

Read this before you change anything in `app/`, `infrastructure/` or the hosting. The rules for the whole repository are in the root `AGENTS.md`, those for pages and components in `web/AGENTS.md`.

## Hosting

One image (`app/Dockerfile`) runs on Azure Container Apps: the SvelteKit server in `app/` serves the Leitendenbereich, the login and the static Astro build, and runs `/api/*` through an adapter (`app/src/lib/server/functions/`). Infrastructure is Bicep in `infrastructure/`: a PR gets a what-if, and the merge applies it after an approval. Reject or approve a waiting run right away, because it blocks deploys. The timers are Container Apps Jobs (`docs/aufgaben-timer.md`).

- Except for the Nikolausdienst, a page of the Leitendenbereich exists twice for now: as `.astro` page in `web/` (demo server, browser tests) and as route in `app/src/routes/leitendenbereich/`, registered in `app/src/lib/staffPages.ts`. Production serves the route in `app/`. Add or change both.
- API endpoints stay in `api/` with `app.http()`; the adapter serves them unchanged. Read the user only through `api/lib/staff-auth.ts` (`requireStaff`, `hasTeam`) and, in the browser, `/.auth/me`.
- Links to the site (mails, calendar entries) go through `api/lib/site-url.ts`; never hard-code a host.
- `web/public/staticwebapp.config.json` holds the headers, redirects and rewrites for the container, the demo server and the SWA CLI of `dev:full` (which gives the file its name). Access rules are in `app/src/lib/server/access.ts`; `app/test/route-table.test.ts` keeps both in line.
- A request ends after 240 seconds. Run longer work as a Container Apps Job. The browser gives up earlier (`web/src/lib/apiTimeout.ts`), so keep time budgets in `api/` below that.
- No changes to hosting, DNS or login while a Nikolaus registration is open.

Run `bun run check`, `bun run test` and `bun run format:check` in `app/`. The tests cover login, access rules, routes and the adapter that runs `api/`.
