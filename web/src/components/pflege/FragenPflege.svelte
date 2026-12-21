<script lang="ts">
  import { createQuestionIndex, searchQuestions } from '../../lib/qaSearch';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import ReloadAction from '../ui/ReloadAction.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import Schalter from '../ui/Schalter.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import { onMount, tick } from 'svelte';
  import { ApiError, sanitizeDescription, sanitizeFaqAnswer, sendApi } from '../../lib/api';
  import { createDialogForm, dialogMessage } from '../../lib/dialogForm.svelte';
  import { faqPflege } from '../../lib/pflegeStore.svelte';
  import type { StaffQuestionAndAnswer } from '../../../../api/lib/qa-model';
  import EditDialog from './EditDialog.svelte';
  import FormField from './FormField.svelte';
  import VorschlagFeld from '../ui/VorschlagFeld.svelte';
  import LazyTextEditor from '../ui/LazyTextEditor.svelte';
  import StatusNotice from './StatusNotice.svelte';
  import { createActionRunner } from '../../lib/actionRunner.svelte';

  interface Form {
    id: string | null;
    etag: string;
    question: string;
    answer: string;
    category: string;
    published: boolean;
  }

  const store = faqPflege.state;
  let form = $state<Form | null>(null);
  let search = $state('');
  // A missing version has no field of its own
  const dialog = createDialogForm(
    (error, fallback) =>
      (error instanceof ApiError && error.fields?.etag) || dialogMessage(error, fallback)
  );
  const errors = $derived(dialog.state.fields);
  const busy = $derived(dialog.state.busy);
  const actions = createActionRunner();

  const categories = $derived(
    [
      ...new Set([
        ...(store.data?.categories ?? []),
        ...(store.data?.items ?? []).map((item) => item.category),
      ]),
    ].sort((a, b) => a.localeCompare(b, 'de'))
  );
  const index = $derived(createQuestionIndex(store.data?.items ?? []));
  const groups = $derived.by(() => {
    const matches = new Set(searchQuestions(index, search).map((item) => item.id));
    const items = (store.data?.items ?? [])
      .filter((item) => matches.has(item.id))
      .sort(
        (a, b) =>
          a.category.localeCompare(b.category, 'de') || a.question.localeCompare(b.question, 'de')
      );
    return Array.from(
      Map.groupBy(items, (item) => item.category),
      ([category, items]) => ({
        category,
        items,
      })
    );
  });

  onMount(() => {
    void faqPflege.load().then(openFromUrl);
  });

  /** Reloads the list; a successful retry also opens the dialog a link asked for. */
  async function reload(): Promise<void> {
    await faqPflege.load({ force: true });
    openFromUrl();
  }

  /** Opens the dialog for `?neu` or `?bearbeiten=<id>`, as linked from the public FAQ page. */
  function openFromUrl(): void {
    // Without loaded data there are no categories; the parameters stay for a later retry
    if (!store.data) return;
    const params = new URLSearchParams(window.location.search);
    const editId = params.get('bearbeiten');
    const item = editId ? store.data?.items.find((entry) => entry.id === editId) : undefined;
    if (item) open(item);
    else if (params.has('neu')) open();
    else return;
    window.history.replaceState(null, '', window.location.pathname);
  }

  function open(item?: StaffQuestionAndAnswer): void {
    form = item
      ? { ...item }
      : {
          id: null,
          etag: '',
          question: '',
          answer: '',
          published: false,
          category: store.data?.allowCustomCategories ? '' : (store.data?.categories[0] ?? ''),
        };
    dialog.reset();
  }

  /** After a conflict: replaces the input with the current version of the question. */
  async function reloadCurrent(): Promise<boolean> {
    const id = form?.id;
    await faqPflege.load({ force: true });
    const fresh = store.data?.items.find((item) => item.id === id);
    if (!fresh) {
      form = null;
      actions.show('Die Frage wurde inzwischen gelöscht.');
      return false;
    }
    open(fresh);
    return true;
  }

  function close(): void {
    if (!busy) form = null;
  }

  function validate(f: Form): Record<string, string> {
    const result: Record<string, string> = {};
    if (!f.question.trim()) result.question = 'Bitte eine Frage angeben.';
    if (f.published && !sanitizeDescription(f.answer))
      result.answer = 'Bitte eine Antwort angeben.';
    return result;
  }

  async function save(): Promise<void> {
    if (!form || busy) return;
    if (dialog.invalid(validate(form))) {
      await tick();
      document.getElementById(errors.question ? 'faq-question' : 'faq-answer')?.focus();
      return;
    }

    const { id, ...body } = form;
    await dialog.run(async () => {
      if (id) await sendApi('PATCH', `/intern/pflege/qa/${id}`, body);
      else await sendApi('POST', '/intern/pflege/qa', body);
      actions.show(
        body.published
          ? 'Frage gespeichert. Die Antwort ist jetzt öffentlich sichtbar.'
          : 'Entwurf gespeichert. Die Frage ist nicht öffentlich sichtbar.'
      );
      form = null;
      await faqPflege.load({ force: true });
    }, 'Die Frage wurde nicht gespeichert. Deine Eingaben sind noch da. Tippe noch einmal auf „Speichern“.');
  }

  async function remove(): Promise<void> {
    const current = form;
    if (!current?.id || busy) return;
    await dialog.run(async () => {
      await sendApi('DELETE', `/intern/pflege/qa/${current.id}`, undefined, {
        etag: current.etag,
      });
      actions.show('Frage gelöscht. Sie erscheint nicht mehr in der öffentlichen FAQ.');
      form = null;
      await faqPflege.load({ force: true });
    }, 'Die Frage wurde nicht gelöscht. Tippe noch einmal auf „Löschen“.');
  }
</script>

<div class="space-y-6">
  <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div class="w-full sm:max-w-sm">
      <label for="faq-search" class="form-label">Frage, Antwort oder Thema suchen</label>
      <input id="faq-search" type="search" class="form-input" bind:value={search} />
    </div>
    <div class="flex flex-wrap gap-2">
      <ReloadAction
        type="button"
        disabled={store.loading || busy}
        loadedAt={store.loadedAt}
        onclick={() => void reload()}
      >
        Neu laden
      </ReloadAction>
      <ActionButton
        variant="primary"
        type="button"
        disabled={!store.data || busy}
        onclick={() => open()}
      >
        Neue Frage
      </ActionButton>
    </div>
  </div>

  <StatusNotice message={actions.message} kind={actions.kind} popup />

  <LoadState
    data={store.data}
    loading={store.loading}
    error={store.error}
    loadingText="Fragen werden geladen …"
    onretry={() => void reload()}
    isEmpty={() => groups.length === 0}
  >
    {#snippet empty()}
      {#if store.data?.items.length === 0}
        <div class="border-t border-neutral-200 pt-5">
          <h2 class="font-serif text-xl text-brand-900">Noch keine Fragen angelegt</h2>
        </div>
      {:else}
        <div class="border-t border-neutral-200 pt-5" role="status">
          <p>Keine Frage passt zu deiner Suche.</p>
          <ActionButton
            variant="secondary"
            type="button"
            class="mt-3"
            onclick={() => {
              search = '';
              document.getElementById('faq-search')?.focus();
            }}
          >
            Suche zurücksetzen
          </ActionButton>
        </div>
      {/if}
    {/snippet}
    {#each groups as group (group.category)}
      <section class="pt-2" aria-label={`Thema ${group.category}`}>
        <h2
          class="break-words border-b border-neutral-300 pb-2 font-serif text-xl font-semibold text-brand-900 [overflow-wrap:anywhere]"
        >
          {group.category}
        </h2>
        <ul class="divide-y divide-neutral-200 border-b border-neutral-200">
          {#each group.items as item (item.id)}
            <li
              class="flex flex-col items-start gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div class="min-w-0">
                <p class="font-semibold text-brand-900 [overflow-wrap:anywhere]">
                  {item.question || 'Frage ohne Titel'}
                </p>
                <StatusLabel
                  label={item.published ? 'Veröffentlicht' : 'Entwurf'}
                  tone={item.published ? 'success' : 'neutral'}
                  dot
                />
                {#if !item.question.trim() || !item.answer}
                  <p class="mt-1 text-sm text-danger">
                    Unvollständig – bitte Frage und Antwort ergänzen.
                  </p>
                {/if}
              </div>
              <ActionButton
                variant="secondary"
                type="button"
                class="shrink-0"
                aria-label={`Bearbeiten: ${item.question || 'Frage ohne Titel'}`}
                disabled={busy}
                onclick={() => open(item)}
              >
                Bearbeiten
              </ActionButton>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </LoadState>
</div>

<EditDialog
  open={form !== null}
  title={form?.id ? 'Frage bearbeiten' : 'Neue Frage'}
  rescueKey={form ? `frage:${form.id ?? 'neu'}` : undefined}
  rescueVersion={form?.etag}
  {busy}
  error={dialog.state.error}
  onreload={dialog.state.conflict ? reloadCurrent : undefined}
  onsubmit={save}
  onclose={close}
  ondelete={form?.id ? remove : undefined}
  deleteTitle={`Frage „${form?.question.trim() ?? ''}“ löschen?`}
  deleteQuestion="Die Frage und ihre Antwort endgültig löschen?"
>
  {#if form}
    <fieldset disabled={busy} class="min-w-0 space-y-4">
      <legend class="sr-only">Frage und Antwort</legend>
      <div class="form-field">
        <Schalter label="Auf der Website veröffentlichen" bind:checked={form!.published} />
        {#if errors.published}
          <p id="faq-published-error" class="mt-1 text-sm text-danger">{errors.published}</p>
        {/if}
      </div>
      <FormField id="faq-question" label="Frage" error={errors.question}>
        {#snippet children(attrs)}<textarea
            {...attrs}
            class="form-input resize-y"
            rows="2"
            maxlength="255"
            bind:value={form!.question}></textarea>{/snippet}
      </FormField>
      <FormField
        id="faq-category"
        label="Thema"
        optional={store.data?.allowCustomCategories}
        error={errors.category}
      >
        {#snippet children(attrs)}
          {#if store.data?.allowCustomCategories}
            <VorschlagFeld
              {...attrs}
              maxlength={100}
              placeholder="Allgemein"
              options={categories.map((category) => ({ value: category }))}
              listLabel="Thema auswählen"
              bind:value={form!.category}
            />
          {:else}
            <select {...attrs} class="form-input" bind:value={form!.category}>
              <option value="" disabled>Bitte wählen</option>
              {#each store.data?.categories ?? [] as category (category)}
                <option value={category}>{category}</option>
              {/each}
            </select>
          {/if}
        {/snippet}
      </FormField>
      <div inert={busy}>
        <FormField id="faq-answer" label="Antwort" labelAs="span" error={errors.answer}>
          {#snippet children(attrs)}
            <LazyTextEditor
              format="html"
              sanitize={sanitizeFaqAnswer}
              features={{ links: true }}
              id={attrs.id}
              labelledBy="faq-answer-label"
              describedBy={attrs['aria-describedby']}
              invalid={!!attrs['aria-invalid']}
              bind:value={form!.answer}
            />
          {/snippet}
        </FormField>
      </div>
    </fieldset>
  {/if}
</EditDialog>
