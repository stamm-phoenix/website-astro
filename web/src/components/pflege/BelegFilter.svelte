<script lang="ts">
  import FilterReset from '../ui/FilterReset.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import AufklappPfeil from '../ui/AufklappPfeil.svelte';
  import BelegQuellenFilter from './BelegQuellenFilter.svelte';
  import { BELEG_STAENDE } from '../../lib/belegEintraege';
  import type { BelegEintrag, BelegQuelle, BelegStand } from '../../lib/belegEintraege';

  /** Search, source, filters and view of the list of receipts. */
  interface Props {
    search: string;
    quelle: BelegQuelle | '';
    stand: BelegStand | '';
    costUnitId: string;
    categoryId: string;
    onlyMine: boolean;
    /** The filters fold away on a phone, so the receipts come first. */
    open: boolean;
    ansicht: 'liste' | 'galerie';
    onansicht: (value: 'liste' | 'galerie') => void;
    kostenstellen: { id: string; name: string; archived?: boolean }[];
    kategorien: { id: string; name: string }[];
    /** All filters but the source, whose tabs count what the others leave. */
    entries: BelegEintrag[];
    websiteLoaded: boolean;
    campflowLoaded: boolean;
    canFilterMine: boolean;
  }
  let {
    search = $bindable(),
    quelle = $bindable(),
    stand = $bindable(),
    costUnitId = $bindable(),
    categoryId = $bindable(),
    onlyMine = $bindable(),
    open = $bindable(),
    ansicht,
    onansicht,
    kostenstellen,
    kategorien,
    entries,
    websiteLoaded,
    campflowLoaded,
    canFilterMine,
  }: Props = $props();

  const activeFilters = $derived([stand, costUnitId, categoryId].filter(Boolean).length);
  let searchInput = $state<HTMLInputElement>();
</script>

<form
  class="surface grid gap-4 p-4 sm:grid-cols-3"
  role="search"
  aria-label="Belege filtern"
  onsubmit={(event) => event.preventDefault()}
>
  <label class="block text-sm sm:col-span-3">
    <span class="font-semibold text-neutral-700">Suche</span>
    <input
      type="search"
      class="form-input"
      placeholder="Geschäft, Person, Nummer …"
      bind:this={searchInput}
      bind:value={search}
    />
  </label>
  <div class="sm:col-span-3">
    <BelegQuellenFilter
      {entries}
      {websiteLoaded}
      {campflowLoaded}
      value={quelle}
      onselect={(value) => (quelle = value)}
    />
  </div>
  <details class="group sm:col-span-3" bind:open>
    <summary
      class="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-neutral-700 [&::-webkit-details-marker]:hidden"
    >
      Filter{activeFilters ? ` (${activeFilters})` : ''}
      <AufklappPfeil />
    </summary>
    <div class="mt-2 grid gap-4 sm:grid-cols-3">
      <label class="block text-sm">
        <span class="font-semibold text-neutral-700">Stand</span>
        <select class="form-input mt-1 w-full" bind:value={stand}>
          <option value="">Alle</option>
          {#each BELEG_STAENDE as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label class="block text-sm">
        <span class="font-semibold text-neutral-700">Kostenstelle</span>
        <select
          class="form-input mt-1 w-full"
          value={costUnitId}
          onchange={(event) => {
            costUnitId = event.currentTarget.value;
            categoryId = '';
          }}
        >
          <option value="">Alle</option>
          {#each kostenstellen as unit (unit.id)}
            <option value={unit.id}>{unit.name}{unit.archived ? ' (archiviert)' : ''}</option>
          {/each}
        </select>
      </label>
      <label class="block text-sm">
        <span class="font-semibold text-neutral-700">Kategorie</span>
        <select class="form-input mt-1 w-full" bind:value={categoryId} disabled={!costUnitId}>
          <option value="">Alle</option>
          {#each kategorien as category (category.id)}
            <option value={category.id}>{category.name}</option>
          {/each}
        </select>
      </label>
    </div>
  </details>
  <div class="flex flex-wrap items-center justify-between gap-3 sm:col-span-3">
    <label class="inline-flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" bind:checked={onlyMine} disabled={!canFilterMine} />
      Nur meine Belege
    </label>
    <FilterTabs
      label="Ansicht"
      variant="segmented"
      options={[
        { value: 'liste', label: 'Liste' },
        { value: 'galerie', label: 'Galerie' },
      ]}
      value={ansicht}
      onselect={onansicht}
    />
  </div>
  {#if search.trim() || quelle || activeFilters || onlyMine}<div class="sm:col-span-3">
      <FilterReset
        active
        input={searchInput}
        onreset={() => {
          search = '';
          quelle = '';
          stand = '';
          costUnitId = '';
          categoryId = '';
          onlyMine = false;
        }}
      />
    </div>{/if}
</form>
