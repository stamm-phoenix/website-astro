import assert from 'node:assert/strict';
import test from 'node:test';
import { backgroundSettled, inBackground } from '../lib/background';

test('waits for all background work, also for work it starts and work that fails', async (t) => {
  const log = t.mock.method(console, 'error', () => undefined);
  const done: string[] = [];
  const work = async (name: string): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    done.push(name);
  };
  inBackground(work('mail').then(() => inBackground(work('danach'))));
  inBackground(Promise.reject(new TypeError('leitung@example.test')));
  assert.deepEqual(done, []);
  await backgroundSettled();
  assert.deepEqual(done, ['mail', 'danach']);
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(String(log.mock.calls[0].arguments[0]), /leitung/);
});
