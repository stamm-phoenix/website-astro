import { expect, test } from 'bun:test';
import type { ProtokollPunkt } from 'api/lib/protokoll-editor-model';
import { changePoint } from './protocol-tools';
import { reviewDue } from './public-content';

function point(id: string, unterpunkte: ProtokollPunkt[] = []): ProtokollPunkt {
  return { id, titel: id, text: '', unterpunkte, aktion: null, zeitraum: null,
    projekt: null, aufgaben: [], termine: [], offeneAufgaben: [] };
}

test('Bearbeiten eines Unterpunkts bewahrt die übrige Tagesordnung', () => {
  const points = [point('eins', [point('unterpunkt')]), point('zwei')];
  const next = changePoint(points, 'unterpunkt', (entry) => [{ ...entry, text: 'Notiz' }]);
  expect(next[0].unterpunkte[0].text).toBe('Notiz');
  expect(next[1]).toEqual(points[1]);
  expect(points[0].unterpunkte[0].text).toBe('');
});

test('Die Prüfung wird nach sechs Kalendermonaten auch am kürzeren Monatsende fällig', () => {
  const now = new Date('2027-08-31T12:00:00');
  expect(reviewDue({ reviewedAt: '2027-02-28T12:00:00', changedSinceReview: false }, now)).toBe(true);
  expect(reviewDue({ reviewedAt: '2027-03-01T12:00:00', changedSinceReview: false }, now)).toBe(false);
  expect(reviewDue({ reviewedAt: '2027-08-30T12:00:00', changedSinceReview: true }, now)).toBe(true);
});
