<script lang="ts">
  interface Props {
    label: string;
    suche: string;
    count: number;
    placeholder?: string;
  }
  let { label, suche = $bindable(), count, placeholder }: Props = $props();
  let input: HTMLInputElement;
  const id = $props.id();
</script>

<div class="min-w-0">
  <label for={id} class="form-label">{label}</label>
  <div class="relative">
    <input
      {id}
      type="search"
      class="form-input pr-12"
      bind:this={input}
      bind:value={suche}
      {placeholder}
    />
    {#if suche}
      <button
        type="button"
        class="absolute inset-y-0 right-0 min-h-11 w-11 text-xl text-brand-900"
        aria-label="Suche löschen"
        onclick={() => {
          suche = '';
          input.focus();
        }}
      >
        <span aria-hidden="true">×</span>
      </button>
    {/if}
  </div>
  <p role="status" class={suche.trim() ? 'mt-1 text-sm text-neutral-700' : 'sr-only'}>
    {#if suche.trim()}{count ? `${count} Treffer` : 'Keine Treffer'}{/if}
  </p>
</div>

<style>
  input::-webkit-search-cancel-button {
    display: none;
  }
</style>
