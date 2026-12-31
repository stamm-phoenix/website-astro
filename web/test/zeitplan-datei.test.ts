import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leseZeitplan } from '../src/lib/zeitplanDatei';
import { json, stubFetch } from './fixtures/fetch-stub';

test('CSV import sends Windows-1252 Excel exports as UTF-8', async (t) => {
  const fetch = stubFetch(() => json({ available: true, zeitplan: null }));
  t.after(() => fetch.restore());

  const file = new File(
    [Uint8Array.of(0x38, 0x3b, 0x46, 0x72, 0xfc, 0x68, 0x0d, 0x0a)],
    'Plan.CSV'
  );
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

test('CSV import recognizes UTF-16 exports with a byte order mark', async (t) => {
  const fetch = stubFetch(() => json({ available: true, zeitplan: null }));
  t.after(() => fetch.restore());

  for (const data of [
    Uint8Array.of(0xff, 0xfe, 0x38, 0, 0x3b, 0, 0xfc, 0),
    Uint8Array.of(0xfe, 0xff, 0, 0x38, 0, 0x3b, 0, 0xfc),
  ]) {
    await leseZeitplan('lager', new File([data], 'Plan.csv'));
    assert.deepEqual(fetch.calls.at(-1)?.body, {
      tabelle: { name: 'Plan.csv', data: btoa('8;\xc3\xbc') },
    });
  }
});

test('CSV import checks the upload size after transcoding before contacting the API', async (t) => {
  const fetch = stubFetch(() => json({ available: true, zeitplan: null }));
  t.after(() => fetch.restore());

  const file = new File([new Uint8Array(1024 * 1024 + 1).fill(0xfc)], 'Plan.csv');
  await assert.rejects(leseZeitplan('lager', file), /höchstens 2 MB/);
  assert.equal(fetch.calls.length, 0);
});
