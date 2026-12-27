import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isErledigt, sammlungenStaende, sammlungZahlen, summen } from '../src/lib/beitraege';
import { beitraegeListePdf, sammlungenPdf } from '../src/lib/beitraegePdf';
import type { Beitrag, BeitragSammlung } from '../../api/lib/beitraege-model';

/** The report with plain spaces, as Intl puts a no-break space before the €. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value).replaceAll('\u00a0', ' ')) as T;
}

const LOADED = '2026-10-29T09:30:00Z';

function fee(id: string, extra: Partial<Beitrag> = {}): Beitrag {
  return {
    id,
    reference: `BEI-${id}`,
    description: 'Sommerlager',
    batchId: 's1',
    costUnit: { id: 'k1', name: 'Lager' },
    category: null,
    payer: `Person ${id}`,
    payerId: null,
    paymentMethod: null,
    date: '2026-05-01',
    amountCent: 10000,
    dueCent: 10000,
    paidCent: 0,
    openCent: 10000,
    status: 'unpaid',
    paidAt: null,
    ...extra,
  };
}

const fees = [
  fee('1', { paidCent: 10000, openCent: 0, status: 'paid', paidAt: '2026-05-10' }),
  fee('2', { paidCent: 4000, openCent: 6000, status: 'partial', paidAt: '2026-05-11' }),
  fee('3', { paidCent: 12000, openCent: -2000, status: 'refund', paidAt: '2026-05-12' }),
  fee('4', { dueCent: 0, openCent: 0, status: 'cancelled', batchId: 's2' }),
];

describe('beitraegeListePdf', () => {
  test('lists each Beitrag with its amounts and sums them in the foot', () => {
    const report = plain(
      beitraegeListePdf({
        title: 'Sommerlager',
        fees,
        filter: 'alle',
        kostenstelle: '',
        search: '',
        loadedAt: LOADED,
      })
    );
    assert.equal(report.title, 'Beiträge – Sommerlager');
    assert.equal(report.landscape, true);
    assert.deepEqual(report.notes, []);
    const table = report.sections[0];
    assert.deepEqual(table.rows?.[1], [
      'Person 2',
      'Lager · Sommerlager\nVerwendungszweck BEI-2',
      '11.05.2026',
      '100,00 €',
      '40,00 €',
      '60,00 €',
      '',
      'Teilweise bezahlt',
    ]);
    assert.deepEqual(table.rows?.[2].slice(5), ['', '20,00 €', 'Zu viel bezahlt']);
    assert.equal(table.rows?.[3][7], 'Storniert (100,00 €)');
    assert.deepEqual(table.foot, [
      ['Summe', '4 Beiträge', '', '300,00 €', '260,00 €', '60,00 €', '20,00 €', ''],
    ]);
    assert.equal(report.fileName, 'Beiträge Sommerlager.pdf');
  });

  test('names the filters', () => {
    const report = plain(
      beitraegeListePdf({
        title: 'Alle Beiträge',
        fees: [fees[1]],
        filter: 'offen',
        kostenstelle: 'Lager',
        search: ' Person ',
        loadedAt: LOADED,
      })
    );
    assert.equal(report.title, 'Alle Beiträge');
    assert.deepEqual(report.notes, [
      'Zahlungsstand: Noch offen · Kostenstelle: Lager · Suche: „Person“',
    ]);
    assert.match(report.subtitle, /^1 Beitrag · Stand aus CampFlow: /);
    assert.equal(report.fileName, 'Beiträge.pdf');
  });
});

function batch(id: string, extra: Partial<BeitragSammlung> = {}): BeitragSammlung {
  return {
    id,
    name: `Sammlung ${id}`,
    type: 'event',
    eventId: null,
    feeCount: 0,
    settledCount: 0,
    totalCent: 0,
    openCent: 0,
    refundCent: 0,
    ...extra,
  };
}

describe('sammlungenPdf', () => {
  test('shows how far each Sammlung is paid and the totals', () => {
    const batches = [
      batch('s2', { feeCount: 1 }),
      batch('s1', { feeCount: 3, totalCent: 30000, openCent: 6000, refundCent: 2000 }),
      batch('empty'),
    ];
    const report = plain(
      sammlungenPdf({
        batches,
        staende: sammlungenStaende(batches, fees),
        search: ' Sammlung ',
        hideDone: true,
        loadedAt: LOADED,
      })
    );
    assert.deepEqual(report.sections, [
      {
        columns: [
          'Sammlung',
          'Beiträge',
          'Storniert',
          'Bezahlt',
          'Summe',
          'Offen',
          'Zu erstatten',
          'Stand',
        ],
        rows: [
          ['Sammlung s2', '1', '1', '–', '0,00 €', '', '', 'Erledigt'],
          ['Sammlung s1', '3', '', '2 von 3 (66 %)', '300,00 €', '60,00 €', '20,00 €', ''],
          ['Sammlung empty', '0', '', '–', '0,00 €', '', '', 'Erledigt'],
        ],
        foot: [['Summe', '4', '1', '2 von 3 (66 %)', '300,00 €', '60,00 €', '20,00 €', '']],
        alignRight: [1, 2, 3, 4, 5, 6],
        widths: { 1: 20, 2: 20, 3: 34, 4: 26, 5: 26, 6: 26, 7: 22 },
      },
    ]);
    assert.deepEqual(report.notes, ['Suche: „Sammlung“ · Ohne erledigte Sammlungen']);
    assert.match(report.subtitle, /^3 Sammlungen · /);
  });

  test('matches the previous per-batch scan on tiny and large datasets', () => {
    const statuses: Beitrag['status'][] = ['paid', 'unpaid', 'partial', 'refund', 'cancelled'];
    let seed = 20261227;
    const pick = (limit: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) % limit;
    };

    for (const [batchCount, feeCount] of [
      [0, 0],
      [0, 2],
      [1, 5],
      [12, 72],
      [500, 50000],
    ]) {
      const batches = Array.from({ length: batchCount }, (_, index) =>
        batch(index === 0 ? '' : String(index), {
          feeCount: pick(101),
          totalCent: pick(100000),
          openCent: index % 4 === 1 ? pick(1000) : 0,
          refundCent: index % 4 === 2 ? pick(1000) : 0,
        })
      );
      // Include orphaned fees and leave the last batch empty when there is more than one.
      const ids = [
        ...batches.slice(0, Math.max(1, batchCount - 1)).map(({ id }) => id),
        null,
        'unknown',
      ];
      const inputFees = Array.from({ length: feeCount }, (_, index) => {
        const status = statuses[(index + pick(statuses.length)) % statuses.length];
        const dueCent = status === 'cancelled' ? 0 : 1000 + pick(10000);
        const paidCent = {
          paid: dueCent,
          unpaid: 0,
          partial: dueCent - 100,
          refund: dueCent + 200,
          cancelled: 0,
        }[status];
        return fee(String(index), {
          batchId: ids[index < ids.length ? index : pick(ids.length)],
          status,
          dueCent,
          paidCent,
          openCent: dueCent - paidCent,
        });
      });
      const legacy = new Map(
        batches.map(({ id }) => {
          const own = inputFees.filter((item) => item.batchId === id);
          return [id, { zahlen: sammlungZahlen(own), dueCent: summen(own).dueCent }];
        })
      );
      const staende = sammlungenStaende(batches, inputFees);
      assert.deepEqual([...staende], [...legacy]);

      const input = {
        batches: batches.filter((item) => !isErledigt(item) && !item.id.includes('3')).reverse(),
        search: 'Test',
        hideDone: true,
        loadedAt: LOADED,
      };
      assert.deepEqual(
        sammlungenPdf({ ...input, staende }),
        sammlungenPdf({ ...input, staende: legacy })
      );
    }
  });
});
