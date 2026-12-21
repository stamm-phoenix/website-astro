<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import ReloadButton from './ReloadButton.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import { formatDateTime } from '../../lib/format';
  import { problemmeldungenPflege } from '../../lib/pflegeStore.svelte';
  import { assessment, PROBLEM_STATUS as STATUS } from '../../lib/problemAnzeige';
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  import { isProblemOpen, type StaffProblemMeldung } from '../../lib/problemMelden';
  import type { Snippet } from 'svelte';
  let suche = $state('');
  const passt = $derived(listenFilter(suche));

  interface Props {
    openItem: (item: StaffProblemMeldung) => void;
    reload: () => void;
    children: Snippet;
  }
  let { openItem, reload, children }: Props = $props();
  const store = problemmeldungenPflege.state;
  let view = $state<'offen' | 'verworfen' | 'uebermittelt' | 'alle'>('offen');
  const items = $derived(
    (store.data?.items ?? []).filter((item) =>
      passt(`PM-${item.id} ${item.draft.title} ${item.description}`)
    )
  );
  const visible = $derived(
    items.filter((item) =>
      view === 'alle' ? true : view === 'offen' ? isProblemOpen(item.status) : item.status === view
    )
  );
  const count = (match: (item: StaffProblemMeldung) => boolean): number =>
    items.filter(match).length;
  function title(item: StaffProblemMeldung): string {
    const text = item.draft.title || item.description;
    return text.length > 90 ? `${text.slice(0, 90)} …` : text;
  }
</script>

<Listensuche
  label="Meldung suchen"
  placeholder="Nummer, Titel oder Beschreibung"
  bind:suche
  count={visible.length}
/>
<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
  <FilterTabs
    label="Meldungen filtern"
    class="max-sm:grid max-sm:grid-cols-2 max-sm:justify-items-start"
    countNouns={['Meldung', 'Meldungen']}
    options={[
      {
        value: 'offen',
        label: 'Offen',
        count: store.data ? count((item) => isProblemOpen(item.status)) : undefined,
      },
      {
        value: 'verworfen',
        label: 'Verworfen',
        count: store.data ? count((item) => item.status === 'verworfen') : undefined,
      },
      {
        value: 'uebermittelt',
        label: 'Weitergegeben',
        count: store.data ? count((item) => item.status === 'uebermittelt') : undefined,
      },
      { value: 'alle', label: 'Alle', count: store.data ? items.length : undefined },
    ]}
    value={view}
    onselect={(value) => (view = value)}
  />
  <ReloadButton resource={problemmeldungenPflege} />
</div>

{@render children()}

<LoadState
  data={store.data}
  loading={store.loading}
  error={store.error}
  loadingText="Meldungen werden geladen …"
  onretry={() => void reload()}
  isEmpty={() => visible.length === 0}
>
  {#snippet empty()}
    <div class="border-t border-neutral-200 pt-5" role="status">
      <h2 class="font-serif text-xl text-brand-900">
        {suche.trim()
          ? 'Keine passende Meldung in dieser Ansicht'
          : view === 'offen'
            ? 'Keine offenen Meldungen'
            : 'Keine Meldungen in dieser Ansicht'}
      </h2>
      {#if items.length && view !== 'alle'}<ActionButton
          type="button"
          class="mt-3"
          onclick={() => (view = 'alle')}
        >
          Alle Meldungen durchsuchen
        </ActionButton>{/if}
    </div>
  {/snippet}
  <ul class="divide-y divide-neutral-200 border-y border-neutral-200">
    {#each visible as item (item.id)}
      {@const ai = assessment(item)}
      <li
        class="flex flex-col items-start gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="min-w-0">
          <p class="font-semibold text-brand-900 [overflow-wrap:anywhere]">{title(item)}</p>
          <p class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusLabel label={STATUS[item.status].label} tone={STATUS[item.status].tone} dot />
            {#if ai && isProblemOpen(item.status)}
              <StatusLabel label={ai.label} tone={ai.tone} />
            {/if}
            <span class="text-sm text-neutral-700">
              PM-{item.id} · {formatDateTime(item.createdAt)}
            </span>
          </p>
        </div>
        <ActionButton
          variant="secondary"
          type="button"
          class="shrink-0"
          aria-label={`Ansehen: Meldung PM-${item.id}`}
          onclick={() => openItem(item)}
        >
          Ansehen
        </ActionButton>
      </li>
    {/each}
  </ul>
</LoadState>
