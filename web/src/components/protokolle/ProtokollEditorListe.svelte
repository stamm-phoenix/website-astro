<script lang="ts">
  import { onMount, tick } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import EditDialog from '../pflege/EditDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import { ApiError, errorMessage, sendApi } from '../../lib/api';
  import { protokollEditorOverview } from '../../lib/pflegeStore.svelte';
  import { todayIso } from '../../lib/format';
  import {
    PROTOKOLL_STATUS as STATUS,
    currentTime,
    formatDateTime,
    formatMeetingDateShort,
    protokollEditorUrl,
  } from '../../lib/protokollEditor';

  // Kept across pages: a revisit shows the last loaded list at once while it loads again
  const store = protokollEditorOverview.state;
  const overview = $derived(store.data);
  const instanceId = $props.id();

  /** The newest few; the rest of a long list opens on request. */
  const FIRST = 3;
  let showAll = $state(false);
  let search = $state('');
  const searchTerms = $derived(search.trim().toLocaleLowerCase('de').split(/\s+/).filter(Boolean));
  const entries = $derived(
    (overview?.protokolle ?? []).map((protokoll) => ({
      ...protokoll,
      dateLabel: formatMeetingDateShort(protokoll.date),
    }))
  );
  const matchingEntries = $derived(
    entries.filter(({ title, dateLabel }) => {
      const text = `${title} ${dateLabel}`.toLocaleLowerCase('de');
      return searchTerms.every((term) => text.includes(term));
    })
  );
  const searching = $derived(searchTerms.length > 0);
  const visibleEntries = $derived(searching || showAll ? matchingEntries : entries.slice(0, FIRST));

  let draft = $state<{ title: string; date: string; beginnJetzt: boolean } | null>(null);
  let draftErrors = $state<Record<string, string>>({});
  let draftError = $state<string | null>(null);
  let draftBusy = $state(false);

  function load(): Promise<void> {
    return protokollEditorOverview.load({ force: true });
  }

  function startCreate(): void {
    draft = {
      title: overview?.defaultTitle ?? 'Leitendenrunde',
      // While the list of the last visit is shown, its day may lie in the past
      date: (!store.loading && overview?.today) || todayIso(),
      beginnJetzt: true,
    };
    draftErrors = {};
    draftError = null;
  }

  async function create(): Promise<void> {
    if (!draft) return;
    draftBusy = true;
    draftErrors = {};
    draftError = null;
    try {
      const { id } = await sendApi<{ id: number }>('POST', '/intern/pflege/protokoll-editor', {
        title: draft.title,
        date: draft.date,
        // The time of the browser: the server runs in UTC
        beginn: draft.beginnJetzt ? currentTime() : '',
      });
      draft = null;
      await tick();
      window.location.href = protokollEditorUrl(id, true);
    } catch (error: unknown) {
      if (error instanceof ApiError && error.fields) draftErrors = error.fields;
      draftError = errorMessage(
        error,
        'Das Protokoll wurde nicht angelegt. Deine Eingaben sind noch da. Tippe noch einmal auf „Anlegen und schreiben“.'
      );
      draftBusy = false;
    }
  }

  onMount(() => {
    void load();
  });
</script>

<section class="space-y-4" aria-labelledby="editor-protokolle">
  <div class="flex flex-wrap items-baseline justify-between gap-3">
    <h2 id="editor-protokolle" class="font-serif text-2xl text-brand-900">Im Editor</h2>
    <ActionButton variant="primary" onclick={startCreate} disabled={!overview}>
      Neues Protokoll schreiben
    </ActionButton>
  </div>

  <LoadState
    data={overview}
    loading={store.loading}
    error={store.error}
    loadingText="Protokolle werden geladen …"
    onretry={load}
    isEmpty={(data) => data.protokolle.length === 0}
  >
    {#snippet skeleton()}
      <div class="skeleton-element h-14 rounded-[var(--radius-lg)]"></div>
    {/snippet}
    {#snippet empty()}
      <p class="border-y border-neutral-200 py-4 text-sm text-neutral-700">
        Noch kein Protokoll im Editor.
      </p>
    {/snippet}
    {#snippet children(overview)}
      <FormField id="editor-protokolle-suche" label="Protokolle suchen" class="max-w-xl">
        {#snippet children(attrs)}
          <input
            {...attrs}
            type="search"
            class="form-input min-h-11"
            placeholder="Titel oder Datum"
            bind:value={search}
          />
        {/snippet}
      </FormField>
      <p role="status" class={searching ? 'text-sm text-neutral-700' : 'sr-only'}>
        {#if searching && matchingEntries.length === 0}
          Keine passenden Protokolle gefunden.
        {:else if searching && matchingEntries.length === 1}
          1 Protokoll gefunden.
        {:else if searching}
          {matchingEntries.length} Protokolle gefunden.
        {/if}
      </p>
      {#if visibleEntries.length > 0}
        <ul id="{instanceId}-liste" class="divide-y divide-neutral-200 border-y border-neutral-200">
          {#each visibleEntries as protokoll (protokoll.id)}
            <li class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2">
              <div class="min-w-0">
                <a
                  href={protokollEditorUrl(protokoll.id)}
                  class="inline-flex min-h-11 flex-wrap items-center gap-x-2"
                  aria-labelledby="{instanceId}-titel-{protokoll.id}"
                  aria-describedby="{instanceId}-datum-{protokoll.id}"
                >
                  <span
                    id="{instanceId}-titel-{protokoll.id}"
                    class="text-link wrap-anywhere font-semibold"
                  >
                    {protokoll.title}
                  </span>
                  <time
                    id="{instanceId}-datum-{protokoll.id}"
                    datetime={protokoll.date}
                    class="text-neutral-700"
                  >
                    {protokoll.dateLabel}
                  </time>
                </a>
                <p class="text-sm text-neutral-700">
                  {#if protokoll.writer}
                    <span class="font-semibold text-warning">
                      {protokoll.writer} schreibt gerade
                    </span>
                  {:else}
                    Zuletzt geändert {formatDateTime(protokoll.updatedAt)}
                  {/if}
                </p>
              </div>
              <div class="pt-2">
                <StatusLabel
                  label={STATUS[protokoll.status].label}
                  tone={STATUS[protokoll.status].tone}
                />
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      {#if !searching && overview.protokolle.length > FIRST}
        <ActionButton
          aria-expanded={showAll}
          aria-controls="{instanceId}-liste"
          onclick={() => (showAll = !showAll)}
        >
          {showAll
            ? 'Nur die neuesten zeigen'
            : `Alle ${overview.protokolle.length} Protokolle zeigen`}
        </ActionButton>
      {/if}
    {/snippet}
  </LoadState>
</section>

<EditDialog
  open={draft !== null}
  title="Neues Protokoll"
  submitLabel="Anlegen und schreiben"
  busyLabel="Wird angelegt …"
  busy={draftBusy}
  error={draftError}
  onsubmit={create}
  onclose={() => (draft = null)}
>
  {#if draft}
    <div class="space-y-4">
      <FormField id="neu-titel" label="Titel" error={draftErrors.title}>
        {#snippet children(attrs)}
          <input
            {...attrs}
            type="text"
            class="form-input"
            maxlength="200"
            bind:value={draft!.title}
          />
        {/snippet}
      </FormField>
      <FormField id="neu-datum" label="Datum der Sitzung" error={draftErrors.date}>
        {#snippet children(attrs)}
          <input {...attrs} type="date" class="form-input" bind:value={draft!.date} />
        {/snippet}
      </FormField>
      <label class="check flex items-center gap-3">
        <input type="checkbox" class="size-5 shrink-0" bind:checked={draft.beginnJetzt} />
        Sitzungsbeginn auf jetzt setzen
      </label>
    </div>
  {/if}
</EditDialog>

<style>
  .check {
    min-height: 2.75rem;
  }
</style>
