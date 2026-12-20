import { protokollEditorPersonen } from './protokollEditorPersonen.svelte';
import type { BenanntePerson } from './protokollNamen';

/**
 * The people whose login can be turned into a name („Demo Leitung“ instead of the address), as the
 * minutes know them. Loaded once per page; until then and without a match the name is derived from
 * the address.
 */
export const personenNamen: { readonly personen: BenanntePerson[] } = {
  get personen() {
    return protokollEditorPersonen.state.data?.personen ?? [];
  },
};

export function fetchPersonenNamen(): Promise<void> {
  // Only names to show: a failed load is asked again next time
  return protokollEditorPersonen.load();
}
