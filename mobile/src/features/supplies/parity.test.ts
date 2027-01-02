import { describe, expect, test } from 'bun:test';
import type { PlanungAnsicht } from 'api/lib/essen-planung-model';
import type { SammelPaymentView } from 'api/lib/sammelbestellung-payment-model';
import { paymentCapabilities } from './order-payment';
import { participantInput } from './plan-people';
import { planningTemplates } from './steuerung';

const participantView: Pick<PlanungAnsicht, 'gruppen' | 'tage'> = {
  gruppen: [{ id: 1, etag: 'a', position: 1, name: 'Wölflinge', faktor: 0.7 }],
  tage: [
    {
      id: 1,
      etag: 'b',
      datum: '2027-01-02',
      nummer: 1,
      mahlzeiten: [
        {
          id: 1,
          etag: 'c',
          name: 'Frühstück',
          kennung: '1_1',
          position: 1,
          einplanungen: [],
          ohneGruppen: [],
        },
        {
          id: 2,
          etag: 'd',
          name: 'Abendessen',
          kennung: '1_2',
          position: 2,
          einplanungen: [],
          ohneGruppen: [],
        },
      ],
    },
  ],
};

const payment: SammelPaymentView = {
  order: {
    id: 'order',
    campaignId: 'campaign',
    etag: '"2"',
    name: 'Beispiel',
    email: 'example@example.com',
    items: [],
    notes: '',
    submitted: true,
    status: 'Bestellt',
    paid: false,
    delivered: false,
    totalCents: 500,
  },
  record: {
    version: 1,
    assignment: {
      confirmedAt: '',
      confirmedBy: { id: 'staff', name: 'Leitung' },
      reason: '',
      person: { id: 'per_1', name: 'Beispiel', emails: [], matchesEmail: true },
    },
    operation: null,
    dispatch: null,
    settlement: null,
  },
  campaignArchived: false,
  creationEnabled: true,
  events: [],
};

describe('Native Essensplanung', () => {
  test('templates accept decimal commas and require distinct names', () => {
    expect(
      planningTemplates({
        vorlageGruppen: 'Wölflinge | 0,7\nLeitende | 1,2',
        vorlageMahlzeiten: 'Frühstück\nAbendessen',
      })
    ).toEqual({
      vorlageGruppen: [
        { name: 'Wölflinge', faktor: 0.7 },
        { name: 'Leitende', faktor: 1.2 },
      ],
      vorlageMahlzeiten: ['Frühstück', 'Abendessen'],
    });
    expect(() =>
      planningTemplates({
        vorlageGruppen: 'Wölflinge | 0,7',
        vorlageMahlzeiten: 'Frühstück\nfrühstück',
      })
    ).toThrow('nur einmal');
  });

  test('participant forms preserve meal boundaries and collect selected allergens', () => {
    const values = {
      gruppe: '1',
      ernaehrung: 'vegan',
      anzahl: '4',
      von: '1',
      bis: '2',
      'allergen-3': 'yes',
    };
    const allergens = [{ id: 3, name: 'Nüsse', schluessel: 'nuts' }];
    expect(participantInput(participantView, allergens, values)).toEqual({
      gruppeId: 1,
      ernaehrung: 'vegan',
      anzahl: 4,
      unvertraeglichkeiten: [3],
      vonMahlzeitId: 1,
      bisMahlzeitId: 2,
      hinweis: '',
    });
    expect(() =>
      participantInput(participantView, allergens, { ...values, von: '2', bis: '1' })
    ).toThrow('Zeitraum');
  });
});

describe('Native CampFlow payment', () => {
  test('paid or archived orders cannot create new contributions', () => {
    expect(paymentCapabilities(payment).create).toBe(true);
    expect(paymentCapabilities({ ...payment, campaignArchived: true }).create).toBe(false);
    const paid = paymentCapabilities({ ...payment, order: { ...payment.order, paid: true } });
    expect(paid.create).toBe(false);
    expect(paid.preview).toBe(true);
  });

  test('uncertain attempts offer reconciliation without a new contribution', () => {
    if (!payment.record) throw new Error('Test payment must have an assignment.');
    expect(
      paymentCapabilities({
        ...payment,
        record: {
          ...payment.record,
          operation: {
            key: 'operation',
            hash: 'hash',
            state: 'uncertain',
            startedAt: '',
            attemptedAt: '',
            contribution: null,
            errorCategory: null,
            snapshot: {
              personId: 'per_1',
              amount: 500,
              description: 'Bestellung',
              orderId: 'order',
              campaignId: 'campaign',
              revision: '2',
            },
          },
        },
      })
    ).toEqual({ assign: false, preview: true, create: false, dispatch: false });
  });
});
