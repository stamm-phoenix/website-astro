<script lang="ts">
  import DispoStopCard from './DispoStopCard.svelte';
  import TeamNameEdit from './TeamNameEdit.svelte';
  import { teamTitle } from '../../lib/nikolausTeamName';
  import { minutesToTime } from '../../lib/nikolausDispo';
  import type { DispoPlan } from '../../lib/nikolausDispo';
  import { tagConflicts } from '../../lib/nikolausDispoPlan';
  import { mapsLinks } from '../../lib/nikolausMaps';
  import type { StaffNikolausDispoData } from '../../lib/types/nikolausStaff';
  interface Props {
    route: DispoPlan['routes'][number];
    ids: string[];
    data: StaffNikolausDispoData;
    color?: string;
    base: { name: string; lat: number; lon: number };
    fixed: Record<string, string>;
    dirty: boolean;
    date: string;
    onteam: (id: string, team: string) => void;
    onpin: (id: string, team: string) => void;
    /** The day is locked: no team choice or pin. */
    locked?: boolean;
    /** Teams a family must not go to because of the tags. */
    blocked?: (id: string) => string[];
    /** Kilometres of the route, e.g. `ca. 23 km`. */
    km?: string | null;
    /** Shows the visit in the map view. */
    onmap?: (id: string) => void;
    /** The names of the teams of the day after one was changed. */
    onrename: (names: Record<string, string>, date: string) => void;
  }
  let {
    route,
    ids,
    data,
    color,
    base,
    fixed,
    dirty,
    date,
    onteam,
    onpin,
    locked = false,
    blocked,
    onmap,
    km,
    onrename,
  }: Props = $props();
  const label = $derived(data.teams.find((team) => team.name === route.team)?.label);
  const stopsById = $derived(new Map(data.stops.map((stop) => [stop.id, stop])));
  const rowsById = $derived(new Map(data.rows.map((row) => [row.bookingId, row])));
  const openStops = $derived(route.stops.filter((stop) => !visitedRow(stop.id)));
  const childrenCount = $derived(
    ids.reduce((sum, id) => sum + (stopsById.get(id)?.childrenCount ?? 0), 0)
  );
  function visitedRow(id: string): StaffNikolausDispoData['rows'][number] | undefined {
    const row = rowsById.get(id);
    return row?.visited ? row : undefined;
  }
</script>

<section
  aria-labelledby="dispo-team-{route.team}"
  class="border-t-4"
  style:border-top-color={color}
>
  <div class="border-b border-neutral-200 py-3">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 id="dispo-team-{route.team}" class="font-serif text-xl font-semibold text-brand-900">
        {teamTitle(route.team, label)}
      </h2>
      <!-- The route shows the saved Dispo, so it is offered once the plan is saved -->
      {#if data.rows.length > 0 && route.stops.length > 0}
        {#if dirty}
          <span class="text-sm text-neutral-700">Route nach dem Speichern</span>
        {:else}
          <a
            class="btn-secondary inline-flex min-h-11 items-center"
            href="/leitendenbereich/nikolaus-fahrt?tag={encodeURIComponent(
              date
            )}&team={encodeURIComponent(route.team)}"
          >
            Route öffnen<span class="sr-only"> (Team {route.team})</span>
          </a>
        {/if}
      {/if}
    </div>
    {#if route.stops.length && openStops.length < route.stops.length}
      {#if openStops.length}
        <a
          class="text-link inline-flex min-h-11 items-center font-semibold"
          href="#dispo-stop-{openStops[0].id}"
        >
          Zum nächsten offenen Besuch ({openStops.length} offen)
        </a>
      {:else}
        <p class="py-2 font-semibold text-success">Alle Besuche erledigt</p>
      {/if}
    {/if}
    <TeamNameEdit {date} team={route.team} {label} onsaved={onrename} />
    <p class="text-sm text-neutral-700">
      {route.stops.length}
      {route.stops.length === 1 ? 'Termin' : 'Termine'} · {childrenCount} Kinder
      {#if route.departure !== null && route.returnTime !== null}
        <br />Abfahrt {base.name}
        {minutesToTime(route.departure)} · zurück ca. {minutesToTime(route.returnTime)}
        · Fahrzeit {Math.round(route.driveMinutes)} Min
        {#if km}· Strecke {km}{/if}
      {/if}
    </p>
    {#if (data.members[route.team] ?? []).length > 0}
      <p class="mt-1 text-sm text-neutral-800">
        {(data.members[route.team] ?? [])
          .map((member) => `${member.role}: ${member.name}`)
          .join(' · ')}
      </p>
    {/if}
  </div>
  {#if route.stops.length === 0}
    <p class="py-4 text-sm text-neutral-700">Keine Termine.</p>
  {:else}
    <ol class="divide-y divide-neutral-200 border-b border-neutral-200">
      {#each route.stops as planned, index (planned.id)}
        {@const booking = stopsById.get(planned.id)}
        {#if booking}
          <DispoStopCard
            {booking}
            {planned}
            {index}
            team={route.team}
            {color}
            teams={data.teams}
            isFixed={fixed[booking.id] === route.team}
            visited={visitedRow(booking.id)}
            conflicts={tagConflicts(data, booking, route.team)}
            blocked={blocked?.(booking.id)}
            onteam={(team) => onteam(booking.id, team)}
            onpin={() => onpin(booking.id, route.team)}
            {locked}
            onmap={onmap && booking.location ? () => onmap(booking.id) : undefined}
          />
        {/if}
      {/each}
    </ol>
    <p class="flex flex-wrap gap-x-4 py-1 text-sm">
      {#each mapsLinks(ids, base, stopsById) as link, part (link)}
        <a
          class="inline-flex min-h-11 items-center font-semibold text-link underline"
          href={link}
          target="_blank"
          rel="noopener noreferrer"
        >
          Route in Google Maps{mapsLinks(ids, base, stopsById).length > 1
            ? ` (Teil ${part + 1})`
            : ''}
        </a>
      {/each}
    </p>
  {/if}
</section>
