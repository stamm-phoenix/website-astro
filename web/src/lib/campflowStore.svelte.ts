import { beiAnderemKonto } from './ichStore.svelte';
import { createResource } from './resource.svelte';
import { createResourceMap } from './resourceMap.svelte';
import type { AktionBeitraegeData, CampflowEvent, CampflowEventDetail } from './types/aktionen';

const LOAD_ERROR =
  'Die Termine aus CampFlow konnten nicht geladen werden. Prüfe deine Internetverbindung und lade die Seite neu.';

const campflowEvents = createResource<CampflowEvent[]>('/intern/aktionen', {
  loadError: LOAD_ERROR,
});

/** All CampFlow events (`data`, `loading`, `error`). */
export const campflowEventsStore = campflowEvents.state;

let eventsRunning: Promise<void> | null = null;

/** Loads all CampFlow events; `force` reloads even if data is already present. */
export function fetchCampflowEvents({ force = false }: { force?: boolean } = {}): Promise<void> {
  // A forced load joins a request that is already running instead of cancelling it
  if (eventsRunning) return eventsRunning;
  const promise = campflowEvents.load({ force }).finally(() => {
    if (eventsRunning === promise) eventsRunning = null;
  });
  eventsRunning = promise;
  return promise;
}

const details = createResourceMap<CampflowEventDetail>(
  (id) => `/intern/aktionen/${encodeURIComponent(id)}`,
  {
    loadError: LOAD_ERROR,
    initialUrl: /^\/api\/intern\/aktionen\/([^/?]+)$/,
  }
);
/** The event asked for last: the one a page shows, whose loading and error count. */
let shownId = $state<string | null>(null);

/** The events with their participants by ID, and the loading state of the one asked for last. */
export const campflowDetailStore = {
  get data(): Record<string, CampflowEventDetail> {
    return Object.fromEntries(
      Object.entries(details.state).flatMap(([id, { data }]) => (data ? [[id, data]] : []))
    );
  },
  get loading(): boolean {
    // Before the page asks, an Aktion may already be there with the HTML
    if (shownId === null) return Object.keys(details.state).length === 0;
    return details.state[shownId]?.loading === true;
  },
  get error(): string | null {
    return (shownId !== null && details.state[shownId]?.error) || null;
  },
};

/** Loads one event with its participants; cached per event id unless `force` is set. */
export function fetchCampflowEvent(
  id: string,
  { force = false }: { force?: boolean } = {}
): Promise<void> {
  shownId = id;
  // A forced load joins a request that is already running instead of cancelling it
  return details.load(id, { force: force && !details.state[id]?.loading });
}

/** For a page that shows the event: keeps its own registrations those of the current account. */
export function halteAktionAktuell(id: string): () => void {
  return beiAnderemKonto({
    state: () => details.state[id],
    load: () => details.load(id),
    invalidate: () => details.invalidate(id),
    isCurrent: () => details.isCurrent(id),
    settled: () => details.settled(id),
    failures: () => details.failures(id),
  });
}

/** Loads events or one event ahead of the page that shows them, see `Resource.prefetch`. */
export const prefetchCampflowEvents = campflowEvents.prefetch;
export const prefetchCampflowEvent = details.prefetch;

/**
 * The Beiträge of the participants of one Aktion, read from CampFlow by the Playwright API. It
 * keeps the last read; `refresh` reads CampFlow again (a few seconds).
 */
export const aktionBeitraegeStore = createResource<AktionBeitraegeData, string>(
  (id) => `/intern/aktionen/${encodeURIComponent(id)}/beitraege`,
  {
    idle: true,
    refreshable: true,
    initialUrl: /^\/api\/intern\/aktionen\/[^/?]+\/beitraege$/,
  }
);

/**
 * Forgets the loaded events, so the next visit loads them again, e.g. with the own registrations
 * (`ich`) after the link in the module „Personen“ changed.
 */
export function forgetCampflowEvents(): void {
  details.forget();
}
