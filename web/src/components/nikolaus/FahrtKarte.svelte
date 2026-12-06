<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import type * as Leaflet from 'leaflet';
  import { createMap, loadLeaflet } from '../../lib/leafletMap';
  import { distanceKm } from '../../lib/nikolausConfig';
  import { entfernungText, genauigkeitText, standortFehlerText } from '../../lib/fahrtKarte';
  import type { NikolausLocation } from '../../lib/types/nikolaus';

  interface Props {
    /** Where the family lives. */
    location: NikolausLocation;
    familyName: string;
  }
  let { location, familyName }: Props = $props();

  const ZIEL_FARBE = '#810a1a';
  const EIGENE_FARBE = '#1d6fd6';

  interface Position {
    lat: number;
    lon: number;
    accuracy: number;
  }

  let container = $state<HTMLDivElement | null>(null);
  let own = $state<Position | null>(null);
  let fehler = $state<string | null>(null);
  let kartenFehler = $state(false);

  let L: typeof Leaflet | null = null;
  let map: Leaflet.Map | null = null;
  let ownMarker: Leaflet.CircleMarker | null = null;
  let ownCircle: Leaflet.Circle | null = null;
  let watchId: number | null = null;
  let ziel: Leaflet.Layer | null = null;
  let fitted = false;
  let bereit = $state(false);
  let destroyed = false;

  const entfernung = $derived(
    own ? entfernungText(distanceKm(own, location) * 1000, location.approximate) : null
  );
  const ungenau = $derived(own ? genauigkeitText(own.accuracy) : null);

  /** Zoom of the house alone: close for an address, wider when only the town is known. */
  function zielZoom(target: NikolausLocation): number {
    return target.approximate ? 14 : 17;
  }

  function zeigeHaus(): void {
    // An explicit choice is not undone by the first position
    fitted = true;
    map?.setView([location.lat, location.lon], zielZoom(location));
  }

  function zeigeBeide(): void {
    if (!L || !map || !own) return;
    map.fitBounds(
      L.latLngBounds([
        [own.lat, own.lon],
        [location.lat, location.lon],
      ]),
      { padding: [40, 40], maxZoom: location.approximate ? 14 : 18 }
    );
  }

  function zeigeEigene(position: Position): void {
    if (!L || !map) return;
    const point = L.latLng(position.lat, position.lon);
    if (ownMarker && ownCircle) {
      ownMarker.setLatLng(point);
      ownCircle.setLatLng(point).setRadius(position.accuracy);
    } else {
      ownCircle = L.circle(point, {
        radius: position.accuracy,
        color: EIGENE_FARBE,
        fillColor: EIGENE_FARBE,
        fillOpacity: 0.12,
        weight: 1,
        interactive: false,
      }).addTo(map);
      ownMarker = L.circleMarker(point, {
        radius: 8,
        color: '#ffffff',
        fillColor: EIGENE_FARBE,
        fillOpacity: 1,
        weight: 3,
      })
        .bindTooltip('Du')
        .addTo(map);
    }
    // Only the first position frames both points; later ones must not undo the user's zoom
    if (!fitted) {
      fitted = true;
      zeigeBeide();
    }
  }

  function startWatch(): void {
    if (!('geolocation' in navigator)) {
      fehler = standortFehlerText(null);
      return;
    }
    watchId = navigator.geolocation.watchPosition(
      (result) => {
        fehler = null;
        own = {
          lat: result.coords.latitude,
          lon: result.coords.longitude,
          accuracy: result.coords.accuracy,
        };
        zeigeEigene(own);
      },
      (error) => {
        // A later timeout keeps the last known position on the map
        if (own && error.code !== error.PERMISSION_DENIED) return;
        fehler = standortFehlerText(error.code);
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 }
    );
  }

  onMount(() => {
    startWatch();
    void (async () => {
      try {
        const leaflet = await loadLeaflet();
        if (destroyed || !container) return;
        L = leaflet;
        map = createMap(leaflet, container);
        bereit = true;
        if (own) zeigeEigene(own);
        map.invalidateSize();
      } catch {
        kartenFehler = true;
      }
    })();
  });

  /** Draws the house, again when a reload of the route brings a corrected address. */
  function zeichneZiel(target: NikolausLocation): void {
    if (!L || !map) return;
    ziel?.remove();
    const point = L.latLng(target.lat, target.lon);
    if (target.approximate) {
      ziel = L.circle(point, {
        radius: 400,
        color: ZIEL_FARBE,
        fillColor: ZIEL_FARBE,
        fillOpacity: 0.15,
        weight: 1,
        dashArray: '4 4',
      })
        .bindTooltip(`Ungefähre Lage von Familie ${familyName}`)
        .addTo(map);
    } else {
      ziel = L.circleMarker(point, {
        radius: 10,
        color: '#ffffff',
        fillColor: ZIEL_FARBE,
        fillOpacity: 1,
        weight: 3,
      })
        .bindTooltip(`Familie ${familyName}`)
        .addTo(map);
    }
    if (own) zeigeBeide();
    else map.setView(point, zielZoom(target));
  }

  // A string, so a reload with the same address does not redraw and reset the zoom
  const zielKey = $derived(`${location.lat},${location.lon},${location.approximate}`);
  $effect(() => {
    if (!bereit) return;
    void zielKey;
    untrack(() => zeichneZiel(location));
  });

  onDestroy(() => {
    destroyed = true;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    map?.remove();
    map = null;
  });
</script>

<div class="mt-3">
  {#if kartenFehler}
    <p class="text-danger" role="alert">
      Die Karte konnte nicht geladen werden. Prüfe die Verbindung oder nimm die Navigation.
    </p>
  {:else}
    <div
      bind:this={container}
      class="fahrt-karte overflow-hidden rounded-md border border-[var(--color-brand-200)]"
      role="img"
      aria-label="Karte mit der Adresse von Familie {familyName}{own ? ' und deinem Standort' : ''}"
    ></div>
    <p class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-700">
      <span class="inline-flex items-center gap-1.5">
        <span class="legend-dot" style:background={ZIEL_FARBE} aria-hidden="true"></span>
        {location.approximate ? 'Ungefähre Lage' : 'Familie'}
        {familyName}
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="legend-dot" style:background={EIGENE_FARBE} aria-hidden="true"></span>
        Du
      </span>
    </p>
  {/if}
  <div class="mt-2 text-base" role="status" aria-live="polite">
    {#if fehler}
      <p class="text-warning">{fehler}</p>
    {:else if own}
      <p class="font-semibold text-neutral-900">{entfernung}</p>
      {#if ungenau}<p class="text-sm text-warning">{ungenau}</p>{/if}
    {:else}
      <p class="text-neutral-700">Dein Standort wird gesucht …</p>
    {/if}
  </div>
  {#if bereit && !kartenFehler}
    <!-- On phones the map moves only with two fingers; these bring the points into view -->
    <div class="mt-2 grid max-w-xl grid-cols-2 gap-2">
      <button type="button" class="btn-secondary min-h-11" onclick={zeigeHaus}>
        {location.approximate ? 'Ort zeigen' : 'Haus zeigen'}
      </button>
      {#if own}
        <button type="button" class="btn-secondary min-h-11" onclick={zeigeBeide}>
          Beide zeigen
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .fahrt-karte {
    background: var(--color-neutral-100);
    height: 320px;
    /* Keep Leaflet's panes below the sticky site header */
    position: relative;
    z-index: 0;
  }
  @media (min-width: 768px) {
    .fahrt-karte {
      height: 380px;
    }
  }
  .legend-dot {
    display: inline-block;
    width: 0.75rem;
    height: 0.75rem;
    border-radius: 9999px;
    box-shadow: 0 0 0 1px var(--color-brand-200);
  }
</style>
