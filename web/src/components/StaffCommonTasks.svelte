<script lang="ts">
  import { onMount } from 'svelte';
  import StaffModuleSection from './StaffModuleSection.svelte';
  import type { StaffModule } from '../lib/staffModuleTypes';
  import { createResource } from '../lib/resource.svelte';
  import { commonTaskModules } from '../lib/staffCommonTasks';
  import { aktuelleZaehler } from '../lib/postfaecher';
  interface Props {
    modules: StaffModule[];
    /** Areas the start page already shows as tiles. */
    shown?: string[];
  }
  let { modules, shown = [] }: Props = $props();
  // Visits of the former single mailboxes count for the module „Postfächer“
  const visits = createResource<Record<string, number>, void, { counts: Record<string, number> }>(
    '/intern/haeufig',
    { transform: (answer) => aktuelleZaehler(answer.counts) }
  );
  // Without an answer the established fallback stays
  const counts = $derived(visits.state.data ?? {});
  const commonModules = $derived(commonTaskModules(modules, counts, shown));
  onMount(() => {
    void visits.load();
  });
</script>

{#if commonModules.length > 0}
  <StaffModuleSection title="Oft genutzt" modules={commonModules} level={2} />
{/if}
