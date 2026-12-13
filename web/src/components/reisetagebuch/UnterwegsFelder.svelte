<script lang="ts">
  import FormField from '../pflege/FormField.svelte';
  import StreckenEditor from './StreckenEditor.svelte';
  import {
    REISE_VERKEHRSMITTEL,
    type ReiseStrecke,
    type ReiseVerkehrsmittel,
    type ReiseWegpunkt,
  } from '../../../../api/lib/reisetagebuch-karte';

  /** How the travellers went on a post „Unterwegs“, and its line on the map. */
  interface Props {
    verkehrsmittel: ReiseVerkehrsmittel | '';
    wegpunkte: ReiseWegpunkt[];
    strecke: ReiseStrecke | null;
    geteilt: boolean;
    fields: Record<string, string>;
    onchange: () => void;
  }
  let {
    verkehrsmittel = $bindable(),
    wegpunkte = $bindable(),
    strecke,
    geteilt,
    fields,
    onchange,
  }: Props = $props();
</script>

<FormField id="reise-verkehrsmittel" label="Unterwegs mit" error={fields.verkehrsmittel}>
  {#snippet children(attrs)}
    <select {...attrs} class="form-input" required bind:value={verkehrsmittel} {onchange}>
      <option value="" disabled>Bitte wählen</option>
      {#each REISE_VERKEHRSMITTEL as v (v.id)}
        <option value={v.id}>{v.icon} {v.name}</option>
      {/each}
    </select>
  {/snippet}
</FormField>

<StreckenEditor
  id="reise-strecke"
  {strecke}
  bind:wegpunkte
  ohneVerkehrsmittel={!verkehrsmittel}
  {geteilt}
  error={fields.wegpunkte}
/>
