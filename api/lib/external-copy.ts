import { AsyncLocalStorage } from 'node:async_hooks';
import { STALE_HEADER, STALE_OK_HEADER } from './external-copy-headers';

/**
 * Answers from slow services (CampFlow, the Playwright API, Graph) kept in the memory of this
 * process. A page that says it can handle it (`STALE_OK_HEADER`) gets the last answer at once
 * while a new one is read; the response then carries `STALE_HEADER`, and the page asks again
 * without the request header and waits for the new answer. Everybody else (writes, jobs, pages
 * that ask only once) waits for an answer that is at most `freshMs` old, as without a copy.
 */

interface StaleContext {
  /** Whether an outdated answer was used for this request. */
  used: boolean;
}

const storage = new AsyncLocalStorage<StaleContext>();

/** The parts of a request and an answer used here; the types of the web must not need the server's. */
interface StaleRequest {
  method: string;
  url: string;
  headers: { get(name: string): string | null };
}
interface StaleAnswer {
  status?: number;
  headers?: ConstructorParameters<typeof Headers>[0];
}

/** Runs a request; only a GET that asks for it may be answered with an outdated copy. */
export async function withStaleCopies<T extends StaleAnswer>(
  request: StaleRequest,
  work: () => Promise<T>
): Promise<T> {
  if (request.method !== 'GET' || request.headers.get(STALE_OK_HEADER) !== '1') return work();
  // Asked for new data: the page would repeat the whole refresh to replace an outdated part
  if (new URL(request.url).searchParams.get('refresh') === 'true') return work();
  const context: StaleContext = { used: false };
  const response = await storage.run(context, work);
  const status = response.status ?? 200;
  if (!context.used || status >= 500) return response;
  // The page shows an error instead of asking again, but e.g. a new Aktion is only missing in the
  // outdated list: the current one decides
  if (status >= 400) return work();
  const headers = new Headers(response.headers);
  headers.set(STALE_HEADER, '1');
  return { ...response, headers: Object.fromEntries(headers.entries()) };
}

/** Runs `work` without outdated copies, for a result that is kept longer than the request. */
export function withCurrentCopies<T>(work: () => Promise<T>): Promise<T> {
  return storage.exit(work);
}

export interface ExternalCopyOptions {
  /** Up to this age the copy counts as current for everyone. */
  freshMs: number;
  /** After this age the copy is dropped from memory, also without another request. */
  keepMs: number;
}

export interface ExternalCopy<T> {
  /** The copy or a new answer, by the rules above. Callers must not change the result. */
  read: () => Promise<T>;
  /** Like `read`, with the time the service was asked. */
  readWithTime: () => Promise<{ value: T; loadedAt: Date }>;
  /** Reads the service now, with another request if given, and keeps the answer. */
  refresh: (load?: () => Promise<T>) => Promise<T>;
  /** Starts reading a copy that is missing or outdated, without waiting for it or failing. */
  warm: () => void;
  /** Drops the copy; an answer still on its way was asked before and is not kept either. */
  forget: () => void;
  /** Whether an answer is held or on its way. */
  held: () => boolean;
}

/** After a failed read in the background, the outdated copy is used this long without a new try. */
const RETRY_AFTER_MS = 30_000;

interface Held<T> {
  value: T;
  /** When the service was asked: what the page shows as the time of the data. */
  askedAt: number;
  /** When the answer was there; its age counts from here, because some take half a minute. */
  arrivedAt: number;
}

export function createExternalCopy<T>(
  load: () => Promise<T>,
  { freshMs, keepMs }: ExternalCopyOptions
): ExternalCopy<T> {
  let held: Held<T> | undefined;
  let running: Promise<Held<T>> | undefined;
  let failedAt = -Infinity;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  function keep(answer: Held<T> | undefined): void {
    // The timer of a replaced answer would hold on to it
    clearTimeout(expiry);
    held = answer;
    if (!answer) return;
    expiry = setTimeout(() => (held = undefined), keepMs);
    // Must not keep a job or a script running
    expiry.unref?.();
  }

  function start(request: () => Promise<T>): Promise<Held<T>> {
    const askedAt = Date.now();
    // Outside the context of the request: an answer built from other copies must not contain outdated ones
    const current: Promise<Held<T>> = storage.exit(request).then(
      (value) => {
        const answer = { value, askedAt, arrivedAt: Date.now() };
        // Replaced by `refresh` or `forget` meanwhile
        if (running === current) {
          running = undefined;
          failedAt = -Infinity;
          keep(answer);
        }
        return answer;
      },
      (error: unknown) => {
        if (running === current) {
          running = undefined;
          failedAt = Date.now();
        }
        throw error;
      }
    );
    running = current;
    return current;
  }

  const age = (answer: Held<T>): number => Date.now() - answer.arrivedAt;

  async function current(): Promise<Held<T>> {
    if (held && age(held) < freshMs) return held;
    const context = storage.getStore();
    if (!held || age(held) >= keepMs || !context) return running ?? start(load);
    const outdated = held;
    if (!running) {
      // The service failed just now: the page would only wait for the next failure
      if (Date.now() - failedAt < RETRY_AFTER_MS) return outdated;
      warm();
    }
    context.used = true;
    return outdated;
  }

  function warm(): void {
    if (running || (held && age(held) < freshMs)) return;
    if (Date.now() - failedAt < RETRY_AFTER_MS) return;
    start(load).catch(() => {
      // The next request that waits for an answer reports the failure
    });
  }

  return {
    read: async () => (await current()).value,
    async readWithTime() {
      const { value, askedAt } = await current();
      return { value, loadedAt: new Date(askedAt) };
    },
    refresh: async (request = load) => (await start(request)).value,
    warm,
    forget() {
      keep(undefined);
      running = undefined;
      failedAt = -Infinity;
    },
    held: () => held !== undefined || running !== undefined,
  };
}

export interface ExternalCopies<K, T> {
  /** The copy of one key, created on first use. */
  of: (key: K) => ExternalCopy<T>;
  /** Drops the copies of all keys. */
  forget: () => void;
}

/** One copy per key, e.g. per mailbox; the least recently used ones make room for new keys. */
export function createExternalCopies<K extends string, T>(
  load: (key: K) => Promise<T>,
  options: ExternalCopyOptions & { maxKeys: number }
): ExternalCopies<K, T> {
  const copies = new Map<K, ExternalCopy<T>>();
  return {
    of(key) {
      const copy = copies.get(key) ?? createExternalCopy(() => load(key), options);
      // Moves the key to the end, so the first one is the least recently used
      copies.delete(key);
      copies.set(key, copy);
      const [oldest] = copies.keys();
      if (copies.size > options.maxKeys && oldest !== undefined) {
        // Its timer would keep the answer in memory
        copies.get(oldest)?.forget();
        copies.delete(oldest);
      }
      return copy;
    },
    forget() {
      for (const copy of copies.values()) copy.forget();
      copies.clear();
    },
  };
}
