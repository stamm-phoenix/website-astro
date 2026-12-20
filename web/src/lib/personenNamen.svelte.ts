import { ladePersonen, protokollEditorPersonen } from './protokollEditorPersonen.svelte';
import type { BenanntePerson } from './protokollNamen';

/**
 * The people whose login can be turned into a name („Demo Leitung“ instead of the address), as the
 * minutes know them. Loaded once per page; until then and without a match the name is derived from
 * the address.
 */
export const personenNamen: { readonly personen: BenanntePerson[] } = {
  get personen() {
    return protokollEditorPersonen()?.personen ?? [];
  },
};

/** Only names to show: a failed or incomplete answer is asked again next time. */
export const fetchPersonenNamen = ladePersonen;
