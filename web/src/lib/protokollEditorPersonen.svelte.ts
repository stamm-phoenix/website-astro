import { createResource } from './resource.svelte';
import type { ProtokollEditorPersonen } from '../../../api/lib/protokoll-editor-model';

/**
 * The people the minutes offer for names (leaders and active people of the module „Personen“).
 * One copy for the editor and the small name lists of other modules. After a failed load nothing
 * is shown as loaded, so the next load asks again.
 */
export const protokollEditorPersonen = createResource<ProtokollEditorPersonen>(
  '/intern/protokoll-editor-personen',
  { idle: true }
);
