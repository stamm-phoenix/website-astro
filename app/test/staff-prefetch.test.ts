import { afterEach, expect, test } from 'bun:test';
import { parseHTML } from 'linkedom';
import { STAFF_REQUEST_PAGES } from '../../web/src/lib/staffPageRequests';
import type { StaffRequest } from '../../web/src/lib/staffPageRequests';
import { MOVED_PAGES } from '../src/lib/staffPages';
import {
  DWELL_MS,
  createStaffPrefetch,
  lazyPrefetch,
  staffLinkUrl,
  watchStaffLinks,
} from '../src/lib/staffPrefetch';

const BASE = 'https://example.org/leitendenbereich';
const url = (path: string): URL => new URL(path, BASE);
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

test('the map of requests has an entry for every page of the app and no other', () => {
  expect(STAFF_REQUEST_PAGES.toSorted()).toEqual(Object.keys(MOVED_PAGES).toSorted());
});

/** A loader whose requests stay open until `finish`. */
function heldLoader() {
  const started: StaffRequest[] = [];
  const open: (() => void)[] = [];
  return {
    started: () => started.map(({ source }) => source),
    finish: async () => {
      open.shift()?.();
      await settle();
    },
    loadAhead: (request: StaffRequest): Promise<void> | null => {
      if (['anmeldung', 'nikolausStatus', 'favoriten'].includes(request.source)) return null;
      started.push(request);
      return new Promise((resolve) => open.push(resolve));
    },
  };
}

test('a link pointed at loads a few sources at a time, and another link replaces the rest', async () => {
  const loader = heldLoader();
  const prefetch = createStaffPrefetch({
    loadAhead: loader.loadAhead,
    current: () => url('/leitendenbereich/personen'),
  });
  prefetch.pointedAt(url('/leitendenbereich'));
  expect(loader.started()).toEqual(['aufgaben', 'aufgabenBenutzer', 'zuletzt']);
  prefetch.pointedAt(url('/leitendenbereich/blog'));
  expect(loader.started()).toHaveLength(3);
  await loader.finish();
  expect(loader.started().slice(3)).toEqual(['blog']);
});

test('a page that opens loads everything at once, the page shown now nothing', () => {
  const loader = heldLoader();
  const prefetch = createStaffPrefetch({
    loadAhead: loader.loadAhead,
    current: () => url('/leitendenbereich/email?postfach=vorstand'),
  });
  prefetch.opens(url('/leitendenbereich/email'));
  prefetch.pointedAt(url('/leitendenbereich/email'));
  expect(loader.started()).toEqual([]);
  prefetch.opens(url('/leitendenbereich/aktionen/aktion?id=evt_1'));
  expect(loader.started()).toEqual(['aktion', 'aktionBeitraege', 'aktionenKalender', 'ich']);
});

test('until its code is there, a page that opens loads its data on its own', async () => {
  const loader = heldLoader();
  let loads = 0;
  const prefetch = lazyPrefetch({ current: () => url('/leitendenbereich') }, async () => {
    loads++;
    return loader;
  });
  prefetch.opens(url('/leitendenbereich/anwesenheit'));
  await settle();
  expect(loads).toBe(0);

  // The link is followed before the code has loaded
  prefetch.pointedAt(url('/leitendenbereich/blog'));
  prefetch.opens(url('/leitendenbereich/blog'));
  await settle();
  expect(loads).toBe(1);
  expect(loader.started()).toEqual([]);

  prefetch.opens(url('/leitendenbereich/anwesenheit'));
  expect(loader.started()).toEqual(['anwesenheit']);
});

test('a link pointed at while the code loads counts once it is there', async () => {
  const loader = heldLoader();
  const prefetch = lazyPrefetch({ current: () => url('/leitendenbereich') }, async () => loader);
  prefetch.pointedAt(url('/leitendenbereich/personen'));
  prefetch.pointedAt(url('/leitendenbereich/blog'));
  await settle();
  expect(loader.started()).toEqual(['blog']);
});

test('a tap loads data ahead only if the code is there already', async () => {
  const loader = heldLoader();
  let loads = 0;
  const prefetch = lazyPrefetch({ current: () => url('/leitendenbereich') }, async () => {
    loads++;
    return loader;
  });
  prefetch.pointedAt(url('/leitendenbereich/blog'), true);
  await settle();
  expect(loads).toBe(0);
  prefetch.pointedAt(url('/leitendenbereich/blog'));
  await settle();
  prefetch.pointedAt(url('/leitendenbereich/personen'), true);
  expect(loader.started()).toEqual(['blog', 'personen']);
});

const original = {
  document: globalThis.document,
  location: globalThis.location,
  navigator: globalThis.navigator,
};
const define = (values: Record<string, unknown>): void => {
  for (const [name, value] of Object.entries(values))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
};
afterEach(() => define(original));

test('only links that open a page here count', () => {
  const { document } = parseHTML(`<body>
    <a id="in" href="/leitendenbereich/blog"><b>Blog</b></a>
    <a id="out" href="https://example.com/leitendenbereich/blog">x</a>
    <a id="tab" href="/leitendenbereich/blog" target="_blank">x</a>
    <a id="other" href="/leitendenbereich/nikolaus">x</a>
    <a id="logout" href="/logout" data-sveltekit-reload>x</a></body>`);
  const of = (selector: string) => staffLinkUrl(document.querySelector(selector), BASE)?.pathname;
  expect(of('#in b')).toBe('/leitendenbereich/blog');
  for (const id of ['#out', '#tab', '#other', '#logout', 'body']) expect(of(id)).toBeUndefined();
});

test('a link counts after a moment, not when it is scrolled over or data is saved', async () => {
  const { document, Event } = parseHTML('<body><a href="/leitendenbereich/blog">Blog</a></body>');
  const connection = { saveData: false };
  define({ document, location: { href: BASE }, navigator: { connection } });
  const seen: string[] = [];
  const stop = watchStaffLinks((link) => seen.push(link.pathname));
  const link = document.querySelector('a')!;
  const fire = (type: string): boolean => link.dispatchEvent(new Event(type, { bubbles: true }));
  const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, DWELL_MS + 30));

  fire('touchstart');
  fire('touchmove');
  await wait();
  expect(seen).toEqual([]);
  fire('touchstart');
  fire('click');
  await wait();
  expect(seen).toEqual([]);

  fire('focusin');
  expect(seen).toEqual([]);
  await wait();
  expect(seen).toEqual(['/leitendenbereich/blog']);
  fire('touchcancel');
  connection.saveData = true;
  fire('touchstart');
  await wait();
  expect(seen).toHaveLength(1);
  connection.saveData = false;
  stop();
  fire('touchstart');
  await wait();
  expect(seen).toHaveLength(1);
});
