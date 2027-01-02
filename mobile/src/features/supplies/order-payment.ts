import type {
  SammelBillingPerson,
  SammelPaymentEvent,
  SammelPaymentPreview,
  SammelPaymentView,
} from 'api/lib/sammelbestellung-payment-model';
import { request } from '../../connection/api';
import type { Action, Section } from '../model';
import { dateTime, stringValue } from './fields';

const base = '/api/intern/pflege/sammelbestellungen/orders';
const eventLabels: Record<SammelPaymentEvent['action'], string> = {
  assigned: 'Person bestätigt',
  prepared: 'Beitrag vorbereitet',
  attempted: 'Erstellung versucht',
  created: 'Beitrag angelegt',
  uncertain: 'Ergebnis unklar',
  adopted: 'Beitrag zugeordnet',
  dispatched: 'Versand bestätigt',
  settled: 'Zahlung aktualisiert',
};

function paymentPath(id: string): string {
  return `${base}/${encodeURIComponent(id)}/payment`;
}

export function paymentCapabilities(view: SammelPaymentView): {
  assign: boolean;
  preview: boolean;
  create: boolean;
  dispatch: boolean;
} {
  const operation = view.record?.operation;
  const { order } = view;
  const assign =
    !operation && !view.campaignArchived && order.submitted && order.status !== 'Storniert';
  const prepared =
    Boolean(view.record) &&
    assign &&
    order.totalCents !== null &&
    order.totalCents > 0 &&
    ['Bestellt', 'Eingetroffen'].includes(order.status);
  return {
    assign,
    preview: operation ? operation.state !== 'created' : prepared,
    create:
      view.creationEnabled &&
      !view.campaignArchived &&
      !order.paid &&
      (operation ? operation.state === 'prepared' : prepared),
    dispatch: operation?.state === 'created' && !view.record?.dispatch,
  };
}

async function paymentWrite(path: string, etag: string, input: object): Promise<void> {
  await request(path, {
    method: 'POST',
    signal: AbortSignal.timeout(60_000),
    body: { ...input, etag, confirmed: true },
  });
}

async function billingPerson(id: string): Promise<Section> {
  const path = paymentPath(id);
  const view = await request<SammelPaymentView>(path);
  if (!paymentCapabilities(view).assign) return orderPayment(id);
  const persons = await request<SammelBillingPerson[]>(`${path}/persons`);
  const actions = (person: SammelBillingPerson): Action[] => [
    {
      label: 'Person bestätigen',
      confirm: `„${person.name}“ dieser Bestellung zuordnen?`,
      fields: [
        {
          key: 'reason',
          label: 'Begründung bei abweichender E-Mail-Adresse',
          required: !person.matchesEmail,
          initial:
            person.id === view.record?.assignment.person.id
              ? view.record.assignment.reason
              : undefined,
        },
      ],
      async run(values) {
        await paymentWrite(path, view.order.etag, {
          action: 'assign',
          personId: person.id,
          reason: stringValue(values.reason, 1000, 'Begründung', !person.matchesEmail),
        });
        return 'Person zugeordnet.';
      },
    },
  ];
  return {
    title: 'CampFlow-Person auswählen',
    empty: 'Keine CampFlow-Personen gefunden.',
    rows: persons
      .toSorted((a, b) => Number(b.matchesEmail) - Number(a.matchesEmail))
      .map((person) => ({
        title: person.name,
        subtitle: person.emails.join(' · '),
        detail: person.matchesEmail ? 'E-Mail stimmt überein' : undefined,
        actions: actions(person),
      })),
  };
}

async function reviewPayment(id: string): Promise<Section> {
  const path = paymentPath(id);
  const view = await request<SammelPaymentView>(path);
  const capabilities = paymentCapabilities(view);
  if (!capabilities.preview) return orderPayment(id);
  const { snapshot, personName, etag, hash } = await request<SammelPaymentPreview>(path, {
    method: 'POST',
    body: { action: 'preview', etag: view.order.etag },
  });
  const actions: Action[] = [
    {
      label: 'Vorhandenen Beitrag zuordnen',
      confirm: 'Ist der Beitrag geprüft und jeder frühere Erstellungsversuch sicher beendet?',
      fields: [
        { key: 'feeId', label: 'CampFlow-Beitrags-ID (fee_…)', required: true },
        { key: 'reference', label: 'Zahlungsreferenz', required: true },
        { key: 'evidence', label: 'Prüfnachweis', required: true, multiline: true },
      ],
      async run(values) {
        const feeId = stringValue(values.feeId, 255, 'Beitrags-ID', true);
        if (!/^fee_[A-Za-z0-9]+$/.test(feeId))
          throw new Error('Bitte die CampFlow-Beitrags-ID eingeben.');
        await paymentWrite(path, etag, {
          action: 'adopt',
          hash,
          feeId,
          executionEnded: true,
          reference: stringValue(values.reference, 100, 'Zahlungsreferenz', true),
          evidence: stringValue(values.evidence, 1000, 'Prüfnachweis', true),
        });
        return 'Beitrag zugeordnet.';
      },
    },
  ];
  if (capabilities.create)
    actions.unshift({
      label: 'Beitrag in CampFlow anlegen',
      confirm:
        'Sind Person und Betrag geprüft und gibt es für diese Bestellung noch keinen Beitrag?',
      async run() {
        await paymentWrite(path, etag, { action: 'create', hash });
        return 'Beitrag angelegt.';
      },
    });
  return {
    title: 'Beitrag prüfen',
    rows: [
      { title: 'Person', subtitle: personName },
      {
        title: 'Betrag',
        subtitle: (snapshot.amount / 100).toLocaleString('de-DE', {
          style: 'currency',
          currency: 'EUR',
        }),
      },
      { title: 'Beschreibung', subtitle: snapshot.description },
      ...(snapshot.attachedExpense
        ? [
            { title: 'Kostenstelle', subtitle: snapshot.attachedExpense.costunitName },
            { title: 'Kategorie', subtitle: snapshot.attachedExpense.categoryName },
          ]
        : []),
    ],
    actions,
  };
}

export async function orderPayment(id: string): Promise<Section> {
  const path = paymentPath(id);
  const view = await request<SammelPaymentView>(path);
  const { record, events } = view;
  const operation = record?.operation;
  const capabilities = paymentCapabilities(view);
  const state = operation?.state;
  return {
    title: 'Bezahlung verwalten',
    description:
      state === 'attempted' || state === 'uncertain'
        ? 'Ergebnis unklar. Prüfe in CampFlow, ob ein Beitrag entstanden ist.'
        : state === 'created'
          ? 'Beitrag angelegt'
          : state === 'prepared'
            ? 'Beitrag vorbereitet'
            : 'Noch kein Beitrag angelegt',
    rows: [
      ...(record ? [{ title: 'CampFlow-Person', subtitle: record.assignment.person.name }] : []),
      ...(operation?.contribution
        ? [{ title: 'Zahlungsreferenz', subtitle: operation.contribution.reference }]
        : []),
      ...(record?.dispatch
        ? [{ title: 'Versand bestätigt', subtitle: dateTime(record.dispatch.confirmedAt) }]
        : []),
      ...(capabilities.assign
        ? [{ title: 'CampFlow-Person auswählen', open: () => billingPerson(id) }]
        : []),
      ...(capabilities.preview ? [{ title: 'Beitrag prüfen', open: () => reviewPayment(id) }] : []),
      ...(events.length
        ? [
            {
              title: 'Zahlungsverlauf',
              open: async () => ({
                title: 'Zahlungsverlauf',
                rows: events.map((event) => ({
                  title: eventLabels[event.action],
                  subtitle: [dateTime(event.at), event.actor.name, event.evidence]
                    .filter(Boolean)
                    .join(' · '),
                })),
              }),
            },
          ]
        : []),
    ],
    actions: capabilities.dispatch
      ? [
          {
            label: 'Versand bestätigen',
            confirm: 'Wurde die Zahlungsaufforderung in CampFlow nachweislich verschickt?',
            fields: [
              { key: 'evidence', label: 'Versandnachweis', required: true, multiline: true },
            ],
            async run(values) {
              await paymentWrite(path, view.order.etag, {
                action: 'dispatched',
                evidence: stringValue(values.evidence, 1000, 'Versandnachweis', true),
              });
              return 'Versand bestätigt.';
            },
          },
        ]
      : [],
  };
}
