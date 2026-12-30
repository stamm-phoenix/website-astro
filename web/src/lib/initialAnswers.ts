/**
 * Answers of the API the server already put into the HTML of a page of the Leitendenbereich
 * (`app/src/lib/server/initialAnswers.ts`), so its first view shows data before any code runs.
 *
 * The stores live once per process. On the server they serve everyone, so nothing of a person may
 * ever be written into them: there a store only looks at the answers of the request being rendered.
 * In the browser it starts with them.
 */
export interface InitialAnswer {
  data: unknown;
  /** The server sent an old copy while it reads a new one (`STALE_HEADER`). */
  outdated: boolean;
}

/** By the address asked for, e.g. `/api/intern/favoriten`. */
export type InitialAnswers = Record<string, InitialAnswer>;

/** The element that holds them as JSON. */
export const INITIAL_ANSWERS_ID = 'phoenix-initial';
/** Older answers still show, but are asked for again, e.g. in a tab that was asleep. */
const MAX_AGE_MS = 30_000;

let ofRequest: (() => InitialAnswers | undefined) | undefined;

/** Set once by the server: the answers of the request being rendered. */
export function provideInitialAnswers(read: () => InitialAnswers | undefined): void {
  ofRequest = read;
}

/** In the browser: `undefined` until read, `null` once they no longer count. */
let ofPage: InitialAnswers | null | undefined;
/** Addresses a store started with; asking again means asking the server. */
const used = new Set<string>();

function current(): InitialAnswers | undefined {
  if (typeof window === 'undefined') return ofRequest?.();
  if (ofPage === undefined && typeof document !== 'undefined') {
    const json = document.getElementById(INITIAL_ANSWERS_ID)?.textContent;
    ofPage = json ? (JSON.parse(json) as InitialAnswers) : null;
  }
  return ofPage ?? undefined;
}

/** Whether a page is being rendered on the server, where a store must not load anything. */
export function rendersOnServer(): boolean {
  return typeof window === 'undefined' && ofRequest?.() !== undefined;
}

export function initialAnswer(url: string): InitialAnswer | undefined {
  const answers = current();
  if (!answers || !Object.hasOwn(answers, url)) return undefined;
  const answer = answers[url];
  const old = typeof window !== 'undefined' && performance.now() > MAX_AGE_MS;
  return old ? { ...answer, outdated: true } : answer;
}

/** The address among the answers that fits, for a store whose address depends on the page. */
export function initialUrlLike(pattern: RegExp | undefined): string | undefined {
  return pattern && Object.keys(current() ?? {}).find((url) => pattern.test(url));
}

/** `initialAnswer` for a store that shows it from now on: the next request is sent. */
export function useInitialAnswer(url: string): InitialAnswer | undefined {
  // The first request may be what loads the store on the server, and the store outlives it
  if (typeof window === 'undefined') return undefined;
  const answer = initialAnswer(url);
  if (answer && !answer.outdated) used.add(url);
  return answer;
}

/** The answer for the first request of the code that does not start with it; once. */
export function takeInitialAnswer(url: string): InitialAnswer | undefined {
  if (used.has(url)) return undefined;
  const answer = initialAnswer(url);
  if (answer) used.add(url);
  return answer;
}

/** Forgets one answer, or all of them once the page works or something was written. */
export function dropInitialAnswers(url?: string): void {
  if (typeof window === 'undefined') return;
  if (url === undefined) ofPage = null;
  else used.add(url);
}

/**
 * `state` with what `view` makes of the initial answers. In the browser they are written into it.
 * On the server the result only reads: what it shows belongs to the request being rendered.
 */
export function withInitial<T extends object>(state: T, view: () => Partial<T> | undefined): T {
  if (typeof window !== 'undefined') return Object.assign(state, view());
  const views = new WeakMap<InitialAnswers, Partial<T>>();
  const shownOf = (): Partial<T> => {
    const answers = current();
    if (!answers) return {};
    let shown = views.get(answers);
    if (!shown) views.set(answers, (shown = view() ?? {}));
    return shown;
  };
  return new Proxy(state, {
    get(target, key) {
      const shown = shownOf();
      return Reflect.get(Object.hasOwn(shown, key) ? shown : target, key) as unknown;
    },
    // For a component that takes the state as its props (`{...state}`)
    getOwnPropertyDescriptor(target, key) {
      const shown = shownOf();
      return Reflect.getOwnPropertyDescriptor(Object.hasOwn(shown, key) ? shown : target, key);
    },
    // For a state with one entry per key
    ownKeys: (target) => [...new Set([...Reflect.ownKeys(target), ...Reflect.ownKeys(shownOf())])],
    // Rendering must not change what the next request sees
    set: (target, key, value) => (current() ? true : Reflect.set(target, key, value)),
  });
}
