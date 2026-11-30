<script lang="ts">
  import { formatShortDate } from '../../lib/nikolausAdmin';
  import type { StaffNikolausEinteilungRow } from '../../lib/types/nikolausStaff';

  interface Props {
    /** Saved posts in teams or on days the Steuerung no longer offers. */
    rows: StaffNikolausEinteilungRow[];
    name: (personId: string) => string;
  }
  let { rows, name }: Props = $props();

  const sorted = $derived(
    rows.toSorted(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.team.localeCompare(b.team) ||
        name(a.personId).localeCompare(name(b.personId))
    )
  );
</script>

{#if sorted.length > 0}
  <section
    aria-labelledby="einteilung-weggefallen"
    class="border-l-4 border-warning py-1 pl-4 text-sm text-neutral-900"
  >
    <h2 id="einteilung-weggefallen" class="font-semibold text-warning">
      <span aria-hidden="true">⚠</span> Team weggefallen: neu einteilen und Bescheid geben
    </h2>
    <ul class="mt-2 space-y-1">
      {#each sorted as row (`${row.date}|${row.personId}`)}
        <li>
          {formatShortDate(row.date)}
          <strong>{name(row.personId)}</strong>
          {row.team === 'Küche' ? 'war in der Küche' : `war ${row.role} in Team ${row.team}`}
        </li>
      {/each}
    </ul>
  </section>
{/if}
