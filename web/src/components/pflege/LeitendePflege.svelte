<script lang="ts">
  import LeitendeListe from './LeitendeListe.svelte';
  import LeitendeNameField from './LeitendeNameField.svelte';
  import { toSquareJpeg } from '../../lib/image';
  import { onMount, untrack } from 'svelte';
  import { sendApi } from '../../lib/api';
  import { createActionRunner } from '../../lib/actionRunner.svelte';
  import { createDialogForm } from '../../lib/dialogForm.svelte';
  import { leitendePflege } from '../../lib/pflegeStore.svelte';
  import type { StaffLeitende } from '../../../../api/lib/leitende-model';
  import EditDialog from './EditDialog.svelte';
  import FormField from './FormField.svelte';
  import StatusNotice from './StatusNotice.svelte';
  import LeitendeFoto from './LeitendeFoto.svelte';
  import LeitendeTeams from './LeitendeTeams.svelte';
  import { confirmAction } from '../../lib/confirm';

  interface Props {
    initialTeam?: string | null;
  }

  let { initialTeam = null }: Props = $props();

  interface Form {
    id: string | null;
    etag: string;
    name: string;
    teams: string[];
    phone: string;
    street: string;
    postalCode: string;
    city: string;
    hasImage: boolean;
  }

  const ALL = 'alle';
  /** Phone and address are only used (and kept) for members of this team. */
  const VORSTAND = 'Vorstand';
  const store = leitendePflege.state;

  let filter = $state(untrack(() => initialTeam || ALL));
  let form = $state<Form | null>(null);
  const dialog = createDialogForm();
  const actions = createActionRunner();
  const errors = $derived(dialog.state.fields);
  const busy = $derived(dialog.state.busy);
  let photoBusy = $state(false);
  let dialogNotice = $state<string | null>(null);
  let photoNotice = $state<string | null>(null);
  let photoInput = $state<HTMLInputElement | null>(null);
  let editDialog = $state<EditDialog | null>(null);
  /** Changes after a photo upload so the browser loads the new image. */
  let photoVersion = $state<number | null>(null);
  /** Whether the person had contact details when the dialog was opened. */
  let hadContactDetails = $state(false);

  const isVorstand = $derived(form?.teams.includes(VORSTAND) ?? false);

  const teams = $derived(store.data?.teams ?? []);
  onMount(() => {
    photoVersion = Date.now();
    leitendePflege.load();
  });

  function edit(person: StaffLeitende): void {
    form = { ...person, teams: [...person.teams] };
    hadContactDetails = Boolean(person.phone || person.street || person.postalCode || person.city);
    dialog.reset();
    dialogNotice = null;
    photoNotice = null;
  }

  function create(): void {
    form = {
      id: null,
      etag: '',
      name: '',
      teams: filter === ALL ? [] : [filter],
      phone: '',
      street: '',
      postalCode: '',
      city: '',
      hasImage: false,
    };
    hadContactDetails = false;
    dialog.reset();
    dialogNotice = null;
    photoNotice = null;
  }

  /** After a conflict: replaces the input with the current version of the person. */
  async function reloadCurrent(): Promise<boolean> {
    const id = form?.id;
    await leitendePflege.load({ force: true });
    const fresh = store.data?.items.find((p) => p.id === id);
    if (!fresh) {
      form = null;
      actions.show('Die Person wurde inzwischen gelöscht.');
      return false;
    }
    edit(fresh);
    return true;
  }

  function close(): void {
    if (!busy && !photoBusy) form = null;
  }

  function toggleTeam(team: string): void {
    if (!form) return;
    form.teams = form.teams.includes(team)
      ? form.teams.filter((t) => t !== team)
      : [...form.teams, team];
  }

  function validate(f: Form): Record<string, string> {
    const result: Record<string, string> = {};
    if (!f.name.trim()) result.name = 'Bitte einen Namen angeben.';
    if (!f.teams.includes(VORSTAND)) return result;
    if (f.postalCode && !/^\d{5}$/.test(f.postalCode.trim())) {
      result.postalCode = 'Bitte eine fünfstellige PLZ angeben.';
    }
    const parts = [f.street, f.postalCode, f.city].filter((v) => v.trim()).length;
    if (parts > 0 && parts < 3)
      result.street = 'Bitte die Adresse vollständig oder gar nicht angeben.';
    return result;
  }

  async function save(): Promise<void> {
    if (!form) return;
    if (dialog.invalid(validate(form))) return;

    const { id, etag, name, teams, phone, street, postalCode, city } = form;
    // Contact details are only kept for the Vorstand (the API enforces this as well)
    const contact = teams.includes(VORSTAND)
      ? { phone, street, postalCode, city }
      : { phone: '', street: '', postalCode: '', city: '' };
    const body = { etag, name, teams, ...contact };
    await dialog.run(async () => {
      if (id) {
        await sendApi('PATCH', `/intern/pflege/leitende/${id}`, body);
        actions.show(`${name} gespeichert.`);
        form = null;
        await leitendePflege.load({ force: true });
      } else {
        const created = await sendApi<{ id: string }>('POST', '/intern/pflege/leitende', body);
        const text = `${name} angelegt. Du kannst jetzt ein Foto hinzufügen.`;
        await leitendePflege.load({ force: true });
        const person = store.data?.items.find((p) => p.id === created.id);
        // The dialog reopens for the photo, so the confirmation is shown inside it.
        if (person) {
          edit(person);
          dialogNotice = text;
        } else {
          actions.show(text);
          form = null;
        }
      }
    }, 'Die Person wurde nicht gespeichert. Deine Eingaben sind noch da. Prüfe deine Internetverbindung und tippe noch einmal auf „Speichern“.');
  }

  async function remove(): Promise<void> {
    // Never delete while a photo is being uploaded or removed
    const current = form;
    if (!current?.id || photoBusy) return;
    await actions.run(
      async () => {
        await sendApi('DELETE', `/intern/pflege/leitende/${current.id}`, undefined, {
          etag: current.etag,
        });
        form = null;
      },
      {
        form: dialog,
        fallback: 'Die Person wurde nicht gelöscht. Tippe noch einmal auf „Löschen“.',
        success: `${current.name} gelöscht.`,
        reload: leitendePflege,
      }
    );
  }

  async function uploadPhoto(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !form?.id) return;
    const id = form.id;

    photoBusy = true;
    dialog.state.error = null;
    dialog.state.conflict = false;
    dialogNotice = null;
    photoNotice = null;
    try {
      const jpeg = await toSquareJpeg(file);
      const saved = await sendApi<{ etag: string; hasImage: boolean }>(
        'PUT',
        `/intern/pflege/leitende/${id}/foto`,
        jpeg,
        { etag: form.etag }
      );
      if (form?.id !== id) return;
      applyPhoto(id, saved);
      photoVersion = Date.now();
      photoNotice = 'Foto gespeichert.';
    } catch (error: unknown) {
      dialog.fail(
        error,
        'Das Foto wurde nicht gespeichert. Prüfe deine Internetverbindung und wähle es noch einmal aus.'
      );
    } finally {
      photoBusy = false;
    }
  }

  async function removePhoto(): Promise<void> {
    const target = form;
    if (!target?.id) return;
    const id = target.id;
    const confirmed = await confirmAction({
      title: 'Foto entfernen?',
      message: `Foto von ${target.name} entfernen?`,
      confirmLabel: 'Entfernen',
    });
    // The dialog may have been saved or closed meanwhile
    if (!confirmed || !form || form.id !== id) return;
    photoBusy = true;
    dialog.state.error = null;
    dialog.state.conflict = false;
    dialogNotice = null;
    photoNotice = null;
    try {
      const saved = await sendApi<{ etag: string; hasImage: boolean }>(
        'DELETE',
        `/intern/pflege/leitende/${id}/foto`,
        undefined,
        {
          etag: form.etag,
        }
      );
      if (form?.id !== id) return;
      applyPhoto(id, saved);
      photoNotice = 'Foto entfernt.';
      // The button is gone; keep the focus on the photo controls.
      photoInput?.focus();
    } catch (error: unknown) {
      dialog.fail(error, 'Das Foto wurde nicht entfernt. Tippe noch einmal auf „Foto entfernen“.');
    } finally {
      photoBusy = false;
    }
  }

  /** Only the exact photo-write version belongs to this draft, never a later list version. */
  function applyPhoto(id: string, saved: { etag: string; hasImage: boolean }): void {
    if (form?.id === id) {
      editDialog?.acceptRescueVersion(form.etag, saved.etag);
      form.etag = saved.etag;
      form.hasImage = saved.hasImage;
    }
    if (store.data)
      store.data.items = store.data.items.map((person) =>
        person.id === id ? { ...person, ...saved } : person
      );
  }
</script>

<div class="space-y-6">
  <StatusNotice message={actions.message} kind={actions.kind} popup />
  <LeitendeListe bind:filter {teams} {photoVersion} oncreate={create} onedit={edit} />
</div>

<EditDialog
  bind:this={editDialog}
  open={form !== null}
  title={form?.id ? `${form.name || 'Person'} bearbeiten` : 'Neue Person'}
  rescueKey={form ? `leitende:${form.id ?? 'neu'}` : undefined}
  rescueVersion={form?.etag}
  busy={busy || photoBusy}
  error={dialog.state.error}
  notice={dialogNotice}
  onreload={dialog.state.conflict ? reloadCurrent : undefined}
  submitLabel={form?.id ? 'Speichern' : 'Anlegen'}
  onsubmit={save}
  onclose={close}
  ondelete={form?.id ? remove : undefined}
  deleteTitle={`${form?.name || 'Person'} löschen?`}
  deleteQuestion="Diese Person mit Foto endgültig löschen?"
>
  {#if form}
    {#if form.id}
      <LeitendeFoto
        id={form.id}
        name={form.name}
        hasImage={form.hasImage}
        version={photoVersion}
        {photoBusy}
        {busy}
        notice={photoNotice}
        bind:input={photoInput}
        onupload={uploadPhoto}
        onremove={removePhoto}
      />
    {/if}

    <LeitendeNameField bind:value={form.name} error={errors.name} suggest={!form.id} />

    <LeitendeTeams
      {teams}
      selected={form.teams}
      {hadContactDetails}
      vorstand={VORSTAND}
      ontoggle={toggleTeam}
    />

    {#if isVorstand}
      <fieldset class="space-y-4 border-t border-neutral-200 pt-4 *:clear-left">
        <legend class="form-label float-left mb-1 w-full">
          Kontakt (Vorstand, öffentlich auf der Website)
        </legend>

        <FormField id="ld-phone" label="Telefon" optional error={errors.phone}>
          {#snippet children(attrs)}
            <input
              {...attrs}
              type="tel"
              class="form-input"
              maxlength="40"
              autocomplete="off"
              bind:value={form!.phone}
            />
          {/snippet}
        </FormField>

        <div class="grid gap-4 sm:grid-cols-[2fr_1fr_2fr]">
          <FormField id="ld-street" label="Straße" optional error={errors.street}>
            {#snippet children(attrs)}
              <input
                {...attrs}
                class="form-input"
                maxlength="120"
                autocomplete="off"
                bind:value={form!.street}
              />
            {/snippet}
          </FormField>
          <FormField id="ld-postal" label="PLZ" optional error={errors.postalCode}>
            {#snippet children(attrs)}
              <input
                {...attrs}
                class="form-input"
                inputmode="numeric"
                maxlength="5"
                autocomplete="off"
                bind:value={form!.postalCode}
              />
            {/snippet}
          </FormField>
          <FormField id="ld-city" label="Ort" optional error={errors.city}>
            {#snippet children(attrs)}
              <input
                {...attrs}
                class="form-input"
                maxlength="80"
                autocomplete="off"
                bind:value={form!.city}
              />
            {/snippet}
          </FormField>
        </div>
      </fieldset>
    {/if}
  {/if}
</EditDialog>
