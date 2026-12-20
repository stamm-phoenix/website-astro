<script lang="ts">
  import FilterTabs from '../ui/FilterTabs.svelte';
  import type { TileStyle } from '../../lib/leafletMap';

  interface Props {
    large: boolean;
    largeButton?: HTMLButtonElement | null;
    mapStyle: TileStyle;
    onfitall: () => void;
    ontogglelarge: () => void;
    onchoosestyle: (style: TileStyle) => void;
  }
  let {
    large,
    largeButton = $bindable(null),
    mapStyle,
    onfitall,
    ontogglelarge,
    onchoosestyle,
  }: Props = $props();
</script>

<div class="map-controls">
  <button type="button" class="map-button" onclick={onfitall}> Alle Routen zeigen </button>
  <button
    bind:this={largeButton}
    type="button"
    class="map-button"
    aria-pressed={large}
    onclick={ontogglelarge}
  >
    {large ? 'Großansicht beenden' : 'Großansicht'}
  </button>
</div>
<div class="map-style">
  <FilterTabs
    label="Kartenfarbe"
    variant="segmented"
    options={[
      { value: 'hell', label: 'Helle Karte' },
      { value: 'dunkel', label: 'Dunkle Karte' },
    ]}
    value={mapStyle}
    onselect={onchoosestyle}
  />
</div>

<style>
  .map-controls {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .map-style {
    position: absolute;
    bottom: 1.75rem;
    left: 0.75rem;
    z-index: 1;
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.25);
    border-radius: 0.375rem;
  }
  .map-button {
    min-height: 44px;
    border: 1px solid var(--color-neutral-300);
    border-radius: 0.375rem;
    background: var(--color-surface);
    padding: 0 0.75rem;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-brand-900);
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.25);
  }
  .map-button:hover {
    background: var(--color-field);
  }
</style>
