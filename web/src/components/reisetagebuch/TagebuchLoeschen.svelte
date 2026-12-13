<script lang="ts">
  import { untrack } from 'svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import { errorMessage, sendApi } from '../../lib/api';
  import { createDialogForm } from '../../lib/dialogForm.svelte';
  import { nameStimmt } from '../../lib/reisetagebuchLoeschen';
  import { reiseTagebuch } from '../../lib/reisetagebuchStore.svelte';
  import type { ReiseTagebuch } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    open: boolean;
    tagebuch: ReiseTagebuch;
    onclose: () => void;
    ondeleted: () => void | Promise<void>;
  }
  let { open, tagebuch, onclose, ondeleted }: Props = $props();

  const dialog = createDialogForm((error, fallback) =>
    dialog.state.conflict
      ? 'Das Reisetagebuch wurde inzwischen geändert und ist noch da. Lade die aktuelle Fassung und lösche es dann.'
      : errorMessage(error, fallback)
  );
  let eingabe = $state('');

  $effect(() => {
    if (!open) return;
    untrack(() => {
      eingabe = '';
      dialog.reset();
    });
  });

  async function loeschen(): Promise<void> {
    if (dialog.state.busy) return;
    if (
      dialog.invalid(
        nameStimmt(eingabe, tagebuch.titel)
          ? {}
          : {
              name: eingabe.trim()
                ? 'Der Name stimmt nicht. Tippe ihn so ein, wie er oben steht.'
                : 'Tippe den Namen des Reisetagebuchs ein.',
            }
      )
    ) {
      return;
    }
    const { id, etag } = tagebuch;
    await dialog.run(async () => {
      await sendApi('DELETE', `/intern/reisetagebuch/${id}`, undefined, { etag });
      await ondeleted();
    }, 'Das Reisetagebuch wurde nicht gelöscht. Lade die Seite neu und versuche es noch einmal.');
  }

  /** After a conflict: the current version brings the new etag (and maybe a new title). */
  async function neuLaden(): Promise<void> {
    await reiseTagebuch.load({ param: tagebuch.id, force: true });
    const aktuell = reiseTagebuch.state.data;
    if (reiseTagebuch.state.error || !aktuell || aktuell.id !== tagebuch.id) {
      // The old version stays, so deleting would fail again: keep the way to load it
      dialog.state.error =
        reiseTagebuch.state.errorCode === 'NOT_FOUND'
          ? 'Das Reisetagebuch gibt es nicht mehr. Schließ das Fenster und lade die Seite neu.'
          : 'Die aktuelle Fassung wurde nicht geladen. Prüf deine Verbindung und versuche es noch einmal.';
      return;
    }
    dialog.reset();
  }
</script>

<ConfirmDialog
  {open}
  title={`Reisetagebuch „${tagebuch.titel}“ löschen?`}
  submitLabel="Endgültig löschen"
  busy={dialog.state.busy}
  error={dialog.state.error}
  onreload={dialog.state.conflict ? neuLaden : undefined}
  {onclose}
  onconfirm={() => void loeschen()}
>
  <p>Alle Beiträge und Fotos werden für alle gelöscht. Das lässt sich nicht rückgängig machen.</p>
  <FormField
    id="reise-loeschen-name"
    label="Zur Bestätigung den Namen eintippen"
    error={dialog.state.fields.name}
  >
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        autocomplete="off"
        spellcheck="false"
        bind:value={eingabe}
        oninput={() => dialog.clearField('name')}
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
