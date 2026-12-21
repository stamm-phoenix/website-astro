<script lang="ts">
  import { isIch } from '../../lib/ichStore.svelte';
  import { formatShortDate } from '../../lib/nikolausAdmin';
  import type {
    StaffNikolausHelfendeData,
    StaffNikolausHelper,
  } from '../../lib/types/nikolausStaff';
  import ActionButton from '../ui/ActionButton.svelte';
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  let suche = $state('');
  const passt = $derived(listenFilter(suche));
  interface Props {
    data: StaffNikolausHelfendeData;
    openEdit: (person: StaffNikolausHelper) => void;
  }
  let { data, openEdit }: Props = $props();
  const visible = $derived(
    data.persons.filter((person) =>
      passt(`${person.name} ${Object.values(person.availability).flat().join(' ')}`)
    )
  );
</script>

<div class="flex flex-wrap items-end gap-x-6 gap-y-1">
  <div class="w-full sm:max-w-sm">
    <Listensuche
      label="Helfende suchen"
      placeholder="Name oder Posten"
      bind:suche
      count={visible.length}
    />
  </div>
  <a
    class="text-link inline-flex min-h-11 items-center text-sm font-semibold"
    href="#helfende-coverage-heading"
  >
    Meldungen pro Tag und Posten ↓
  </a>
</div>
<ul class="divide-y divide-neutral-200 md:hidden">
  {#each visible as person (person.id)}
    <li>
      <button
        type="button"
        class="flex min-h-11 w-full flex-col gap-1 py-3 text-left"
        onclick={() => openEdit(person)}
      >
        <span class="font-semibold text-brand-900 underline">
          <span class="sr-only">Bearbeiten:</span>
          {person.name}
          {#if isIch({ name: person.name })}
            <span class="font-normal text-neutral-700 no-underline">(ich)</span>
          {/if}
        </span>
        {#if person.notes}
          <span class="text-xs text-neutral-700">{person.notes}</span>
        {/if}
        {#each data.days as day (day.date)}
          {@const roles = person.availability[day.date] ?? []}
          {#if roles.length > 0}
            <span class="text-sm text-neutral-900">
              <span class="text-neutral-700">{formatShortDate(day.date)}:</span>
              {roles.join(', ')}
            </span>
          {/if}
        {/each}
        {#each person.positiveTags as tag (tag)}
          <span class="text-sm font-semibold text-success">Bevorzugt: {tag}</span>
        {/each}
        {#each person.negativeTags as tag (tag)}
          <span class="text-sm font-semibold text-danger">Nicht zu: {tag}</span>
        {/each}
      </button>
    </li>
  {/each}
</ul>
<div class="hidden overflow-x-auto md:block">
  <table class="w-full min-w-[40rem] text-left text-sm">
    <caption class="sr-only">
      Helfende mit ihren Posten pro Tag und Wünschen zur Einteilung
    </caption>
    <thead class="border-b-2 border-neutral-300 text-neutral-700">
      <tr>
        <th scope="col" class="px-3 py-2 font-semibold">Name</th>
        {#each data.days as day (day.date)}
          <th scope="col" class="px-3 py-2 font-semibold">{formatShortDate(day.date)}</th>
        {/each}
        <th scope="col" class="px-3 py-2 font-semibold">Wünsche zur Einteilung</th>
        <th scope="col" class="px-3 py-2 font-semibold">
          <span class="sr-only">Aktionen</span>
        </th>
      </tr>
    </thead>
    <tbody>
      {#each visible as person (person.id)}
        <tr class="border-b border-neutral-200 align-top last:border-0">
          <th scope="row" class="px-3 py-3 font-semibold text-brand-900">
            {person.name}
            {#if isIch({ name: person.name })}
              <span class="font-normal text-neutral-700">(ich)</span>
            {/if}
            {#if person.notes}
              <span class="mt-0.5 block text-xs font-normal text-neutral-700">
                {person.notes}
              </span>
            {/if}
          </th>
          {#each data.days as day (day.date)}
            <td class="px-3 py-3">
              {#if (person.availability[day.date] ?? []).length === 0}
                <span class="text-neutral-500">–</span>
              {:else}
                <ul class="flex flex-wrap gap-x-3 gap-y-0.5">
                  {#each person.availability[day.date] as role (role)}
                    <li class="text-neutral-900">
                      {role}
                    </li>
                  {/each}
                </ul>
              {/if}
            </td>
          {/each}
          <td class="px-3 py-3">
            <ul class="flex flex-wrap gap-x-3 gap-y-0.5">
              {#each person.positiveTags as tag (tag)}
                <li class="font-semibold text-success">
                  <span>Bevorzugt:</span>
                  {tag}
                </li>
              {/each}
              {#each person.negativeTags as tag (tag)}
                <li class="font-semibold text-danger">
                  <span>Nicht zu:</span>
                  {tag}
                </li>
              {/each}
            </ul>
          </td>
          <td class="px-3 py-3 text-right">
            <ActionButton
              variant="secondary"
              type="button"
              class="min-h-11 px-3 py-2"
              onclick={() => openEdit(person)}
            >
              Bearbeiten<span class="sr-only"> ({person.name})</span>
            </ActionButton>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
