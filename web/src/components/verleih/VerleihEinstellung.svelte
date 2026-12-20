<script lang="ts">
  import { onMount } from 'svelte';
  import EditDialog from '../pflege/EditDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import { sendApi } from '../../lib/api';
  import { createResource } from '../../lib/resource.svelte';
  import { createDialogForm } from '../../lib/dialogForm.svelte';
  interface Einstellung {
    materialwart: string;
    etag: string;
    konten: { name: string; login: string }[];
  }
  interface Props {
    onclose: () => void;
    ondone: (text: string) => Promise<void>;
  }
  let { onclose, ondone }: Props = $props();
  const einstellung = createResource<Einstellung>('/intern/pflege/verleih/einstellung', {
    loadError:
      'Die Stammeskonten konnten nicht geladen werden. Schließe den Dialog und öffne ihn erneut.',
  });
  const data = $derived(einstellung.state.data);
  const loadError = $derived(einstellung.state.error ?? '');
  let login = $state('');
  const dialog = createDialogForm();
  /** Whether the Einstellung was loaded now; only then the choice is taken from it. */
  async function load(): Promise<boolean> {
    await einstellung.load({ force: true });
    const loaded = einstellung.state.error === null ? einstellung.state.data : null;
    if (loaded) login = loaded.materialwart;
    return loaded !== null;
  }
  onMount(() => {
    void load();
  });
  async function save(): Promise<void> {
    if (!data) return;
    await dialog.run(async () => {
      await sendApi('PATCH', '/intern/pflege/verleih/einstellung', {
        materialwart: login,
        etag: data?.etag,
      });
      await ondone('Materialwart gespeichert.');
    }, 'Der Materialwart wurde nicht gespeichert. Lade die Auswahl neu und versuche es erneut.');
  }
</script>

<EditDialog
  open
  title="Materialwart festlegen"
  submitLabel="Materialwart speichern"
  busy={dialog.state.busy}
  submitDisabled={!data}
  dirty={!!data && login !== data.materialwart}
  error={dialog.state.error || loadError}
  onreload={dialog.state.conflict
    ? async () => {
        return await load();
      }
    : undefined}
  onsubmit={save}
  {onclose}
>
  {#if data}
    <FormField
      id="materialwart"
      label="Stammeskonto des Materialwarts"
      optional
      info="Der Materialwart erhält eine E-Mail zu eingetragenen und geänderten Ausleihen."
      error={dialog.state.fields.materialwart}
    >
      {#snippet children(attrs)}
        <select {...attrs} class="form-input" bind:value={login}>
          <option value="">Kein Materialwart</option>
          {#each data?.konten ?? [] as k (k.login)}<option value={k.login}>
              {k.name} ({k.login})
            </option>{/each}
        </select>
      {/snippet}
    </FormField>
  {:else if !loadError}<p role="status">Stammeskonten werden geladen …</p>{/if}
</EditDialog>
