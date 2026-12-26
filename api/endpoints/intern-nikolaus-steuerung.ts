import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { z } from 'zod';
import type { ClientPrincipal } from '../lib/staff-auth';
import {
  SettingsConflictError,
  listAuditLog,
  loadNikolausSettings,
  saveNikolausSettings,
} from '../lib/nikolaus-settings';
import { validateNikolausSettings } from '../lib/nikolaus-settings-schema';
import type { ClearUp } from '../lib/nikolaus-config';
import type { CleanupScope } from '../lib/nikolaus-cleanup';
import {
  CLEANUP_CONFIRMATIONS,
  deleteNikolausData,
  getCleanupStatus,
} from '../lib/nikolaus-cleanup';
import { ValidationError } from '../lib/validation/errors';
import { ok, readEtag, requireEtag } from '../lib/pflege-api';
import { requestSiteRebuild } from '../lib/site-rebuild';
import { NO_STORE_HEADERS, errorResponse, readJsonBody } from '../lib/response-utils';
import { searchPlaces } from '../lib/geocoding';
import { staffHandler, type StaffRequestHandler } from '../lib/handler';

/** The area of the Steuerung in `staffHandler`: reachable while the modules are off. */
const AREA = 'nikolaus-steuerung';

/** The conflicts the team accepts when saving anyway, as they were shown. */
const acceptedSchema = z.array(z.string().max(500)).max(500);

/** Everything the module shows. */
async function steuerungView() {
  const [stored, cleanup, log] = await Promise.all([
    loadNikolausSettings(),
    getCleanupStatus(),
    listAuditLog(),
  ]);
  return {
    ...stored,
    cleanup,
    confirmations: CLEANUP_CONFIRMATIONS,
    log,
  };
}

/** GET: settings, data to be deleted with its deadline and log. */
export const NikolausSteuerung = staffHandler(AREA, async () => {
  return ok(await steuerungView());
});

/** PUT: saves the settings (etag). Public changes start a website build. */
export const NikolausSteuerungSave = staffHandler(
  AREA,
  async (request: HttpRequest, context: InvocationContext, principal: ClientPrincipal) => {
    const body = await readJsonBody(request);
    const etag = requireEtag(readEtag(body));
    const settings = validateNikolausSettings(body?.settings);
    const acceptConflicts = acceptedSchema.safeParse(body?.acceptConflicts).data ?? [];
    let publicChanged: boolean;
    let acceptedConflicts: string[];
    let clearUp: ClearUp;
    try {
      ({ publicChanged, acceptedConflicts, clearUp } = await saveNikolausSettings(
        settings,
        etag,
        principal.userDetails,
        new Date(),
        { acceptConflicts }
      ));
    } catch (error: unknown) {
      if (error instanceof SettingsConflictError) {
        return {
          status: 409,
          headers: NO_STORE_HEADERS,
          jsonBody: {
            // SETTINGS_CONFLICT can be saved anyway by sending the conflicts as `acceptConflicts`
            error: error.acceptable ? 'SETTINGS_CONFLICT' : 'SETTINGS_BLOCKED',
            code: error.acceptable ? 'SETTINGS_CONFLICT' : 'SETTINGS_BLOCKED',
            message: error.message,
            // One line per conflict; `fields` is what the forms already read
            fields: { conflicts: error.conflicts.join('\n') },
          },
        };
      }
      throw error;
    }
    // Navigation, banner and the Nikolaus page are baked into the HTML
    if (publicChanged) await requestSiteRebuild('nikolaus', context);
    // What still has to be cleared up, as the server saw it (not what the form had shown)
    return ok({ ...(await steuerungView()), acceptedConflicts, clearUp });
  }
);

const scopeSchema = z.enum(['bookings', 'helpers']);

function readScope(value: unknown): CleanupScope | undefined {
  return scopeSchema.safeParse(value).data;
}

/** POST: deletes all bookings or all helpers; the typed confirmation must match. */
export const NikolausSteuerungDelete = staffHandler(
  AREA,
  async (request: HttpRequest, context: InvocationContext, principal: ClientPrincipal) => {
    const body = await readJsonBody(request);
    const scope = readScope(body?.scope);
    if (!scope) throw new ValidationError({ scope: 'Bitte auswählen, was gelöscht wird.' });
    if (body?.confirmation !== CLEANUP_CONFIRMATIONS[scope]) {
      throw new ValidationError({
        confirmation: `Bitte zur Bestätigung „${CLEANUP_CONFIRMATIONS[scope]}“ eintippen.`,
      });
    }
    const result = await deleteNikolausData(scope, principal.userDetails);
    context.log(`[nikolaus] ${principal.userDetails} deleted ${scope}`, result.deleted);
    return ok({ ...result, view: await steuerungView() });
  }
);

/**
 * GET: what every page of the Leitendenbereich needs to know about the Nikolausdienst: whether
 * its modules are shown, and whether the data is due for deletion.
 */
const getNikolausStatus: StaffRequestHandler = async () => {
  const [stored, cleanup] = await Promise.all([loadNikolausSettings(), getCleanupStatus()]);
  return {
    status: 200,
    headers: NO_STORE_HEADERS,
    jsonBody: {
      staffActive: stored.settings.staffActive,
      maintenance: stored.settings.maintenance,
      deleteBy: cleanup.deleteBy,
      deletionDue: cleanup.due,
    },
  };
};

export const GetNikolausStatusEndpoint = staffHandler('nikolaus-steuerung', getNikolausStatus);

/** POST: places that match a typed address, to choose the start point of the teams. */
export const NikolausSteuerungAdresse = staffHandler(
  AREA,
  async (request: HttpRequest) => {
    const parsed = z
      .object({
        query: z
          .string({ error: 'Bitte gib eine Adresse ein.' })
          .trim()
          .min(3, { error: 'Bitte gib eine Adresse ein.' })
          .max(200, { error: 'Die Adresse ist zu lang.' }),
      })
      .safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return errorResponse(
        400,
        'INVALID',
        parsed.error.issues[0]?.message ?? 'Bitte gib eine Adresse ein.'
      );
    }
    try {
      return ok({ places: await searchPlaces(parsed.data.query) });
    } catch {
      return errorResponse(
        503,
        'UNAVAILABLE',
        'Die Adresssuche ist gerade nicht erreichbar. Tippe stattdessen auf die Karte.'
      );
    }
  },
  { readOnly: true }
);
app.http('internNikolausStatus', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/status',
  handler: GetNikolausStatusEndpoint,
});

app.http('internNikolausSteuerung', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/steuerung',
  handler: NikolausSteuerung,
});

app.http('internPflegeNikolausSteuerung', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'intern/pflege/nikolaus-steuerung',
  handler: NikolausSteuerungSave,
});

app.http('internPflegeNikolausSteuerungDelete', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/pflege/nikolaus-steuerung/loeschen',
  handler: NikolausSteuerungDelete,
});

app.http('internNikolausSteuerungAdresse', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/steuerung/adresse',
  handler: NikolausSteuerungAdresse,
});
