import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leseZeitplan } from '../src/lib/zeitplanDatei';
import { json, stubFetch } from './fixtures/fetch-stub';

test('CSV import sends Windows-1252 Excel exports as UTF-8', async (t) => {
  const fetch = stubFetch(() => json({ available: true, zeitplan: null }));
  t.after(() => fetch.restore());

  const file = new File([Uint8Array.of(0x38, 0x3b, 0x46, 0x72, 0xfc, 0x68, 0x0d, 0x0a)], 'Plan.CSV');
  await leseZeitplan('lager', file);

  assert.equal(fetch.calls.length, 1);
  assert.equal(fetch.calls[0].path, '/intern/abrechnung/lager/zeitplan');
  assert.deepEqual(fetch.calls[0].body, {
    tabelle: { name: 'Plan.CSV', data: btoa('8;Fr\xc3\xbch\r\n') },
  });
});

test('CSV import keeps existing UTF-8 exports intact', async (t) => {
  const fetch = stubFetch(() => json({ available: true, zeitplan: null }));
  t.after(() => fetch.restore());

  const file = new File(['\uFEFF8;Früh\r\n'], 'Plan.csv', { type: 'text/csv' });
  await leseZeitplan('lager', file);

  assert.equal(fetch.calls.length, 1);
  assert.deepEqual(fetch.calls[0].body, {
    tabelle: { name: 'Plan.csv', data: btoa('\xef\xbb\xbf8;Fr\xc3\xbch\r\n') },
  });
});
