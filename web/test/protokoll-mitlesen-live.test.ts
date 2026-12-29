import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { LIVE_SICHERHEIT_MS } from '../src/lib/live';
import { POLL_MS } from '../src/lib/protokollSpeichern';
import { settle } from './fixtures/fake-clock';
import { gate, json } from './fixtures/fetch-stub';
import { detail, harness, opened, sperre, type Harness } from './fixtures/protokoll-session';

/** Reading along with a live connection, and without one after it failed. */

let h: Harness | null = null;
afterEach(() => {
  h?.close();
  h = null;
});

const checks = (t: Harness): number => t.calls.filter((c) => c.path.includes('/live?')).length;

test('a reader loads reported changes at once and hardly asks otherwise', async () => {
  const t = (h = harness());
  t.server.stored = detail('v1', { sperre: sperre(false) });
  await opened(t, false);
  const live = t.live();
  assert.match(live?.endpoint ?? '', /^\/intern\/protokoll-editor\/\d+\/ereignisse$/);
  live?.verbunden?.(true);
  await t.clock.advance(LIVE_SICHERHEIT_MS - 1);
  assert.equal(checks(t), 0);

  const changed = detail('v2', { sperre: sperre(false, 'p0') });
  t.server.live = () => json({ etag: 'v2', sperre: changed.sperre, protokoll: changed });
  await live?.geaendert('x');
  assert.equal(t.session.detail?.etag, 'v2');
  assert.deepEqual(t.followed, ['p0']);

  live?.verbunden?.(false);
  const before = checks(t);
  await t.clock.advance(POLL_MS * 2);
  assert.equal(checks(t), before + 2);
});

test('writing needs no live connection', async () => {
  const t = (h = harness());
  await opened(t);
  assert.equal(t.session.mode, 'schreiben');
  assert.equal(t.live(), null);
});

test('a late answer never brings back an older writer', async () => {
  const t = (h = harness());
  await opened(t, false);
  t.live()?.verbunden?.(true);
  const late = gate<Response>();
  t.server.live = () => late.promise;
  const first = t.live()?.geaendert('a');
  await settle();
  t.server.live = () => json({ etag: 'v1', sperre: sperre(false, 'p1'), protokoll: null });
  // The regular check runs beside the one of the live connection
  await t.session.mitlesen.poll();
  late.open(json({ etag: 'v1', sperre: null, protokoll: null }));
  await first;
  assert.equal(t.session.sperre?.aktiverPunkt, 'p1');
});

test('a reported change that could not be loaded is tried again soon', async () => {
  const t = (h = harness());
  await opened(t, false);
  t.live()?.verbunden?.(true);
  t.server.live = () => new Response(null, { status: 500 });
  await t.live()?.geaendert('a');
  t.server.live = () => json({ etag: 'v1', sperre: sperre(false, 'p1'), protokoll: null });
  await t.clock.advance(POLL_MS);
  assert.equal(t.session.sperre?.aktiverPunkt, 'p1');
});
