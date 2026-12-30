<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { confirmAction } from '../../lib/confirm';
  import { guardUnsavedChanges } from '../../lib/unsavedChanges';
  import { fetchApi } from '../../lib/api';
  import { todayIso } from '../../lib/format';
  import { suggestedDate } from '../../lib/anwesenheit';
  import { anwesenheitOverview } from '../../lib/pflegeStore.svelte';
  import type {
    AnwesenheitMeeting,
    AnwesenheitOverview,
  } from '../../../../api/lib/anwesenheit-model';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import AnwesenheitTermin from './AnwesenheitTermin.svelte';
  import AnwesenheitVerlauf from './AnwesenheitVerlauf.svelte';
  import FormField from './FormField.svelte';

  type View = 'erfassen' | 'verlauf';

  // Kept across pages: a revisit shows the last loaded Termine at once while they load again
  const store = anwesenheitOverview.state;
  const overview = $derived(store.data);
  /** Whether the Termine were loaded on this visit; the ones of the last visit may be from an earlier day. */
  let current = $state(false);
  const today = $derived((current && overview?.today) || todayIso());
  let view = $state<View>('erfassen');
  /** The own Stufe, or the first one. */
  const ersteStufe = (data: AnwesenheitOverview): AnwesenheitOverview['stufen'][number] =>
    data.stufen.find((s) => data.ownStufen.includes(s.stufe)) ?? data.stufen[0];
  const anfangs = untrack(() => store.data && ersteStufe(store.data));
  let slug = $state(anfangs?.slug ?? '');
  let date = $state(anfangs ? suggestedDate(anfangs.weekday, todayIso()) : '');
  let dirty = $state(false);
  onMount(() => guardUnsavedChanges(() => dirty));
  async function mayChange(): Promise<boolean> {
    if (!dirty) return true;
    const discard = await confirmAction({
      title: 'Ungespeicherte Eingaben verwerfen?',
      message:
        'Die Notiz oder der Gastname ist noch nicht gespeichert. Möchtest du den Termin trotzdem wechseln?',
      confirmLabel: 'Eingaben verwerfen',
      cancelLabel: 'Weiter bearbeiten',
    });
    if (discard) dirty = false;
    return discard;
  }

  const selected = $derived(overview?.stufen.find((s) => s.slug === slug));
  const loaded = $derived(overview && selected ? { overview, selected } : null);

  /** Selects a Stufe once the Stufen are there. */
  function selectInitialStufe(): void {
    const data = store.data;
    if (slug || !data) return;
    void selectStufe(ersteStufe(data).slug);
  }

  async function loadOverview(options: { force: true } | { visit: true }): Promise<void> {
    selectInitialStufe();
    await anwesenheitOverview.load(options);
    current = store.error === null;
    // Nothing shown yet, or the Stufe shown from the last visit is gone. The date of a Termin
    // already shown stays, as attendance may already be recorded for it.
    if (!store.data?.stufen.some((s) => s.slug === slug)) {
      slug = '';
      selectInitialStufe();
    }
  }

  async function selectStufe(next: string): Promise<void> {
    if (next === slug || !(await mayChange())) return;
    slug = next;
    const stufe = overview?.stufen.find((s) => s.slug === next);
    date = suggestedDate(stufe?.weekday ?? '', today);
  }

  /** Loads the recorded Termine again; the ones loaded before stay visible on failure. */
  async function refreshOverview(): Promise<void> {
    try {
      store.data = await fetchApi<AnwesenheitOverview>('/intern/anwesenheit');
    } catch {
      // The statistics loaded before stay visible
    }
  }

  function updateMeeting(meeting: AnwesenheitMeeting): void {
    if (!overview) return;
    store.data = {
      ...overview,
      meetings: overview.meetings.map((previous) =>
        previous.stufe === meeting.stufe && previous.date === meeting.date ? meeting : previous
      ),
    };
  }

  /** Removes a deleted Termin at once, also if loading the Termine again fails. */
  function removeMeeting(stufe: string, date: string): void {
    if (overview) {
      store.data = {
        ...overview,
        meetings: overview.meetings.filter((m) => m.stufe !== stufe || m.date !== date),
      };
    }
    void refreshOverview();
  }

  /** Shows a view; the statistics are loaded again, as the Termin may have changed. */
  async function showView(next: View): Promise<void> {
    if (next === view || !(await mayChange())) return;
    view = next;
    if (next === 'verlauf') await refreshOverview();
  }

  async function changeDate(value: string): Promise<void> {
    if (!overview || !value || value === date || value > today || !(await mayChange())) return;
    date = value;
  }

  onMount(() => {
    void loadOverview({ visit: true });
  });
</script>

<LoadState
  data={loaded}
  loading={store.loading || (store.data !== null && !loaded)}
  error={store.error}
  loadingText="Wird geladen …"
  onretry={() => void loadOverview({ force: true })}
>
  {#snippet skeleton()}
    <p aria-hidden="true" class="text-sm text-neutral-700">Wird geladen …</p>
  {/snippet}
  {#snippet children({ overview, selected })}
    <div class="space-y-6">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p aria-hidden="true" class="text-sm font-semibold text-neutral-700">Stufe</p>
          <FilterTabs
            label="Stufe"
            options={overview.stufen.map((s) => ({ value: s.slug, label: s.stufe }))}
            value={slug}
            onselect={selectStufe}
          />
        </div>
        <div>
          <p aria-hidden="true" class="text-sm font-semibold text-neutral-700">Ansicht</p>
          <FilterTabs
            label="Ansicht"
            variant="segmented"
            options={[
              { value: 'erfassen', label: 'Erfassen' },
              { value: 'verlauf', label: 'Verlauf & Statistik' },
            ]}
            value={view}
            onselect={showView}
          />
        </div>
      </div>

      {#if view === 'erfassen'}
        <div class="flex flex-wrap items-end gap-4">
          <FormField
            id="anwesenheit-datum"
            label="Datum"
            hint={selected.weekday
              ? `Gruppenstunde: ${selected.weekday} ${selected.time}`.trim()
              : undefined}
          >
            {#snippet children(attrs)}
              <input
                {...attrs}
                type="date"
                class="form-input"
                max={today}
                value={date}
                onchange={async (event) => {
                  const input = event.currentTarget;
                  await changeDate(input.value);
                  input.value = date;
                }}
              />
            {/snippet}
          </FormField>
        </div>

        <AnwesenheitTermin
          stufe={selected.stufe}
          slug={selected.slug}
          {date}
          ondirty={(value) => (dirty = value)}
        />
      {:else}
        {#key selected.slug}
          <AnwesenheitVerlauf
            stufe={selected.stufe}
            slug={selected.slug}
            meetings={overview.meetings}
            onload={updateMeeting}
            onselect={(selectedDate) => {
              changeDate(selectedDate);
              view = 'erfassen';
            }}
            ondelete={(deleted) => removeMeeting(selected.stufe, deleted)}
          />
        {/key}
      {/if}
    </div>
  {/snippet}
</LoadState>
