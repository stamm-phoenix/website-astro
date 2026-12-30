import { untrack } from 'svelte';
import { fetchApi } from './api';
import { isAbort } from './apiRequest';
import { authStore, fetchPrincipal, isOwnName } from './authStore.svelte';
import { pagesLeft } from './earlyRequests';
import { initialAnswer, withInitial } from './initialAnswers';
import { istVerknuepftePerson } from './personen';
import type { PersonMerkmale } from './personen';
import type { CampflowPerson } from '../../../api/lib/campflow';
import type { Ich } from '../../../api/lib/personen-model';

/**
 * The logged-in person and their CampFlow person from the module „Personen“
 * (`docs/personen.md`), to mark own entries with „(ich)“. Loaded once per page, on the first
 * question; until then, and without a link, the name from the Microsoft account decides.
 */
const state = $state<{ ich: Ich | null; account: string | null }>({ ich: null, account: null });

const account = (): string | null => authStore.principal?.userId ?? null;

const loaded = withInitial(state, () => {
  const answer = initialAnswer('/api/intern/ich')?.data as Ich | undefined;
  return answer && { ich: answer, account: account() };
});

export const ichStore = {
  /** `null` while unknown, also when the last answer was for another account. */
  get ich(): Ich | null {
    return ofOtherAccount(loaded) ? null : loaded.ich;
  },
};

const gleich = (login: string): string => login.trim().toLowerCase();

/**
 * The login the server answers for. After a new login in another tab that is not the one this
 * tab started with: the last answer about the person tells.
 */
function angemeldet(): string | null {
  const login = ichStore.ich?.login ?? authStore.principal?.userDetails;
  return login ? gleich(login) : null;
}

/** An answer in which the server matched the own entries (`ich`) of `login`. */
interface MitEigenen {
  ich?: string[] | null;
  login?: string;
}

/** Whether the answer was for the account that is logged in now. */
export function vomKonto({ login }: MitEigenen): boolean {
  return login === undefined || gleich(login) === angemeldet();
}

/**
 * The own entries the server matched; `null` when it could not compare, then the names decide.
 * None while the answer is of another account: a namesake must not pass for the person until the
 * server has compared again (`beiAnderemKonto`).
 */
export function eigeneVon(answer: MitEigenen | null | undefined): string[] | null {
  if (!answer) return null;
  return vomKonto(answer) ? (answer.ich ?? null) : [];
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- callbacks, never rendered
const nachAntwort = new Set<() => void>();

/** One loaded answer with own entries, as its store sees it. */
interface Geladenes {
  state: () => { data: MitEigenen | null; error: string | null } | undefined;
  /** Loads it like a visit, which asks for data that was invalidated. */
  load: () => Promise<void>;
  invalidate: () => void;
  /** Whether a visit takes the data as it is, i.e. it was not invalidated since it was loaded. */
  isCurrent: () => boolean;
  /** Waits for a running load without starting one. */
  settled: () => Promise<void>;
  /** Grows each time it could not be loaded. */
  failures: () => number;
}

/**
 * Loads the shown answer again when the server turns out to know another account than the one it
 * was for. Checked once per answer about the person, and at once if this page has it, so an
 * answer that still differs, e.g. because the account changed again, starts no loop. Returns how
 * to stop, when the page closes.
 */
export function beiAnderemKonto(geladenes: Geladenes): () => void {
  const { state, load, invalidate, isCurrent, settled, failures } = geladenes;
  const fremd = (): boolean => {
    const data = state()?.data;
    return !!data && !vomKonto(data);
  };
  let offen = true;
  const beimOeffnen = failures();
  const pruefe = async (): Promise<void> => {
    // A running load may be of either account: its answer tells. Not only while `loading`, which
    // is off once an outdated copy shows and the new answer is on its way
    await settled();
    if (!offen || !fremd()) return;
    // Asking failed since this page opened: by itself for data that was invalidated or an outdated
    // copy, or with „Neu laden“. The error alone may be from the time of the old account
    if (!isCurrent() || (state()?.error && failures() !== beimOeffnen)) return;
    invalidate();
    await load();
  };
  const antwort = (): void => void pruefe();
  nachAntwort.add(antwort);
  // Chosen on a page that knows already, e.g. another Kostenstelle: no further answer will come.
  // Before that the known person may be the one of an earlier page. An effect that starts this
  // follows its own choice, not the state read here: a failed load would start it again and again
  if (knownOn === pagesLeft() && !running) untrack(antwort);
  return () => {
    offen = false;
    nachAntwort.delete(antwort);
  };
}

/** A request for the person, running or answered. */
interface Loading {
  controller: AbortController;
  /** The account it was asked for; `null` while the login is not known yet. */
  account: string | null;
  /** `pagesLeft()` when a page last asked for it. */
  page: number;
}

/** `pagesLeft()` of the page that has asked already; `null` for none. */
let askedOn: number | null = null;
/** `pagesLeft()` when the server last said who one is; `null` before that. */
let knownOn: number | null = null;
let running: Loading | null = null;
let last: Loading | null = null;

function ofOtherAccount(of: { account: string | null }): boolean {
  return of.account !== null && of.account !== account();
}

/**
 * Starts loading, unless this page did already for this account or the page before still waits for
 * the answer. Templates ask through `isIch`, so it changes state only after an `await`; a page that
 * marks own entries calls it on opening, so the answer does not have to wait for its list.
 */
export function ladeIch(): void {
  if (typeof window === 'undefined') return;
  const page = pagesLeft();
  if (running) running.page = page;
  if (askedOn === page && !(last && ofOtherAccount(last))) return;
  askedOn = page;
  if (!running || ofOtherAccount(running)) void load();
}

async function load(): Promise<void> {
  running?.controller.abort();
  const mine: Loading = {
    controller: new AbortController(),
    account: account(),
    page: pagesLeft(),
  };
  running = last = mine;
  await Promise.resolve();
  void fetchPrincipal().then(() => {
    mine.account ??= account();
    if (last === mine && running === null && state.ich) state.account ??= mine.account;
  });
  let again: boolean;
  try {
    const ich = await fetchApi<Ich>('/intern/ich', mine.controller.signal);
    if (running !== mine) return;
    again = ofOtherAccount(mine);
    if (!again) {
      Object.assign(state, { ich, account: mine.account });
      knownOn = pagesLeft();
      for (const antwort of nachAntwort) antwort();
    }
  } catch (error: unknown) {
    if (running !== mine) return;
    /* Without the link the names from the Microsoft account still mark own entries. */
    // Ended with the page that was left (`leaveEarlyAnswers`): only the next one may ask again
    again = isAbort(error) && mine.page === pagesLeft();
  }
  running = null;
  if (again) void load();
}

/** Loads the link again, e.g. after it was saved in the module „Personen“. */
export function reloadIch(): void {
  askedOn = pagesLeft();
  void load();
}

// Pages change without a full load, so each new page asks once again. In SvelteKit `pagesLeft`
// tells; in Astro this event, which comes only once a page really changes: unsaved input can
// still keep it at `astro:before-preparation`
if (typeof document !== 'undefined') {
  document.addEventListener('astro:before-swap', () => {
    askedOn = knownOn = null;
  });
}

/**
 * Whether a person is the logged-in one: the linked CampFlow person itself, a registration with
 * its primary address (CampFlow keeps registrations to events as persons of their own), or the
 * same name as in CampFlow or the Microsoft account. A namesake in the member list never is.
 */
export function isIch(person: PersonMerkmale): boolean {
  ladeIch();
  const linked = istVerknuepftePerson(ichStore.ich?.campflow ?? null, person);
  if (linked !== undefined) return linked;
  const { principal } = authStore;
  // The name of the login this tab started with says nothing about another one
  if (!principal || angemeldet() !== gleich(principal.userDetails)) return false;
  return !!person.name && isOwnName(principal, person.name);
}

/**
 * `isIch` for a person as CampFlow sends it, e.g. a registration to an event. `eigene` are the IDs
 * the server matched by the primary address of the linked person (`ich` of the Aktion); `null`
 * or missing when it could not compare, then the names decide.
 */
export function isIchCampflow(
  person: CampflowPerson,
  eigene: readonly string[] | null = null
): boolean {
  const name = person.name as { first_name?: unknown; last_name?: unknown } | null | undefined;
  const parts = [name?.first_name, name?.last_name].filter(
    (part): part is string => typeof part === 'string' && part.trim() !== ''
  );
  return isIch({
    id: person.id,
    name: parts.join(' '),
    ich: eigene ? eigene.includes(person.id) : undefined,
  });
}
