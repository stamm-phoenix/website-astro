import { expect, test } from 'bun:test';
import { FRESH_MS, LivePageCache } from '../src/lib/server/livePageCache';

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

type Page = Awaited<ReturnType<LivePageCache['get'] | LivePageCache['getCurrent']>>;
const body = (answer: Page): string | undefined => {
  if (typeof answer !== 'object') return answer;
  return 'page' in answer ? answer.page.body : answer.body;
};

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
    return (await cache.get('/'))!.page.etag;
  };
  const logo = (): string => `<path id="phoenix-${crypto.randomUUID()}-a">`;
  const first = await tag(`${logo()}Text`);
  expect(await tag(`${logo()}Text`)).toBe(first);
  expect(await tag(`${logo()}Anderer Text`)).not.toBe(first);
});

/** A rendering that answers when `finish` is called, whatever `answer` says by then. */
function hold(answer: Setup['answer']): () => void {
  let finish = (): void => undefined;
  answer.wait = new Promise((resolve) => (finish = resolve));
  return finish;
}

test('a page that is gone stays gone when rendering fails afterwards', async () => {
  const { cache, answer, clock } = setup();
  await cache.getCurrent('/blog/1/');
  answer.status = 404;
  cache.invalidate();
  expect(body(await cache.getCurrent('/blog/1/'))).toBe('gone');
  answer.error = true;
  expect(body(await cache.getCurrent('/blog/1/'))).toBe('gone');
  clock.now += 24 * 60 * 60_000;
  expect(body(await cache.getCurrent('/blog/1/'))).toBe('gone');
  // Published again
  answer.error = false;
  answer.status = 200;
  cache.invalidate();
  expect(body(await cache.getCurrent('/blog/1/'))).toBe('v1');
});

test('an older rendering never brings back a page that is gone', async () => {
  const { cache, answer } = setup();
  const finish = hold(answer);
  const early = cache.getCurrent('/blog/1/');
  answer.wait = undefined;
  answer.status = 404;
  cache.invalidate();
  expect(body(await cache.getCurrent('/blog/1/'))).toBe('gone');
  finish();
  // Its own visitor does not get the old post either
  expect(body(await early)).toBe('gone');
  expect(body(await cache.getCurrent('/blog/1/'))).toBe('gone');
});

test('many missing addresses do not pile up and cannot bring a page back', async () => {
  const { cache, answer } = setup();
  const finish = hold(answer);
  const early = cache.getCurrent('/blog/1/');
  answer.wait = undefined;
  answer.status = 404;
  cache.invalidate();
  for (let id = 1; id <= 1_500; id++) await cache.getCurrent(`/blog/${id}/`);
  expect(cache.goneCount).toBeLessThanOrEqual(1_000);
  finish();
  expect(body(await early)).toBe('gone');
  expect(body(await cache.getCurrent('/blog/1/'))).toBe('gone');
});

test('a failure holds back only its own page, at every age of the copy', async () => {
  for (const age of [2 * 60_000, 5 * 60_000, 60 * 60_000]) {
    let broken = false;
    let now = 0;
    const rendered: string[] = [];
    const cache = new LivePageCache({
      now: () => now,
      render: async (path) => {
        rendered.push(path);
        if (broken && path === '/') throw new Error('API down');
        return { status: 200, body: broken ? 'v2' : 'v1' };
      },
    });
    await cache.get('/');
    await cache.get('/blog/');
    broken = true;
    now += age;
    rendered.length = 0;
    for (let visit = 0; visit < 3; visit++) {
      expect(body(await cache.get('/'))).toBe('v1');
      await Bun.sleep(0);
    }
    expect(rendered).toEqual(['/']);
    await cache.get('/blog/');
    await Bun.sleep(0);
    expect(body(await cache.get('/blog/'))).toBe('v2');
    now += 15_000;
    await cache.get('/');
    expect(rendered).toEqual(['/', '/blog/', '/']);
  }
});

test('a post that is always read anew skips failures, but not visitors', async () => {
  const { cache, answer, clock, rendered } = setup();
  await Promise.all([cache.getCurrent('/blog/1/'), cache.getCurrent('/blog/1/')]);
  expect(rendered()).toBe(2);
  answer.error = true;
  expect(await cache.getCurrent('/blog/1/')).toBeUndefined();
  expect(await cache.getCurrent('/blog/1/')).toBeUndefined();
  expect(rendered()).toBe(3);
  answer.error = false;
  clock.now += 15_000;
  expect(body(await cache.getCurrent('/blog/1/'))).toBe('v1');
});

test('tells how much longer a page is current, counted from the start of its rendering', async () => {
  const { cache, answer, clock } = setup();
  const freshFor = async (): Promise<number | undefined> => (await cache.get('/'))?.freshFor;
  const finish = hold(answer);
  const first = freshFor();
  clock.now += 2_000;
  finish();
  expect(await first).toBe(58_000);
  clock.now += 57_000;
  expect(await freshFor()).toBe(1_000);
  answer.error = true;
  clock.now += 1_000;
  expect(await freshFor()).toBe(0);
  clock.now += 60 * 60_000;
  expect(await freshFor()).toBe(0);
  answer.error = false;
  answer.wait = undefined;
  clock.now += 15_000;
  expect(await freshFor()).toBe(60_000);
});
