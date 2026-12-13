<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import type * as Leaflet from 'leaflet';
  import ActionButton from '../ui/ActionButton.svelte';
  import { ApiError, errorMessage, fetchApi } from '../../lib/api';
  import { createMap, loadLeaflet } from '../../lib/leafletMap';
  import { symbol } from '../../lib/reiseKarteZeichnen';
  import type { ReiseOrt } from '../../../../api/lib/reisetagebuch-model';
  import type { ReisePosition } from '../../../../api/lib/reisetagebuch-karte';

  /**
   * Choosing the place of a post on a map over the whole screen, like a map app: search at the
   * top, the pin can be dragged or set with a tap, the name stays editable at the bottom.
   */
  interface Props {
    /** The place so far; its name is searched at once when it has no point yet. */
    name: string;
    position: ReisePosition | null;
    land: string | null;
    /** Where the map starts without a point, e.g. the place of the post before. */
    naehe: ReisePosition | null;
    /** The symbol of the kind of place, shown in the pin. */
    icon: string;
    onwaehle: (ort: ReiseOrt) => void;
    onclose: () => void;
  }
  let { name, position, land, naehe, icon, onwaehle, onclose }: Props = $props();

  // A copy to edit; nothing reaches the form before „Ort übernehmen“
  // svelte-ignore state_referenced_locally
  let ortName = $state(name);
  // svelte-ignore state_referenced_locally
  let punkt = $state<ReisePosition | null>(position);
  // svelte-ignore state_referenced_locally
  let ortLand = $state<string | null>(land);
  /** The name came from the search or the map, so moving the pin may replace it. */
  // svelte-ignore state_referenced_locally
  let nameAutomatisch = $state(!name.trim());
  // svelte-ignore state_referenced_locally
  let suche = $state(position ? '' : name);
  let treffer = $state<ReiseOrt[] | null>(null);
  let sucht = $state(false);
  let meldung = $state<string | null>(null);
  let ortet = $state(false);
  /** The name of a moved pin is being looked up; „Ort übernehmen“ waits for it. */
  let benennt = $state(false);

  let dialog = $state<HTMLDialogElement | null>(null);
  let container = $state<HTMLDivElement | null>(null);
  let L: typeof Leaflet | null = null;
  let map: Leaflet.Map | null = null;
  let pin: Leaflet.Marker | null = null;
  let kartenFehler = $state(false);
  let destroyed = false;
  /** Answers to an older position are dropped. */
  let benennung = 0;

  /** Outside the form's dialog, so pulling the map never moves the sheet behind it. */
  function portal(node: HTMLElement) {
    document.body.append(node);
    return () => node.remove();
  }

  function setzePin(neu: ReisePosition, zoom?: number): void {
    // Leaflet repeats the world; a tap on a copy past the date line gives a longitude beyond 180°
    const lon = ((((neu.lon + 180) % 360) + 360) % 360) - 180;
    punkt = { lat: Math.round(neu.lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 };
    if (!L || !map) return;
    if (!pin) {
      pin = L.marker([punkt.lat, punkt.lon], {
        icon: symbol(L, 'reise-pin', icon, [36, 44], [18, 42]),
        draggable: true,
        alt: 'Gewählter Ort',
        title: 'Zum Verschieben ziehen',
      }).addTo(map);
      pin.on('dragend', () => {
        const ll = pin!.getLatLng();
        setzePin({ lat: ll.lat, lon: ll.lng });
        void benenne();
      });
    } else {
      pin.setLatLng([punkt.lat, punkt.lon]);
    }
    if (zoom !== undefined) map.setView([punkt.lat, punkt.lon], zoom);
  }

  /** The country of the new point, and its name unless the person typed one. */
  async function benenne(): Promise<void> {
    if (!punkt) return;
    const nummer = ++benennung;
    const { lat, lon } = punkt;
    // Nothing of the old point may be taken over for the new one
    ortLand = null;
    if (nameAutomatisch) ortName = '';
    benennt = true;
    try {
      const { ort } = await fetchApi<{ ort: ReiseOrt | null }>(
        `/intern/reisetagebuch/orte?lat=${lat}&lon=${lon}`
      );
      if (destroyed || nummer !== benennung) return;
      ortLand = ort?.land ?? null;
      if (ort && (nameAutomatisch || !ortName.trim())) {
        ortName = ort.name;
        nameAutomatisch = true;
      }
    } catch {
      // The point counts without a name; the person may type one
      if (nummer === benennung) ortLand = null;
    } finally {
      if (nummer === benennung) benennt = false;
    }
  }

  async function suchen(): Promise<void> {
    const text = suche.trim();
    if (!text) {
      meldung = 'Gib zuerst einen Ort ein, z. B. „Uppsala“.';
      return;
    }
    sucht = true;
    meldung = null;
    treffer = null;
    try {
      const antwort = await fetchApi<{ orte: ReiseOrt[] }>(
        `/intern/reisetagebuch/orte?suche=${encodeURIComponent(text)}`
      );
      treffer = antwort.orte;
      if (antwort.orte.length === 0) {
        meldung = 'Nichts gefunden. Tipp stattdessen auf die Karte.';
      } else if (antwort.orte.length === 1) {
        waehleTreffer(antwort.orte[0]);
      }
    } catch (e) {
      meldung =
        e instanceof ApiError && e.status === 503
          ? 'Die Ortssuche ist gerade nicht erreichbar. Tipp auf die Karte, um den Ort zu setzen.'
          : errorMessage(
              e,
              'Die Suche hat nicht geklappt. Tipp auf die Karte, um den Ort zu setzen.'
            );
    } finally {
      sucht = false;
    }
  }

  function waehleTreffer(ort: ReiseOrt): void {
    ortName = ort.name;
    ortLand = ort.land;
    nameAutomatisch = true;
    treffer = null;
    benennung++;
    benennt = false;
    setzePin(ort, 13);
  }

  function hierBinIch(): void {
    if (!('geolocation' in navigator)) {
      meldung =
        'Dein Gerät kann seinen Standort nicht bestimmen. Such den Ort oder tipp auf die Karte.';
      return;
    }
    ortet = true;
    meldung = null;
    navigator.geolocation.getCurrentPosition(
      (p) => {
        ortet = false;
        setzePin({ lat: p.coords.latitude, lon: p.coords.longitude }, 15);
        void benenne();
      },
      () => {
        ortet = false;
        meldung = 'Dein Standort ist nicht freigegeben. Such den Ort oder tipp auf die Karte.';
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  function uebernehmen(): void {
    if (!punkt) return;
    onwaehle({ name: ortName.trim(), lat: punkt.lat, lon: punkt.lon, land: ortLand });
  }

  onMount(() => {
    dialog?.showModal();
    void (async () => {
      try {
        L = await loadLeaflet();
        if (destroyed || !container) return;
        map = createMap(L, container, { source: 'welt', main: true });
        // The search sits at the top
        map.zoomControl.setPosition('bottomleft');
        map.on('click', (event: Leaflet.LeafletMouseEvent) => {
          treffer = null;
          setzePin({ lat: event.latlng.lat, lon: event.latlng.lng });
          void benenne();
        });
        await tick();
        map.invalidateSize();
        if (punkt) setzePin(punkt, 13);
        else if (naehe) map.setView([naehe.lat, naehe.lon], 9);
        else map.setView([51.2, 10.4], 5);
      } catch {
        kartenFehler = true;
      }
    })();
    if (!punkt && suche.trim()) void suchen();
  });

  onDestroy(() => {
    destroyed = true;
    map?.remove();
  });
</script>

<dialog
  {@attach portal}
  bind:this={dialog}
  class="ort-karte m-0 flex h-dvh max-h-none w-screen max-w-none flex-col bg-surface p-0 text-neutral-900"
  aria-labelledby="ort-karte-titel"
  {onclose}
>
  <header class="flex items-center gap-2 border-b border-neutral-200 px-3 py-2">
    <h2 id="ort-karte-titel" class="min-w-0 flex-1 font-serif text-lg font-semibold text-brand-900">
      Ort wählen
    </h2>
    <ActionButton variant="secondary" onclick={() => dialog?.close()}>Abbrechen</ActionButton>
  </header>

  <div class="relative min-h-0 flex-1">
    {#if kartenFehler}
      <p class="p-4 text-sm text-neutral-800" role="status">
        Die Karte konnte nicht geladen werden. Such den Ort oben und wähle einen Treffer.
      </p>
    {:else}
      <div
        bind:this={container}
        class="isolate h-full w-full"
        role="region"
        aria-label="Karte. Tipp auf die Karte, um den Ort zu setzen; den Pin kannst du verschieben."
      ></div>
    {/if}

    <div class="absolute inset-x-2 top-2 z-[1000] mx-auto max-w-xl space-y-1">
      <form
        class="flex gap-2 rounded-lg border border-neutral-300 bg-surface p-1.5 shadow"
        role="search"
        onsubmit={(event) => {
          event.preventDefault();
          void suchen();
        }}
      >
        <label for="ort-karte-suche" class="sr-only">Ort suchen</label>
        <input
          id="ort-karte-suche"
          type="search"
          class="form-input min-w-0 flex-1"
          maxlength="200"
          placeholder="Ort suchen, z. B. Uppsala"
          enterkeyhint="search"
          bind:value={suche}
        />
        <ActionButton variant="secondary" type="submit" disabled={sucht}>
          {sucht ? 'Sucht …' : 'Suchen'}
        </ActionButton>
      </form>
      {#if meldung}
        <p
          class="rounded-lg border border-neutral-300 bg-surface px-3 py-2 text-sm shadow"
          role="status"
        >
          {meldung}
        </p>
      {/if}
      {#if treffer && treffer.length > 1}
        <ul
          class="max-h-[50dvh] divide-y divide-neutral-200 overflow-y-auto rounded-lg border border-neutral-300 bg-surface shadow"
          aria-label="Gefundene Orte"
        >
          {#each treffer as t (t.name)}
            <li>
              <button
                type="button"
                class="min-h-11 w-full px-3 py-2 text-left hover:underline"
                onclick={() => waehleTreffer(t)}
              >
                {t.name}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    {#if !kartenFehler}
      <button
        type="button"
        class="absolute bottom-6 right-2 z-[1000] inline-flex min-h-11 items-center gap-2 rounded-lg border border-neutral-300 bg-surface px-3 text-sm font-medium shadow"
        disabled={ortet}
        onclick={hierBinIch}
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
          <circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </svg>
        {ortet ? 'Sucht Standort …' : 'Mein Standort'}
      </button>
    {/if}
  </div>

  <footer
    class="space-y-2 border-t border-neutral-200 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3"
  >
    <div class="mx-auto flex max-w-xl flex-col gap-2 sm:flex-row sm:items-end">
      <div class="min-w-0 flex-1">
        <label for="ort-karte-name" class="form-label">Name des Ortes</label>
        <input
          id="ort-karte-name"
          class="form-input w-full"
          maxlength="200"
          placeholder={punkt ? 'z. B. Zeltplatz am See' : 'Tipp auf die Karte oder such den Ort'}
          bind:value={ortName}
          oninput={() => (nameAutomatisch = false)}
        />
      </div>
      <ActionButton variant="primary" disabled={!punkt || benennt} onclick={uebernehmen}>
        {benennt ? 'Sucht Namen …' : 'Ort übernehmen'}
      </ActionButton>
    </div>
  </footer>
</dialog>

<style>
  .ort-karte::backdrop {
    background: rgb(0 0 0 / 0.6);
  }
  .ort-karte:not([open]) {
    display: none;
  }
</style>
