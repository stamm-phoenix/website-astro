<script lang="ts">
  import ActionButton from './ActionButton.svelte';

  interface Props {
    active: boolean;
    input: HTMLInputElement | undefined;
    onreset: () => void;
    count?: number;
  }
  let { active, input, onreset, count }: Props = $props();
</script>

{#if active}
  <div class="flex flex-wrap items-center justify-between gap-2 pb-2">
    {#if count !== undefined}
      <span role="status" class="text-sm text-neutral-700">{count} Treffer</span>
    {/if}
    <ActionButton
      type="button"
      onclick={() => {
        onreset();
        input?.focus();
      }}
    >
      Suche und Filter zurücksetzen
    </ActionButton>
  </div>
{/if}
