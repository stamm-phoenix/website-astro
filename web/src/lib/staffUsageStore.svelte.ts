import { aktuelleZaehler } from './postfaecher';
import { createResource } from './resource.svelte';

/**
 * How often each area was opened by everyone, for „Oft genutzt“ on the start page. Visits of the
 * former single mailboxes count for the module „Postfächer“.
 */
export const staffUsage = createResource<
  Record<string, number>,
  void,
  { counts: Record<string, number> }
>('/intern/haeufig', { transform: (answer) => aktuelleZaehler(answer.counts) });
