import { IS_DEV_DEPLOYMENT, PREVIEW_DATABASE } from './runtime-deployment';

/** Prevents test databases from authorizing writes to shared production integrations. */
export function assertExternalWritesAllowed(integration: string): void {
  if (PREVIEW_DATABASE)
    throw new Error(`${integration} writes are disabled in preview and dev deployments`);
}

/** Dev data must not be joined with records from production-only integrations. */
export function assertProductionIntegrationReadsAllowed(integration: string): void {
  if (IS_DEV_DEPLOYMENT) throw new Error(`${integration} reads are disabled in the dev deployment`);
}
