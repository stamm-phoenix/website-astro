import { warmCampflowEvents } from './campflow';
import { warmPlaywrightCopies } from './campflow-copies';
import { EnvironmentVariable, findEnvironment } from './environment';
import { assertProductionIntegrationReadsAllowed } from './external-write-policy';
import { PREVIEW_DATABASE } from './runtime-deployment';

/** Previews and the dev deployment read CampFlow at most when someone opens a page. */
function backgroundReadsAllowed(): boolean {
  if (PREVIEW_DATABASE) return false;
  try {
    assertProductionIntegrationReadsAllowed('CampFlow');
    return true;
  } catch {
    return false;
  }
}

/**
 * Starts reading the Aktionen, Beiträge, receipts and Kostenstellen whose copies are missing or
 * outdated, for the start of the server and for page requests. Never waits, never throws, and
 * does nothing without the access to the service.
 */
export function warmCampflowCopies(): void {
  if (!backgroundReadsAllowed()) return;
  if (findEnvironment(EnvironmentVariable.CAMPFLOW_API_TOKEN)) warmCampflowEvents();
  if (findEnvironment(EnvironmentVariable.PLAYWRIGHT_API_KEY)) warmPlaywrightCopies();
}
