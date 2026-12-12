<script lang="ts">
  import { untrack } from 'svelte';
  import EditDialog from '../pflege/EditDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import { sendApi } from '../../lib/api';
  import { createDialogForm } from '../../lib/dialogForm.svelte';
  import { reiseTagebuch } from '../../lib/reisetagebuchStore.svelte';
  import type { ReiseTagebuch } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    open: boolean;
    /** The diary to change; `null` creates a new one. */
    tagebuch: ReiseTagebuch | null;
    onclose: () => void;
    /** After saving: the ID and, for a changed diary, its new view. */
    onsaved: (id: number, tagebuch?: ReiseTagebuch) => void;
    /** Only for owners of an existing diary. */
    ondeleted?: () => void;
  }
  let { open, tagebuch, onclose, onsaved, ondeleted }: Props = $props();

  const dialog = createDialogForm();
  let titel = $state('');
  let beschreibung = $state('');
  let anfang = $state('');

  $effect(() => {
    if (!open) return;
    untrack(() => {
      titel = tagebuch?.titel ?? '';
      beschreibung = tagebuch?.beschreibung ?? '';
      anfang = `${titel}\n${beschreibung}`;
      dialog.reset();
    });
  });

  /** After a conflict: the current title and description replace the input. */
  async function neuLaden(): Promise<boolean> {
    if (!tagebuch) return false;
    await reiseTagebuch.load({ param: tagebuch.id, force: true });
    const aktuell = reiseTagebuch.state.data;
    if (!aktuell || aktuell.id !== tagebuch.id) return false;
    titel = aktuell.titel;
    beschreibung = aktuell.beschreibung;
    anfang = `${titel}\n${beschreibung}`;
    dialog.reset();
    return true;
  }

  async function save(): Promise<void> {
    if (dialog.invalid(titel.trim() ? {} : { titel: 'Bitte gib dem Reisetagebuch einen Titel.' })) {
      return;
    }
    await dialog.run(
      async () => {
        if (tagebuch) {
          const neu = await sendApi<ReiseTagebuch>(
            'PATCH',
            `/intern/reisetagebuch/${tagebuch.id}`,
            {
              titel,
              beschreibung,
              etag: tagebuch.etag,
            }
          );
          onsaved(tagebuch.id, neu);
        } else {
          const { id } = await sendApi<{ id: number }>('POST', '/intern/reisetagebuch', {
            titel,
            beschreibung,
          });
          onsaved(id);
        }
      },
      tagebuch
        ? 'Das Reisetagebuch wurde nicht gespeichert. Deine Eingaben bleiben stehen; versuche es noch einmal.'
        : 'Das Reisetagebuch wurde nicht angelegt. Deine Eingaben bleiben stehen; versuche es noch einmal.'
    );
  }

  async function remove(): Promise<void> {
    if (!tagebuch) return;
    const id = tagebuch.id;
    const etag = tagebuch.etag;
    await dialog.run(async () => {
      await sendApi('DELETE', `/intern/reisetagebuch/${id}`, undefined, { etag });
      ondeleted?.();
    }, 'Das Reisetagebuch wurde nicht gelöscht. Lade die Seite neu und versuche es noch einmal.');
  }
</script>

<EditDialog
  {open}
  title={tagebuch ? 'Reisetagebuch bearbeiten' : 'Neues Reisetagebuch'}
  submitLabel={tagebuch ? 'Änderungen speichern' : 'Reisetagebuch anlegen'}
  busy={dialog.state.busy}
  error={dialog.state.error}
  dirty={`${titel}\n${beschreibung}` !== anfang}
  rescueKey={`reisetagebuch:${tagebuch?.id ?? 'neu'}`}
  rescueVersion={tagebuch?.etag}
  onreload={tagebuch && dialog.state.conflict ? neuLaden : undefined}
  ondelete={tagebuch && ondeleted ? remove : undefined}
  deleteLabel="Reisetagebuch löschen"
  deleteDisclosure
  deleteTitle={tagebuch ? `Reisetagebuch „${tagebuch.titel}“ löschen?` : undefined}
  deleteQuestion="Alle Beiträge und Fotos werden für alle gelöscht. Das lässt sich nicht rückgängig machen."
  onsubmit={save}
  {onclose}
>
  <FormField id="reise-titel" label="Titel" error={dialog.state.fields.titel}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        maxlength="200"
        placeholder="z. B. Sommerlager Schweden 2026"
        bind:value={titel}
        oninput={() => dialog.clearField('titel')}
      />
    {/snippet}
  </FormField>
  <FormField
    id="reise-beschreibung"
    label="Beschreibung"
    optional
    error={dialog.state.fields.beschreibung}
  >
    {#snippet children(attrs)}
      <textarea
        {...attrs}
        class="form-input min-h-24"
        maxlength="2000"
        placeholder="z. B. Zwei Wochen mit der Pfadistufe in Värmland"
        bind:value={beschreibung}></textarea>
    {/snippet}
  </FormField>
</EditDialog>
