import { fetchApi } from './api';
import type { BenanntePerson } from './protokollNamen';
import type { ProtokollEditorPersonen } from '../../../api/lib/protokoll-editor-model';

/**
 * The people whose login can be turned into a name („Demo Leitung“ instead of the address), as the
 * minutes know them. Loaded once per page; until then and without a match the name is derived from
 * the address.
 */
export const personenNamen = $state<{ personen: BenanntePerson[] }>({ personen: [] });

let loading: Promise<void> | null = null;

export function fetchPersonenNamen(): Promise<void> {
  loading ??= (async () => {
    try {
      const result = await fetchApi<ProtokollEditorPersonen>('/intern/protokoll-editor-personen');
      personenNamen.personen = result.personen;
    } catch {
      // Only names to show: ask again next time
      loading = null;
    }
  })();
  return loading;
}
