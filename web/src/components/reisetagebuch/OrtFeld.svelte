<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import { ApiError, errorMessage, fetchApi } from '../../lib/api';
  import type { ReiseOrt } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    id: string;
    ort: string;
    lat: number | null;
    lon: number | null;
    /** ISO code of the country of the point. */
    land: string | null;
    error?: string;
    /** Any change by the person, so a place from the photos no longer replaces it. */
    onedit?: () => void;
  }
  let {
    id,
    ort = $bindable(),
    lat = $bindable(),
    lon = $bindable(),
    land = $bindable(),
    error,
    onedit,
  }: Props = $props();

  let treffer = $state<ReiseOrt[] | null>(null);
  let sucht = $state(false);
  let meldung = $state<string | null>(null);

  async function suche(): Promise<void> {
    const text = ort.trim();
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
        meldung = 'Nichts gefunden. Der Ort bleibt als Text stehen, aber ohne Punkt auf der Karte.';
      }
    } catch (e) {
      meldung =
        e instanceof ApiError && e.status === 503
          ? e.message
          : errorMessage(e, 'Die Suche hat nicht geklappt. Der Ort bleibt als Text stehen.');
    } finally {
      sucht = false;
    }
  }

  function waehle(gewaehlt: ReiseOrt): void {
    ort = gewaehlt.name;
    lat = gewaehlt.lat;
    lon = gewaehlt.lon;
    land = gewaehlt.land;
    treffer = null;
    meldung = null;
    onedit?.();
  }

  function entferne(): void {
    ort = '';
    lat = null;
    lon = null;
    land = null;
    treffer = null;
    onedit?.();
  }
</script>

<div class="space-y-2">
  <label for={id} class="form-label">
    Ort <span class="font-normal text-neutral-700">(optional)</span>
  </label>
  <div class="flex gap-2">
    <input
      {id}
      class="form-input min-w-0 flex-1"
      maxlength="200"
      placeholder="z. B. Uppsala, Schweden"
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={`${id}-stand`}
      bind:value={ort}
      oninput={() => {
        // A typed name no longer belongs to the point on the map
        lat = null;
        lon = null;
        land = null;
        treffer = null;
        onedit?.();
      }}
      onkeydown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          void suche();
        }
      }}
    />
    <ActionButton variant="secondary" disabled={sucht} onclick={() => void suche()}>
      {sucht ? 'Sucht …' : 'Suchen'}
    </ActionButton>
  </div>
  <p id={`${id}-stand`} class="text-sm text-neutral-700" aria-live="polite">
    {#if lat !== null && lon !== null}
      Auf der Karte.
      <button type="button" class="text-link min-h-11 underline" onclick={entferne}>
        Ort entfernen
      </button>
    {:else if ort.trim()}
      Noch nicht auf der Karte. Mit „Suchen“ findest du den Punkt.
    {/if}
  </p>
  {#if error}<p class="mt-1 text-sm text-danger">{error}</p>{/if}
  {#if meldung}<p class="text-sm text-neutral-800" role="status">{meldung}</p>{/if}
  {#if treffer && treffer.length > 0}
    <ul class="surface divide-y divide-neutral-200 rounded-lg" aria-label="Gefundene Orte">
      {#each treffer as t (t.name)}
        <li>
          <button
            type="button"
            class="min-h-11 w-full px-3 py-2 text-left hover:underline"
            onclick={() => waehle(t)}
          >
            {t.name}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
