import { createResource } from './resource.svelte';
import type { ProtokollEditorPersonen } from '../../../api/lib/protokoll-editor-model';

/**
 * The people the minutes offer for names (leaders and active people of the module „Personen“).
 * One copy for the editor and the small name lists of other modules.
 */
const resource = createResource<ProtokollEditorPersonen>('/intern/protokoll-editor-personen', {
  idle: true,
});

/** Whether the last load failed; the resource keeps older data, which must not be shown then. */
let failed = $state(false);

/** The list, or `null` before the first load and after a failed one. */
export function protokollEditorPersonen(): ProtokollEditorPersonen | null {
  return failed ? null : resource.state.data;
}

async function load(fresh: boolean): Promise<void> {
  await resource.load({ visit: fresh });
  failed = !!resource.state.error;
}

/**
 * For small name lists: asks only while there is no complete list, so a failed or incomplete
 * (`unavailable`) answer is asked again next time.
 */
export function ladePersonen(): Promise<void> {
  const list = protokollEditorPersonen();
  return load(!list || list.unavailable);
}

/** Loads the list ahead of the editor, see `Resource.prefetch`. */
export const prefetchPersonen = resource.prefetch;

/** For the editor: every mount asks again. */
export function ladePersonenFrisch(): Promise<void> {
  return load(true);
}

export function personenLaedt(): boolean {
  return resource.state.loading;
}

export function personenFehlgeschlagen(): boolean {
  return failed;
}
