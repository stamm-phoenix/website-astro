<script lang="ts">
  import { onDestroy } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';

  interface Props {
    /** The link copied; it is never shown, so long links do not fill the dialog. */
    link: string;
    /** What the button copies, e.g. „Einladungslink“. */
    label: string;
  }
  let { link, label }: Props = $props();

  let state = $state<'idle' | 'copied' | 'failed'>('idle');
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function kopiere(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      state = 'copied';
    } catch {
      state = 'failed';
    }
    clearTimeout(timer);
    timer = setTimeout(() => (state = 'idle'), 4000);
  }

  onDestroy(() => clearTimeout(timer));
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
  <ActionButton variant="secondary" onclick={kopiere}>{label} kopieren</ActionButton>
  <span role="status" class="text-sm" class:text-success={state === 'copied'}>
    {#if state === 'copied'}Kopiert.{:else if state === 'failed'}<span class="text-danger">
        Kopieren ging nicht. Öffne die Seite am Computer oder schreib an admin@stamm-phoenix.de.
      </span>{/if}
  </span>
</div>
