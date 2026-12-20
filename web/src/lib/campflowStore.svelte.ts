import { errorMessage, fetchApi } from './api';
import { createResource } from './resource.svelte';
import type { AktionBeitraegeData, CampflowEvent, CampflowEventDetail } from './types/aktionen';

interface CampflowDetailState {
  data: Record<string, CampflowEventDetail>;
  loading: boolean;
  error: string | null;
}

export const campflowDetailStore = $state<CampflowDetailState>({
  data: {},
  loading: true,
  error: null,
});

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

const detailPromises: Record<string, Promise<void>> = {};

/** Loads one event with its participants; cached per event id unless `force` is set. */
export function fetchCampflowEvent(
  id: string,
  { force = false }: { force?: boolean } = {}
): Promise<void> {
  if (campflowDetailStore.data[id] && !force) {
    campflowDetailStore.loading = false;
    return Promise.resolve();
  }
  const pending = detailPromises[id];
  if (pending) return pending;

  campflowDetailStore.loading = true;
  campflowDetailStore.error = null;

  const promise = (async () => {
    try {
      campflowDetailStore.data[id] = await fetchApi<CampflowEventDetail>(
        `/intern/aktionen/${encodeURIComponent(id)}`
      );
    } catch (error: unknown) {
      campflowDetailStore.error = errorMessage(error, LOAD_ERROR);
    } finally {
      delete detailPromises[id];
      campflowDetailStore.loading = false;
    }
  })();
  detailPromises[id] = promise;
  return promise;
}

/**
 * The Beiträge of the participants of one Aktion, read from CampFlow by the Playwright API. It
 * keeps the last read; `refresh` reads CampFlow again (a few seconds).
 */
export const aktionBeitraegeStore = createResource<AktionBeitraegeData, string>(
  (id) => `/intern/aktionen/${encodeURIComponent(id)}/beitraege`,
  { idle: true, refreshable: true }
);

/**
 * Forgets the loaded events, so the next visit loads them again, e.g. with the own registrations
 * (`ich`) after the link in the module „Personen“ changed.
 */
export function forgetCampflowEvents(): void {
  for (const id of Object.keys(campflowDetailStore.data)) delete campflowDetailStore.data[id];
}
