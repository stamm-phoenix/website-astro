import { expect, test } from 'bun:test';
import { FRESH_MS, LivePageCache, type RenderedPage } from '../src/lib/server/livePageCache';

interface Setup {
  cache: LivePageCache;
  answer: { status: number; body: string; error?: boolean; wait?: Promise<void> };
  clock: { now: number };
  rendered: () => number;
}

function setup(waitMs = 1_000): Setup {
  const answer: Setup['answer'] = { status: 200, body: 'v1' };
  const clock = { now: 0 };
  let count = 0;
  const cache = new LivePageCache({
    now: () => clock.now,
    waitMs,
    render: async () => {
      count++;
      const { status, body, error, wait } = answer;
      await wait;
      if (error) throw new Error('API down');
      return { status, body };
    },
  });
  return { cache, answer, clock, rendered: () => count };
}

const body = (page: unknown): string => (page as RenderedPage).body;

test('renders once for simultaneous and following visitors', async () => {
  const { cache, clock, rendered } = setup();
  const pages = await Promise.all([cache.get('/'), cache.get('/'), cache.get('/')]);
  expect(pages.map(body)).toEqual(['v1', 'v1', 'v1']);
  clock.now += FRESH_MS - 1;
  await cache.get('/');
  expect(rendered()).toBe(1);
});

test('answers with the last copy while a newer one is rendered', async () => {
  const { cache, answer, clock } = setup();
  await cache.get('/');
  answer.body = 'v2';
  clock.now += FRESH_MS;
  expect(body(await cache.get('/'))).toBe('v1');
  await Bun.sleep(0);
  expect(body(await cache.get('/'))).toBe('v2');
});

test('waits for the new content after a long pause and after a change', async () => {
  const { cache, answer, clock } = setup();
  await cache.get('/');
  answer.body = 'v2';
  clock.now += 60 * 60_000;
  expect(body(await cache.get('/'))).toBe('v2');
  answer.body = 'v3';
  cache.invalidate();
  expect(body(await cache.get('/'))).toBe('v3');
});

test('a rendering started before a change never replaces the newer one', async () => {
  const { cache, answer } = setup();
  let finish = (): void => undefined;
  answer.wait = new Promise((resolve) => (finish = resolve));
  const early = cache.get('/');
  answer.wait = undefined;
  answer.body = 'v2';
  cache.invalidate();
  expect(body(await cache.get('/'))).toBe('v2');
  finish();
  await early;
  expect(body(await cache.get('/'))).toBe('v2');
});

test('keeps the last copy when rendering fails and does not try for every visitor', async () => {
  const { cache, answer, clock, rendered } = setup();
  await cache.get('/');
  answer.error = true;
  clock.now += 60 * 60_000;
  expect(body(await cache.get('/'))).toBe('v1');
  expect(body(await cache.get('/'))).toBe('v1');
  expect(rendered()).toBe(2);
  answer.error = false;
  answer.body = 'v2';
  clock.now += 15_000;
  expect(body(await cache.get('/'))).toBe('v2');
});

test('has no page when the first rendering fails or takes too long', async () => {
  const failing = setup();
  failing.answer.error = true;
  expect(await failing.cache.get('/')).toBeUndefined();
  const slow = setup(5);
  slow.answer.wait = Bun.sleep(40);
  expect(await slow.cache.get('/')).toBeUndefined();
  await Bun.sleep(60);
  expect(body(await slow.cache.get('/'))).toBe('v1');
  expect(slow.rendered()).toBe(1);
});

test('new IDs of the logo leave the tag alone, other changes do not', async () => {
  const { cache, answer } = setup();
  const tag = async (html: string): Promise<string> => {
    answer.body = html;
    cache.invalidate();
    return ((await cache.get('/')) as RenderedPage).etag;
  };
  const logo = (): string => `<path id="phoenix-${crypto.randomUUID()}-a">`;
  const first = await tag(`${logo()}Text`);
  expect(await tag(`${logo()}Text`)).toBe(first);
  expect(await tag(`${logo()}Anderer Text`)).not.toBe(first);
});

test('forgets a page that is gone', async () => {
  const { cache, answer } = setup();
  await cache.get('/blog/1/');
  answer.status = 404;
  cache.invalidate();
  expect(await cache.get('/blog/1/')).toBe('gone');
  answer.error = true;
  cache.invalidate();
  expect(await cache.get('/blog/1/')).toBeUndefined();
});
