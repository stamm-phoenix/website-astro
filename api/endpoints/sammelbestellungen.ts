import { app, type HttpResponseInit } from '@azure/functions';
import { sendSammelLinkMail, sendSammelSavedMail } from '../lib/sammelbestellung-mails';
import { isAltchaConfigured, verifyAltchaPayload } from '../lib/altcha';
import { errorResponse, NO_STORE_HEADERS, readJsonBody } from '../lib/response-utils';
import { VersionConflictError } from '../lib/db';
import { ValidationError } from '../lib/validation/errors';
import { isSammelOpen, canEditSammelOrder } from '../lib/sammelbestellung-model';
import {
  getSammelCampaign,
  getSammelOrder,
  ensureSammelOrder,
  verifySammelToken,
  sammelUrl,
  publicSammelOrder,
  updateSammelOrder,
} from '../lib/sammelbestellung-list';
import { InvalidSammelDataError } from '../lib/sammelbestellung-list-basis';
import { email, text, validateSammelItems } from '../lib/sammelbestellung-validation';
import { isSammelEtag } from '../lib/validation/sammel-input';
import { getSammelProduct, sammelProductReference } from '../lib/sammelbestellung-product-resolver';
import { getSammelStammProdukt } from '../lib/sammelbestellung-stamm';
import { reserveSammelLinkRequest } from '../lib/sammelbestellung-link-quota';
import { SammelPaymentError } from '../lib/sammelbestellung-payments';
import { getSiteUrl } from '../lib/site-url';
import {
  publicHandler,
  staffHandler,
  type EndpointHandler,
  type StaffRequestHandler,
} from '../lib/handler';

const INVALID_LINK = errorResponse(
  404,
  'INVALID_LINK',
  'Dieser Link ist ungültig. Bitte verwende den vollständigen Link aus deiner E-Mail.'
);
const CLOSED = errorResponse(
  403,
  'CLOSED',
  'Der Bestellzeitraum ist geschlossen oder deine Bestellung wird bereits bearbeitet.'
);
const CAMPAIGN_CLOSED = errorResponse(
  403,
  'CLOSED',
  'Bestellen ist bei dieser Sammelbestellung nicht mehr möglich. Bei Fragen schreib an kontakt@stamm-phoenix.de.'
);
const CONFLICT = errorResponse(
  409,
  'CONFLICT',
  'Die Bestellung wurde inzwischen geändert. Bitte neu laden und erneut versuchen.'
);
const LINK_COOLDOWN_MS = 15 * 60_000;
interface ProductLookupQuota {
  count: number;
  expiresAt: number;
}
const productLookups = new Map<string, ProductLookupQuota>();

/** The answers to the module's own errors, or `undefined` for others. */
function sammelErrorResponse(error: unknown): HttpResponseInit | undefined {
  if (error instanceof SammelPaymentError)
    return errorResponse(error.status, error.code, error.message);
  if (error instanceof InvalidSammelDataError)
    return errorResponse(503, 'INVALID_STORED_DATA', error.message);
  return undefined;
}

/** Adds no-store to every answer, also to errors. */
function withNoStore(handler: EndpointHandler): EndpointHandler {
  return async (request, context) => {
    const response = await handler(request, context);
    return { ...response, headers: { ...response.headers, ...NO_STORE_HEADERS } };
  };
}

/** Adds no-store even to validation, conflict and upstream-error responses. */
export function sammelHandler(handler: EndpointHandler): EndpointHandler {
  return withNoStore(
    publicHandler(async (request, context) => {
      try {
        return await handler(request, context);
      } catch (error: unknown) {
        const known = sammelErrorResponse(error);
        if (known) return known;
        if (error instanceof ValidationError)
          return {
            status: 400,
            jsonBody: { code: 'INVALID', message: error.message, fields: error.fields },
          };
        if (error instanceof VersionConflictError) return CONFLICT;
        throw error;
      }
    })
  );
}

/**
 * The staff routes of the module: `staffHandler` answers invalid input and conflicts, the
 * module's own errors are answered here, and every answer gets no-store.
 */
export function sammelStaffHandler(area: string, handler: StaffRequestHandler): EndpointHandler {
  return withNoStore(
    staffHandler(area, async (request, context, principal) => {
      try {
        return await handler(request, context, principal);
      } catch (error: unknown) {
        const known = sammelErrorResponse(error);
        if (known) return known;
        throw error;
      }
    })
  );
}

/** Requires a concrete quoted ETag and reports stale versions without writing. */
export function requireSammelVersion(value: unknown, actual: string): HttpResponseInit | undefined {
  if (!isSammelEtag(value)) {
    return errorResponse(400, 'VERSION_REQUIRED', 'Die Version fehlt. Bitte neu laden.');
  }
  return value === actual ? undefined : CONFLICT;
}

/** Returns an open campaign only after checking its invitation token. */
export const SammelCampaignLookup = sammelHandler(async (request) => {
  const body = await readJsonBody(request);
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!verifySammelToken('campaign', id, body?.token)) return INVALID_LINK;
  const campaign = await getSammelCampaign(id);
  if (!campaign) return INVALID_LINK;
  if (!isSammelOpen(campaign)) return CAMPAIGN_CLOSED;
  return { jsonBody: campaign };
});

/** A shared CampFlow invitation opens this route; only the recipient gets the personal link. */
export const SammelRequestLink = sammelHandler(async (request, context) => {
  const body = await readJsonBody(request);
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!verifySammelToken('campaign', id, body?.token)) return INVALID_LINK;
  const campaign = await getSammelCampaign(id);
  if (!campaign) return INVALID_LINK;
  if (!isSammelOpen(campaign)) return CAMPAIGN_CLOSED;
  const address = email(body?.email);
  const accepted: HttpResponseInit = { jsonBody: { sent: true } };
  if (typeof body?.website === 'string' && body.website.trim()) return accepted;
  if (!isAltchaConfigured()) {
    context.error('Sammelbestellung link request unavailable: ALTCHA secret missing');
    return errorResponse(
      503,
      'UNAVAILABLE',
      'Bestelllinks können gerade nicht angefordert werden. Bitte versuche es später erneut oder schreib uns an kontakt@stamm-phoenix.de.'
    );
  }
  if (!(await verifyAltchaPayload(body?.altcha)))
    return errorResponse(
      403,
      'CAPTCHA_FAILED',
      'Die Prüfung, ob du ein Mensch bist, ist abgelaufen oder fehlgeschlagen. Bitte versuch es noch einmal.'
    );
  if (!(await reserveSammelLinkRequest(id))) {
    context.log(`[sammelbestellungen] Link request limit reached for campaign ${id}`);
    return errorResponse(
      429,
      'LINK_LIMIT',
      'Es wurden gerade viele Bestelllinks angefordert. Bitte versuche es später erneut.'
    );
  }
  const order = await ensureSammelOrder(id, address);
  const now = new Date();
  if (Date.parse(order.linkSentAt) > now.getTime() - LINK_COOLDOWN_MS) return accepted;
  // Reserving the cooldown through the loaded version makes concurrent requests send at most one mail.
  try {
    await updateSammelOrder(order.id, { linkSentAt: now.toISOString() }, order.etag);
  } catch (error: unknown) {
    if (error instanceof VersionConflictError) return accepted;
    throw error;
  }
  try {
    const url = sammelUrl(getSiteUrl(request), 'order', order.id);
    // The stored recipient, never only the address typed into the form
    await sendSammelLinkMail(order.email, campaign, url);
  } catch (error: unknown) {
    context.error('Sending Sammelbestellung link failed', error);
    // Do not overwrite concurrent member/staff edits while clearing a failed mail reservation.
    const current = await getSammelOrder(order.id);
    if (current?.linkSentAt === now.toISOString()) {
      try {
        await updateSammelOrder(order.id, { linkSentAt: order.linkSentAt || null }, current.etag);
      } catch (restoreError: unknown) {
        context.error('Restoring mail cooldown failed', restoreError);
      }
    }
    return errorResponse(
      502,
      'MAIL_FAILED',
      'Die E-Mail konnte nicht versendet werden. Bitte versuche es später erneut.'
    );
  }
  return accepted;
});

/** Returns one token-authorized order and its current editing eligibility. */
export const SammelOrderLookup = sammelHandler(async (request) => {
  const body = await readJsonBody(request);
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!verifySammelToken('order', id, body?.token)) return INVALID_LINK;
  const order = await getSammelOrder(id);
  const campaign = order ? await getSammelCampaign(order.campaignId) : undefined;
  if (!order || !campaign) return INVALID_LINK;
  return {
    jsonBody: {
      campaign,
      order: publicSammelOrder(order),
      canEdit: canEditSammelOrder(campaign, order),
    },
  };
});

/** Provides bounded product suggestions only for an editable token-authorized order. */
export const SammelProductLookup = sammelHandler(async (request, context) => {
  const body = await readJsonBody(request);
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!verifySammelToken('order', id, body?.token)) return INVALID_LINK;
  const order = await getSammelOrder(id);
  const campaign = order ? await getSammelCampaign(order.campaignId) : undefined;
  if (!order || !campaign) return INVALID_LINK;
  if (!canEditSammelOrder(campaign, order)) return CLOSED;
  const url = sammelProductReference(body?.reference);
  if (getSammelStammProdukt(url)) return { jsonBody: await getSammelProduct(url) };
  const now = Date.now();
  for (const [key, value] of productLookups) if (value.expiresAt <= now) productLookups.delete(key);
  const quota = productLookups.get(id) ?? { count: 0, expiresAt: now + 60_000 };
  // Allow the 30 catalog previews, up to 40 order rows and a few manual retries per minute.
  if (quota.count >= 80 || (!productLookups.has(id) && productLookups.size >= 1000))
    return errorResponse(
      429,
      'LOOKUP_LIMIT',
      'Bitte warte eine Minute, bevor du weitere Produktdaten lädst.'
    );
  quota.count++;
  productLookups.set(id, quota);
  try {
    return { jsonBody: await getSammelProduct(url) };
  } catch (error: unknown) {
    context.error('Shop product lookup failed', error);
    return errorResponse(
      502,
      'PRODUCT_UNAVAILABLE',
      'Die Produktdaten konnten nicht geladen werden. Du kannst den Artikel weiterhin selbst eintragen.'
    );
  }
});

/** Saves a version-checked member order before attempting its confirmation email. */
export const SammelOrderSave = sammelHandler(async (request, context) => {
  const body = await readJsonBody(request);
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!verifySammelToken('order', id, body?.token)) return INVALID_LINK;
  const order = await getSammelOrder(id);
  const campaign = order ? await getSammelCampaign(order.campaignId) : undefined;
  if (!body || !order || !campaign) return INVALID_LINK;
  if (!canEditSammelOrder(campaign, order)) return CLOSED;
  const versionError = requireSammelVersion(body.etag, order.etag);
  if (versionError) return versionError;
  const items = validateSammelItems(body.items).map((item) => {
    delete item.excluded;
    return item;
  });
  // Members cannot forge exclusions or remove/alter an item excluded by staff.
  const used = new Set<number>();
  for (const original of order.items.filter((item) => item.excluded)) {
    const { excluded, ...identity } = original;
    const index = items.findIndex(
      (item, index) => !used.has(index) && JSON.stringify(item) === JSON.stringify(identity)
    );
    if (index < 0)
      return errorResponse(
        409,
        'EXCLUDED_ITEM_CHANGED',
        'Ausgeschlossene Artikel müssen unverändert erhalten bleiben. Bitte lade die Bestellung neu.'
      );
    used.add(index);
    Object.assign(items[index], { excluded });
  }
  const name = text(body.name, 'name', 200);
  const notes = text(body.notes, 'notes', 2000, true);
  // Email, prices, payment and processing status are deliberately not member-writable.
  await updateSammelOrder(
    order.id,
    { name, items, notes, submitted: true, totalCents: null, paid: false },
    order.etag
  );
  try {
    await sendSammelSavedMail(
      campaign,
      {
        ...publicSammelOrder(order),
        name,
        items,
        notes,
        submitted: true,
        totalCents: null,
        paid: false,
      },
      sammelUrl(getSiteUrl(request), 'order', order.id),
      !order.submitted
    );
    return { status: 200, jsonBody: { confirmationMailSent: true } };
  } catch (error: unknown) {
    context.error('Sending Sammelbestellung confirmation failed after saving', error);
    return { status: 200, jsonBody: { confirmationMailSent: false } };
  }
});

// Sammelbestellungen: shared invitation and private order links; staff writes require Entra ID.
app.http('sammelCampaignLookup', {
  route: 'sammelbestellungen/campaign',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: SammelCampaignLookup,
});

app.http('sammelRequestLink', {
  route: 'sammelbestellungen/request-link',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: SammelRequestLink,
});

app.http('sammelOrderLookup', {
  route: 'sammelbestellungen/order',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: SammelOrderLookup,
});

app.http('sammelOrderSave', {
  route: 'sammelbestellungen/order',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: SammelOrderSave,
});

app.http('sammelProductLookup', {
  route: 'sammelbestellungen/product',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: SammelProductLookup,
});
