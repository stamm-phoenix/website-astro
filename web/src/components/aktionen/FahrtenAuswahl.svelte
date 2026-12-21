<script lang="ts">
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  import LoadState from '../ui/LoadState.svelte';
  import {
    campflowDetailStore,
    campflowEventsStore,
    fetchCampflowEvent,
    fetchCampflowEvents,
  } from '../../lib/campflowStore.svelte';
  import { nurAktionen } from '../../lib/aktionArt';
  import { formatEventRange } from '../../lib/campflowFields';
  import { localDate } from '../../lib/dateUtils';
  import { autosText } from '../../lib/fahrtenStatus';
  let suche = $state('');
  const passt = $derived(listenFilter(suche));

  const today = localDate();
  const upcoming = $derived(
    nurAktionen(campflowEventsStore.data ?? [])
      // Without a date there is nothing to plan yet
      .filter(
        (event) =>
          !event.archived && event.start_date && (event.end_date ?? event.start_date) >= today
      )
      .sort((a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'))
  );

  /** Events whose participants could not be read, so the row says so instead of staying empty. */
  let failed = $state<Record<string, boolean>>({});
  const queued: Record<string, true> = {};

  // Whether cars are planned follows from the participants: read three events at a time, cached
  $effect(() => {
    const todo = upcoming.map((e) => e.id).filter((eventId) => !queued[eventId]);
    for (const eventId of todo) queued[eventId] = true;
    void (async () => {
      const workers = Array.from({ length: Math.min(3, todo.length) }, async () => {
        for (let next = todo.shift(); next; next = todo.shift()) {
          await fetchCampflowEvent(next);
          failed[next] = !campflowDetailStore.data[next];
        }
      });
      await Promise.all(workers);
    })();
  });

  const visible = $derived(
    upcoming.filter((event) => passt(`${event.title} ${formatEventRange(event)}`))
  );
</script>

<section aria-labelledby="fahrten-events-heading" class="space-y-4">
  <div>
    <h1
      id="fahrten-events-heading"
      class="font-serif text-3xl font-semibold text-brand-900 md:text-4xl"
    >
      Fahrten
    </h1>
  </div>
  <LoadState
    data={campflowEventsStore.data}
    loading={campflowEventsStore.loading}
    error={campflowEventsStore.error}
    loadingText="Aktionen werden geladen …"
    onretry={() => fetchCampflowEvents({ force: true })}
    isEmpty={() => upcoming.length === 0}
  >
    {#snippet empty()}
      <p class="text-sm text-neutral-700">In CampFlow gibt es keine offenen Aktionen.</p>
    {/snippet}
    <Listensuche
      label="Fahrt suchen"
      placeholder="Aktion oder Datum"
      bind:suche
      count={visible.length}
    />
    <ul class="divide-y divide-neutral-200 border-y border-neutral-200">
      {#each visible as event (event.id)}
        {@const autos = autosText(campflowDetailStore.data[event.id])}
        <li>
          <a
            class="flex flex-wrap items-baseline justify-between gap-x-4 py-3 hover:underline"
            href={`?id=${encodeURIComponent(event.id)}`}
          >
            <span class="font-semibold wrap-anywhere text-brand-900">{event.title}</span>
            <span class="text-sm text-neutral-700">
              {formatEventRange(event)} · {failed[event.id]
                ? 'Autoplanung nicht geladen'
                : (autos ?? 'Autos werden geladen …')}
            </span>
          </a>
        </li>
      {/each}
    </ul>
  </LoadState>
</section>
