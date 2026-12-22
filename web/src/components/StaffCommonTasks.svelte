<script lang="ts">
  import { onMount } from 'svelte';
  import StaffModuleSection from './StaffModuleSection.svelte';
  import type { StaffModule } from '../lib/staffModuleTypes';
  import { commonTaskModules } from '../lib/staffCommonTasks';
  import { staffUsage } from '../lib/staffUsageStore.svelte';
  interface Props {
    modules: StaffModule[];
    /** Areas the start page already shows as tiles. */
    shown?: string[];
  }
  let { modules, shown = [] }: Props = $props();
  // Without an answer the established fallback stays
  const counts = $derived(staffUsage.state.data ?? {});
  const commonModules = $derived(commonTaskModules(modules, counts, shown));
  onMount(() => {
    void staffUsage.load({ visit: true });
  });
</script>

{#if commonModules.length > 0}
  <StaffModuleSection title="Oft genutzt" modules={commonModules} level={2} />
{/if}
