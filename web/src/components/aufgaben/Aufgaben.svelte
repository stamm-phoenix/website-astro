<script lang="ts">
  import FilterReset from '../ui/FilterReset.svelte';
  import ReloadAction from '../ui/ReloadAction.svelte';
  import StaffPageHead from '../StaffPageHead.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import type { Task } from '../../../../api/lib/aufgaben-model';
  import {
    aufgabenStore,
    loadTasks,
    visitTasks,
    visitTaskUsers,
    TASK_PRESENTATION_KEY,
  } from '../../lib/aufgabenStore.svelte';
  import { createTaskActions } from '../../lib/aufgabenActions.svelte';
  import { matchesTaskFilters, pendingTask, sortTasks } from '../../lib/aufgabenView';
  import { campflowEventsStore, fetchCampflowEvents } from '../../lib/campflowStore.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import Aktionsraster from '../ui/Aktionsraster.svelte';
  import PdfDownloadButton from '../ui/PdfDownloadButton.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import FormField from '../pflege/FormField.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import AufgabenFilter from './AufgabenFilter.svelte';
  import AufgabenListe from './AufgabenListe.svelte';
  import AufgabenNavigation from './AufgabenNavigation.svelte';
  import AufgabenAktionen from './AufgabenAktionen.svelte';
  import AufgabenTaskDialog from './AufgabenTaskDialog.svelte';
  import AufgabenChecklistDialog from './AufgabenChecklistDialog.svelte';
  import AufgabenProjectDialog from './AufgabenProjectDialog.svelte';
  interface Props {
    initialAction?: string | null;
  }

  let { initialAction = null }: Props = $props();

  let presentation = $state('liste');
  let statusFilter = $state('offen');
  let selectedProject = $state<string | null>(null);
  let requestedAction = $state(untrack(() => initialAction));
  const requestedProject = $derived(
    requestedAction &&
      aufgabenStore.data?.projects.find((project) => project.campflowId === requestedAction)
  );
  const projectFilter = $derived(
    selectedProject ?? (requestedProject ? String(requestedProject.id) : 'alle')
  );
  const projectMissing = $derived(
    Boolean(requestedAction && !requestedProject && selectedProject === null)
  );
  let ownOnly = $state(false);
  let search = $state('');
  let addButton = $state<HTMLButtonElement | null>(null);
  let editing = $state(false);
  let target = $state<Task | null>(null);
  let checklist = $state(false);
  let projectAction = $state<string | null>(null);
  let menuTarget = $state<Task | null>(null);
  const data = $derived(aufgabenStore.data);
  const actions = createTaskActions(() => addButton?.focus());
  const busy = $derived(actions.state.busy);
  const searchTerm = $derived(search.trim().toLocaleLowerCase('de'));
  const filtered = $derived(
    (data?.tasks ?? []).filter(
      (task) =>
        !projectMissing &&
        ['offen', 'erledigt'].includes(task.state) &&
        matchesTaskFilters(task, { project: projectFilter, own: ownOnly, login: data?.login }) &&
        (!searchTerm ||
          task.title.toLocaleLowerCase('de').includes(searchTerm) ||
          task.description.toLocaleLowerCase('de').includes(searchTerm))
    )
  );
  const visible = $derived(
    sortTasks(filtered.filter((task) => statusFilter === 'alle' || task.state === statusFilter))
  );
  const pending = $derived(data?.tasks.filter(pendingTask).length ?? 0);
  const statusOptions = $derived(
    ['alle', 'offen', 'erledigt'].map((value) => ({
      value,
      label: value === 'alle' ? 'Alle' : value === 'offen' ? 'Offen' : 'Erledigt',
      count: filtered.filter((task) => value === 'alle' || task.state === value).length,
    }))
  );
  function edit(task: Task | null = null): void {
    target = task;
    editing = true;
    actions.showMessage(null);
  }
  function saved(message: string): void {
    editing = false;
    checklist = false;
    projectAction = null;
    actions.showMessage(message);
  }
  function selectPresentation(value: string): void {
    presentation = value;
    try {
      localStorage.setItem(TASK_PRESENTATION_KEY, value);
    } catch {
      /* Optional device preference. */
    }
  }
  async function offerProject(loaded: boolean): Promise<void> {
    const action = requestedAction;
    if (!loaded || !action || !projectMissing) return;
    // CampFlow supplies the name for the new project; the selected Aktion survives a load error.
    await fetchCampflowEvents();
    if (requestedAction === action && projectMissing && !aufgabenStore.error)
      projectAction = action;
  }

  async function retryTasks(): Promise<void> {
    await offerProject(await loadTasks());
  }

  onMount(() => {
    try {
      const saved = localStorage.getItem(TASK_PRESENTATION_KEY);
      if (saved === 'liste' || saved === 'kanban') presentation = saved;
    } catch {
      /* Keep default. */
    }
    const params = new URLSearchParams(location.search);
    if (params.has('protokoll')) {
      location.replace(`/leitendenbereich/aufgaben/vorschlaege${location.search}`);
      return;
    }
    requestedAction = params.get('aktion');
    void visitTaskUsers();
    void visitTasks().then(async (loaded) => {
      await tick();
      if (location.hash.startsWith('#aufgabe-'))
        document.getElementById(location.hash.slice(1))?.scrollIntoView();
      await offerProject(loaded);
    });
  });
  let searchInput = $state<HTMLInputElement>();
</script>

<StaffPageHead href="/leitendenbereich/aufgaben">
  {#snippet actions()}
    {#if data}
      <Aktionsraster class="w-full">
        <ActionButton
          bind:element={addButton}
          data-focus-fallback
          variant="primary"
          class="col-span-2"
          onclick={() => edit()}
          disabled={busy}
        >
          Aufgabe anlegen
        </ActionButton>
        <ActionButton
          variant="secondary"
          onclick={() => (checklist = true)}
          disabled={busy || !data.projects.length || !data.templates.length}
        >
          Checkliste aus Vorlage
        </ActionButton>
        <PdfDownloadButton
          download={async () => {
            const shown = {
              tasks: visible,
              projects: data.projects,
              users: aufgabenStore.users,
              status: statusFilter,
              project: projectFilter,
              ownOnly,
              search: search.trim(),
            };
            await (await import('../../lib/aufgabenPdf')).downloadAufgabenPdf(shown);
          }}
          errorText="Das PDF der Aufgaben konnte nicht erstellt werden. Lade die Seite neu und versuche es noch einmal."
        />
      </Aktionsraster>
    {/if}
  {/snippet}
</StaffPageHead>
<StatusNotice message={actions.state.error ?? aufgabenStore.error} kind="error" popup />
{#if aufgabenStore.loading && !data}<p role="status">Aufgaben werden geladen …</p>{/if}
{#if aufgabenStore.error}<ReloadAction onclick={retryTasks} disabled={busy}>
    Neu laden
  </ReloadAction>{/if}
{#if data}
  {#if pending > 0}<a
      href="/leitendenbereich/aufgaben/vorschlaege"
      class="mb-3 inline-flex min-h-11 items-center gap-2 text-link"
    >
      <span
        class="rounded-full bg-[var(--color-warning-soft)] px-2 py-0.5 text-sm font-semibold text-warning"
      >
        {pending}
      </span>{pending === 1 ? 'Aufgabenvorschlag prüfen' : 'Aufgabenvorschläge prüfen'}
    </a>{/if}
  <div class="mb-3 flex flex-wrap gap-2 sm:gap-3">
    <FilterTabs
      variant="segmented"
      label="Darstellung"
      options={[
        { value: 'liste', label: 'Liste' },
        { value: 'kanban', label: 'Kanban' },
      ]}
      value={presentation}
      onselect={selectPresentation}
    />
    <FilterTabs
      label="Status"
      options={statusOptions}
      value={statusFilter}
      onselect={(value) => (statusFilter = value)}
      countNouns={['Aufgabe', 'Aufgaben']}
    />
  </div>
  <AufgabenFilter
    bind:projectFilter={() => projectFilter, (value) => (selectedProject = value)}
    bind:ownOnly
  />
  <FormField id="aufgaben-suche" label="Aufgaben suchen" class="mb-3 max-w-xl">
    {#snippet children(attrs)}
      <input
        {...attrs}
        type="search"
        class="form-input min-h-11"
        placeholder="Titel oder Beschreibung"
        bind:this={searchInput}
        bind:value={search}
      />
    {/snippet}
  </FormField>
  <FilterReset
    active={Boolean(
      projectMissing ||
      searchTerm ||
      projectFilter !== 'alle' ||
      ownOnly ||
      statusFilter !== 'offen'
    )}
    input={searchInput}
    count={visible.length}
    onreset={() => {
      search = '';
      selectedProject = 'alle';
      ownOnly = false;
      statusFilter = 'offen';
    }}
  />
  <AufgabenListe
    {visible}
    {presentation}
    view={statusFilter}
    emptyText={projectMissing
      ? 'Für diese Aktion ist noch kein Aufgabenprojekt verknüpft.'
      : searchTerm || projectFilter !== 'alle' || ownOnly
        ? 'Keine passenden Aufgaben.'
        : ''}
    {busy}
    onopen={edit}
    ontoggle={(task) => actions.taskAction(task, 'toggle')}
    onmenu={(task) => (menuTarget = task)}
  />
  <AufgabenNavigation />
{/if}
{#if editing}<AufgabenTaskDialog {target} onclose={() => (editing = false)} onsaved={saved} />{/if}
{#if checklist}<AufgabenChecklistDialog
    initialProjectId={projectFilter === 'alle' ? null : Number(projectFilter)}
    onclose={() => (checklist = false)}
    onsaved={saved}
  />{/if}
{#if projectAction !== null}<AufgabenProjectDialog
    initialCampflowId={projectAction}
    initialTitle={campflowEventsStore.data?.find((event) => event.id === projectAction)?.title ??
      ''}
    onclose={() => (projectAction = null)}
    onsaved={saved}
  />{/if}
<AufgabenAktionen {actions} bind:menuTarget onedit={edit} />
