<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import Aktionsraster from '../ui/Aktionsraster.svelte';
  import FormField from './FormField.svelte';
  import BelegStatusLabel from './BelegStatusLabel.svelte';
  import BelegCampflowTransfer from './BelegCampflowTransfer.svelte';
  import type { BelegForm } from '../../lib/belegForm';
  import type { BelegStatus } from '../../../../api/lib/validation/beleg';
  interface Props {
    form: BelegForm;
    reviewer: boolean;
    busy: boolean;
    errors: Record<string, string>;
    onsave: (decision: BelegStatus) => void;
    ontransfer: () => void;
  }
  let { form = $bindable(), reviewer, busy, errors, onsave, ontransfer }: Props = $props();
</script>

{#if form.id}
  <fieldset class="space-y-4 rounded-md border border-neutral-200 p-4">
    <legend class="form-label px-1">Prüfung durch die Kasse</legend>
    <BelegStatusLabel status={form.status} />
    {#if !reviewer}
      {#if form.reviewNote}
        <p class="text-sm text-neutral-800">
          <span class="font-semibold">Bemerkung der Kasse:</span>
          {form.reviewNote}
        </p>
      {/if}
      {#if form.status === 'Abgelehnt'}
        <Aktionsraster>
          <ActionButton
            class="col-span-2"
            variant="primary"
            type="button"
            disabled={busy}
            onclick={() => onsave('Eingereicht')}
          >
            Erneut einreichen
          </ActionButton>
        </Aktionsraster>
      {/if}
    {:else}
      <FormField
        id="bl-review-note"
        label="Bemerkung der Kasse"
        hint={`Bei Ablehnung erforderlich. Geht dann per E-Mail an ${form.submittedBy || 'die Person, die den Beleg eingereicht hat'}.`}
        error={errors.reviewNote}
      >
        {#snippet children(attrs)}
          <textarea
            {...attrs}
            class="form-input"
            rows="2"
            maxlength="1000"
            bind:value={form!.reviewNote}></textarea>
        {/snippet}
      </FormField>
      <!-- Annehmen and Ablehnen are the main step and sit in the footer of the dialog -->
      {#if form.status !== 'Eingereicht'}
        <Aktionsraster>
          <ActionButton
            class="col-span-2"
            variant="secondary"
            type="button"
            disabled={busy}
            onclick={() => onsave('Eingereicht')}
          >
            {form.status === 'Angenommen' ? 'Annahme zurücknehmen' : 'Erneut einreichen'}
          </ActionButton>
        </Aktionsraster>
      {/if}
    {/if}
    {#if reviewer && form.status === 'Angenommen'}
      <BelegCampflowTransfer {form} {busy} {ontransfer} />
    {/if}
  </fieldset>
{/if}
