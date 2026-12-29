# SvelteKit server and hosting

Applies to `app/`, `infrastructure/`, login and hosting. For changes to pages or components, also read `web/AGENTS.md`.

- `app/Dockerfile` packages the SvelteKit server, the Astro build and the API into one Azure Container Apps image. The SvelteKit routes in `app/src/routes/leitendenbereich/` take precedence over Astro pages. Update both implementations when a page has both. Keep the SvelteKit page options in `app/src/lib/staffPages.ts` aligned with the shared registry in `web/src/lib/staffModules.ts`.
- `app/src/lib/server/livePages.ts` renders the public content pages per request where `livePages` in `env.ts` allows it. Add a page there only if it is the same for every visitor and has no `privatePage`. [Live pages and their fallback](../docs/eingebackene-inhalte.md)
- Keep API endpoints in `api/` with `app.http()`. The adapter in `app/src/lib/server/functions/` runs them in-process. `app/src/hooks.server.ts` supplies the principal from the session and strips browser-supplied identity and forwarded origin headers. Use `api/lib/staff-auth.ts` for API permission checks and `/.auth/me` for browser identity. Build links in mails and calendar entries with `api/lib/site-url.ts`.
- `web/public/staticwebapp.config.json` supplies the static headers, redirects and rewrites for the container, demo server and local SWA CLI. Production access checks live in `app/src/lib/server/access.ts`. Keep both aligned with `app/test/route-table.test.ts`.
- Keep API budgets below the browser deadlines in `web/src/lib/apiTimeout.ts`. Azure Container Apps allows at most 240 seconds per request. Run longer work as Container Apps Jobs (`docs/aufgaben-timer.md`).
- Bicep changes get a PR what-if and apply after approval on `main`. Waiting infrastructure approvals hold the shared deploy queue (`docs/ci.md`). Defer hosting, DNS and login changes while Nikolaus registration is open.
