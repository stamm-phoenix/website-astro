import { STALE_HEADER, STALE_OK_HEADER } from '../../../api/lib/external-copy-headers';
import { ApiError, errorMessage, fetchApi } from './api';
import { API_BASE, isAbort, request } from './apiRequest';
import { TIMEOUT_MS } from './apiTimeout';
import { pagesLeft, writesSent } from './earlyRequests';
import {
  initialAnswer,
  initialUrlLike,
  rendersOnServer,
  useInitialAnswer,
  withInitial,
} from './initialAnswers';
import type { InitialAnswer } from './initialAnswers';

export interface ResourceState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** The `code` of the API error behind `error`, if the server sent one. */
  errorCode: string | null;
  /** When the data was last loaded successfully (epoch milliseconds). */
  loadedAt: number | null;
}

export interface LoadOptions<P> {
  /** Reloads even if data is already present and starts a new request instead of joining one. */
  force?: boolean;
  /** Passed to the URL builder of the resource, e.g. a date. */
  param?: P;
  /** Reloads data older than this many milliseconds; it stays shown until the answer is there. */
  maxAge?: number;
  /**
   * For a page that opens and wants the current state every time: loaded data stays shown and is
   * asked for again, but a running request is joined and an answer loaded ahead for this visit
   * (`prefetch`) counts as the new one.
   */
  visit?: boolean;
}

export interface Resource<T, P = void> {
  state: ResourceState<T>;
  /**
   * Loads the data. It is skipped while the shown data was loaded from the same URL and is
   * neither outdated nor older than `maxAge`. A newer load always wins over an older answer
   * still in flight, and the promise of a replaced load settles with the newer one.
   */
  load: (options?: LoadOptions<P>) => Promise<void>;
  /**
   * Loads the data ahead of the page that shows it, while nothing current is there. It never
   * replaces a running request and shows neither loading nor an error; a load of the page joins it.
   */
  prefetch: (param?: P) => Promise<void>;
  /**
   * Marks the data as outdated, e.g. after it was changed on another page: the next load asks
   * the server again, and the data stays shown until the answer is there.
   */
  invalidate: () => void;
  /**
   * Shows the view a write answered with; a load still in flight was asked before the write and
   * must not bring the old data back.
   */
  set: (data: T) => void;
  /** Whether data is shown that is not outdated and, with `maxAge`, not older than that. */
  isCurrent: (maxAge?: number) => boolean;
}

/** A resource whose server keeps a copy of external data and can be told to read it again. */
export interface RefreshableResource<T, P = void> extends Resource<T, P> {
  /** Starts a new request that has the server read the external data again. */
  refresh: (param?: P) => Promise<void>;
}

export interface ResourceOptions<T, R = T> {
  /** Starts as not loading, for data that is only loaded on request (default: loading). */
  idle?: boolean;
  /** Shown when loading fails and the error has no message of its own. */
  loadError?: string;
  /** Turns the answer into the data that is shown, e.g. sorts it. */
  transform?: (answer: R) => T;
  /** Called when a request starts, but not for a load that joins a running one. */
  onRequest?: () => void;
  /** Turns a load error into the text shown (default: `errorMessage(error, loadError)`). */
  describeError?: (error: unknown, fallback: string) => string;
  /**
   * For an address with a parameter: which one may come with the HTML (`initialAnswers.ts`). A map
   * takes its key from the first group.
   */
  initialUrl?: RegExp;
  /** Adds `refresh()`, which loads the URL with `refresh=true` appended. */
  refreshable?: boolean;
}

export const LOAD_FAILED =
  'Die Daten konnten nicht geladen werden. Prüfe deine Internetverbindung und tippe auf „Erneut versuchen“.';

export function emptyState<T>(loading: boolean): ResourceState<T> {
  return { data: null, loading, error: null, errorCode: null, loadedAt: null };
}

/** `url` with `refresh=true`, which has the server read CampFlow again instead of its last read. */
export function refreshUrl(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}refresh=true`;
}

interface LoadRequest {
  /** What the data is of; a load of another identity never counts as the data being current. */
  identity: string;
  /** What is requested; differs from `identity` for a refresh, which asks for the same data. */
  url: string;
  force?: boolean;
  maxAge?: number;
  visit?: boolean;
}

/** How long an answer loaded ahead counts as the one of the visit it was loaded for. */
const AHEAD_MAX_AGE_MS = 10_000;

/** A running request and what it was asked for. */
interface Pending {
  identity: string;
  promise: Promise<void>;
  revision: number;
  /** Loaded ahead (`prefetch`) and not joined by a page yet, so nothing of it shows. */
  ahead: boolean;
  /** `writesSent()` when it started. */
  writes: number;
  /** `pagesLeft()` when a page last asked for it. */
  page: number;
}

/** What a state already shows from the HTML (`initialAnswers.ts`). */
interface InitialData {
  identity: string;
  outdated: boolean;
}

interface Cell<T> {
  load: (request: LoadRequest) => Promise<void>;
  prefetch: (request: Pick<LoadRequest, 'identity' | 'url'>) => Promise<void>;
  invalidate: () => void;
  set: (data: T) => void;
  isCurrent: (maxAge?: number) => boolean;
  settled: () => Promise<void>;
  failures: () => number;
}

/** Loads `url` and says whether the server sent an outdated answer while it reads a new one. */
function fetchOrStale<R>(
  url: string,
  signal: AbortSignal
): Promise<{ answer: R; outdated: boolean }> {
  return request(
    url,
    { signal, headers: { [STALE_OK_HEADER]: '1' } },
    TIMEOUT_MS.read,
    async (response) => ({
      answer: (await response.json()) as R,
      outdated: response.headers.get(STALE_HEADER) === '1',
    })
  );
}

/**
 * The loading rules of one piece of data, working on the reactive `state` it is given: abort of
 * replaced requests, joining a running request, revisions for `invalidate` and `set`, `maxAge`.
 */
export function createCell<T, R = T>(
  state: ResourceState<T>,
  {
    loadError = LOAD_FAILED,
    transform,
    describeError = errorMessage,
    onRequest,
  }: Pick<ResourceOptions<T, R>, 'loadError' | 'transform' | 'describeError' | 'onRequest'>,
  initial?: InitialData
): Cell<T> {
  let latest = 0;
  let running: AbortController | null = null;
  let pending: Pending | null = null;
  /** The request for the new answer after an outdated one; nothing joins it (`follow`). */
  let following: Promise<void> | null = null;
  let failures = 0;
  /** The shown data was loaded ahead and no page has used it yet. */
  let ahead: { at: number; writes: number } | null =
    initial && !initial.outdated ? { at: Date.now(), writes: writesSent() } : null;
  /** Counts `invalidate` calls; the shown data is current while it matches `loadedRevision`. */
  let revision = 0;
  let loadedRevision = initial?.outdated ? -1 : 0;
  /** What the shown data was loaded from; `null` for data that only `set` has shown. */
  let loadedIdentity: string | null = initial?.identity ?? null;

  function isCurrent(maxAge?: number): boolean {
    const expired =
      maxAge !== undefined && (state.loadedAt === null || Date.now() - state.loadedAt >= maxAge);
    return state.data !== null && loadedRevision === revision && !expired;
  }

  function show(answer: R): void {
    state.data = transform ? transform(answer) : (answer as unknown as T);
    state.loadedAt = Date.now();
    // An answer loaded ahead did not clear the error of an earlier load when it started
    state.error = null;
    state.errorCode = null;
  }

  /**
   * After an outdated answer: waits for the new one and shows it, unless something newer was
   * loaded or set meanwhile. A failure keeps the outdated data and says that it is not current.
   */
  async function follow(url: string, id: number): Promise<void> {
    const controller = (running = new AbortController());
    try {
      onRequest?.();
      const answer = await fetchApi<R>(url, controller.signal);
      if (id === latest) show(answer);
    } catch (error: unknown) {
      if (id === latest && !controller.signal.aborted) fail(error);
    } finally {
      if (running === controller) running = null;
    }
  }

  function fail(error: unknown): void {
    failures++;
    state.error = describeError(error, loadError);
    state.errorCode = (error instanceof ApiError && error.code) || null;
  }

  /** Whether an answer loaded ahead still stands for a request sent now. */
  function aheadUsable(): boolean {
    return !!ahead && ahead.writes === writesSent() && Date.now() - ahead.at < AHEAD_MAX_AGE_MS;
  }

  function sameData(identity: string): boolean {
    return loadedIdentity === null || loadedIdentity === identity;
  }

  function load({ identity, url, force = false, maxAge, visit }: LoadRequest): Promise<void> {
    if (rendersOnServer()) return Promise.resolve();
    // Data loaded ahead is used by one load; too old or from before a write it does not count
    const usable = ahead ? aheadUsable() : !visit;
    ahead = null;
    if (!force && usable && sameData(identity) && isCurrent(maxAge)) return Promise.resolve();
    // A request started before a write or before the data was marked as outdated may have the old data
    if (
      !force &&
      pending?.identity === identity &&
      pending.revision === revision &&
      pending.writes === writesSent()
    ) {
      pending.page = pagesLeft();
      if (pending.ahead) {
        pending.ahead = false;
        showLoading();
      }
      return pending.promise;
    }
    return start(identity, url, false);
  }

  function prefetch({ identity, url }: Pick<LoadRequest, 'identity' | 'url'>): Promise<void> {
    if (running) return pending?.promise ?? Promise.resolve();
    if (sameData(identity) && isCurrent() && (!ahead || aheadUsable())) return Promise.resolve();
    return start(identity, url, true);
  }

  function showLoading(): void {
    state.loading = true;
    state.error = null;
    state.errorCode = null;
  }

  function start(identity: string, url: string, quiet: boolean): Promise<void> {
    const id = ++latest;
    const started = revision;
    // The request of a replaced load is cancelled, not only ignored
    running?.abort();
    const controller = (running = new AbortController());
    if (!quiet) showLoading();
    onRequest?.();
    const entry: Pending = {
      identity,
      promise: Promise.resolve(),
      revision: started,
      ahead: quiet,
      writes: writesSent(),
      page: pagesLeft(),
    };
    const promise = (async () => {
      let outdated = false;
      try {
        const loaded = await fetchOrStale<R>(url, controller.signal);
        if (id === latest) {
          show(loaded.answer);
          outdated = loaded.outdated;
          loadedRevision = started;
          loadedIdentity = identity;
          ahead = entry.ahead ? { at: Date.now(), writes: entry.writes } : null;
        }
      } catch (error: unknown) {
        if (id === latest && isAbort(error)) {
          // Ended with the page that was left: not an error, and asked again only if the next
          // page has joined it meanwhile
          if (entry.page === pagesLeft()) void start(identity, url, entry.ahead);
        } else if (id === latest && !entry.ahead) fail(error);
      }
      // A replaced load settles together with the newer one, so callers see its result
      if (id !== latest) return pending?.promise;
      pending = null;
      running = null;
      // A page that never asked keeps the state it starts with after a failure
      if (!entry.ahead || ahead) state.loading = false;
      if (outdated) {
        const newer = (following = follow(url, id).finally(() => {
          if (following === newer) following = null;
        }));
      }
    })();
    entry.promise = promise;
    pending = entry;
    return promise;
  }

  function invalidate(): void {
    revision++;
  }

  function set(data: T): void {
    // The new answer to an outdated one is still on its way: the next load has to ask again
    const outdated = running !== null && pending === null;
    latest++;
    running?.abort();
    running = null;
    pending = null;
    ahead = null;
    state.data = data;
    state.loadedAt = Date.now();
    state.error = null;
    state.errorCode = null;
    state.loading = false;
    loadedRevision = outdated ? revision - 1 : revision;
  }

  async function settled(): Promise<void> {
    while (pending || following) await (pending?.promise ?? following);
  }

  return {
    load,
    prefetch,
    invalidate,
    set,
    isCurrent,
    settled,
    failures: () => failures,
  };
}

/** The state of data that came with the HTML. */
export function shownInitially<T, R>(
  answer: InitialAnswer,
  transform?: (answer: R) => T
): ResourceState<T> {
  const data = transform ? transform(answer.data as R) : (answer.data as T);
  return { ...emptyState<T>(false), data, loadedAt: Date.now() };
}

/** What a cell starts with, if the answer for `url` came with the HTML. */
export function startWith(url: string): InitialData | undefined {
  const answer = useInitialAnswer(url);
  return answer && { identity: url.slice(API_BASE.length), outdated: answer.outdated };
}

/**
 * A store for data from the API. Loads without `force` are skipped while the shown data came
 * from the same URL and join a running request for it; `endpoint` may build the URL from `param`.
 */
export function createResource<T, P = void, R = T>(
  endpoint: string | ((param: P) => string),
  options: ResourceOptions<T, R> & { refreshable: true }
): RefreshableResource<T, P>;
export function createResource<T, P = void, R = T>(
  endpoint: string | ((param: P) => string),
  options?: ResourceOptions<T, R>
): Resource<T, P>;
export function createResource<T, P = void, R = T>(
  endpoint: string | ((param: P) => string),
  options: ResourceOptions<T, R> = {}
): Resource<T, P> | RefreshableResource<T, P> {
  const loaded = $state<ResourceState<T>>(emptyState(!options.idle));
  // On the server another one for each request
  const initialUrl = (): string | undefined =>
    typeof endpoint === 'string' ? `${API_BASE}${endpoint}` : initialUrlLike(options.initialUrl);
  const state = withInitial(loaded, () => {
    const url = initialUrl();
    const answer = url === undefined ? undefined : initialAnswer(url);
    return answer && shownInitially<T, R>(answer, options.transform);
  });
  const url = initialUrl();
  const cell = createCell<T, R>(state, options, url === undefined ? undefined : startWith(url));
  const urlOf = (param?: P): string =>
    typeof endpoint === 'string' ? endpoint : endpoint(param as P);

  const resource: Resource<T, P> = {
    state,
    load: ({ param, ...rest } = {}) => {
      const url = urlOf(param);
      return cell.load({ identity: url, url, ...rest });
    },
    prefetch: (param) => {
      const url = urlOf(param);
      return cell.prefetch({ identity: url, url });
    },
    invalidate: cell.invalidate,
    set: cell.set,
    isCurrent: cell.isCurrent,
  };
  if (!options.refreshable) return resource;
  return {
    ...resource,
    refresh: (param) => {
      const identity = urlOf(param);
      return cell.load({ identity, url: refreshUrl(identity), force: true });
    },
  };
}
