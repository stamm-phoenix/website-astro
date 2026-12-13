<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type * as Leaflet from 'leaflet';
  import InfoHint from '../ui/InfoHint.svelte';
  import { fetchApi } from '../../lib/api';
  import { createMap, loadLeaflet } from '../../lib/leafletMap';
  import { linienMitte, streckenLinie, symbol } from '../../lib/reiseKarteZeichnen';
  import { fuegeWegpunktEin } from '../../lib/reiseUnterwegs';
  import {
    REISE_MAX_WEGPUNKTE,
    reiseVerkehrsmittel,
    gleicheStrecke,
    streckenEckpunkte,
    type ReiseStrecke,
    type ReiseStreckenVerlauf,
    type ReiseWegpunkt,
  } from '../../../../api/lib/reisetagebuch-karte';

  /**
   * The line of a post „Unterwegs“ in its form: white handles in the middle of each part of the
   * line pull it somewhere; pulled points can be moved again or removed with a tap.
   */
  interface Props {
    id: string;
    /** The leg with the points as they are in the form; `null` without a place on a side. */
    strecke: ReiseStrecke | null;
    wegpunkte: ReiseWegpunkt[];
    /** No means of travel chosen yet, so there is no line for that reason. */
    ohneVerkehrsmittel?: boolean;
    /** Another post „Unterwegs“ lies between the same two places and draws the same line. */
    geteilt?: boolean;
    error?: string;
  }
  let {
    id,
    strecke,
    wegpunkte = $bindable(),
    ohneVerkehrsmittel = false,
    geteilt = false,
    error,
  }: Props = $props();

  let container = $state<HTMLDivElement | null>(null);
  let L: typeof Leaflet | null = null;
  let map = $state<Leaflet.Map | null>(null);
  let ebene: Leaflet.LayerGroup | null = null;
  let fehler = $state(false);
  let destroyed = false;
  /** The routed course for the current points, along roads or paths. */
  let verlauf = $state<ReiseStreckenVerlauf | null>(null);
  let ausschnitt = '';
  /** A handle or point is under the finger; redrawing would drop it, so it waits. */
  let zieht = false;
  let spaeter = false;

  function zugStart(): void {
    zieht = true;
  }

  /** After a drag: the change redraws; a redraw that waited runs as well. */
  function zugEnde(): void {
    zieht = false;
    if (spaeter) {
      spaeter = false;
      queueMicrotask(zeichne);
    }
  }

  const art = $derived(strecke ? reiseVerkehrsmittel(strecke.verkehrsmittel)?.art : undefined);
  const voll = $derived(wegpunkte.length >= REISE_MAX_WEGPUNKTE);

  function runde(latlng: Leaflet.LatLng): ReiseWegpunkt {
    return [Math.round(latlng.lat * 1e5) / 1e5, Math.round(latlng.lng * 1e5) / 1e5];
  }

  /** Where the handle of the part between two points sits on the drawn line. */
  function griffPunkt(
    linie: readonly [number, number][],
    a: { lat: number; lon: number },
    b: { lat: number; lon: number },
    gerade: boolean
  ): [number, number] {
    const mitte = linienMitte([
      [a.lat, a.lon],
      [b.lat, b.lon],
    ]);
    if (gerade) return mitte;
    // On an arc or a routed course: the point of the line closest to the middle
    let bester = linie[0];
    let abstand = Infinity;
    for (const p of linie) {
      const d = (p[0] - mitte[0]) ** 2 + (p[1] - mitte[1]) ** 2;
      if (d < abstand) {
        abstand = d;
        bester = p;
      }
    }
    return bester;
  }

  function zeichne(): void {
    if (!L || !map) return;
    if (zieht) {
      spaeter = true;
      return;
    }
    ebene?.remove();
    ebene = null;
    if (!strecke) {
      // Fitted anew when a line comes back
      ausschnitt = '';
      return;
    }
    ebene = L.layerGroup().addTo(map);
    const aktuell = { ...strecke, wegpunkte };
    const linie = streckenLinie(aktuell, verlauf ? [verlauf] : []);
    L.polyline(linie, {
      color: '#003056',
      weight: 4,
      opacity: 0.8,
      interactive: false,
      ...(art === 'flug' ? { dashArray: '2 8', lineCap: 'round' as const } : {}),
    }).addTo(ebene);
    for (const [ende, position] of [
      ['Start', strecke.von],
      ['Ziel', strecke.nach],
    ] as const) {
      L.marker([position.lat, position.lon], {
        icon: symbol(L, 'reise-pin', '', [36, 44], [18, 42]),
        interactive: false,
        keyboard: false,
        alt: ende,
      }).addTo(ebene);
    }
    const eckpunkte = streckenEckpunkte(aktuell);
    // Straight unless drawn as an arc or along the routed course
    const geroutet =
      (art === 'strasse' || art === 'weg') && !!verlauf && gleicheStrecke(verlauf, aktuell);
    const gerade = art !== 'flug' && !geroutet;
    if (!voll) {
      for (let i = 0; i < eckpunkte.length - 1; i++) {
        const griff = L.marker(griffPunkt(linie, eckpunkte[i], eckpunkte[i + 1], gerade), {
          icon: symbol(L, 'reise-griff', '', [44, 44], [22, 22]),
          draggable: true,
          keyboard: false,
          title: 'Linie hierher ziehen',
        }).addTo(ebene);
        griff.on('dragstart', zugStart);
        griff.on('dragend', () => {
          zugEnde();
          wegpunkte = fuegeWegpunktEin(wegpunkte, i, runde(griff.getLatLng()));
        });
      }
    }
    wegpunkte.forEach((_, index) => {
      const [lat, lon] = wegpunkte[index];
      const punkt = L!
        .marker([lat, lon], {
          icon: symbol(L!, 'reise-wegpunkt', '', [44, 44], [22, 22]),
          draggable: true,
          // Focusable: Enter removes the point, as a tap does
          keyboard: true,
          title: 'Verschieben oder antippen zum Entfernen',
        })
        .addTo(ebene!);
      punkt.getElement()?.setAttribute('aria-label', `Gezogenen Punkt ${index + 1} entfernen`);
      punkt.on('dragstart', zugStart);
      punkt.on('dragend', () => {
        zugEnde();
        wegpunkte = wegpunkte.map((p, i) => (i === index ? runde(punkt.getLatLng()) : p));
      });
      punkt.on('click', () => {
        wegpunkte = wegpunkte.filter((_, i) => i !== index);
      });
    });
    // The view follows a change of the places, not each pulled point
    const neu = JSON.stringify([strecke.von, strecke.nach]);
    if (neu !== ausschnitt) {
      ausschnitt = neu;
      // The box was hidden while there was no line
      map.invalidateSize();
      map.fitBounds(L.latLngBounds(linie.map(([a, b]) => L!.latLng(a, b))), {
        padding: [30, 30],
        maxZoom: 13,
      });
    }
  }

  onMount(() => {
    void (async () => {
      try {
        L = await loadLeaflet();
        if (destroyed || !container) return;
        map = createMap(L, container, { source: 'welt' });
        // The dialog may still be opening; the map measures itself once it is shown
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
    void [strecke, wegpunkte, verlauf, map];
    zeichne();
  });

  // Roads and paths: the course through the current points, a moment after the last change
  const routenSchluessel = $derived(
    strecke && (art === 'strasse' || art === 'weg')
      ? `${art}|${streckenEckpunkte({ ...strecke, wegpunkte })
          .map((p) => `${p.lat},${p.lon}`)
          .join(';')}`
      : ''
  );
  $effect(() => {
    const schluessel = routenSchluessel;
    const aktuell = strecke ? { ...strecke, wegpunkte: [...wegpunkte] } : null;
    if (!schluessel || !aktuell) {
      // Another means of travel: no course along the roads any more
      verlauf = null;
      return;
    }
    const [routenArt, punkte] = schluessel.split('|');
    const timer = setTimeout(() => {
      fetchApi<{ punkte: [number, number][] | null }>(
        `/intern/reisetagebuch/route?art=${routenArt}&punkte=${encodeURIComponent(punkte)}`
      )
        .then((antwort) => {
          if (destroyed || schluessel !== routenSchluessel) return;
          verlauf = antwort.punkte
            ? {
                beitragId: aktuell.beitragId,
                von: aktuell.von,
                nach: aktuell.nach,
                wegpunkte: aktuell.wegpunkte,
                punkte: antwort.punkte,
              }
            : null;
        })
        .catch(() => {
          // Straight until the page routes it again after saving
          if (!destroyed && schluessel === routenSchluessel) verlauf = null;
        });
    }, 400);
    return () => clearTimeout(timer);
  });

  onDestroy(() => {
    destroyed = true;
    map?.remove();
  });
</script>

<div class="space-y-2">
  <span id={`${id}-label`} class="form-label inline">Strecke</span>
  <InfoHint
    label="Strecke"
    class="ml-1"
    text="Die Linie geht vom Ort davor zum Ort danach. Zieh an einem weißen Punkt, damit sie richtig verläuft. Tipp auf einen gezogenen Punkt, um ihn wieder zu entfernen."
  />
  {#if !strecke}
    <p class="text-sm text-neutral-800" role="status">
      {ohneVerkehrsmittel
        ? 'Wähle oben, womit ihr unterwegs wart, dann erscheint die Linie.'
        : 'Noch keine Linie auf der Karte: Es fehlt ein Beitrag mit Ort davor oder danach.'}
    </p>
  {:else if fehler}
    <p class="text-sm text-neutral-800" role="status">
      Die Karte konnte nicht geladen werden. Die Linie bleibt gerade.
    </p>
  {/if}
  <!-- Stays in the page while there is no line, so the map is created once and kept -->
  <div
    bind:this={container}
    class="isolate h-64 w-full overflow-hidden rounded-lg border border-neutral-300 sm:h-80"
    class:hidden={!strecke || fehler}
    data-kein-sheet-zug
    role="region"
    aria-labelledby={`${id}-label`}
  ></div>
  {#if strecke && geteilt}
    <p class="text-sm text-neutral-800" role="status">
      Ein anderer Beitrag „Unterwegs“ hat dieselbe Strecke. Leg einen Beitrag mit Ort dazwischen an,
      damit jeder seine eigene Linie bekommt.
    </p>
  {/if}
  {#if strecke && !fehler}
    <div class="flex flex-wrap items-center justify-between gap-x-4 text-sm text-neutral-800">
      <p aria-live="polite">
        {#if voll}
          Höchstens {REISE_MAX_WEGPUNKTE} gezogene Punkte.
        {:else if wegpunkte.length > 0}
          {wegpunkte.length === 1 ? '1 gezogener Punkt' : `${wegpunkte.length} gezogene Punkte`}
        {/if}
      </p>
      {#if wegpunkte.length > 0}
        <button
          type="button"
          class="text-link min-h-11 font-medium underline"
          onclick={() => (wegpunkte = [])}
        >
          Strecke zurücksetzen
        </button>
      {/if}
    </div>
  {/if}
  {#if error}<p class="text-sm text-danger">{error}</p>{/if}
</div>

<style>
  /* The marker is the touch area of 44px; the dot inside is what is seen */
  :global(.reise-griff),
  :global(.reise-wegpunkt) {
    display: flex;
    width: 100%;
    height: 100%;
    align-items: center;
    justify-content: center;
    cursor: grab;
  }
  :global(.reise-griff > span),
  :global(.reise-wegpunkt > span) {
    display: block;
    border: 3px solid #003056;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.4);
  }
  :global(.reise-griff > span) {
    width: 22px;
    height: 22px;
    opacity: 0.9;
  }
  :global(.reise-wegpunkt > span) {
    width: 26px;
    height: 26px;
    border-color: #ffffff;
    background: #003056;
  }
</style>
