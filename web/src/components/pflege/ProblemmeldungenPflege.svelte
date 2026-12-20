<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import LazyTextEditor from '../ui/LazyTextEditor.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import ReloadButton from './ReloadButton.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import { onMount } from 'svelte';
  import { ApiError, sendApi } from '../../lib/api';
  import { createActionRunner } from '../../lib/actionRunner.svelte';
  import { confirmAction } from '../../lib/confirm';
  import { createDialogForm } from '../../lib/dialogForm.svelte';
  import { formatDateTime } from '../../lib/format';
  import { problemmeldungenPflege } from '../../lib/pflegeStore.svelte';
  import { guardUnsavedChanges } from '../../lib/unsavedChanges';
  import { isProblemOpen, PROBLEM_LABELS, PROBLEM_MAX_LENGTH } from '../../lib/problemMelden';
  import type { ProblemLabel, StaffProblemMeldung } from '../../lib/problemMelden';
  import { assessment, PROBLEM_STATUS as STATUS } from '../../lib/problemAnzeige';
  import EditDialog from './EditDialog.svelte';
  import ProblemmeldungAngaben from './ProblemmeldungAngaben.svelte';
  import ProblemmeldungWeitergeben from './ProblemmeldungWeitergeben.svelte';
  import FormField from './FormField.svelte';
  import StatusNotice from './StatusNotice.svelte';

  type View = 'offen' | 'verworfen' | 'uebermittelt' | 'alle';

  interface Draft {
    title: string;
    body: string;
    label: ProblemLabel;
  }

  const TECHNIK = 'admin@stamm-phoenix.de';
  const store = problemmeldungenPflege.state;
  const dialog = createDialogForm();
  const actions = createActionRunner();
  const busy = $derived(dialog.state.busy);

  let view = $state<View>('offen');
  let selectedId = $state<string | null>(null);
  let draft = $state<Draft>({ title: '', body: '', label: 'bug' });
  /** The draft as it was loaded into the fields: what the leader started from. */
  let baseDraft = $state<Draft | null>(null);
  let discarding = $state(false);
  let discardReason = $state('');
  let sending = $state(false);

  const items = $derived(store.data?.items ?? []);
  const selected = $derived(items.find((item) => item.id === selectedId) ?? null);
  const github = $derived(store.data?.github);
  const visible = $derived(
    items.filter((item) =>
      view === 'alle' ? true : view === 'offen' ? isProblemOpen(item.status) : item.status === view
    )
  );
  const count = (match: (item: StaffProblemMeldung) => boolean): number =>
    items.filter(match).length;
  const open = $derived(selected ? isProblemOpen(selected.status) : false);
  const sameDraft = (a: Draft, b: Draft): boolean =>
    a.title === b.title && a.body === b.body && a.label === b.label;
  /** The leader changed the fields since they were loaded. */
  const draftChanged = $derived(baseDraft !== null && !sameDraft(draft, baseDraft));
  /** Someone else saved another draft since the fields were loaded. */
  const draftMoved = $derived(
    selected !== null && baseDraft !== null && !sameDraft(selected.draft, baseDraft)
  );

  // The edit dialog is temporarily hidden while the discard confirmation is open.
  // Keep protecting its draft until the confirmation is cancelled or completed.
  $effect(() => {
    if (discarding && draftChanged) return guardUnsavedChanges(() => draftChanged);
  });

  onMount(() => {
    void problemmeldungenPflege.load({ force: true });
  });

  function title(item: StaffProblemMeldung): string {
    const text = item.draft.title || item.description;
    return text.length > 90 ? `${text.slice(0, 90)} …` : text;
  }

  function fillDraft(item: StaffProblemMeldung): void {
    draft = { ...item.draft };
    baseDraft = { ...item.draft };
  }

  async function reload(): Promise<void> {
    await problemmeldungenPflege.load({ force: true });
  }

  function openItem(item: StaffProblemMeldung): void {
    selectedId = item.id;
    discardReason = '';
    fillDraft(item);
    dialog.reset();
  }

  function close(): void {
    if (!busy) selectedId = null;
  }

  /** After a conflict: replaces the input with the current version of the report. */
  async function reloadCurrent(): Promise<boolean> {
    if (busy) return false;
    const id = selectedId;
    dialog.state.busy = true;
    try {
      await reload();
      if (store.error) {
        dialog.state.error = store.error;
        dialog.state.conflict = true;
        return false;
      }
      const fresh = store.data?.items.find((item) => item.id === id);
      if (!fresh) {
        selectedId = null;
        actions.show('Die Meldung gibt es nicht mehr.');
        return false;
      }
      fillDraft(fresh);
      dialog.reset();
      return true;
    } finally {
      dialog.state.busy = false;
    }
  }

  function validate(): Record<string, string> {
    const result: Record<string, string> = {};
    if (!draft.title.trim()) result.title = 'Bitte gib einen Titel an.';
    const max = store.data?.maxLength.body ?? PROBLEM_MAX_LENGTH.body;
    if (draft.body.trim().length > max)
      result.body = `Die Beschreibung darf höchstens ${max} Zeichen lang sein. Kürze sie, dann geht es weiter.`;
    return result;
  }

  /** Saves the draft; returns whether it worked. */
  async function save(announce = true): Promise<boolean> {
    if (!selected || busy || selected.github.pending) return false;
    if (dialog.invalid(validate())) return false;
    // The fresh version of the report must not carry fields that were loaded before another
    // leader saved: this would overwrite that draft without asking
    if (draftMoved) {
      dialog.fail(new ApiError(409, 'Text geändert'), '');
      return false;
    }
    const { id, etag } = selected;
    const saved = await dialog.run(async () => {
      await sendApi('PATCH', `/intern/pflege/problemmeldungen/${id}`, { ...draft, etag });
      if (announce) actions.show('Text gespeichert.');
      await reload();
      const fresh = store.data?.items.find((item) => item.id === id);
      // A failed reload leaves the old data: it must not replace what was just saved
      if (fresh && !store.error) fillDraft(fresh);
      else baseDraft = { ...draft };
      // Like the other forms: a saved dialog closes (and forgets its unsaved state)
      if (announce) selectedId = null;
    }, 'Der Text wurde nicht gespeichert. Deine Eingaben sind noch da. Tippe noch einmal auf „Text speichern“.');
    return saved;
  }

  /** Reads the meldung back after a request, so the dialog shows its new state. */
  async function refresh(id: string): Promise<StaffProblemMeldung | undefined> {
    await reload();
    return store.data?.items.find((item) => item.id === id);
  }

  async function assess(): Promise<void> {
    if (!selected || busy) return;
    const { id } = selected;
    // Taken before the answer arrives: the new draft itself would count as a change
    const typed = draftChanged;
    await dialog.run(async () => {
      await sendApi('POST', `/intern/pflege/problemmeldungen/${id}/bewerten`, {});
      const fresh = await refresh(id);
      // The assessment only fills a draft nobody started
      if (fresh && !typed) fillDraft(fresh);
      if (fresh?.ai.status === 'fertig') actions.show('Einschätzung erstellt.');
      else
        dialog.fail(
          new Error('Einschätzung fehlgeschlagen'),
          'Die Einschätzung ist wieder fehlgeschlagen. Die Meldung ist gespeichert. Versuch es später noch einmal.'
        );
    }, 'Die Einschätzung konnte nicht erstellt werden. Deine Meldung ist gespeichert. Tippe später noch einmal auf „Noch einmal einschätzen“.');
  }

  async function discard(): Promise<void> {
    if (!selected || busy || selected.github.pending) return;
    const { id, etag } = selected;
    const { ok } = await actions.run(
      async () => {
        await sendApi('POST', `/intern/pflege/problemmeldungen/${id}/verwerfen`, {
          reason: discardReason,
          etag,
        });
        discardReason = '';
        discarding = false;
        selectedId = null;
      },
      {
        form: dialog,
        fallback: 'Die Meldung wurde nicht verworfen. Tippe noch einmal auf „Verwerfen“.',
        success: 'Meldung verworfen.',
        reload: problemmeldungenPflege,
      }
    );
    if (!ok) {
      discarding = false;
      // The request may have changed the version; the retry needs the current one
      await reload();
    }
  }

  /** Saves a changed draft first, so the preview shows exactly what is sent. */
  async function startSend(): Promise<void> {
    if (!selected || busy) return;
    if (selected.github.pending) {
      // A pending hand-over can only use the saved draft; ask before dropping local edits.
      const id = selected.id;
      if (
        draftChanged &&
        !(await confirmAction({
          title: `Änderungen an PM-${id} verwerfen?`,
          message: 'Weitergegeben wird der gespeicherte Text. Deine Änderungen gehen verloren.',
          confirmLabel: 'Änderungen verwerfen',
          tone: 'neutral',
        }))
      )
        return;
      if (!selected || selected.id !== id || !selected.github.pending) return;
      fillDraft(selected);
      sending = true;
      return;
    }
    if (!draft.title.trim() || !draft.body.trim()) {
      dialog.invalid({ title: draft.title.trim() ? '' : 'Bitte gib einen Titel an.' });
      dialog.fail(
        new Error('leer'),
        'Schreib erst Titel und Beschreibung, dann kannst du die Meldung weitergeben.'
      );
      return;
    }
    if (draftChanged && !(await save(false))) return;
    sending = true;
  }

  async function sendToGithub(): Promise<void> {
    if (!selected || busy) return;
    const { id, etag } = selected;
    const { ok } = await actions.run(
      async () => {
        const result = await sendApi<{ found: boolean }>(
          'POST',
          `/intern/pflege/problemmeldungen/${id}/github`,
          { etag }
        );
        sending = false;
        selectedId = null;
        return result;
      },
      {
        form: dialog,
        fallback:
          'Die Meldung wurde nicht weitergegeben. Meldung und Text sind unverändert. Tippe später noch einmal auf „An die Technik weitergeben“.',
        success: (result) =>
          result.found
            ? 'Die Meldung war schon weitergegeben. Sie ist jetzt als weitergegeben markiert.'
            : 'An die Technik weitergegeben.',
        reload: problemmeldungenPflege,
      }
    );
    if (!ok) {
      sending = false;
      // Reserving the hand-over changes the version; the retry needs the current one
      const fresh = await refresh(id);
      // Fields nobody touched follow the current draft; typed ones stay and meet a conflict on saving
      if (fresh && !draftChanged) fillDraft(fresh);
    }
  }
</script>

<div class="space-y-6">
  <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <FilterTabs
      label="Meldungen filtern"
      class="max-sm:grid max-sm:grid-cols-2 max-sm:justify-items-start"
      countNouns={['Meldung', 'Meldungen']}
      options={[
        {
          value: 'offen',
          label: 'Offen',
          count: store.data ? count((item) => isProblemOpen(item.status)) : undefined,
        },
        {
          value: 'verworfen',
          label: 'Verworfen',
          count: store.data ? count((item) => item.status === 'verworfen') : undefined,
        },
        {
          value: 'uebermittelt',
          label: 'Weitergegeben',
          count: store.data ? count((item) => item.status === 'uebermittelt') : undefined,
        },
        { value: 'alle', label: 'Alle', count: store.data ? items.length : undefined },
      ]}
      value={view}
      onselect={(value) => (view = value)}
    />
    <ReloadButton resource={problemmeldungenPflege} />
  </div>

  <StatusNotice message={actions.message} kind={actions.kind} popup />

  <LoadState
    data={store.data}
    loading={store.loading}
    error={store.error}
    loadingText="Meldungen werden geladen …"
    onretry={() => void reload()}
    isEmpty={() => visible.length === 0}
  >
    {#snippet empty()}
      <div class="border-t border-neutral-200 pt-5" role="status">
        <h2 class="font-serif text-xl text-brand-900">
          {view === 'offen' ? 'Keine offenen Meldungen' : 'Keine Meldungen in dieser Ansicht'}
        </h2>
      </div>
    {/snippet}
    <ul class="divide-y divide-neutral-200 border-y border-neutral-200">
      {#each visible as item (item.id)}
        {@const ai = assessment(item)}
        <li
          class="flex flex-col items-start gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0">
            <p class="font-semibold text-brand-900 [overflow-wrap:anywhere]">{title(item)}</p>
            <p class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
              <StatusLabel label={STATUS[item.status].label} tone={STATUS[item.status].tone} dot />
              {#if ai && isProblemOpen(item.status)}
                <StatusLabel label={ai.label} tone={ai.tone} />
              {/if}
              <span class="text-sm text-neutral-700">
                PM-{item.id} · {formatDateTime(item.createdAt)}
              </span>
            </p>
          </div>
          <ActionButton
            variant="secondary"
            type="button"
            class="shrink-0"
            aria-label={`Ansehen: Meldung PM-${item.id}`}
            onclick={() => openItem(item)}
          >
            Ansehen
          </ActionButton>
        </li>
      {/each}
    </ul>
  </LoadState>
</div>

<EditDialog
  open={selected !== null && !sending && !discarding}
  title={selected ? `Meldung PM-${selected.id}` : 'Meldung'}
  rescueKey={selected ? `problemmeldung:${selected.id}` : undefined}
  rescueVersion={selected?.etag}
  {busy}
  error={dialog.state.error}
  submitLabel="An die Technik weitergeben"
  cancelLabel="Schließen"
  hideSubmit={!open}
  submitDisabled={github?.unavailable === 'preview'}
  dirty={draftChanged}
  onreload={dialog.state.conflict ? reloadCurrent : undefined}
  onsubmit={() => void startSend()}
  onclose={close}
>
  {#snippet actions()}
    {#if open}
      <ActionButton
        variant="danger"
        type="button"
        disabled={busy || selected?.github.pending === true}
        onclick={() => (discarding = true)}
      >
        Verwerfen
      </ActionButton>
      {#if draftChanged && selected?.github.pending !== true}
        <ActionButton variant="secondary" type="button" disabled={busy} onclick={() => void save()}>
          Text speichern
        </ActionButton>
      {/if}
    {/if}
  {/snippet}
  {#if selected}
    <div class="min-w-0 space-y-5">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
        <StatusLabel
          label={STATUS[selected.status].label}
          tone={STATUS[selected.status].tone}
          dot
        />
        {#if selected.github.url}
          <a
            class="text-link inline-flex min-h-11 items-center font-semibold"
            href={selected.github.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Eintrag #{selected.github.number} öffnen
          </a>
        {/if}
      </div>

      {#if selected.status === 'verworfen' && selected.discardReason}
        <StatusLabel label={`Grund: ${selected.discardReason}`} />
      {/if}

      {#if open && github?.unavailable === 'preview'}
        <p class="text-sm text-neutral-700">In der Vorschau wird nichts weitergegeben.</p>
      {:else if open && github?.unavailable === 'not-configured'}
        <p class="text-sm text-danger">
          Das Weitergeben ist noch nicht eingerichtet. Schreib an {TECHNIK}.
        </p>
      {/if}
      {#if open && selected.github.pending}
        <p class="text-sm text-warning">
          Das Weitergeben wurde begonnen, aber nicht abgeschlossen. Tippe noch einmal auf „An die
          Technik weitergeben“: Vorher wird nachgesehen, ob der Eintrag schon da ist.
        </p>
      {/if}

      <ProblemmeldungAngaben meldung={selected} {open} {busy} onassess={() => void assess()} />

      <section aria-labelledby="pm-draft" class="space-y-4">
        <h3 id="pm-draft" class="font-serif text-lg text-brand-900">Text für die Technik</h3>
        <FormField id="pm-title" label="Titel" error={dialog.state.fields.title}>
          {#snippet children(attrs)}
            <input
              {...attrs}
              class="form-input"
              maxlength={store.data?.maxLength.title ?? PROBLEM_MAX_LENGTH.title}
              readonly={!open || selected.github.pending}
              bind:value={draft.title}
            />
          {/snippet}
        </FormField>
        <FormField id="pm-label" label="Art der Meldung">
          {#snippet children(attrs)}
            <select
              {...attrs}
              class="form-input"
              disabled={!open || selected.github.pending}
              bind:value={draft.label}
            >
              {#each store.data?.labels ?? PROBLEM_LABELS as label (label.id)}
                <option value={label.id}>{label.label}</option>
              {/each}
            </select>
          {/snippet}
        </FormField>
        {#if open}
          <div inert={busy || selected.github.pending}>
            <FormField
              id="pm-body"
              label="Beschreibung"
              labelAs="span"
              error={dialog.state.fields.body}
            >
              {#snippet children(attrs)}
                <LazyTextEditor
                  features={{ headings: [2, 3], links: true }}
                  id={attrs.id}
                  labelledBy="pm-body-label"
                  describedBy={attrs['aria-describedby']}
                  maxLength={store.data?.maxLength.body ?? PROBLEM_MAX_LENGTH.body}
                  bind:value={draft.body}
                />
              {/snippet}
            </FormField>
          </div>
        {:else}
          <FormField id="pm-body" label="Beschreibung">
            {#snippet children(attrs)}
              <textarea {...attrs} class="form-input min-h-48" readonly bind:value={draft.body}
              ></textarea>
            {/snippet}
          </FormField>
        {/if}
      </section>
    </div>
  {/if}
</EditDialog>

<ConfirmDialog
  open={discarding && selected !== null}
  title={selected ? `Meldung PM-${selected.id} verwerfen?` : 'Meldung verwerfen?'}
  submitLabel="Verwerfen"
  busyLabel="Wird verworfen …"
  {busy}
  error={dialog.state.error}
  onclose={() => {
    if (!busy) discarding = false;
  }}
  onconfirm={() => void discard()}
>
  <div class="form-field">
    <label class="form-label" for="pm-discard-reason">
      Grund <span class="font-normal">(optional)</span>
    </label>
    <textarea
      id="pm-discard-reason"
      class="form-input"
      rows="3"
      maxlength={PROBLEM_MAX_LENGTH.discardReason}
      disabled={busy}
      bind:value={discardReason}></textarea>
  </div>
</ConfirmDialog>

{#if sending && selected}
  <ProblemmeldungWeitergeben
    meldung={selected}
    ziel={github?.repository}
    {busy}
    error={dialog.state.error}
    onclose={() => {
      if (!busy) sending = false;
    }}
    onconfirm={() => void sendToGithub()}
  />
{/if}
