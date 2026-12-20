<script lang="ts">
  import { onMount } from 'svelte';
  import { aktionenPflege } from '../../lib/pflegeStore.svelte';
  import type { AktionTarget, CampflowEvent } from '../../lib/types/aktionen';
  import AktionDialog from '../pflege/AktionDialog.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';

  interface Props {
    event: CampflowEvent;
  }

  let { event }: Props = $props();

  const calendar = aktionenPflege.state;
  let target = $state<AktionTarget | null>(null);
  let message = $state<string | null>(null);
  /** Stufen and Beschreibung are edited on the calendar entry of the Aktion, if there is one. */
  const entry = $derived(calendar.data?.items.find((item) => item.campflowId === event.id) ?? null);

  onMount(() => {
    void aktionenPflege.load();
  });

  async function saved(text: string): Promise<void> {
    message = text;
    target = null;
    await aktionenPflege.load({ force: true });
  }
</script>

{#if entry}
  <button type="button" class="btn-secondary" onclick={() => (target = { event, entry })}>
    Stufen und Text
  </button>
{/if}

{#if message}<StatusNotice {message} popup class="col-span-2" />{/if}

{#if target}
  {#key target}
    <AktionDialog
      {target}
      stufen={calendar.data?.stufen ?? []}
      linkable={[]}
      adoptable={[]}
      onsaved={saved}
      onclose={() => (target = null)}
    />
  {/key}
{/if}
