import type { HttpRequest } from '@azure/functions';
import type { NikolausSettings } from './nikolaus-config';
import { getNikolausSettings } from './nikolaus-settings';
import { MaintenanceError } from './response-utils';

/** All Nikolaus writes are stopped (maintenance mode in the Steuerung). */
export class NikolausMaintenanceError extends MaintenanceError {
  constructor() {
    super(
      // Families and Leitende both see it, so it addresses nobody directly
      'Wegen einer kurzen Wartung kann gerade nichts gespeichert werden; die Eingaben sind noch nicht gespeichert. Bitte in einer Stunde noch einmal versuchen oder an kontakt@stamm-phoenix.de schreiben.'
    );
    this.name = 'NikolausMaintenanceError';
  }
}

/** The settings the write gate loaded for a request, so its handler does not load them again. */
const gateSettings = new WeakMap<HttpRequest, NikolausSettings>();

/** The settings of a request behind the write gate, otherwise fresh from the database. */
export async function getWriteRequestSettings(request: HttpRequest): Promise<NikolausSettings> {
  return gateSettings.get(request) ?? getNikolausSettings();
}

/**
 * Runs a mutating Nikolaus operation unless the maintenance mode stops all writes. The
 * Steuerung itself and its deletions are not gated: they must work to end the maintenance.
 */
export async function runWithNikolausWriteGate<T>(
  request: HttpRequest,
  handler: () => Promise<T>
): Promise<T> {
  const settings = await getNikolausSettings();
  if (settings.maintenance) throw new NikolausMaintenanceError();
  gateSettings.set(request, settings);
  return handler();
}
