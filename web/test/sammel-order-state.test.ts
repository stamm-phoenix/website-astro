import assert from 'node:assert/strict';
import test from 'node:test';
import { orderStateLabel } from '../src/lib/sammelPayment.ts';

test('an open order names all three states in one label', () => {
  assert.deepEqual(orderStateLabel({ status: 'Bestellt', paid: false, delivered: false }), {
    label: 'Bestellt · Unbezahlt · Nicht ausgeliefert',
    tone: 'neutral',
  });
});

test('only an arrived, paid and delivered order is green', () => {
  const done = { status: 'Eingetroffen', paid: true, delivered: true } as const;
  assert.equal(orderStateLabel(done).tone, 'success');
  assert.equal(orderStateLabel(done).label, 'Eingetroffen · Bezahlt · Ausgeliefert');
  assert.equal(orderStateLabel({ ...done, delivered: false }).tone, 'neutral');
  assert.equal(orderStateLabel({ ...done, status: 'Bestellt' }).tone, 'neutral');
});
