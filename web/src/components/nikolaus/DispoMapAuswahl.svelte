<script lang="ts">
  import PinToggle from './PinToggle.svelte';
  import { NOTABLE_LATE_IN_SLOT } from '../../lib/dispoKarteDom';
  import { minutesToTime } from '../../lib/nikolausDispo';
  import type { DispoMapStop } from '../../lib/nikolausDispoMap';
  import { slotLabel } from '../../lib/nikolausMaps';
  import { teamTitle } from '../../lib/nikolausTeamName';

  interface Props {
    selected: DispoMapStop;
    /** Color of the team of the visit. */
    color: string | undefined;
    /** All teams of the day, for moving a visit, with their names. */
    options: { name: string; color: string; label?: string }[];
    /** The day is locked: no team choice or pin. */
    locked?: boolean;
    /** Teams a family must not go to because of the tags. */
    blocked?: (id: string) => string[];
    onteam: (id: string, team: string) => void;
    onpin: (id: string, team: string) => void;
    /** Switches to the list and shows the visit there. */
    onlist: (id: string) => void;
    onclose: () => void;
  }
  let {
    selected,
    color,
    options,
    locked = false,
    blocked,
    onteam,
    onpin,
    onlist,
    onclose,
  }: Props = $props();
  const booking = $derived(selected.booking);
</script>

<section
  aria-labelledby="dispo-map-selected"
  class="selected-card mt-4 rounded-md border-l-4 p-3 text-sm"
  style:border-left-color={color}
>
  <p class="text-neutral-700">Team {selected.team} · {selected.number}. Besuch</p>
  <h2 id="dispo-map-selected" class="font-semibold text-neutral-900">
    <span class="tabular-nums">{minutesToTime(selected.start)}</span>
    Familie {booking.familyName}
  </h2>
  <p class="text-neutral-800">{booking.street}, {booking.postalCode} {booking.city}</p>
  <p class="mt-1 text-neutral-700">
    Gebucht {slotLabel(booking.slotKey)} · Ankunft {minutesToTime(selected.arrival)}
    <br />{booking.childrenCount}
    {booking.childrenCount === 1 ? 'Kind' : 'Kinder'} · ca. {selected.end - selected.start} Min
    {#if booking.withKrampus}· mit Krampus{/if}
  </p>
  {#if booking.phone}
    <p class="text-neutral-700">
      Tel.: <a
        class="text-link inline-flex min-h-11 items-center underline"
        href="tel:{booking.phone}"
      >
        {booking.phone}
      </a>
    </p>
  {/if}
  {#if selected.lateAfterSlot > 0}
    <p class="mt-1 font-semibold text-danger">
      ⚠ {Math.round(selected.lateAfterSlot)} Min nach Ende des gebuchten Termins
    </p>
  {:else if selected.lateInSlot >= NOTABLE_LATE_IN_SLOT}
    <p class="mt-1 text-warning">
      {Math.round(selected.lateInSlot)} Min nach Beginn des gebuchten Termins
    </p>
  {/if}
  {#each selected.conflicts as conflict (conflict.name)}
    <p class="mt-1 font-semibold text-danger">
      ⚠ {conflict.name} – nicht zu Familien mit „{conflict.tags.join('“, „')}“
    </p>
  {/each}
  {#if booking.notes}
    <p class="mt-1"><span class="font-semibold">Bemerkungen:</span> {booking.notes}</p>
  {/if}
  {#if selected.visited}
    <p class="mt-1 font-semibold text-success">✓ Besucht</p>
  {/if}
  <!-- A visit already checked off stays with its team, as in the list -->
  {#if !selected.visited && !locked}
    <div class="mt-2 flex flex-wrap items-center gap-2">
      <label class="sr-only" for="dispo-map-team-select">
        Team für Familie {booking.familyName}
      </label>
      <select
        id="dispo-map-team-select"
        class="form-input mt-0! w-auto py-1.5 text-sm"
        value={selected.team}
        onchange={(event) => onteam(selected.id, event.currentTarget.value)}
      >
        {#each options as option (option.name)}
          {@const isBlocked = blocked?.(selected.id).includes(option.name) ?? false}
          <option value={option.name} disabled={isBlocked}>
            {teamTitle(option.name, option.label)}{isBlocked ? ' – passt nicht (Merkmal)' : ''}
          </option>
        {/each}
      </select>
      <PinToggle
        fixed={selected.fixed}
        label={`für Familie ${booking.familyName}`}
        onclick={() => onpin(selected.id, selected.team)}
      />
    </div>
  {/if}
  <div class="mt-1 flex flex-wrap gap-x-4">
    <button
      type="button"
      class="inline-flex min-h-11 items-center font-semibold text-link underline"
      onclick={() => onlist(selected.id)}
    >
      In der Liste zeigen
    </button>
    <button
      type="button"
      class="inline-flex min-h-11 items-center font-semibold text-link underline"
      onclick={onclose}
    >
      Schließen
    </button>
  </div>
</section>

<style>
  .selected-card {
    background: var(--color-field);
  }
</style>
