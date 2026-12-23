<script lang="ts">
  import type { Snippet } from 'svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import {
    STAND_FILTER,
    ZUSTAENDIG_FILTER,
    type FilterAnzahl,
    type PostfachFilter,
  } from '../../lib/postfachAnsicht';

  /**
   * The filters of a mailbox in two groups, the status and who is responsible. They combine;
   * each count says what that choice would show with the other kept.
   */
  interface Props {
    filter: PostfachFilter;
    anzahl: FilterAnzahl;
    /** Before the filters, e.g. the search. */
    vorne?: Snippet;
  }
  let { filter = $bindable(), anzahl, vorne }: Props = $props();

  const NOMEN = ['E-Mail', 'E-Mails'] as const;
  const TON = { neu: undefined, handlungsbedarf: 'warning', erledigt: 'success' } as const;
</script>

<div class="leiste border-b border-neutral-200 p-2 xl:p-0 xl:border-0">
  <div class="gruppen">
    {#if vorne}<div class="vorne">{@render vorne()}</div>{/if}
    <div class="stand">
      <span class="gruppe" aria-hidden="true">Stand</span>
      <FilterTabs
        label="Stand"
        variant="segmented"
        fill
        countStyle="badge"
        countNouns={NOMEN}
        options={STAND_FILTER.map((option) => ({
          ...option,
          count: anzahl.stand[option.value],
          tone: option.value === 'alle' ? undefined : TON[option.value],
        }))}
        value={filter.stand}
        onselect={(stand) => (filter = { ...filter, stand })}
      />
    </div>
    <div>
      <span class="gruppe" aria-hidden="true">Zuständig</span>
      <FilterTabs
        label="Zuständig"
        variant="segmented"
        fill
        countStyle="badge"
        countNouns={NOMEN}
        options={ZUSTAENDIG_FILTER.map((option) => ({
          ...option,
          count: anzahl.zustaendig[option.value],
        }))}
        value={filter.zustaendig}
        onselect={(zustaendig) => (filter = { ...filter, zustaendig })}
      />
    </div>
  </div>
</div>

<style>
  .leiste {
    container: leiste / inline-size;
  }
  .gruppen {
    display: grid;
    gap: 0.5rem;
  }
  /* Four statuses do not fit one row of a phone or of the list column: two rows of two */
  .stand {
    container-type: inline-size;
  }
  .stand :global(.segments-fill) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  @container (min-width: 34rem) {
    .stand :global(.segments-fill) {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  /* Search and both groups side by side, each as wide as its labels need */
  @container leiste (min-width: 58rem) {
    .gruppen {
      grid-template-columns: minmax(11rem, 1fr) auto auto;
      gap: 1rem;
    }
    .stand {
      container-type: normal;
    }
    .leiste .stand :global(.segments-fill) {
      display: flex;
    }
    /* `.leiste` as well, so this wins over the styles of FilterTabs in every build */
    .leiste .gruppen :global(.segments-fill .filter-tab) {
      flex: 1 1 auto;
      padding-inline: 0.625rem;
    }
  }
  /* Above its group, so the segments get the whole width of the list */
  .gruppe {
    display: block;
    margin: 0 0 0.25rem 0.125rem;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-neutral-700);
  }
</style>
