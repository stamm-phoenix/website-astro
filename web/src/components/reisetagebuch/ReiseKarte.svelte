<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type * as Leaflet from 'leaflet';
  import { createMap, loadLeaflet, type TileSource } from '../../lib/leafletMap';
  import { tagText, type KartenPunkt } from '../../lib/reisetagebuch';

  interface Props {
    /** Places of the posts in the order of the timeline. */
    punkte: KartenPunkt[];
    /** Tiles of the Leitendenbereich, or of a guest with the guest's key. */
    kacheln?: { source: TileSource; query?: string };
  }
  let { punkte, kacheln = { source: 'welt' } }: Props = $props();

  const FARBE = '#810a1a';
  let container = $state<HTMLDivElement | null>(null);
  let fehler = $state(false);
  let L: typeof Leaflet | null = null;
  let map: Leaflet.Map | null = null;
  let ebene: Leaflet.LayerGroup | null = null;
  let destroyed = false;

  function zumBeitrag(beitragId: number): void {
    const ziel = document.getElementById(`beitrag-${beitragId}`);
    ziel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    ziel?.focus({ preventScroll: true });
  }

  function zeichne(liste: KartenPunkt[]): void {
    if (!L || !map) return;
    ebene?.remove();
    ebene = L.layerGroup().addTo(map);
    const linie = liste.map((p) => L!.latLng(p.lat, p.lon));
    if (linie.length > 1) {
      L.polyline(linie, { color: FARBE, weight: 3, opacity: 0.6, dashArray: '6 6' }).addTo(ebene);
    }
    for (const [index, punkt] of liste.entries()) {
      L.circleMarker([punkt.lat, punkt.lon], {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: FARBE,
        fillOpacity: 1,
      })
        .bindTooltip(`${punkt.titel} · ${tagText(punkt.datum)}`)
        .on('click', () => zumBeitrag(punkt.beitragId))
        .addTo(ebene);
      if (index === 0 && liste.length === 1) map.setView([punkt.lat, punkt.lon], 11);
    }
    if (liste.length > 1) map.fitBounds(L.latLngBounds(linie), { padding: [30, 30], maxZoom: 13 });
  }

  onMount(() => {
    void (async () => {
      try {
        L = await loadLeaflet();
        if (destroyed || !container) return;
        map = createMap(L, container, kacheln);
        zeichne(punkte);
      } catch {
        fehler = true;
      }
    })();
  });

  $effect(() => {
    zeichne(punkte);
  });

  onDestroy(() => {
    destroyed = true;
    map?.remove();
  });
</script>

{#if fehler}
  <p class="text-sm text-neutral-700" role="status">
    Die Karte konnte nicht geladen werden. Die Beiträge stehen unten im Zeitstrahl.
  </p>
{:else}
  <div
    bind:this={container}
    class="h-64 w-full overflow-hidden rounded-lg border border-neutral-300 sm:h-80"
    role="region"
    aria-label="Karte mit den Orten der Beiträge. Tippe auf einen Punkt, um zum Beitrag zu springen."
  ></div>
{/if}
