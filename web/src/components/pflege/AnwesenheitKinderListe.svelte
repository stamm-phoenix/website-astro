<script lang="ts">
  import type { AnwesenheitChild, AnwesenheitStatus } from '../../../../api/lib/anwesenheit-model';
  import type { AnwesenheitAnsicht } from '../../lib/anwesenheit';
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  import FilterTabs from '../ui/FilterTabs.svelte';

  interface Props {
    kinder: AnwesenheitChild[];
    label: string;
    /** What a row shows as chosen; `offen` marks no segment. */
    shown: (child: AnwesenheitChild) => AnwesenheitAnsicht;
    disabled: (child: AnwesenheitChild) => boolean;
    onselect: (child: AnwesenheitChild, status: AnwesenheitStatus) => void;
    class?: string;
  }
  let { kinder, label, shown, disabled, onselect, class: className = '' }: Props = $props();

  const SUCHGRENZE = 12;
  let suche = $state('');
  const passt = $derived(listenFilter(suche));
  const treffer = $derived(kinder.filter((child) => passt(nameOf(child))));

  const STATUS_OPTIONS: {
    value: AnwesenheitAnsicht;
    label: string;
    tone: 'success' | 'warning' | 'neutral';
  }[] = [
    { value: 'anwesend', label: 'Anwesend', tone: 'success' },
    { value: 'entschuldigt', label: 'Entschuldigt', tone: 'warning' },
    { value: 'abwesend', label: 'Abwesend', tone: 'neutral' },
  ];

  function nameOf(child: AnwesenheitChild): string {
    return child.kind === 'unbekannt'
      ? 'Nicht mehr in CampFlow'
      : `${child.firstName} ${child.lastName}`;
  }
</script>

{#if kinder.length >= SUCHGRENZE || suche}
  <div class="my-3 max-w-sm space-y-2">
    <Listensuche
      label="Kind suchen"
      placeholder="Vor- oder Nachname"
      bind:suche
      count={treffer.length}
    />
  </div>
{/if}

<ul class="child-list {className}" aria-label={label}>
  {#each treffer as child (child.id)}
    {@const name = nameOf(child)}
    {@const status = shown(child)}
    <li class="child" data-status={status}>
      <span class="child-name">{name}</span>
      <FilterTabs
        label="Anwesenheit von {name}"
        variant="segmented"
        options={STATUS_OPTIONS}
        value={status}
        disabled={disabled(child)}
        onselect={(value) => value !== 'offen' && onselect(child, value)}
      />
    </li>
  {/each}
</ul>

<style>
  .child-list {
    display: grid;
    gap: 0 1.5rem;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
  }
  .child {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
    border-bottom: 1px solid var(--color-neutral-200);
    padding: 0.5rem 0;
  }
  .child-name {
    color: var(--color-brand-900);
  }
  .child[data-status='anwesend'] .child-name {
    font-weight: 600;
  }
  /* Three equal columns, so the choice keeps its width when „✓“ appears and the rows line up */
  .child-list .child :global(.segments) {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: min(100%, 22rem);
  }
  .child-list .child :global(.segments .filter-tab) {
    padding-inline: 0.25rem;
    white-space: nowrap;
  }
</style>
