<script lang="ts">
  import { untrack } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import FahrtKarte from './FahrtKarte.svelte';
  import { navigationLink, mapsPoint, slotLabel } from '../../lib/nikolausMaps';
  import type { StaffNikolausFahrtStop } from '../../lib/types/nikolausStaff';
  import type { FahrtWeiter } from '../../lib/nikolausFahrtWeiter';
  interface Props {
    stop: StaffNikolausFahrtStop;
    index: number;
    color: string;
    isNext: boolean;
    busy: boolean;
    queued: boolean;
    onvisited: (visited: boolean) => void;
    /** The way on after this visit, shown with the next visit. */
    weiter?: FahrtWeiter | null;
    /** In the list: the visit shown on top as the next one, marked with an arrow. */
    current?: boolean;
  }
  let {
    stop,
    index,
    color,
    isNext,
    busy,
    queued,
    onvisited,
    weiter = null,
    current = false,
  }: Props = $props();

  let karteOffen = $state(false);
  // The card on top shows the next visit; a new family starts with the map closed. A visit
  // ticked off closes its map, so „Rückgängig“ does not bring it back hidden with the location on.
  let karteFuer = untrack(() => stop.bookingId);
  $effect.pre(() => {
    if (stop.bookingId !== karteFuer || stop.visited) {
      karteFuer = stop.bookingId;
      karteOffen = false;
    }
  });
  const uid = $props.id();
  const karteId = `fahrt-karte-${uid}`;
</script>

{#snippet details(stop: StaffNikolausFahrtStop)}
  <p class="text-neutral-800">
    {stop.childrenCount}
    {stop.childrenCount === 1 ? 'Kind' : 'Kinder'}
    {#if stop.withKrampus}· <strong>mit Krampus</strong>{/if}
  </p>
  {#if stop.hidingPlace}
    <p class="mt-2 border-l-4 border-[var(--color-brand-300)] py-0.5 pl-3 text-neutral-900">
      <span class="font-semibold">Versteck:</span>
      {stop.hidingPlace}
    </p>
  {/if}
  {#if stop.addressNotes}
    <p class="mt-2"><span class="font-semibold">Zur Adresse:</span> {stop.addressNotes}</p>
  {/if}
  {#if stop.notes}
    <p class="mt-1"><span class="font-semibold">Bemerkungen:</span> {stop.notes}</p>
  {/if}
  {#if stop.moved}
    <p class="mt-1 font-semibold text-warning">
      <span aria-hidden="true">⚠</span> Seit der Dispo auf {stop.slotKey.split('T')[1]} Uhr verlegt
    </p>
  {/if}
  {#if !stop.location}
    <p class="mt-1 text-warning">Adresse nicht auf der Karte gefunden – bitte genau prüfen</p>
  {:else if stop.location.approximate}
    <p class="mt-1 text-warning">Nur der Ort wurde gefunden – bitte genau prüfen</p>
  {/if}
{/snippet}

{#snippet actions(stop: StaffNikolausFahrtStop, primary: boolean)}
  <div class="mt-4 grid max-w-xl grid-cols-2 gap-2">
    <a
      class="btn-secondary min-h-12"
      class:col-span-2={!stop.phone && !stop.location}
      href={navigationLink(mapsPoint(stop))}
      target="_blank"
      rel="noopener noreferrer"
    >
      Navigation<span class="sr-only"> zu Familie {stop.familyName}</span>
    </a>
    {#if stop.location}
      <button
        type="button"
        class="btn-secondary min-h-12"
        aria-expanded={karteOffen}
        aria-controls={karteId}
        onclick={() => (karteOffen = !karteOffen)}
      >
        {karteOffen ? 'Karte zu' : 'Karte'}<span class="sr-only">
          für Familie {stop.familyName}
        </span>
      </button>
    {/if}
    {#if stop.phone}
      <a
        class="btn-secondary inline-flex min-h-12 items-center justify-center"
        class:col-span-2={Boolean(stop.location)}
        href="tel:{stop.phone}"
      >
        Anrufen<span class="sr-only"> bei Familie {stop.familyName}</span>
      </a>
    {/if}
    <button
      type="button"
      class="{primary ? 'btn-primary' : 'btn-secondary'} col-span-2 min-h-12"
      disabled={busy}
      onclick={() => onvisited(true)}
    >
      <span aria-hidden="true">✓</span> Besucht<span class="sr-only">
        (Familie {stop.familyName})
      </span>
    </button>
  </div>
{/snippet}

<!-- Below the details, so an open map does not push children and hiding place off the screen -->
{#snippet karte(stop: StaffNikolausFahrtStop)}
  {#if stop.location}
    <div id={karteId} class="mt-3">
      {#if karteOffen}
        <FahrtKarte location={stop.location} familyName={stop.familyName} />
      {/if}
    </div>
  {/if}
{/snippet}

<li>
  {#if stop.visited}
    <div class="flex items-center gap-3 py-2 text-neutral-700">
      <span
        class="flex size-7 shrink-0 items-center justify-center rounded-full bg-success text-xs font-bold text-neutral-50"
        aria-hidden="true"
      >
        ✓
      </span>
      <p class="min-w-0 flex-1">
        <span class="font-semibold text-neutral-900">Familie {stop.familyName}</span>
        <span class="block text-xs">
          {queued ? 'Besucht – noch nicht bestätigt' : 'Besucht'}{stop.visitedAt
            ? ` um ${stop.visitedAt} Uhr`
            : ''}
        </span>
      </p>
      <ActionButton
        variant="secondary"
        type="button"
        disabled={busy}
        onclick={() => onvisited(false)}
      >
        Rückgängig<span class="sr-only"> (Familie {stop.familyName})</span>
      </ActionButton>
    </div>
  {:else if isNext}
    <article
      aria-label="Als Nächstes: Familie {stop.familyName}"
      class="border-l-4 py-4 pl-4"
      style:border-left-color={color}
    >
      <p class="text-sm font-semibold text-brand-900">
        Als Nächstes · {index + 1}. Besuch
      </p>
      <p class="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span class="text-xl font-semibold tabular-nums text-brand-900">
          ca. {stop.plannedArrival} Uhr
        </span>
        <span class="text-neutral-700">Gebucht: {slotLabel(stop.slotKey)}</span>
      </p>
      <p class="text-lg font-semibold text-neutral-900">
        Familie {stop.familyName}
      </p>
      <p class="text-base text-neutral-800">
        {stop.street}, {stop.postalCode}
        {stop.city}
      </p>
      {#if weiter}
        <div
          class="mt-3 border-l-4 py-1 pl-3 text-base {weiter.late
            ? 'border-danger text-danger'
            : 'border-[var(--color-brand-300)] text-neutral-900'}"
        >
          {#if weiter.doneBy}
            <p class="font-semibold tabular-nums">
              Fertig sein bis ca. {weiter.doneBy} Uhr{weiter.late ? ' – schon vorbei' : ''}
            </p>
          {/if}
          <p>
            Danach {weiter.driveMinutes !== null
              ? `ca. ${weiter.driveMinutes} Min Fahrt${weiter.estimated ? ' (grob geschätzt)' : ''}`
              : 'Fahrt'}
            {weiter.family !== null ? `zu Familie ${weiter.family}` : `zurück (${weiter.base})`}
          </p>
        </div>
      {/if}
      {@render actions(stop, true)}
      <div class="mt-2 text-base">{@render details(stop)}</div>
      {@render karte(stop)}
    </article>
  {:else}
    <details
      class="group"
      ontoggle={(event) => {
        // A collapsed entry must not keep the location running
        if (!event.currentTarget.open) karteOffen = false;
      }}
    >
      <summary class="flex min-h-12 cursor-pointer items-start gap-3 py-3">
        <span
          class="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
          style:background={color}
          aria-hidden="true"
        >
          {current ? '➜' : index + 1}
        </span>
        <span class="min-w-0 flex-1">
          {#if current}
            <span class="block text-xs font-semibold" style:color>
              Als Nächstes · {index + 1}. Besuch
            </span>
          {/if}
          <span class="font-semibold tabular-nums text-brand-900">ca. {stop.plannedArrival}</span>
          ·
          <span class="font-semibold text-neutral-900">Familie {stop.familyName}</span>
          <span class="block text-neutral-700">{stop.street}, {stop.city}</span>
        </span>
        <span
          class="disclosure-icon mt-1 text-neutral-700 group-open:rotate-180"
          aria-hidden="true"
        >
          ▾
        </span>
      </summary>
      <div class="pb-4 pl-10">
        <p class="text-neutral-700">Gebucht: {slotLabel(stop.slotKey)}</p>
        {@render details(stop)}
        {@render actions(stop, false)}
        {@render karte(stop)}
      </div>
    </details>
  {/if}
</li>

<style>
  summary::-webkit-details-marker {
    display: none;
  }
  summary {
    list-style: none;
  }
  summary:focus-visible {
    outline: 3px solid var(--color-focus);
    outline-offset: 2px;
  }
</style>
