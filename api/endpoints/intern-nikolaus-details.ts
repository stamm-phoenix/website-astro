import { randomBytes } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { ClientPrincipal } from '../lib/staff-auth';
import { getPrincipalFirstName } from '../lib/staff-auth';
import {
  BookingEmailExistsError,
  getBooking,
  restorePreviousToken,
  updateBookingDetails,
} from '../lib/nikolaus-bookings';
import { dateToLocalParts, findNikolausSlot } from '../lib/nikolaus-config';
import { getNikolausSettings } from '../lib/nikolaus-settings';
import { getPublicStatus, toStaffBooking } from '../lib/nikolaus-api';
import { validateNikolausDetails } from '../lib/nikolaus-validation';
import {
  STAFF_DETAILS_ERRORS,
  describeDetailChanges,
  emailChanged,
  toStaffDetailsErrors,
} from '../lib/nikolaus-details-model';
import { getManageUrl, sendEmailChangedNotice } from '../lib/nikolaus-mails';
import { hashToken } from '../lib/nikolaus-token';
import { getSiteUrl } from '../lib/site-url';
import { sendStaffDetailsChangedMail } from '../lib/nikolaus-staff-details-mail';
import { ValidationError } from '../lib/validation/errors';
import { sanitizeRichTextWithLength } from '../lib/validation/rich-text';
import { CONFLICT, NOT_FOUND, ok } from '../lib/pflege-api';
import { errorResponse, readJsonBody } from '../lib/response-utils';
import { staffHandler } from '../lib/handler';
import { nikolausGate } from '../lib/nikolaus-staff';

const MAX_MESSAGE_LENGTH = 5000;

/**
 * POST: changes the details of a booking on behalf of the team, as the family can on its
 * management page, and informs the family by mail. Unlike families, staff may change them after
 * the change deadline and while the booking form is inactive. Slot, status, token, internal tags
 * and the Dispo stay as they are; the address is located again if it changed.
 *
 * Body: `{ etag, details, message }`. Answers with the saved booking and whether the mails went
 * out (`noticeSent` is `null` unless the e-mail address changed).
 */
export const NikolausDetailsEndpoint = staffHandler(
  'nikolaus-angaben',
  async (request: HttpRequest, context: InvocationContext, principal: ClientPrincipal) => {
    const id = request.params.id ?? '';
    if (!/^\d+$/.test(id)) return NOT_FOUND;

    const body = await readJsonBody(request);
    const message = sanitizeRichTextWithLength(
      typeof body?.message === 'string' ? body.message : ''
    );
    if (message.textLength > MAX_MESSAGE_LENGTH) {
      throw new ValidationError({
        message: `Die Erklärung darf höchstens ${MAX_MESSAGE_LENGTH} Zeichen lang sein.`,
      });
    }

    const input =
      body?.details && typeof body.details === 'object' && !Array.isArray(body.details)
        ? (body.details as Record<string, unknown>)
        : {};
    const { details, errors } = validateNikolausDetails(input);
    if (!details) {
      const fields = toStaffDetailsErrors(errors);
      throw new ValidationError(
        Object.keys(fields).length > 0 ? fields : { familyName: STAFF_DETAILS_ERRORS.familyName }
      );
    }

    const booking = await getBooking(id);
    if (!booking) return NOT_FOUND;
    // The view was loaded before the family or someone else changed this booking
    if (typeof body?.etag !== 'string' || !body.etag || body.etag === '*') return CONFLICT;
    if (booking.etag !== body.etag) return CONFLICT;

    const status = getPublicStatus(booking);
    if (status !== 'pending' && status !== 'confirmed') {
      return errorResponse(
        400,
        'NOT_ACTIVE',
        'Nur bestätigte oder ausstehende Buchungen können geändert werden.'
      );
    }
    if (booking.slotKey.slice(0, 10) < dateToLocalParts(new Date()).date) {
      return errorResponse(
        400,
        'VISIT_OVER',
        'Der Besuchstag ist vorbei. Die Angaben lassen sich nicht mehr ändern.'
      );
    }

    const changes = describeDetailChanges(booking, details);
    if (changes.length === 0) {
      return errorResponse(400, 'UNCHANGED', 'Du hast nichts geändert.');
    }

    // A new e-mail address gets a new link: whoever reads the old mailbox (often a mistyped
    // address) must not keep access to the booking
    const previousEmail = emailChanged(booking, details) ? booking.email : undefined;
    const token = previousEmail ? randomBytes(32).toString('base64url') : undefined;

    let updated;
    try {
      updated = await updateBookingDetails(
        booking,
        details,
        new Date(),
        token ? hashToken(token) : undefined
      );
    } catch (error: unknown) {
      // Another booking took the address between the form and the save
      if (error instanceof BookingEmailExistsError) {
        throw new ValidationError({
          email: 'Für diese E-Mail-Adresse gibt es schon einen anderen Termin.',
        });
      }
      throw error;
    }
    context.log(
      `[nikolaus] booking ${booking.id} details changed by ${principal.userDetails}: ${changes
        .map((change) => change.label)
        .join(', ')}`
    );

    const config = await getNikolausSettings();
    const senderName = getPrincipalFirstName(principal);

    let mailSent = true;
    try {
      await sendStaffDetailsChangedMail({
        details: updated,
        slot: findNikolausSlot(updated.slotKey, config) ?? updated.slotKey,
        changes,
        manageUrl: token ? getManageUrl(getSiteUrl(request), token) : undefined,
        reservedUntil: getPublicStatus(updated) === 'pending' ? updated.reservedUntil : undefined,
        messageHtml: message.textLength > 0 ? message.html : undefined,
        senderName,
      });
    } catch (error: unknown) {
      // The change is saved anyway; the team has to inform the family themselves
      mailSent = false;
      context.warn('Sending Nikolaus details changed mail failed', error);
    }

    // The new link existed only in the mail that failed: the previous link works again, so the
    // family is not left without any, and the cooldown of a link request is lifted
    let linkRestored: boolean | null = null;
    if (token && !mailSent) {
      try {
        await restorePreviousToken(booking, token);
        linkRestored = (await getBooking(booking.id))?.tokenHash === booking.tokenHash;
      } catch (error: unknown) {
        linkRestored = false;
        context.warn('Restoring the previous Nikolaus link failed', error);
      }
    }
    const linkReplaced = token !== undefined && linkRestored !== true;

    // The previous address learns that the mails now go elsewhere
    let noticeSent: boolean | null = null;
    if (previousEmail) {
      noticeSent = true;
      try {
        await sendEmailChangedNotice(
          previousEmail,
          updated.email,
          updated.familyName,
          true,
          linkReplaced
        );
      } catch (error: unknown) {
        noticeSent = false;
        context.warn('Sending Nikolaus email changed notice failed', error);
      }
    }

    const saved = linkRestored ? ((await getBooking(booking.id)) ?? updated) : updated;
    return ok({
      booking: toStaffBooking(saved, new Date()),
      mailSent,
      noticeSent,
      linkRestored,
    });
  },
  { gate: nikolausGate }
);

export default NikolausDetailsEndpoint;

app.http('internNikolausDetails', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'intern/nikolaus/bookings/{id}/details',
  handler: NikolausDetailsEndpoint,
});
