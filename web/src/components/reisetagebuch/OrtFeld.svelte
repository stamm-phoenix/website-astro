<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import OrtKarteDialog from './OrtKarteDialog.svelte';
  import type { ReiseOrt } from '../../../../api/lib/reisetagebuch-model';
  import type { ReisePosition } from '../../../../api/lib/reisetagebuch-karte';

  interface Props {
    id: string;
    ort: string;
    lat: number | null;
    lon: number | null;
    /** ISO code of the country of the point. */
    land: string | null;
    /** Where the map starts without a point, e.g. the place of the post before. */
    naehe?: ReisePosition | null;
    /** The symbol of the kind of place, shown in the pin. */
    icon?: string;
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
    naehe = null,
    icon = '',
    error,
    onedit,
  }: Props = $props();

  let karte = $state(false);

  function waehle(gewaehlt: ReiseOrt): void {
    ort = gewaehlt.name;
    lat = gewaehlt.lat;
    lon = gewaehlt.lon;
    land = gewaehlt.land;
    karte = false;
    onedit?.();
  }

  function entferne(): void {
    ort = '';
    lat = null;
    lon = null;
    land = null;
    onedit?.();
  }
</script>

<div class="space-y-2">
  <label for={id} class="form-label">
    Ort <span class="font-normal text-neutral-700">(optional)</span>
  </label>
  <div class="flex flex-wrap gap-2">
    <input
      {id}
      class="form-input min-w-0 flex-1 basis-56"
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
        onedit?.();
      }}
      onkeydown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          karte = true;
        }
      }}
    />
    <ActionButton variant="secondary" onclick={() => (karte = true)}>
      {lat !== null ? 'Auf Karte ändern' : 'Auf Karte suchen'}
    </ActionButton>
  </div>
  <p id={`${id}-stand`} class="text-sm text-neutral-700" aria-live="polite">
    {#if lat !== null && lon !== null}
      Auf der Karte.
      <button type="button" class="text-link min-h-11 underline" onclick={entferne}>
        Ort entfernen
      </button>
    {:else if ort.trim()}
      Noch nicht auf der Karte.
    {/if}
  </p>
  {#if error}<p class="mt-1 text-sm text-danger">{error}</p>{/if}
</div>

{#if karte}
  <OrtKarteDialog
    name={ort}
    position={lat !== null && lon !== null ? { lat, lon } : null}
    {land}
    {naehe}
    {icon}
    onwaehle={waehle}
    onclose={() => (karte = false)}
  />
{/if}
