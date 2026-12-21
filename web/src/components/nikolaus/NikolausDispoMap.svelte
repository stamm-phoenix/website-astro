<script lang="ts" module>
  export interface DispoMapRoute {
    team: string;
    color: string;
    stops: { lat: number; lon: number; label: string }[];
    /** Course along the roads as `[lat, lon]`; straight lines between the stops if missing. */
    path: [number, number][] | null;
  }
</script>

<script lang="ts">
  import { loadLeaflet, createMap } from '../../lib/leafletMap';
  import type { Map as LeafletMap, LayerGroup } from 'leaflet';
  import { onMount, onDestroy } from 'svelte';
  import type { NikolausAreaConfig } from '../../lib/nikolausConfig';

  interface Props {
    routes: DispoMapRoute[];
    /** Starting point of the teams. */
    base: NikolausAreaConfig['base'];
  }

  let { routes, base }: Props = $props();

  let container = $state<HTMLDivElement | null>(null);
  let leaflet = $state.raw<typeof import('leaflet') | null>(null);
  let map: LeafletMap | null = null;
  let layers: LayerGroup | null = null;

  onMount(() => {
    let active = true;
    void loadLeaflet().then((module) => {
      if (active) leaflet = module;
    });
    return () => {
      active = false;
    };
  });

  // Drawing is synchronous once Leaflet is loaded, so quick changes cannot overlap
  $effect(() => {
    const current = $state.snapshot(routes) as DispoMapRoute[];
    if (container && leaflet) render(leaflet, container, current);
  });

  function render(
    L: typeof import('leaflet'),
    element: HTMLDivElement,
    current: DispoMapRoute[]
  ): void {
    if (!map) {
      map = createMap(L, element);
      layers = L.layerGroup().addTo(map);
    }
    const group = layers ?? L.layerGroup().addTo(map);
    layers = group;
    group.clearLayers();

    const home = L.latLng(base.lat, base.lon);
    const bounds = L.latLngBounds([home]);

    for (const route of current) {
      if (route.stops.length === 0) continue;
      const points = route.stops.map((stop) => L.latLng(stop.lat, stop.lon));
      L.polyline(route.path ?? [home, ...points, home], {
        color: route.color,
        weight: 3,
        opacity: 0.8,
      }).addTo(group);
      route.stops.forEach((stop, i) => {
        const marker = document.createElement('span');
        marker.className = 'dispo-marker';
        marker.style.background = route.color;
        marker.textContent = String(i + 1);
        const icon = L.divIcon({
          className: '',
          html: marker,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });
        L.marker(points[i], { icon, keyboard: false })
          .bindTooltip(`Team ${route.team} · ${i + 1}. ${stop.label}`)
          .addTo(group);
        bounds.extend(points[i]);
      });
    }

    L.circleMarker(home, {
      radius: 8,
      color: '#ffffff',
      fillColor: '#003056',
      fillOpacity: 1,
      weight: 2,
    })
      .bindTooltip(base.name)
      .addTo(group);

    // The container may have changed size since the map was created
    map.invalidateSize();
    map.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
  }

  onDestroy(() => {
    map?.remove();
    map = null;
    layers = null;
  });
</script>

<div
  bind:this={container}
  class="dispo-map overflow-hidden rounded-md border border-[var(--color-brand-200)]"
  role="region"
  aria-label="Karte mit den Routen aller Teams"
></div>

<style>
  .dispo-map {
    background: var(--color-neutral-100);
    height: 320px;
    /* Keep Leaflet's panes below the sticky site header */
    position: relative;
    z-index: 0;
  }
  @media (min-width: 768px) {
    .dispo-map {
      height: 440px;
    }
  }
  :global(.dispo-marker) {
    display: flex;
    height: 24px;
    width: 24px;
    align-items: center;
    justify-content: center;
    border: 2px solid white;
    border-radius: 9999px;
    color: white;
    font-size: 12px;
    font-weight: 700;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.4);
  }
</style>
