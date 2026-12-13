<script lang="ts">
  import FormField from '../pflege/FormField.svelte';
  import OrtFeld from './OrtFeld.svelte';
  import {
    REISE_KATEGORIEN,
    reiseKategorie,
    type ReiseKategorie,
    type ReisePosition,
  } from '../../../../api/lib/reisetagebuch-karte';

  /** The place of a post at a place and what kind of place it is. */
  interface Props {
    ort: string;
    lat: number | null;
    lon: number | null;
    land: string | null;
    kategorie: ReiseKategorie | '';
    naehe: ReisePosition | null;
    fields: Record<string, string>;
    onedit: () => void;
  }
  let {
    ort = $bindable(),
    lat = $bindable(),
    lon = $bindable(),
    land = $bindable(),
    kategorie = $bindable(),
    naehe,
    fields,
    onedit,
  }: Props = $props();
</script>

<OrtFeld
  id="reise-ort"
  bind:ort
  bind:lat
  bind:lon
  bind:land
  {naehe}
  icon={reiseKategorie(kategorie || null)?.icon ?? ''}
  error={fields.ort || fields.lat || fields.lon}
  {onedit}
/>

<FormField
  id="reise-kategorie"
  label="Art des Ortes"
  optional
  info="Das Symbol steht auf der Karte im Pin des Beitrags."
  error={fields.kategorie}
>
  {#snippet children(attrs)}
    <select {...attrs} class="form-input" bind:value={kategorie}>
      <option value="">Keine Angabe</option>
      {#each REISE_KATEGORIEN as k (k.id)}
        <option value={k.id}>{k.icon} {k.name}</option>
      {/each}
    </select>
  {/snippet}
</FormField>
