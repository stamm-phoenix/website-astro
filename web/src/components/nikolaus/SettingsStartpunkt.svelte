<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { Map as LeafletMap, CircleMarker } from 'leaflet';
  import FormField from '../pflege/FormField.svelte';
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
  <FormField
    id="basePoint"
    labelAs="span"
    label="Startpunkt auf der Karte"
    info="Tippe auf die Karte, um den Startpunkt der Teams zu setzen. Mit der Tastatur verschiebst du die Karte mit den Pfeiltasten; Enter setzt den Startpunkt in die Mitte."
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
