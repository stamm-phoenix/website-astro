import { app } from '@azure/functions';
import { ok, NOT_FOUND } from '../lib/pflege-api';
import { validateSammelPaymentInput } from '../lib/validation/sammel-payment';
import { CampflowError } from '../lib/campflow';
import { campflowErrorResponse } from '../lib/campflow-api';
import { errorResponse, readJsonBody } from '../lib/response-utils';
import { getSammelOrder, getSammelOrderCampaign } from '../lib/sammelbestellung-list';
import { requireSammelVersion, sammelStaffHandler } from './sammelbestellungen';
import {
  SammelPaymentError,
  sammelPaymentView,
  sammelBillingPersons,
  assignSammelBillingPerson,
  sammelBillingPreview,
  createSammelContribution,
  adoptSammelContribution,
  confirmSammelPaymentDispatch,
} from '../lib/sammelbestellung-payments';

/** Staff authentication happens in staffHandler before any provider or order read. */
export const SammelStaffPayment = sammelStaffHandler(
  'sammelbestellungen-zahlung',
  async (request, context, principal) => {
    // The browser gives up after 60 seconds and the result of a payment must reach it, so the
    // request keeps a wide margin.
    const deadline = Date.now() + 40_000;
    try {
      const [order, campaign] = await Promise.all([
        getSammelOrder(request.params.id),
        getSammelOrderCampaign(request.params.id),
      ]);
      if (!order || !campaign) return NOT_FOUND;
      if (request.method === 'GET') return ok(sammelPaymentView(order, campaign));
      const input = validateSammelPaymentInput(await readJsonBody(request));
      const conflict = requireSammelVersion(input.etag, order.etag);
      if (conflict) return conflict;
      if (input.action === 'preview') {
        // An unresolved operation keeps its original snapshot, including after campaign archival.
        const operation = order.paymentRecord?.operation;
        if (operation)
          return ok({
            etag: order.etag,
            snapshot: operation.snapshot,
            hash: operation.hash,
            personName: order.paymentRecord!.assignment.person.name,
          });
        return ok(sammelBillingPreview(order, campaign, true));
      }
      switch (input.action) {
        case 'assign':
          await assignSammelBillingPerson(order, campaign, input.personId, input.reason, principal);
          break;
        case 'create':
          await createSammelContribution(order, campaign, input.hash, principal, { deadline });
          break;
        case 'adopt':
          await adoptSammelContribution(
            order,
            campaign,
            input.hash,
            { id: input.feeId, reference: input.reference },
            input.evidence,
            principal
          );
          break;
        case 'dispatched':
          await confirmSammelPaymentDispatch(order, input.evidence, principal);
          break;
      }
      const updated = await getSammelOrder(order.id);
      if (!updated) return NOT_FOUND;
      return ok(sammelPaymentView(updated, campaign));
    } catch (error: unknown) {
      if (error instanceof SammelPaymentError) {
        context.log(
          `[sammelbestellungen-zahlung] ${principal.userId} ${request.params.id} ${error.code}`
        );
        return errorResponse(error.status, error.code, error.message);
      }
      if (error instanceof CampflowError) return campflowErrorResponse(error);
      throw error;
    }
  }
);

export const SammelStaffPaymentPersons = sammelStaffHandler(
  'sammelbestellungen-personen',
  async (request) => {
    const order = await getSammelOrder(request.params.id);
    if (!order) return NOT_FOUND;
    try {
      return ok(await sammelBillingPersons(order));
    } catch (error: unknown) {
      if (error instanceof CampflowError) return campflowErrorResponse(error);
      throw error;
    }
  }
);

app.http('sammelStaffPayment', {
  route: 'intern/pflege/sammelbestellungen/orders/{id}/payment',
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  handler: SammelStaffPayment,
});

app.http('sammelStaffPaymentPersons', {
  route: 'intern/pflege/sammelbestellungen/orders/{id}/payment/persons',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: SammelStaffPaymentPersons,
});
