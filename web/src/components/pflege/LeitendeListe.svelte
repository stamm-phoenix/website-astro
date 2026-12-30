<script lang="ts">
  import { onMount } from 'svelte';
  import FilterReset from '../ui/FilterReset.svelte';
  import { leitendePflege } from '../../lib/pflegeStore.svelte';
  import type { StaffLeitende } from '../../../../api/lib/leitende-model';
  import LeaderAvatar from '../LeaderAvatar.svelte';
  import ReloadButton from './ReloadButton.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';

  interface Props {
    filter: string;
    teams: string[];
    photoVersion: number | null;
    oncreate: () => void;
    onedit: (person: StaffLeitende) => void;
  }

  let { filter = $bindable(), teams, photoVersion, oncreate, onedit }: Props = $props();
  const ALL = 'alle';
  const store = leitendePflege.state;
  let search = $state('');
  let input = $state<HTMLInputElement>();

  onMount(() => {
    filter = new URLSearchParams(location.search).get('team') || ALL;
  });

  function chooseTeam(team: string): void {
    filter = team;
    const url = new URL(location.href);
    if (team === ALL) url.searchParams.delete('team');
    else url.searchParams.set('team', team);
    history.replaceState(history.state, '', url);
  }
  const visible = $derived.by(() => {
    const query = search.trim().toLowerCase();
    return [...(store.data?.items ?? [])]
      .filter((p) => filter === ALL || p.teams.includes(filter))
      .filter((p) => !query || p.name.toLowerCase().includes(query))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  });
</script>

<form
  class="grid gap-4 border-b border-neutral-200 pb-5 sm:grid-cols-[1fr_auto] sm:items-end"
  role="search"
  aria-label="Leitende filtern"
  onsubmit={(event) => event.preventDefault()}
>
  <label class="block text-sm">
    <span class="form-label">Nach Name suchen</span>
    <input type="search" class="form-input" bind:value={search} bind:this={input} />
  </label>
  <div class="flex gap-2">
    <ReloadButton resource={leitendePflege} />
    <ActionButton variant="primary" type="button" disabled={!store.data} onclick={oncreate}>
      Neue Person
    </ActionButton>
  </div>
  <FilterTabs
    class="grid! grid-cols-2 gap-x-2 sm:flex! sm:col-span-2"
    label="Nach Team filtern"
    options={[ALL, ...teams].map((team) => ({
      value: team,
      label: team === ALL ? 'Alle' : team,
    }))}
    value={filter}
    onselect={chooseTeam}
  />
  {#if store.data && (search.trim() || filter !== ALL)}
    <div class="sm:col-span-2">
      <FilterReset
        active={true}
        {input}
        count={visible.length}
        onreset={() => {
          search = '';
          chooseTeam(ALL);
        }}
      />
    </div>
  {/if}
</form>

<LoadState
  data={store.data}
  loading={store.loading}
  error={store.error}
  loadingText="Leitende werden geladen …"
  onretry={() => void leitendePflege.load({ force: true })}
  isEmpty={() => visible.length === 0}
>
  {#snippet skeleton()}
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {#each [1, 2, 3, 4, 5, 6] as n (n)}
        <div class="skeleton-element h-20 rounded-[var(--radius-lg)]"></div>
      {/each}
    </div>
  {/snippet}
  {#snippet empty()}
    <p class="py-4 text-sm text-neutral-700">Keine Personen für diese Auswahl.</p>
  {/snippet}
  <ul class="grid border-b border-neutral-200 sm:grid-cols-2 sm:gap-x-8 lg:grid-cols-3">
    {#each visible as person (person.id)}
      <li class="border-t border-neutral-200">
        <button
          type="button"
          class="group flex w-full items-center gap-3 py-3 text-left"
          onclick={() => onedit(person)}
        >
          <LeaderAvatar
            id={person.id}
            name={person.name}
            hasImage={person.hasImage}
            version={photoVersion}
            decorative
          />
          <span class="min-w-0">
            <span class="block wrap-anywhere font-semibold text-brand-900 group-hover:underline">
              {person.name}
            </span>
            <span class="mt-0.5 block text-sm text-neutral-700">
              {person.teams.length > 0 ? person.teams.join(' · ') : 'Kein Team'}
            </span>
          </span>
          <span class="sr-only">bearbeiten</span>
          <span aria-hidden="true" class="ml-auto pl-2 text-xl text-neutral-700">›</span>
        </button>
      </li>
    {/each}
  </ul>
</LoadState>
