<script lang="ts">
  import { minutesToTime } from '../../lib/nikolausDispo';
  import { teamKmLabel } from '../../lib/nikolausDispoMap';
  import type { DispoMapTeam } from '../../lib/nikolausDispoMap';
  import { teamTitle } from '../../lib/nikolausTeamName';

  interface Props {
    /** The teams shown on the map. */
    teams: DispoMapTeam[];
    options: { name: string; color: string; label?: string }[];
    /** Ends of the drive pointed at on the map. */
    legEnds: (string | null)[];
    selectedId: string | null;
    onfit: (names: string[]) => void;
    ononly: (name: string) => void;
    onselect: (id: string) => void;
    /** The mouse is on a stop (its ID) or left it (`null`). */
    onpointstop: (id: string | null) => void;
    onpointteam: (event: PointerEvent, name: string) => void;
    onleaveteam: () => void;
  }
  let {
    teams,
    options,
    legEnds,
    selectedId,
    onfit,
    ononly,
    onselect,
    onpointstop,
    onpointteam,
    onleaveteam,
  }: Props = $props();

  const labelOf = (team: string): string | undefined =>
    options.find((option) => option.name === team)?.label;
</script>

{#each teams as team (team.name)}
  <section
    aria-labelledby="dispo-map-team-{team.name}"
    class="mt-4 border-t-4 pt-2"
    style:border-top-color={team.color}
    onpointerenter={(event) => onpointteam(event, team.name)}
    onpointerleave={onleaveteam}
  >
    <div class="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 id="dispo-map-team-{team.name}" class="font-serif text-lg font-semibold text-brand-900">
        {teamTitle(team.name, labelOf(team.name))}
      </h2>
      <span class="flex gap-x-3">
        <button
          type="button"
          class="inline-flex min-h-11 items-center text-sm font-semibold text-link underline"
          onclick={() => onfit([team.name])}
        >
          Route zeigen
        </button>
        {#if teams.length > 1}
          <button
            type="button"
            class="inline-flex min-h-11 items-center text-sm font-semibold text-link underline"
            onclick={() => ononly(team.name)}
          >
            Nur dieses Team
          </button>
        {/if}
      </span>
    </div>
    {#if team.departure !== null && team.returnTime !== null}
      <p class="text-sm text-neutral-700">
        Abfahrt {minutesToTime(team.departure)} · zurück ca. {minutesToTime(team.returnTime)}
        · Fahrzeit {Math.round(team.driveMinutes)} Min
        {#if teamKmLabel(team)}· Strecke {teamKmLabel(team)}{/if}
      </p>
    {:else}
      <p class="text-sm text-neutral-700">Keine Termine.</p>
    {/if}
    <ol class="mt-1">
      {#each team.stops as stop (stop.id)}
        <li id="dispo-map-item-{stop.id}">
          <button
            type="button"
            class="stop-item"
            class:is-leg-end={legEnds.includes(stop.id)}
            aria-current={stop.id === selectedId ? 'true' : undefined}
            onclick={() => onselect(stop.id)}
            onpointerenter={(event) => event.pointerType === 'mouse' && onpointstop(stop.id)}
            onpointerleave={() => onpointstop(null)}
          >
            <span class="stop-number" style:background={team.color} aria-hidden="true">
              {stop.number}
            </span>
            <span class="tabular-nums font-semibold">{minutesToTime(stop.start)}</span>
            <span class="min-w-0 flex-1 truncate">Familie {stop.booking.familyName}</span>
            {#if stop.conflicts.length > 0}
              <span class="text-danger font-semibold">⚠ Merkmal</span>
            {:else if stop.lateAfterSlot > 0}
              <span class="text-danger font-semibold">⚠ zu spät</span>
            {:else if stop.visited}
              <span class="text-success">✓ besucht</span>
            {/if}
          </button>
        </li>
      {/each}
    </ol>
  </section>
{/each}

<style>
  .stop-item {
    display: flex;
    width: 100%;
    min-height: 44px;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.375rem;
    padding: 0 0.5rem;
    text-align: left;
    font-size: 0.875rem;
    color: var(--color-neutral-900);
  }
  .stop-item:hover,
  .stop-item.is-leg-end,
  .stop-item[aria-current='true'] {
    background: var(--color-field);
  }
  .stop-item.is-leg-end {
    box-shadow: inset 4px 0 0 var(--color-brand-900);
    font-weight: 600;
  }
  .stop-number {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 9999px;
    font-size: 0.75rem;
    font-weight: 700;
    color: white;
  }
</style>
