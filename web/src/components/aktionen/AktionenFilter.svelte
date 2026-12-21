<script lang="ts">
  import FilterReset from '../ui/FilterReset.svelte';
  import ActionButton from '../ui/ActionButton.svelte';

  interface Props {
    list: boolean;
    year: string;
    currentYear: string;
    years: string[];
    folders: { id: string; name: string }[];
    folder: string;
    search: string;
    onyear: (year: string) => void;
    otherYears: number;
  }

  let {
    list,
    year,
    currentYear,
    years,
    folders,
    folder = $bindable(),
    search = $bindable(),
    onyear,
    otherYears,
  }: Props = $props();
  let input = $state<HTMLInputElement>();
</script>

<form
  class="surface grid gap-3 p-4"
  role="search"
  aria-label="Aktionen filtern"
  onsubmit={(event) => event.preventDefault()}
>
  <div class="grid grid-cols-2 gap-3 sm:flex sm:items-end">
    <label class="col-span-2 min-w-0 flex-1 text-sm">
      <span class="font-semibold text-neutral-700">Suche</span>
      <input
        type="search"
        bind:this={input}
        bind:value={search}
        placeholder="Titel der Aktion oder Bestellung"
        class="form-input mt-1"
      />
    </label>
    {#if list}
      <label class="text-sm">
        <span class="font-semibold text-neutral-700">Jahr</span>
        <select
          value={year}
          onchange={(event) => onyear(event.currentTarget.value)}
          class="form-input mt-1"
        >
          {#each years as option (option)}
            <option value={option}>{option}</option>
          {/each}
          <option value="alle">Alle Jahre</option>
        </select>
      </label>
    {/if}
    {#if folders.length > 0}
      <label class="min-w-0 text-sm sm:max-w-[35%]" class:col-span-2={!list}>
        <span class="font-semibold text-neutral-700">Ordner</span>
        <select bind:value={folder} class="form-input mt-1">
          <option value="alle">Alle Ordner</option>
          {#each folders as option (option.id)}
            <option value={option.id}>{option.name}</option>
          {/each}
        </select>
      </label>
    {/if}
  </div>
  {#if list && search.trim() && otherYears > 0}
    <div>
      <ActionButton
        type="button"
        onclick={() => {
          onyear('alle');
          input?.focus();
        }}
      >
        Alle Jahre anzeigen ({otherYears}
        {otherYears === 1 ? 'weiterer Treffer' : 'weitere Treffer'})
      </ActionButton>
    </div>
  {/if}
  <FilterReset
    active={Boolean(search.trim() || folder !== 'alle' || (list && year !== currentYear))}
    {input}
    onreset={() => {
      search = '';
      folder = 'alle';
      if (list) onyear(currentYear);
    }}
  />
</form>
