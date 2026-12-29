import { expect, test } from 'bun:test';
import { LivePosts, MAX_RUNNING, type LivePost } from '../src/lib/server/livePosts';

const POST = '/blog/1/';

interface Gate {
  open: () => void;
  passed: Promise<void>;
}

function gate(): Gate {
  let open = (): void => undefined;
  const passed = new Promise<void>((resolve) => (open = resolve));
  return { open, passed };
}

/** The database that all replicas read; `undefined` while the post is not published. */
interface Database {
  text: string | undefined;
}

interface Replica {
  posts: LivePosts;
  /** Each holds the next step of its kind, after it has read the database */
  hold: { render?: Gate; check?: Gate };
  count: { started: number; running: number; checks: number };
  fail: { error?: Error };
  clock: { now: number };
}

function replica(database: Database, waitMs = 1_000): Replica {
  const hold: Replica['hold'] = {};
  const count = { started: 0, running: 0, checks: 0 };
  const fail: Replica['fail'] = {};
  const clock = { now: 0 };
  const posts = new LivePosts({
    now: () => clock.now,
    waitMs,
    render: async () => {
      count.started++;
      count.running++;
      const { text } = database;
      const held = hold.render;
      hold.render = undefined;
      await held?.passed;
      count.running--;
      if (fail.error) throw fail.error;
      return text === undefined
        ? { status: 404, body: '' }
        : { status: 200, body: `page: ${text}`, version: text };
    },
    readVersion: async () => {
      count.checks++;
      const { text } = database;
      const held = hold.check;
      hold.check = undefined;
      await held?.passed;
      return text;
    },
  });
  return { posts, hold, count, fail, clock };
}

const text = (post: LivePost): string | undefined => (typeof post === 'object' ? post.body : post);

test('a post withdrawn while another replica renders it is not delivered there', async () => {
  const database: Database = { text: 'secret' };
  const [a, b] = [replica(database), replica(database)];
  const render = (b.hold.render = gate());
  const overlapping = b.posts.get(POST);
  database.text = undefined;
  expect(await a.posts.get(POST)).toBe('gone');
  render.open();
  expect(await overlapping).toBe('gone');
});

test('the same holds on one replica, however many missing posts were asked for meanwhile', async () => {
  const database: Database = { text: 'secret' };
  const { posts, hold } = replica(database, 10_000);
  const render = (hold.render = gate());
  const overlapping = posts.get(POST);
  database.text = undefined;
  for (let id = 2; id <= 1_200; id++) expect(await posts.get(`/blog/${id}/`)).toBe('gone');
  render.open();
  expect(await overlapping).toBe('gone');
});

test('a post edited while it is rendered is delivered in its new version', async () => {
  const database: Database = { text: 'with a name' };
  const { posts, hold, count } = replica(database);
  const render = (hold.render = gate());
  const overlapping = posts.get(POST);
  database.text = 'without the name';
  render.open();
  expect(text(await overlapping)).toBe('page: without the name');
  expect(count.started).toBe(2);
});

test('a visitor who comes during the last check does not get its older result', async () => {
  const database: Database = { text: 'secret' };
  const [a, b] = [replica(database), replica(database)];
  const check = (b.hold.check = gate());
  const first = b.posts.get(POST);
  await Bun.sleep(0);
  expect(b.count.checks).toBe(1);
  // The check has read "published"; from here on the first answer cannot be called back
  database.text = undefined;
  expect(await a.posts.get(POST)).toBe('gone');
  const later = b.posts.get(POST);
  check.open();
  expect(text(await first)).toBe('page: secret');
  expect(await later).toBe('gone');
});

test('simultaneous visitors share work that starts after they came', async () => {
  const { posts, hold, count } = replica({ text: 'v1' });
  const render = (hold.render = gate());
  const visits = Array.from({ length: 20 }, () => posts.get(POST));
  render.open();
  expect(new Set((await Promise.all(visits)).map(text))).toEqual(new Set(['page: v1']));
  expect(count.started).toBe(2);
});

test('slow renderings do not pile up after the visitors have left', async () => {
  const { posts, hold, count } = replica({ text: 'v1' }, 2);
  const render = (hold.render = gate());
  for (let visit = 0; visit < 20; visit++) expect(await posts.get(POST)).toBeUndefined();
  expect(count).toEqual({ started: 1, running: 1, checks: 0 });
  render.open();
  await Bun.sleep(5);
  // One more for those who waited, not one for each of them
  expect(count).toEqual({ started: 2, running: 0, checks: 2 });
  expect(text(await posts.get(POST))).toBe('page: v1');
});

test('a check that hangs keeps its place as well', async () => {
  const { posts, hold, count } = replica({ text: 'v1' }, 2);
  hold.check = gate();
  for (let visit = 0; visit < 20; visit++) expect(await posts.get(POST)).toBeUndefined();
  expect(count).toEqual({ started: 1, running: 0, checks: 1 });
});

test('many slow posts leave database connections for others', async () => {
  const { posts, hold, count } = replica({ text: 'v1' }, 2);
  const gates: Gate[] = [];
  for (let id = 1; id <= MAX_RUNNING; id++) {
    gates.push((hold.render = gate()));
    expect(await posts.get(`/blog/${id}/`)).toBeUndefined();
  }
  for (let id = 100; id < 150; id++) expect(await posts.get(`/blog/${id}/`)).toBeUndefined();
  expect(count.running).toBe(MAX_RUNNING);
  expect(count.started).toBe(MAX_RUNNING);
  for (const { open } of gates) open();
  await Bun.sleep(0);
  expect(text(await posts.get('/blog/100/'))).toBe('page: v1');
});

test('after a failure nobody tries for a while, and an earlier answer does not count', async () => {
  const database: Database = { text: 'v1' };
  const { posts, fail, count, clock } = replica(database);
  fail.error = new Error('API down');
  expect(await posts.get(POST)).toBeUndefined();
  expect(await posts.get(POST)).toBeUndefined();
  expect(count.started).toBe(1);
  fail.error = undefined;
  clock.now += 15_000;
  expect(text(await posts.get(POST))).toBe('page: v1');
  database.text = undefined;
  expect(await posts.get(POST)).toBe('gone');
  // Published again, but nobody can tell yet
  database.text = 'v2';
  fail.error = new Error('API down');
  expect(await posts.get(POST)).toBeUndefined();
  expect(await posts.get(POST)).toBeUndefined();
  fail.error = undefined;
  clock.now += 15_000;
  expect(text(await posts.get(POST))).toBe('page: v2');
});

test('a post that never stops changing ends without an answer', async () => {
  let version = 0;
  const posts = new LivePosts({
    render: async () => ({ status: 200, body: 'old', version: `${++version}` }),
    readVersion: async () => `${++version}`,
  });
  expect(await posts.get(POST)).toBeUndefined();
  expect(version).toBe(6);
});

test('a post published again is not missing while its check hangs or all places are taken', async () => {
  const database: Database = { text: undefined };
  const { posts, hold } = replica(database, 2);
  expect(await posts.get(POST)).toBe('gone');
  database.text = 'v2';
  const slow = (hold.render = gate());
  expect(await posts.get(POST)).toBeUndefined();
  slow.open();
  await Bun.sleep(0);
  expect(text(await posts.get(POST))).toBe('page: v2');
  database.text = undefined;
  expect(await posts.get(POST)).toBe('gone');
  database.text = 'v3';
  for (let id = 2; id <= MAX_RUNNING + 1; id++) {
    hold.render = gate();
    expect(await posts.get(`/blog/${id}/`)).toBeUndefined();
  }
  expect(await posts.get(POST)).toBeUndefined();
});
