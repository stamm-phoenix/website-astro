<script lang="ts">
  import type { DispoMapTeam } from '../../lib/nikolausDispoMap';
  import { teamTitle } from '../../lib/nikolausTeamName';

  interface Props {
    teams: DispoMapTeam[];
    options: { name: string; color: string; label?: string }[];
    /** Names of the teams not shown on the map. */
    hidden: string[];
    ontoggle: (name: string) => void;
    onshowall: () => void;
    onpointteam: (event: PointerEvent, name: string) => void;
    onleaveteam: () => void;
    onfocusteam: (name: string) => void;
  }
  let {
    teams,
    options,
    hidden,
    ontoggle,
    onshowall,
    onpointteam,
    onleaveteam,
    onfocusteam,
  }: Props = $props();

  const labelOf = (team: string): string | undefined =>
    options.find((option) => option.name === team)?.label;
</script>

<section aria-labelledby="dispo-map-teams">
  <h2 id="dispo-map-teams" class="text-sm font-semibold text-neutral-900">Teams auf der Karte</h2>
  <div class="mt-2 flex flex-wrap gap-2">
    {#each teams as team (team.name)}
      <button
        type="button"
        class="team-chip"
        aria-pressed={!hidden.includes(team.name)}
        onclick={() => ontoggle(team.name)}
        onpointerenter={(event) => onpointteam(event, team.name)}
        onpointerleave={onleaveteam}
        onfocus={(event) => {
          // Only for the keyboard: a tap also focuses the button
          if (event.currentTarget.matches(':focus-visible')) onfocusteam(team.name);
        }}
        onblur={onleaveteam}
      >
        <span class="team-dot" style:background={team.color} aria-hidden="true"></span>
        {teamTitle(team.name, labelOf(team.name))}
        <span class="tabular-nums text-neutral-700">
          ({team.stops.length + team.unlocated.length})
        </span>
        <span class="font-normal text-neutral-700">
          {hidden.includes(team.name) ? 'ausgeblendet' : 'eingeblendet'}
        </span>
      </button>
    {/each}
  </div>
  {#if hidden.length > 0}
    <button
      type="button"
      class="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-link underline"
      onclick={onshowall}
    >
      Alle Teams zeigen
    </button>
  {/if}
</section>

<style>
  .team-chip {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    gap: 0.5rem;
    border: 1px solid var(--color-neutral-300);
    border-radius: 9999px;
    padding: 0 0.875rem;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-neutral-700);
  }
  .team-chip[aria-pressed='true'] {
    border-color: var(--color-brand-900);
    color: var(--color-brand-900);
    background: var(--color-field);
  }
  .team-chip[aria-pressed='false'] .team-dot {
    opacity: 0.3;
  }
  .team-dot {
    height: 0.875rem;
    width: 0.875rem;
    border-radius: 9999px;
    border: 2px solid white;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.3);
  }
</style>
