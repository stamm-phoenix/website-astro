<script lang="ts">
  import ReloadAction from './ui/ReloadAction.svelte';
  import FilterTabs from './ui/FilterTabs.svelte';
  import ActionButton from './ui/ActionButton.svelte';
  import LoadState from './ui/LoadState.svelte';
  import { onMount } from 'svelte';
  import { campflowEventsStore, fetchCampflowEvents } from '../lib/campflowStore.svelte';
  import { localDate } from '../lib/dateUtils';
  import { buildAktionRows } from '../lib/aktionRows';
  import { isAktion } from '../lib/aktionArt';
  import { aktionenPflege } from '../lib/pflegeStore.svelte';
  import type { AktionRow as Row, AktionTarget } from '../lib/types/aktionen';
  import type { StaffAktion } from '../../../api/lib/aktionen-model';
  import AktionDialog from './pflege/AktionDialog.svelte';
  import StatusNotice from './pflege/StatusNotice.svelte';
  import InfoHint from './ui/InfoHint.svelte';
  import MonthGrid from './MonthGrid.svelte';
  import AktionenPruefen from './aktionen/AktionenPruefen.svelte';
  import AktionZeile from './aktionen/AktionZeile.svelte';

  type View = 'liste' | 'monat';
  /** Real Aktionen, or the events that only use CampFlow for orders and registrations. */
  type Art = 'aktionen' | 'sonstiges';

  const ALL = 'alle';
  const today = localDate();
  const currentYear = today.slice(0, 4);
  const currentMonth = today.slice(0, 7);
  const calendar = aktionenPflege.state;

  let view = $state<View>('liste');
  let art = $state<Art>('aktionen');
  /** Month of the grid view as `YYYY-MM`. */
  let month = $state(currentMonth);
  let year = $state(currentYear);
  let folder = $state(ALL);
  let search = $state('');
  let target = $state<AktionTarget | null>(null);
  let message = $state<string | null>(null);

  const monthFormatter = new Intl.DateTimeFormat('de-DE', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  function rowYear(row: Row): string | null {
    return (row.start ?? row.end)?.slice(0, 4) ?? null;
  }

  function isPast(row: Row): boolean {
    const end = row.end ?? row.start;
    return end !== null && end < today;
  }

  function isLeitendeOnly(entry: StaffAktion): boolean {
    return entry.stufen.length === 1 && entry.stufen[0] === 'Leitende';
  }

  /** Bar colours of the month grid, explained by its legend. */
  function barClass(row: Row): string {
    if (isSonstiges(row))
      return 'bg-[var(--color-brand-100)] text-brand-900 border-[var(--color-brand-300)]';
    if (row.entry && isLeitendeOnly(row.entry))
      return 'bg-[var(--color-neutral-200)] text-neutral-800 border-[var(--color-neutral-700)]/40';
    if (row.entry && row.event) return 'bg-success-soft text-success border-success';
    if (row.entry) return 'bg-surface text-brand-900 border-brand-900';
    return 'bg-[var(--color-brand-100)] text-brand-900 border-[var(--color-brand-300)]';
  }

  const events = $derived(campflowEventsStore.data ?? []);
  const loaded = $derived(campflowEventsStore.data !== null || calendar.data !== null);

  // Without CampFlow data linked entries cannot be matched; show them on their own meanwhile
  const rows = $derived(
    buildAktionRows(events, calendar.data?.items ?? [], campflowEventsStore.data !== null)
  );

  /** Whether the row is an event that is no real Aktion, e.g. an order of jumpers. */
  function isSonstiges(row: Row): boolean {
    return row.event !== null && !isAktion(row.event);
  }

  /** Aktionen in CampFlow not yet in the calendar; existing entries can be linked to them. */
  const linkable = $derived(
    rows.flatMap((r) => (r.event && !r.entry && isAktion(r.event) ? [r.event] : []))
  );
  /** Calendar entries without CampFlow event, e.g. planned before the event was created. */
  const adoptable = $derived(
    campflowEventsStore.data
      ? rows.flatMap((r) => (!r.event && r.entry ? [r.entry] : r.vermutet ? [r.vermutet] : []))
      : []
  );

  /** Events that are no Aktion are not published; an entry from before can still be removed. */
  function canOpen(row: Row): boolean {
    return (
      !!calendar.data &&
      !!(row.event || !row.entry?.campflowId || campflowEventsStore.data) &&
      !!(row.entry || !isSonstiges(row))
    );
  }

  const years = $derived(
    [...new Set([currentYear, ...rows.map(rowYear).filter((y): y is string => y !== null)])]
      .sort()
      .reverse()
  );

  const folders = $derived(
    Object.values(
      Object.fromEntries(
        events.flatMap((e) => (e.collection ? [[e.collection.id, e.collection] as const] : []))
      )
    ).sort((a, b) => a.name.localeCompare(b.name, 'de'))
  );

  const sonstigeCount = $derived(rows.filter(isSonstiges).length);

  /** Rows matching kind, folder and search; the year only applies to the list. */
  const filtered = $derived.by(() => {
    const query = search.trim().toLowerCase();
    return rows
      .filter((r) => isSonstiges(r) === (art === 'sonstiges'))
      .filter((r) => folder === ALL || r.event?.collection?.id === folder)
      .filter((r) => !query || r.title.toLowerCase().includes(query));
  });

  /** January to December; rows without date come last. */
  const visible = $derived(
    filtered
      .filter((r) => year === ALL || rowYear(r) === year)
      .sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999'))
  );

  /** Rows grouped by the month they start in; rows without date come last. */
  const groups = $derived.by(() => {
    const result: { label: string; rows: Row[] }[] = [];
    for (const row of visible) {
      const label = row.start
        ? monthFormatter.format(new Date(`${row.start.slice(0, 7)}-01T00:00:00Z`))
        : 'Ohne Datum';
      const group = result.at(-1);
      if (group && group.label === label) group.rows.push(row);
      else result.push({ label, rows: [row] });
    }
    return result;
  });

  onMount(() => {
    const params = new URLSearchParams(window.location.search);
    const param = params.get('jahr');
    if (param && (param === ALL || /^\d{4}$/.test(param))) year = param;
    const monthParam = params.get('monat');
    if (params.get('art') === 'sonstiges') art = 'sonstiges';
    if (params.get('ansicht') === 'monat') {
      view = 'monat';
      if (monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)) month = monthParam;
    }
    fetchCampflowEvents();
    aktionenPflege.load();
  });

  /** Keeps year, view and month in the address, so reloads and shared links show the same. */
  function updateUrl(): void {
    const url = new URL(window.location.href);
    if (year === currentYear) url.searchParams.delete('jahr');
    else url.searchParams.set('jahr', year);
    if (view === 'monat') url.searchParams.set('ansicht', 'monat');
    else url.searchParams.delete('ansicht');
    if (view === 'monat' && month !== currentMonth) url.searchParams.set('monat', month);
    else url.searchParams.delete('monat');
    if (art === 'sonstiges') url.searchParams.set('art', 'sonstiges');
    else url.searchParams.delete('art');
    history.replaceState(history.state, '', url);
  }

  function selectArt(value: Art): void {
    art = value;
    updateUrl();
  }

  function selectYear(value: string): void {
    year = value;
    updateUrl();
  }

  function selectView(value: View): void {
    if (value === 'monat' && view !== 'monat') {
      // Start in the selected year: its current month, or January of another year
      month = year === ALL || year === currentYear ? currentMonth : `${year}-01`;
    }
    view = value;
    updateUrl();
  }

  function selectMonth(value: string): void {
    month = value;
    // Back in the list, show the year browsed to in the grid
    if (year !== ALL) year = value.slice(0, 4);
    updateUrl();
  }

  function reload(): void {
    fetchCampflowEvents({ force: true });
    aktionenPflege.load({ force: true });
  }

  async function saved(text: string): Promise<void> {
    message = text;
    target = null;
    await aktionenPflege.load({ force: true });
  }
</script>

<!-- Once one source has loaded, the notices below name the one that failed -->
<LoadState
  data={loaded ? rows : null}
  loading={campflowEventsStore.loading || calendar.loading}
  error={loaded ? null : (campflowEventsStore.error ?? calendar.error)}
  loadingText="Aktionen werden geladen …"
  onretry={reload}
>
  {#snippet skeleton()}
    <div class="surface min-h-[65dvh] p-6">
      <div class="skeleton-element h-6 w-56 rounded"></div>
      <div class="skeleton-element mt-4 h-4 w-72 rounded"></div>
      <div class="skeleton-element mt-2 h-4 w-64 rounded"></div>
    </div>
  {/snippet}
  <div class="space-y-6">
    <div class="flex flex-wrap items-center gap-2">
      <FilterTabs
        label="Ansicht"
        variant="segmented"
        options={[
          { value: 'liste', label: 'Liste' },
          { value: 'monat', label: 'Monat' },
        ]}
        value={view}
        onselect={selectView}
      />
      <ReloadAction
        type="button"
        class="ml-auto"
        disabled={campflowEventsStore.loading || calendar.loading}
        onclick={reload}
      >
        Neu laden
      </ReloadAction>
      <ActionButton
        variant="primary"
        type="button"
        disabled={!calendar.data}
        onclick={() => (target = { event: null, entry: null })}
      >
        Aktion anlegen
      </ActionButton>
    </div>

    <StatusNotice {message} popup />
    <AktionenPruefen {events} />

    {#each [{ error: campflowEventsStore.error, label: 'Die Aktionen aus CampFlow' }, { error: calendar.error, label: 'Der öffentliche Kalender' }] as problem (problem.label)}
      {#if problem.error}
        <div role="alert" class="surface border-l-4! border-l-danger! p-5">
          <p class="text-sm text-neutral-700">
            {problem.label} konnte nicht geladen werden: {problem.error}
          </p>
          <ActionButton
            variant="secondary"
            type="button"
            class="mt-3"
            disabled={campflowEventsStore.loading || calendar.loading}
            onclick={reload}
          >
            Erneut versuchen
          </ActionButton>
        </div>
      {/if}
    {/each}

    {#if sonstigeCount > 0 || art === 'sonstiges'}
      <div class="flex flex-wrap items-center gap-x-2">
        <FilterTabs
          label="Art"
          options={[
            { value: 'aktionen', label: 'Aktionen', count: rows.length - sonstigeCount },
            { value: 'sonstiges', label: 'Bestellungen und Sonstiges', count: sonstigeCount },
          ]}
          value={art}
          onselect={selectArt}
        />
        <InfoHint
          label="Bestellungen und Sonstiges"
          text="CampFlow-Einträge nur für Anmeldung und Bezahlung, z. B. Bestellungen von Pullis. Sie stehen nicht im öffentlichen Kalender. Ob ein Eintrag eine Aktion ist, stellst du bei der Aktion selbst ein."
        />
      </div>
    {/if}

    <form
      class="surface flex flex-col gap-4 p-4 sm:flex-row sm:items-end"
      role="search"
      aria-label="Aktionen filtern"
      onsubmit={(event) => event.preventDefault()}
    >
      {#if view === 'liste'}<label class="block text-sm">
          <span class="font-semibold text-neutral-700">Jahr</span>
          <select
            value={year}
            onchange={(event) => selectYear(event.currentTarget.value)}
            class="form-input mt-1"
          >
            {#each years as option (option)}
              <option value={option}>{option}</option>
            {/each}
            <option value={ALL}>Alle Jahre</option>
          </select>
        </label>{/if}

      {#if folders.length > 0}
        <label class="block text-sm">
          <span class="font-semibold text-neutral-700">Ordner</span>
          <select bind:value={folder} class="form-input mt-1">
            <option value={ALL}>Alle Ordner</option>
            {#each folders as option (option.id)}
              <option value={option.id}>{option.name}</option>
            {/each}
          </select>
        </label>
      {/if}

      <label class="block text-sm sm:flex-1">
        <span class="font-semibold text-neutral-700">Suche</span>
        <input type="search" bind:value={search} placeholder="Suchen …" class="form-input mt-1" />
      </label>
    </form>

    {#if view === 'monat'}
      <MonthGrid rows={filtered} {month} onmonth={selectMonth} {card} {barClass} {legend} />
    {:else}
      <p class="text-sm text-neutral-700" aria-live="polite">
        {visible.length}
        {art === 'sonstiges'
          ? visible.length === 1
            ? 'Eintrag'
            : 'Einträge'
          : visible.length === 1
            ? 'Aktion'
            : 'Aktionen'}
        {year === ALL ? 'insgesamt' : `in ${year}`}
      </p>

      {#if visible.length === 0}
        <p class="surface p-6 text-sm text-neutral-700">
          {art === 'sonstiges'
            ? 'Keine Bestellungen oder sonstigen Einträge für diese Auswahl.'
            : 'Keine Aktionen für diese Auswahl.'}
        </p>
      {:else}
        {#each groups as group (group.label)}
          <section aria-label={group.label}>
            <h2
              class="mb-3 flex items-center gap-2 font-serif text-lg font-semibold text-brand-900"
            >
              <span class="size-1.5 rounded-sm bg-[var(--color-accent-500)]" aria-hidden="true"
              ></span>
              {group.label}
            </h2>
            <ul class="divide-y divide-neutral-200 border-y border-neutral-200">
              {#each group.rows as row (row.key)}
                {@render card(row)}
              {/each}
            </ul>
          </section>
        {/each}
      {/if}
    {/if}
  </div>
</LoadState>

{#snippet legend()}
  <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-700" aria-label="Legende">
    <li class="flex items-center gap-1.5">
      <span
        class="inline-block size-3 shrink-0 rounded-sm border border-success bg-success-soft"
        aria-hidden="true"
      ></span>
      Öffentlich im Kalender
    </li>
    <li class="flex items-center gap-1.5">
      <span
        class="inline-block size-3 shrink-0 rounded-sm border border-brand-900 bg-surface"
        aria-hidden="true"
      ></span>
      Öffentlich · ohne CampFlow
    </li>
    <li class="flex items-center gap-1.5">
      <span
        class="inline-block size-3 shrink-0 rounded-sm border border-[var(--color-brand-300)] bg-[var(--color-brand-100)]"
        aria-hidden="true"
      ></span>
      Nur in CampFlow
    </li>
    <li class="flex items-center gap-1.5">
      <span
        class="inline-block size-3 shrink-0 rounded-sm border border-[var(--color-neutral-700)]/40 bg-[var(--color-neutral-200)]"
        aria-hidden="true"
      ></span>
      Leitenden-Kalender
    </li>
  </ul>
{/snippet}

{#snippet card(row: Row)}
  <AktionZeile
    {row}
    sonstiges={isSonstiges(row)}
    nurLeitende={!!row.entry && isLeitendeOnly(row.entry)}
    campflowGeladen={campflowEventsStore.data !== null}
    past={isPast(row)}
    canOpen={canOpen(row)}
    busy={calendar.loading}
    onopen={(next) => (target = next)}
  />
{/snippet}

{#if target}
  {#key target}
    <AktionDialog
      {target}
      stufen={calendar.data?.stufen ?? []}
      {linkable}
      {adoptable}
      onsaved={saved}
      onclose={() => (target = null)}
    />
  {/key}
{/if}
