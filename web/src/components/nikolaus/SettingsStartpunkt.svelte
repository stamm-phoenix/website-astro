<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { Map as LeafletMap, CircleMarker } from 'leaflet';
  import FormField from '../pflege/FormField.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import { errorMessage, postApi } from '../../lib/api';
  import { createMap, loadLeaflet } from '../../lib/leafletMap';
  import { toNumber } from '../../lib/nikolausSteuerungForm';

  interface Props {
    name: string;
    /** Latitude and longitude as text, the stored value of the start point. */
    lat: string;
    lon: string;
    nameError?: string;
    pointError?: string;
  }
  let {
    name = $bindable(),
    lat = $bindable(),
    lon = $bindable(),
    nameError,
    pointError,
  }: Props = $props();

  let container = $state<HTMLDivElement | null>(null);
  let map: LeafletMap | null = null;
  let marker: CircleMarker | null = null;

  const point = $derived.by(() => {
    const latitude = toNumber(lat);
    const longitude = toNumber(lon);
    return Number.isFinite(latitude) && Number.isFinite(longitude)
      ? { lat: latitude, lon: longitude }
      : null;
  });

  interface Place {
    label: string;
    lat: number;
    lon: number;
  }
  let query = $state('');
  let searching = $state(false);
  let places = $state<Place[] | null>(null);
  let searchError = $state<string | null>(null);

  async function search(): Promise<void> {
    if (searching || query.trim().length < 3) return;
    searching = true;
    searchError = null;
    places = null;
    try {
      const answer = await postApi<{ places: Place[] }>(
        '/intern/nikolaus/steuerung/adresse',
        { query },
        { saves: false }
      );
      places = answer.places;
    } catch (error) {
      searchError = errorMessage(
        error,
        'Die Adresssuche ist gerade nicht erreichbar. Tippe stattdessen auf die Karte.'
      );
    } finally {
      searching = false;
    }
  }

  function choose(place: Place): void {
    setPoint(place.lat, place.lon);
    places = null;
  }

  function setPoint(latitude: number, longitude: number): void {
    lat = latitude.toFixed(5);
    lon = longitude.toFixed(5);
  }

  $effect(() => {
    const element = container;
    const target = point;
    if (!element) return;
    void show(element, target);
  });

  async function show(element: HTMLDivElement, target: { lat: number; lon: number } | null) {
    const L = await loadLeaflet();
    if (!map) {
      map = createMap(L, element);
      map.on('click', (event) => setPoint(event.latlng.lat, event.latlng.lng));
      // Keyboard: move the map with the arrow keys, Enter puts the start point in its middle
      element.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || !map) return;
        const center = map.getCenter();
        setPoint(center.lat, center.lng);
      });
      map.setView(target ? [target.lat, target.lon] : [47.9, 11.84], 14);
    }
    if (!target) return;
    const position = L.latLng(target.lat, target.lon);
    if (marker) marker.setLatLng(position);
    else {
      marker = L.circleMarker(position, {
        radius: 9,
        color: '#ffffff',
        fillColor: '#810a1a',
        fillOpacity: 1,
        weight: 2,
      }).addTo(map);
    }
    if (!map.getBounds().contains(position)) map.panTo(position);
  }

  onDestroy(() => {
    map?.remove();
    map = null;
    marker = null;
  });
</script>

<div class="space-y-5">
  <FormField id="baseName" label="Name des Startpunkts" error={nameError}>
    {#snippet children(attrs)}
      <input {...attrs} type="text" maxlength="100" class="form-input" bind:value={name} />
    {/snippet}
  </FormField>
  <div class="space-y-2">
    <FormField id="baseSearch" label="Adresse suchen">
      {#snippet children(attrs)}
        <div class="flex flex-wrap items-start gap-2">
          <input
            {...attrs}
            type="search"
            maxlength="200"
            placeholder="z. B. Hauptstraße 1, Höhenkirchen"
            class="form-input min-w-0 flex-1"
            bind:value={query}
            onkeydown={(event) => {
              // Enter searches instead of saving the settings
              if (event.key !== 'Enter') return;
              event.preventDefault();
              void search();
            }}
          />
          <ActionButton
            type="button"
            variant="secondary"
            onclick={search}
            disabled={searching || query.trim().length < 3}
          >
            {searching ? 'Sucht …' : 'Suchen'}
          </ActionButton>
        </div>
      {/snippet}
    </FormField>
    <div role="status" aria-live="polite">
      {#if searchError}
        <p class="text-sm text-danger">{searchError}</p>
      {:else if places && places.length === 0}
        <p class="text-sm">Keine Adresse gefunden. Versuch es genauer oder tippe auf die Karte.</p>
      {:else if places}
        <ul
          class="divide-y divide-[var(--color-brand-200)] rounded-md border border-[var(--color-brand-200)]"
        >
          {#each places as place (place.label + place.lat + place.lon)}
            <li>
              <button
                type="button"
                class="flex min-h-11 w-full items-center px-3 text-left text-sm text-link hover:underline"
                onclick={() => choose(place)}
              >
                {place.label}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
  <FormField
    id="basePoint"
    labelAs="span"
    label="Startpunkt auf der Karte"
    info="Such oben eine Adresse oder tippe auf die Karte, um den Startpunkt der Teams zu setzen. Mit der Tastatur verschiebst du die Karte mit den Pfeiltasten; Enter setzt den Startpunkt in die Mitte."
    error={pointError}
  >
    {#snippet children(attrs)}
      <div
        id={attrs.id}
        aria-invalid={attrs['aria-invalid']}
        aria-describedby={attrs['aria-describedby']}
        bind:this={container}
        role="application"
        tabindex="0"
        aria-labelledby="basePoint-label"
        class="startpunkt-map mt-2 overflow-hidden rounded-md border border-[var(--color-brand-200)]"
      ></div>
    {/snippet}
  </FormField>
</div>

<style>
  .startpunkt-map {
    background: var(--color-neutral-100);
    height: 260px;
    /* Keep Leaflet's panes below the sticky site header */
    position: relative;
    z-index: 0;
  }
</style>
