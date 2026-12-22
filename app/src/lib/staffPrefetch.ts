import { staffPageRequests } from '../../../web/src/lib/staffPageRequests';
import type { StaffRequest } from '../../../web/src/lib/staffPageRequests';
import { MOVED_PAGES, staffRegistryPath } from './staffPages';

/**
 * Loads the data of a page of the Leitendenbereich before it opens: when a link to it is pointed
 * at, touched or focused, and at the latest when the navigation starts, while the code of the
 * page still loads. The data goes into the stores of the page, which shows it at once.
 */
export interface PrefetchOptions {
  /** Starts loading one source; `null` when there is nothing to load ahead. */
  loadAhead: (request: StaffRequest) => Promise<unknown> | null;
  /** The address of the page shown now. */
  current: () => Pick<URL, 'pathname'>;
  /** The roles of the person, once the login is known; until then what everyone may see. */
  roles?: () => readonly string[] | undefined;
}

/** How long a link is pointed at before it counts; scrolling past or crossing it does not. */
export const DWELL_MS = 80;
/** Requests at once for a link that may not be followed at all. */
const LIMIT = 3;

export interface StaffPrefetch {
  /** The link may be followed: loads what costs nothing to ask for, a few at a time. */
  pointedAt: (url: URL) => void;
  /** The page opens now: loads everything it asks for. */
  opens: (url: URL) => void;
}

export function createStaffPrefetch({ loadAhead, current, roles }: PrefetchOptions): StaffPrefetch {
  /** What the last link still waits for; another link replaces it. */
  let waiting: StaffRequest[] = [];
  let running = 0;

  function requestsOf(url: URL, pointedAt: boolean): StaffRequest[] {
    const page = staffRegistryPath(url.pathname);
    // The stores of the page shown now hold its own data, e.g. the open mailbox
    if (page === staffRegistryPath(current().pathname)) return [];
    return staffPageRequests(page, url, {
      bare: MOVED_PAGES[page]?.bare,
      roles: roles?.(),
      pointedAt,
    });
  }

  function next(): void {
    while (running < LIMIT && waiting.length > 0) {
      const loading = loadAhead(waiting.shift()!);
      if (!loading) continue;
      running++;
      void loading
        .catch(() => undefined)
        .finally(() => {
          running--;
          next();
        });
    }
  }

  return {
    pointedAt: (url) => {
      waiting = requestsOf(url, true);
      next();
    },
    opens: (url) => {
      waiting = [];
      for (const request of requestsOf(url, false)) {
        void loadAhead(request)?.catch(() => undefined);
      }
    },
  };
}

/** The address of a link that opens a page of the Leitendenbereich in this window. */
export function staffLinkUrl(target: EventTarget | null, base: string): URL | null {
  const link = (target as Element | null)?.closest?.('a[href]');
  if (!link || link.hasAttribute('download') || link.hasAttribute('data-sveltekit-reload')) {
    return null;
  }
  const window = link.getAttribute('target');
  if (window && window !== '_self') return null;
  const url = new URL(link.getAttribute('href') ?? '', base);
  const known = Object.hasOwn(MOVED_PAGES, staffRegistryPath(url.pathname));
  return url.origin === new URL(base).origin && known ? url : null;
}

type Connection = { saveData?: boolean } | undefined;

/** Watches the links of the page until the returned function is called. */
export function watchStaffLinks(pointedAt: (url: URL) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let link: string | null = null;

  const leave = (): void => {
    clearTimeout(timer);
    link = null;
  };
  const enter = (event: Event): void => {
    if ((navigator as Navigator & { connection?: Connection }).connection?.saveData) return;
    // A finger also sends pointer events; it counts from `touchstart`
    if ('pointerType' in event && event.pointerType !== 'mouse') return;
    const url = staffLinkUrl(event.target, location.href);
    // Moving within the same link goes on waiting
    if (url && url.href === link) return;
    leave();
    if (!url) return;
    link = url.href;
    timer = setTimeout(() => pointedAt(url), DWELL_MS);
  };

  const listeners: [string, (event: Event) => void][] = [
    ['pointerover', enter],
    ['focusin', enter],
    ['touchstart', enter],
    // The finger scrolls instead of tapping
    ['touchmove', leave],
    ['touchcancel', leave],
  ];
  for (const [name, listener] of listeners) {
    document.addEventListener(name, listener, { passive: true });
  }
  return () => {
    leave();
    for (const [name, listener] of listeners) document.removeEventListener(name, listener);
  };
}

type Loaders = typeof import('../../../web/src/lib/staffPageLoaders');

/** `loadAhead` with the stores of all pages, whose code only loads when it is needed first. */
export function lazyPrefetch(
  options: Omit<PrefetchOptions, 'loadAhead'>,
  load: () => Promise<Pick<Loaders, 'loadAhead'>> = () =>
    import('../../../web/src/lib/staffPageLoaders')
): StaffPrefetch {
  let prefetch: Promise<StaffPrefetch> | null = null;
  // Once the code is there only the latest call counts; a link pointed at never replaces the page
  // that opens
  const latest = { pointedAt: 0, opens: 0 };
  const run = (name: keyof StaffPrefetch, url: URL): void => {
    const mine = ++latest[name];
    if (name === 'opens') latest.pointedAt++;
    prefetch ??= load().then(({ loadAhead }) => createStaffPrefetch({ ...options, loadAhead }));
    prefetch.then(
      (ready) => {
        if (mine === latest[name]) ready[name](url);
      },
      // Without the code the page loads its data itself; the next link tries again
      () => (prefetch = null)
    );
  };
  return {
    pointedAt: (url) => run('pointedAt', url),
    opens: (url) => run('opens', url),
  };
}
