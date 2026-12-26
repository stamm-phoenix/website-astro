# API and database

## Configuration

- Put non-secret application settings in `CONFIG` (`api/lib/config.ts`). Use `EnvironmentVariable` (`api/lib/environment.ts`) for secrets and operational switches. Boolean switches enable their feature only when set to `"true"`. Use `overrideConfig` from `api/test/fixtures/config.ts` in tests.
- Azure uses managed identity and Key Vault references in `infrastructure/container-app.bicep`. `AZURE_CLIENT_CERT` is for local use.
- Nikolausdienst settings and switches live in the Leitendenbereich module „Steuerung“. Read them through `getNikolausSettings()` and pass them to callers (`docs/nikolaus-betrieb.md`). Keep `api/lib/nikolaus-config.ts` and `api/lib/campflow-groups.ts` free of imports and runtime-specific APIs because the frontend also runs them.

## Database

- Store new persistent data, including per-user settings, in Azure SQL. Use Azure Blob Storage for files through `api/lib/blob-storage.ts`. Use SharePoint lists, browser storage or other stores only when explicitly required. See `docs/azure-sql.md` for operations and setup.
- Apply schema changes through a new `api/migrations/NNNN_name.sql` and update the database types in `api/lib/db-schema.ts`. Leave applied migrations intact. The dev deploy and production release apply migrations before rollout. Rollback keeps the migrated schema, so add first and remove in a later release.
- Seed new tables with invented data in `api/scripts/preview-seeds.ts` and its domain seed modules. Fill only missing data and increment `SEEDED_KEY` in `api/lib/db-preview.ts` so existing previews pick up the seed. `api/scripts/db-preview.ts` provisions `website-pr-<number>` and `pr-<number>` on the separate preview SQL server and storage account.
- Use Kysely through `api/lib/db.ts`. Compare the expected `rowversion` (`etag` in DTOs) in conditional writes. Protect invariants across rows with `inTransaction` and `lockResource`.
- Use `dbTest` from `api/test/fixtures/database.ts` for SQL tests. Each test file gets its own migrated database. `bun run test` in `api/` runs Node's test runner and skips SQL tests locally without `TEST_SQL_PASSWORD`. CI requires SQL.

## Endpoints

- Register HTTP routes in `api/endpoints/`. Wrap new `/api/intern/*` routes in `staffHandler` and anonymous routes in `publicHandler` (`api/lib/handler.ts`). Use `hasTeam` from `api/lib/staff-auth.ts` for additional team checks and define teams in `CONFIG.staff.teams`.
- Pass domain access or maintenance rules as gates (e.g. `nikolausGate`). Nikolaus-Steuerung stays available when Nikolaus staff modules are disabled. Existing Nikolaus staff reads wrapped in `publicHandler` still authenticate with `requireNikolausStaff` or `readAsNikolausStaff` (#636).
- Put edit-module writes under `/api/intern/pflege/*` and reuse responses and `requireEtag` from `api/lib/pflege-api.ts`. `staffHandler` maps validation errors to 400, missing entries to 404 and conflicts to 409, including database or Graph 412s. Set `readOnly` for a POST that only reads and `quiet` for repeated autosaves. The wrapper triggers a site rebuild for writes to public content.
- Use `USAGE_INSIGHTS_CONNECTION_STRING` for pseudonymous staff usage events (`api/lib/usage-telemetry.ts`). Exclude names, emails, entry IDs and input from event properties. `APPLICATIONINSIGHTS_CONNECTION_STRING` would also export host logs that name the acting users.
- External copies in `api/lib/external-copy.ts` are per replica. Keep `freshMs` short and call the matching `forget…` after writes, even when the outcome is unclear. Check permissions on every request and read directly from the service before financial writes. Stale responses are opt-in for internal GETs, with `createResource` fetching the update.

## Validation

- Use domain Zod schemas and `parseWith` from `api/lib/validation/zod.ts`. Provide German messages for types and constraints, and test the field keys and messages the forms display. In Zod 4, mark a `z.unknown()` key with `.optional()` when it may be absent.
- Preserve the existing tolerance when parsing third-party data or stored JSON. Infer shared DTO types from their schema or check the schema against the DTO. Keep modules executed by the browser free of Zod, including indirect imports through a model that re-exports a validator.
