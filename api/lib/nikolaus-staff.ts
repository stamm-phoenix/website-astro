import type { HttpRequest, HttpResponseInit } from '@azure/functions';
import type { NikolausSettings } from './nikolaus-config';
import type { ClientPrincipal } from './staff-auth';
import { isStaffError, requireStaff } from './staff-auth';
import type { StaffGate } from './handler';
import { getNikolausSettings } from './nikolaus-settings';
import { readCachedNikolausSettings } from './nikolaus-settings-cache';
import { NikolausMaintenanceError } from './nikolaus-write-gate';
import { errorResponse } from './response-utils';

/** The internal Nikolaus modules are switched off in the Steuerung. */
export const NIKOLAUS_STAFF_INACTIVE = errorResponse(
  403,
  'NIKOLAUS_INACTIVE',
  'Die Nikolausverwaltung ist ausgeschaltet. Sie lässt sich im Modul „Steuerung“ wieder einschalten.'
);

/**
 * The settings for the gate of a read request, reused for a few seconds
 * (`nikolaus-settings-cache.ts`). Writes use `getNikolausSettings`, which is always fresh.
 */
export function getNikolausSettingsForRead(): Promise<NikolausSettings> {
  return readCachedNikolausSettings(getNikolausSettings);
}

/** The settings the gate loaded for a request, so its handler does not load them again. */
const gateSettings = new WeakMap<HttpRequest, NikolausSettings>();

/**
 * The settings of a request behind `nikolausGate`: the ones the gate just loaded, otherwise (no
 * gate ran) fresh from the database.
 */
export async function getRequestSettings(request: HttpRequest): Promise<NikolausSettings> {
  return gateSettings.get(request) ?? getNikolausSettings();
}

/**
 * The gate of the Nikolaus edit areas (`staffHandler`): they need the internal modules switched
 * on, and their writes stop during the maintenance mode and are never stored by a cache. The
 * Steuerung itself goes without it, so it stays reachable.
 */
export const nikolausGate: StaffGate = {
  async check(request: HttpRequest): Promise<HttpResponseInit | undefined> {
    const write = request.method !== 'GET';
    // Writes read fresh (maintenance mode); reads may use the short cache
    const settings = write ? await getNikolausSettings() : await getNikolausSettingsForRead();
    if (!settings.staffActive) return NIKOLAUS_STAFF_INACTIVE;
    if (write && settings.maintenance) throw new NikolausMaintenanceError();
    gateSettings.set(request, settings);
    return undefined;
  },
  noStore: (request: HttpRequest) => request.method !== 'GET',
};

export interface NikolausStaffAccess {
  principal: ClientPrincipal;
  config: NikolausSettings;
}

/**
 * Like `requireStaff`, and the internal Nikolaus modules must be switched on. The Nikolaus reads
 * of the Leitendenbereich start with it or with `readAsNikolausStaff` instead of running in
 * `staffHandler`, which keeps their checks unchanged during the Nikolausaktion (#636); the
 * writes run in `staffHandler` with `nikolausGate`.
 */
export async function requireNikolausStaff(
  request: HttpRequest
): Promise<NikolausStaffAccess | HttpResponseInit> {
  const principal = requireStaff(request);
  if (isStaffError(principal)) return principal;
  const config = await getNikolausSettings();
  if (!config.staffActive) return NIKOLAUS_STAFF_INACTIVE;
  return { principal, config };
}

export interface NikolausStaffData<T> extends NikolausStaffAccess {
  data: T;
}

/**
 * Like `requireNikolausStaff`, for GET requests: `load` starts together with the settings
 * instead of after them, and its result is only returned while the modules are switched on.
 * `active` resolves with the settings once the gate passed, for reads that need them or must
 * not run while the modules are switched off (e.g. calls to other services). `readSettings` for
 * pages with a live connection: it reports a change of the settings once, so the data loaded next
 * must not come from the copy of a replica that has not noticed it yet.
 */
export async function readAsNikolausStaff<T>(
  request: HttpRequest,
  load: (active: Promise<NikolausSettings>) => Promise<T>,
  readSettings: () => Promise<NikolausSettings> = getNikolausSettingsForRead
): Promise<NikolausStaffData<T> | HttpResponseInit> {
  const principal = requireStaff(request);
  if (isStaffError(principal)) return principal;
  const settings = readSettings();
  const active = settings.then((config) => {
    if (!config.staffActive) throw new Error('The Nikolaus staff modules are switched off');
    return config;
  });
  const data = load(active);
  // Dropped when the gate answers instead; their failure must not end the process
  active.catch(() => undefined);
  data.catch(() => undefined);
  const config = await settings;
  if (!config.staffActive) return NIKOLAUS_STAFF_INACTIVE;
  return { principal, config, data: await data };
}

export function isNikolausStaffError(
  value: NikolausStaffAccess | HttpResponseInit
): value is HttpResponseInit {
  return !('config' in value);
}
