/** Payment of a Sammelbestellung through CampFlow, answered from memory in the demo API. */
import type {
  SammelBillingPerson,
  SammelPaymentEvent,
  SammelPaymentRecord,
  SammelPaymentView,
} from '../../api/lib/sammelbestellung-payment-model';
import { validateSammelPaymentInput } from '../../api/lib/validation/sammel-payment';
import { campaigns, orders, touchOrder } from './mock-data/sammel';
import { fingerprint } from './mock-data/util';
import { error, json, notFound, route } from './mockCore';
import type { MockResult } from './mockCore';

const ACTOR = { id: 'mock-0f3c2a7e9b1d4c58', name: 'Demo Leitung' };
const records = new Map<string, SammelPaymentRecord>();
const events = new Map<string, SammelPaymentEvent[]>();

function persons(email: string, name: string): SammelBillingPerson[] {
  return [
    { id: 'per_Demo1', name, emails: [email], matchesEmail: true },
    { id: 'per_Demo2', name: 'Rita Sommer', emails: ['rita@example.org'], matchesEmail: false },
  ];
}

function log(orderId: string, action: SammelPaymentEvent['action'], evidence = ''): void {
  const list = events.get(orderId) ?? [];
  list.push({ at: new Date().toISOString(), actor: ACTOR, action, operationKey: null, evidence });
  events.set(orderId, list);
}

const PAYMENT = '/api/intern/pflege/sammelbestellungen/orders/:id/payment';

route('GET', `${PAYMENT}/persons`, (req) => {
  const order = orders.find((o) => o.id === req.params.id);
  return order ? json(persons(order.email, order.name)) : notFound();
});

route(['GET', 'POST'], PAYMENT, (req) => {
  const order = orders.find((o) => o.id === req.params.id);
  const campaign = campaigns.find((c) => c.id === order?.campaignId);
  if (!order || !campaign) return notFound();
  const view = (): MockResult => {
    const record = records.get(order.id) ?? null;
    const body: SammelPaymentView = {
      campaignArchived: campaign.archived,
      order,
      record,
      events: events.get(order.id) ?? [],
      creationEnabled: true,
    };
    return json(body);
  };
  if (req.method === 'GET') return view();
  const input = validateSammelPaymentInput(req.json);
  if (input.etag !== order.etag)
    return error(409, 'CONFLICT', 'Die Bestellung wurde geändert. Bitte neu laden.');
  const record = records.get(order.id);
  if (input.action === 'assign') {
    const person = persons(order.email, order.name).find((p) => p.id === input.personId);
    if (!person)
      return error(400, 'INVALID', 'Bitte neu auswählen.', { personId: 'Bitte neu auswählen.' });
    records.set(order.id, {
      version: 1,
      assignment: {
        person,
        reason: input.reason,
        confirmedBy: ACTOR,
        confirmedAt: new Date().toISOString(),
      },
      operation: null,
      dispatch: null,
      settlement: null,
    });
    log(order.id, 'assigned', input.reason);
    return view();
  }
  if (!record || order.totalCents === null)
    return error(400, 'INVALID', 'Bitte zuerst eine Person bestätigen.', {
      form: 'Bitte zuerst eine Person bestätigen.',
    });
  const snapshot = {
    personId: record.assignment.person.id,
    amount: order.totalCents,
    description: `Sammelbestellung ${campaign.title} · Bestellung ${order.id}`,
    orderId: order.id,
    campaignId: campaign.id,
    revision: fingerprint(order.etag).repeat(4),
    attachedExpense: { costunitName: campaign.title, categoryName: 'Bestellungen' },
  };
  const hash = fingerprint(JSON.stringify(snapshot)).repeat(4);
  if (input.action === 'preview')
    return json({ etag: order.etag, snapshot, hash, personName: record.assignment.person.name });
  if (input.action === 'dispatched' && record.operation) {
    record.dispatch = {
      method: 'campflow_dashboard',
      confirmedAt: new Date().toISOString(),
      actor: ACTOR,
    };
    log(order.id, 'dispatched', input.evidence);
  } else if (input.action === 'create' || input.action === 'adopt') {
    record.operation = {
      key: `mock-${order.id}`,
      hash,
      snapshot,
      state: 'created',
      startedAt: new Date().toISOString(),
      attemptedAt: new Date().toISOString(),
      contribution: {
        id: input.feeId || 'fee_Demo1',
        reference: input.reference || `SB-${order.id}`,
      },
      errorCategory: null,
    };
    log(order.id, input.action === 'create' ? 'created' : 'adopted', input.evidence);
  }
  // Like the real list: an order with a payment operation shows the reference and is locked
  if (record.operation)
    order.payment = {
      locked: true,
      state: record.operation.state,
      reference: record.operation.contribution?.reference ?? null,
      requestSentAt: record.dispatch?.confirmedAt ?? null,
      paymentMarkedAt: record.settlement?.markedAt ?? null,
    };
  touchOrder(order);
  return view();
});
