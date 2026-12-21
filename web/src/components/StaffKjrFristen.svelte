<script lang="ts">
  import { campflowEventsStore, fetchCampflowEvents } from '../lib/campflowStore.svelte';
  import { KJR_ABGABE_MONATE, kjrRestzeit, type KjrFrist } from '../lib/kjrFristen';
  import { formatDate } from '../lib/campflowFields';
  import LoadState from './ui/LoadState.svelte';

  interface Props {
    fristen: KjrFrist[];
  }
  let { fristen }: Props = $props();
</script>

<LoadState
  data={campflowEventsStore.data}
  loading={campflowEventsStore.loading}
  error={campflowEventsStore.error ? 'Die Abgabefristen konnten nicht geladen werden.' : null}
  loadingText="Fristen werden geladen …"
  onretry={() => fetchCampflowEvents({ force: true })}
>
  {#snippet skeleton()}
    <p aria-hidden="true" class="mt-2 text-sm text-neutral-700">Fristen werden geladen …</p>
  {/snippet}
  <p class="text-sm text-neutral-700">
    Abrechnung spätestens {KJR_ABGABE_MONATE} Monate nach Ende
  </p>
  <ul class="mt-1 divide-y divide-neutral-200" data-testid="kjr-fristen">
    {#each fristen as frist (frist.event.id)}
      <li class="py-2">
        <a
          href="/leitendenbereich/abrechnung/{frist.event.id}"
          class="text-link block min-h-11 wrap-anywhere py-2.5 font-semibold"
          title="{frist.event.title} (Ende {formatDate(frist.ende)})"
        >
          {frist.event.title}
        </a>
        <p class="text-sm text-neutral-700">
          <span class={frist.bald ? 'font-semibold text-warning' : ''}>
            Abgabe bis {formatDate(frist.frist)}, {kjrRestzeit(frist.tage)}
          </span>
        </p>
      </li>
    {/each}
  </ul>
</LoadState>
