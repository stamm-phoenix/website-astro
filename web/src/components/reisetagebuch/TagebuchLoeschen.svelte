<script lang="ts">
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import { errorMessage, sendApi } from '../../lib/api';
  import { nameStimmt } from '../../lib/reisetagebuchLoeschen';
  import type { ReiseTagebuch } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    open: boolean;
    tagebuch: ReiseTagebuch;
    onclose: () => void;
    ondeleted: () => void | Promise<void>;
  }
  let { open, tagebuch, onclose, ondeleted }: Props = $props();

  let eingabe = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);
  const passt = $derived(nameStimmt(eingabe, tagebuch.titel));

  $effect(() => {
    if (open) {
      eingabe = '';
      error = null;
    }
  });

  async function loeschen(): Promise<void> {
    if (!passt || busy) return;
    busy = true;
    error = null;
    try {
      await sendApi('DELETE', `/intern/reisetagebuch/${tagebuch.id}`, undefined, {
        etag: tagebuch.etag,
      });
      await ondeleted();
    } catch (e) {
      error = errorMessage(
        e,
        'Das Reisetagebuch wurde nicht gelöscht. Lade die Seite neu und versuche es noch einmal.'
      );
    } finally {
      busy = false;
    }
  }
</script>

<ConfirmDialog
  {open}
  title={`Reisetagebuch „${tagebuch.titel}“ löschen?`}
  submitLabel="Endgültig löschen"
  {busy}
  {error}
  confirmDisabled={!passt}
  {onclose}
  onconfirm={() => void loeschen()}
>
  <p>Alle Beiträge und Fotos werden für alle gelöscht. Das lässt sich nicht rückgängig machen.</p>
  <FormField id="reise-loeschen-name" label="Name des Reisetagebuchs zur Bestätigung">
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        autocomplete="off"
        spellcheck="false"
        placeholder={tagebuch.titel}
        bind:value={eingabe}
        onkeydown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void loeschen();
          }
        }}
      />
    {/snippet}
  </FormField>
</ConfirmDialog>
