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
const state = $state<{ ich: Ich | null }>({ ich: null });

export const ichStore = withInitial(state, () => {
  const answer = initialAnswer('/api/intern/ich')?.data as Ich | undefined;
  return answer && { ich: answer };
});

/** A running request for the person. */
interface Loading {
  controller: AbortController;
  /** The account it was asked for; `null` while the login is not known yet. */
  account: string | null;
  /** `pagesLeft()` when a page last asked for it. */
  page: number;
}

/** This page has asked already. */
let started = false;
let running: Loading | null = null;

const account = (): string | null => authStore.principal?.userId ?? null;

function ofOtherAccount(loading: Loading): boolean {
  return loading.account !== null && loading.account !== account();
}

/**
 * Starts loading, unless this page did already or the page before still waits for the answer.
 * Templates ask through `isIch`, so it changes state only after an `await`; a page that marks own
 * entries calls it on opening, so the answer does not have to wait for its list.
 */
export function ladeIch(): void {
  if (typeof window === 'undefined') return;
  if (running) running.page = pagesLeft();
  if (started) return;
  started = true;
  if (!running || ofOtherAccount(running)) void load();
}

async function load(): Promise<void> {
  running?.controller.abort();
  const mine: Loading = {
    controller: new AbortController(),
    account: account(),
    page: pagesLeft(),
  };
  running = mine;
  await Promise.resolve();
  void fetchPrincipal().then(() => (mine.account ??= account()));
  let again = false;
  try {
    const ich = await fetchApi<Ich>('/intern/ich', mine.controller.signal);
    if (running !== mine) return;
    again = ofOtherAccount(mine);
    if (!again) ichStore.ich = ich;
  } catch (error: unknown) {
    if (running !== mine) return;
    /* Without the link the names from the Microsoft account still mark own entries. */
    if (isAbort(error)) {
      // Ended with the page that was left (`leaveEarlyAnswers`): only the next one may ask again
      again = mine.page === pagesLeft();
      started = again;
    }
  }
  running = null;
  if (again) void load();
}

/** Loads the link again, e.g. after it was saved in the module „Personen“. */
export function reloadIch(): void {
  started = true;
  void load();
}

// Pages change without a full load, so each new page asks once again. Before the change: the new
// page may ask before the event after it
if (typeof document !== 'undefined') {
  document.addEventListener('astro:before-preparation', () => {
    started = false;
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
  return !!person.name && isOwnName(authStore.principal, person.name);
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
