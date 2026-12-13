<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import type * as Leaflet from 'leaflet';
  import ReiseKarte from './ReiseKarte.svelte';
  import { createMap, loadLeaflet, type TileSource } from '../../lib/leafletMap';
  import { kartenPunkte } from '../../lib/reisetagebuch';
  import { zeichneReise } from '../../lib/reiseKarteZeichnen';
  import {
    REISE_KATEGORIEN,
    REISE_VERKEHRSMITTEL,
    reiseStrecken,
    reiseVerkehrsmittel,
    type ReiseStreckenVerlauf,
  } from '../../../../api/lib/reisetagebuch-karte';
  import type { ReiseBeitrag } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    /** The posts in the order of the timeline. */
    beitraege: ReiseBeitrag[];
    /** Tiles of the Leitendenbereich, or of a guest with the guest's key. */
    kacheln?: { source: TileSource; query?: string };
    /** Loads the legs along roads and paths; without it every leg is drawn straight. */
    ladeStrecken?: () => Promise<ReiseStreckenVerlauf[]>;
    /** Set for the map on the whole screen, which gets the routed legs from the small one. */
    vollbild?: { verlaeufe: ReiseStreckenVerlauf[]; onschliessen: () => void };
  }
  let { beitraege, kacheln = { source: 'welt' }, ladeStrecken, vollbild }: Props = $props();

  const punkte = $derived(kartenPunkte(beitraege));
  const strecken = $derived(reiseStrecken(beitraege));
  /** Titles only for the tooltips; the routed legs and the view depend on the legs alone. */
  const streckenMitTitel = $derived(
    strecken.map((s) => ({
      ...s,
      titel: beitraege.find((b) => b.id === s.beitragId)?.titel ?? '',
    }))
  );
  const geroutet = $derived(
    strecken.filter((s) => {
      const art = reiseVerkehrsmittel(s.verkehrsmittel)?.art;
      return art === 'strasse' || art === 'weg';
    })
  );
  /** Kinds of places and means of travel on the map, for the legend. */
  const legende = $derived([
    ...REISE_KATEGORIEN.filter((k) => punkte.some((p) => p.kategorie === k.id)).map((k) => ({
      key: `ort-${k.id}`,
      icon: k.icon,
      name: k.id === 'anderes' ? 'Anderer Ort' : k.name,
    })),
    ...REISE_VERKEHRSMITTEL.filter((v) => strecken.some((s) => s.verkehrsmittel === v.id)).map(
      (v) => ({
        key: `anreise-${v.id}`,
        icon: v.icon,
        name: v.id === 'anderes' ? 'Anders unterwegs' : v.name,
      })
    ),
  ]);

  let container = $state<HTMLDivElement | null>(null);
  let dialog = $state<HTMLDialogElement | null>(null);
  let fehler = $state(false);
  let gross = $state(false);
  let geladeneVerlaeufe = $state<ReiseStreckenVerlauf[]>([]);
  const verlaeufe = $derived(vollbild?.verlaeufe ?? geladeneVerlaeufe);
  let L: typeof Leaflet | null = null;
  let map = $state<Leaflet.Map | null>(null);
  let ebene: Leaflet.LayerGroup | null = null;
  let destroyed = false;
  /** The places the view was last fitted to. */
  let letzterAusschnitt = '';

  function zumBeitrag(beitragId: number): void {
    vollbild?.onschliessen();
    const ziel = document.getElementById(`beitrag-${beitragId}`);
    ziel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    ziel?.focus({ preventScroll: true });
  }

  function zeichne(): void {
    if (!L || !map) return;
    ebene?.remove();
    const zeichnung = zeichneReise(L, map, punkte, streckenMitTitel, verlaeufe, zumBeitrag);
    ebene = zeichnung.ebene;
    // Routed legs arriving later keep the view the person may have zoomed to
    const ausschnitt = JSON.stringify([punkte, strecken]);
    if (ausschnitt === letzterAusschnitt) return;
    letzterAusschnitt = ausschnitt;
    if (punkte.length === 1 && zeichnung.grenzen.length === 1) {
      map.setView(zeichnung.grenzen[0], 11);
    } else if (zeichnung.grenzen.length > 0) {
      map.fitBounds(L.latLngBounds(zeichnung.grenzen), { padding: [40, 40], maxZoom: 13 });
    }
  }

  onMount(() => {
    void (async () => {
      try {
        L = await loadLeaflet();
        if (destroyed || !container) return;
        map = createMap(L, container, kacheln);
        // The dialog of the whole screen gets its size only once it is shown
        if (vollbild)
          requestAnimationFrame(() => {
            map?.invalidateSize();
            zeichne();
          });
      } catch {
        fehler = true;
      }
    })();
  });

  $effect(() => {
    // Redraws when the posts, the routed legs or the map change
    void [punkte, streckenMitTitel, verlaeufe, map];
    zeichne();
  });

  // The legs along roads come later; until then they are straight
  const streckenSchluessel = $derived(JSON.stringify(geroutet));
  $effect(() => {
    if (streckenSchluessel === '[]') return;
    // A new function from the parent does not load again, only changed legs do
    const laden = untrack(() => (vollbild ? undefined : ladeStrecken));
    if (!laden) return;
    laden()
      .then((neu) => {
        if (!destroyed) geladeneVerlaeufe = neu;
      })
      .catch(() => {
        // Only nicer lines; the straight ones stay
      });
  });

  $effect(() => {
    if (gross) dialog?.showModal();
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
  <div class="relative isolate {vollbild ? 'h-full' : ''}">
    <div
      bind:this={container}
      class="w-full overflow-hidden {vollbild
        ? 'h-full'
        : 'h-64 rounded-lg border border-neutral-300 sm:h-80'}"
      role="region"
      aria-label="Karte mit den Orten und Strecken der Beiträge. Tippe auf einen Pin oder eine Linie, um zum Beitrag zu springen."
    ></div>
    <button
      type="button"
      class="absolute right-2 top-2 z-[1000] inline-flex min-h-11 items-center gap-2 rounded-lg border border-neutral-300 bg-surface px-3 text-sm font-medium text-neutral-900 shadow"
      onclick={() => (vollbild ? vollbild.onschliessen() : (gross = true))}
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        {#if vollbild}
          <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
        {:else}
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        {/if}
      </svg>
      {vollbild ? 'Verkleinern' : 'Vollbild'}
    </button>
  </div>
  {#if legende.length > 0 && !vollbild}
    <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-700" aria-label="Legende">
      {#each legende as eintrag (eintrag.key)}
        <li><span aria-hidden="true">{eintrag.icon}</span> {eintrag.name}</li>
      {/each}
    </ul>
  {/if}
{/if}

{#if gross}
  <dialog
    bind:this={dialog}
    class="reise-karte-vollbild m-0 h-dvh max-h-none w-screen max-w-none bg-surface p-0"
    aria-label="Karte"
    onclose={() => (gross = false)}
  >
    <ReiseKarte
      {beitraege}
      {kacheln}
      vollbild={{ verlaeufe, onschliessen: () => dialog?.close() }}
    />
  </dialog>
{/if}

<style>
  .reise-karte-vollbild::backdrop {
    background: rgb(0 0 0 / 0.6);
  }
  :global(.reise-pin) {
    display: flex;
    width: 36px;
    height: 36px;
    align-items: center;
    justify-content: center;
    border: 2px solid #ffffff;
    border-radius: 50% 50% 50% 0;
    background: var(--color-dpsg-red, #810a1a);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.4);
    transform: rotate(-45deg);
  }
  :global(.reise-pin > span) {
    font-size: 18px;
    line-height: 1;
    transform: rotate(45deg);
  }
  :global(.reise-pin > span:empty::before) {
    display: block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #ffffff;
    content: '';
  }
  :global(.reise-strecke) {
    display: flex;
    width: 28px;
    height: 28px;
    align-items: center;
    justify-content: center;
    border: 2px solid #003056;
    border-radius: 50%;
    background: #ffffff;
    font-size: 15px;
    line-height: 1;
  }
</style>
