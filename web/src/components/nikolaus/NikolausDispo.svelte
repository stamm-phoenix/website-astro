<script lang="ts">
  import { fetchNikolausStatus, nikolausStatusStore } from '../../lib/nikolausStatusStore.svelte';
  import StaffPageHead from '../StaffPageHead.svelte';
  import { createRoutePaths } from '../../lib/routePaths.svelte';
  import DispoTeamColumn from './DispoTeamColumn.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import PlanToolbar from './PlanToolbar.svelte';

  import { createPlanEditor } from '../../lib/planEditor.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import { errorMessage, sendApi } from '../../lib/api';
  import { confirmAction } from '../../lib/confirm';
  import { dateToLocalParts } from '../../lib/nikolausConfig';
  import type { NikolausConfig } from '../../lib/nikolausConfig';
  import {
    fetchNikolausSettings,
    nikolausSettingsStore,
  } from '../../lib/nikolausSettingsStore.svelte';
  import { blockedTeams } from '../../../../api/lib/nikolaus-dispo-teams';
  import { withBaked } from '../../lib/storeView';
  import {
    drivesToNext,
    evaluateDispo,
    minutesToTime,
    moveStop,
    solveDispo,
  } from '../../lib/nikolausDispo';
  import type { DispoAssignment } from '../../lib/nikolausDispo';
  import { fetchNikolausDispo, nikolausDispoStore } from '../../lib/nikolausDispoStore.svelte';
  import { formatShortDate } from '../../lib/nikolausAdmin';
  import type {
    StaffNikolausDispoData,
    StaffNikolausDispoSaved,
  } from '../../lib/types/nikolausStaff';
  import {
    toProblem,
    blockedHints,
    releaseBlockedPins,
    restoreDispoDraft,
    tagConflicts,
  } from '../../lib/nikolausDispoPlan';

  import NikolausDispoMap from './NikolausDispoMap.svelte';
  import type { DispoMapRoute } from './NikolausDispoMap.svelte';
  import DispoMapView from './DispoMapView.svelte';
  import { dispoMapTeam, teamKmLabel } from '../../lib/nikolausDispoMap';
  import type { DispoMapTeam } from '../../lib/nikolausDispoMap';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import DayLockSwitch from './DayLockSwitch.svelte';
  import { relabel } from '../../lib/nikolausTeamName';

  interface Props {
    /** Settings baked into the page; refreshed from the API. */
    config: NikolausConfig;
  }
  let { config }: Props = $props();

  onMount(() => {
    void fetchNikolausStatus();
  });
  const settings = $derived(withBaked(nikolausSettingsStore, config).data ?? config);
  const base = $derived(settings.area.base);
  const dates = $derived(settings.days.map((d) => d.date).sort());

  let date = $state('');
  let assignment = $state<DispoAssignment>({});
  /** Team assignments set by hand (booking ID → team); kept when recalculating. */
  let fixed = $state<Record<string, string>>({});
  let dirty = $state(false);
  let calculating = $state(false);
  /** Hints about changes since the Dispo was saved. */
  let changes = $state<string[]>([]);

  type View = 'liste' | 'karte';
  let view = $state<View>(
    new URLSearchParams(window.location.search).get('ansicht') === 'karte' ? 'karte' : 'liste'
  );
  /** Visit the map shows first when switching from the list. */
  let mapFocus = $state<string | null>(null);

  const editor = createPlanEditor({
    dirty: () => dirty,
    field: 'entries',
    conflictMessage:
      'Die Dispo wurde inzwischen von jemand anderem geändert. Bitte neu laden – deine Änderungen gehen dabei verloren.',
    saveError:
      'Die Dispo wurde nicht gespeichert. Dein Entwurf ist noch da. Tippe noch einmal auf „Speichern“.',
  });

  const data = $derived(nikolausDispoStore.data?.date === date ? nikolausDispoStore.data : null);
  /** The day is planned: the Dispo is shown, but only checking off changes it. */
  const locked = $derived(!!data?.lock);
  const stopsById = $derived(new Map((data?.stops ?? []).map((stop) => [stop.id, stop])));
  const teamColor = $derived(new Map((data?.teams ?? []).map((t) => [t.name, t.color])));

  const problem = $derived(data ? toProblem(data) : null);
  const plan = $derived(problem ? evaluateDispo(problem, assignment) : null);
  const blocked = $derived(data && problem ? blockedHints(data, problem, assignment) : []);

  const totals = $derived.by(() => {
    const stops = plan?.routes.flatMap((route) => route.stops) ?? [];
    return {
      drive: Math.round(plan?.routes.reduce((sum, route) => sum + route.driveMinutes, 0) ?? 0),
      lateAfterSlot: stops.filter((stop) => stop.lateAfterSlot > 0).length,
    };
  });

  const routePaths = createRoutePaths(() => ({ date: data?.date, assignment }));

  const mapRoutes = $derived.by((): DispoMapRoute[] =>
    (plan?.routes ?? []).map((route) => ({
      team: route.team,
      color: teamColor.get(route.team) ?? '#003056',
      path: routePaths.path(date, route.team, assignment[route.team]),
      stops: route.stops.flatMap((planned) => {
        const booking = stopsById.get(planned.id);
        return booking?.location
          ? [
              {
                lat: booking.location.lat,
                lon: booking.location.lon,
                label: `${minutesToTime(planned.start)} Familie ${booking.familyName}`,
              },
            ]
          : [];
      }),
    }))
  );

  const mapTeams = $derived.by((): DispoMapTeam[] => {
    if (!plan || !data) return [];
    const travelIndex = new Map(data.stops.map((stop, i) => [stop.id, i + 1]));
    const visited = new Set(data.rows.filter((row) => row.visited).map((row) => row.bookingId));
    return plan.routes.map((route) =>
      dispoMapTeam({
        route,
        color: teamColor.get(route.team) ?? '#003056',
        base,
        stopsById,
        travelIndex,
        travel: data.travel,
        path: routePaths.path(date, route.team, assignment[route.team]),
        fixed,
        visited,
        conflicts: (booking, team) => tagConflicts(data, booking, team),
      })
    );
  });

  function selectView(next: View): void {
    view = next;
    // A visit from „Auf der Karte zeigen“ is shown once, not again on the next switch
    mapFocus = null;
    const url = new URL(window.location.href);
    if (next === 'karte') url.searchParams.set('ansicht', 'karte');
    else url.searchParams.delete('ansicht');
    history.replaceState(history.state, '', url);
  }

  /** Switches to the list and brings the visit into view. */
  async function showInList(id: string): Promise<void> {
    selectView('liste');
    await tick();
    const element = document.getElementById(`dispo-stop-${id}`);
    if (!element) return;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    element.classList.add('is-flashing');
    setTimeout(() => element.classList.remove('is-flashing'), 2000);
    // Checked-off visits have no team choice; then the next control, or the entry itself
    const target = element.querySelector<HTMLElement>('select, button') ?? element;
    if (target === element) element.tabIndex = -1;
    target.focus({ preventScroll: true });
  }

  async function showOnMap(id: string): Promise<void> {
    selectView('karte');
    mapFocus = id;
    window.scrollTo({ top: 0 });
    // The pressed button is hidden with the list; keep the keyboard at the same visit
    await tick();
    document
      .querySelector<HTMLElement>(`#dispo-map-item-${CSS.escape(id)} button`)
      ?.focus({ preventScroll: true });
  }

  /** Builds the working state from the loaded data: the saved Dispo or a new suggestion. */
  function initFrom(source: StaffNikolausDispoData): void {
    const target = toProblem(source);
    changes = [];
    editor.state.conflict = false;

    if (source.rows.length === 0) {
      fixed = {};
      assignment = solveDispo(target);
      dirty = source.stops.length > 0 && !source.lock;
      editor.state.notice = dirty
        ? { text: 'Vorschlag berechnet – noch nicht gespeichert.', kind: 'warning' }
        : null;
      return;
    }

    const restored = restoreDispoDraft(source);
    assignment = restored.assignment;
    fixed = restored.fixed;
    changes = restored.changes;
    // A locked day cannot be saved; its hints only say what changed
    dirty = changes.length > 0 && !source.lock;
  }

  /** Set when only the team names of the loaded data changed: the draft stays as it is. */
  let keepDraft = false;

  $effect(() => {
    if (data) {
      const current = data;
      untrack(() => {
        if (keepDraft) {
          keepDraft = false;
          return;
        }
        initFrom(current);
      });
    }
  });

  onMount(() => {
    const param = new URLSearchParams(window.location.search).get('tag');
    const choose = (): void => {
      const today = dateToLocalParts(new Date()).date;
      const next =
        (param && dates.includes(param) ? param : dates.find((d) => d >= today)) ?? dates[0] ?? '';
      if (next === date) return;
      date = next;
      dirty = false;
      editor.state.notice = null;
      if (date) void fetchNikolausDispo(date);
    };
    choose();
    const chosen = date;
    // The days may have changed since the page was built
    void fetchNikolausSettings().then(() => {
      // Choose again unless someone picked a day or worked on it meanwhile: a day added after
      // the build may be the one of the link or the next one
      if ((date === chosen && !edited) || !dates.includes(date)) choose();
    });
  });

  async function selectDate(next: string): Promise<void> {
    if (next === date) return;
    if (
      dirty &&
      !(await confirmAction({
        title: 'Tag wechseln?',
        message: 'Die Änderungen an der Dispo sind noch nicht gespeichert. Trotzdem wechseln?',
        confirmLabel: 'Änderungen verwerfen',
      }))
    ) {
      return;
    }
    date = next;
    dirty = false;
    editor.state.notice = null;
    const url = new URL(window.location.href);
    url.searchParams.set('tag', next);
    history.replaceState(history.state, '', url);
    void fetchNikolausDispo(next);
  }

  async function reload(): Promise<void> {
    if (
      !(await editor.confirmReload(
        'Die Änderungen an der Dispo sind noch nicht gespeichert. Trotzdem neu laden?'
      ))
    )
      return;
    dirty = false;
    void fetchNikolausDispo(date);
  }

  /**
   * Set once someone works on the Dispo. A proposal calculated on loading also counts as unsaved,
   * but only work by hand keeps the page from switching to the day of the link.
   */
  let edited = false;

  function recalculate(): void {
    if (!problem || !data || locked) return;
    edited = true;
    // Tags beat a held team: such a family moves to a team it may go to
    const released = releaseBlockedPins(data, problem, $state.snapshot(fixed));
    fixed = released.fixed;
    changes = [...changes, ...released.hints];
    const target = { ...problem, fixed: released.fixed };
    calculating = true;
    // Let the browser show the busy state before the calculation blocks it for a moment
    setTimeout(() => {
      assignment = solveDispo(target);
      calculating = false;
      dirty = true;
      editor.state.notice = { text: 'Neu berechnet – noch nicht gespeichert.', kind: 'warning' };
    }, 30);
  }

  function changeTeam(id: string, team: string): void {
    if (!problem || locked) return;
    edited = true;
    assignment = moveStop(problem, $state.snapshot(assignment), id, team);
    fixed = { ...fixed, [id]: team };
    dirty = true;
    editor.state.notice = null;
  }

  function toggleFixed(id: string, team: string): void {
    if (locked) return;
    edited = true;
    const next = { ...fixed };
    if (next[id]) delete next[id];
    else next[id] = team;
    fixed = next;
    dirty = true;
  }

  let exporting = $state(false);
  const PDF_ERROR = 'Das PDF konnte nicht erstellt werden. Bitte noch einmal versuchen.';

  /** The Dispo of the day as shown, as a PDF with one page per team. */
  async function exportPdf(): Promise<void> {
    if (!plan || !data) return;
    if (
      dirty &&
      !(await confirmAction({
        title: 'Ungespeicherten Stand exportieren?',
        message:
          'Die Dispo ist noch nicht gespeichert. Das PDF zeigt den Entwurf, wie er gerade hier steht.',
        confirmLabel: 'Trotzdem exportieren',
        tone: 'neutral',
      }))
    ) {
      return;
    }
    exporting = true;
    // The plan as it is on the click, also if someone changes it while the PDF loads
    const shown = { data, plan, date, draft: dirty, baseName: base.name };
    const km = new Map(mapTeams.map((team) => [team.name, teamKmLabel(team)]));
    try {
      const { dispoPdfTeams, downloadDispoPdf } = await import('../../lib/nikolausDispoPdf');
      await downloadDispoPdf({
        dayLabel: formatShortDate(shown.date),
        draft: shown.draft,
        estimated: shown.data.travelSource !== 'route',
        teams: dispoPdfTeams({
          data: shown.data,
          plan: shown.plan,
          baseName: shown.baseName,
          km: (team) => km.get(team) ?? null,
        }),
        fileName: `nikolaus-dispo-${shown.date}.pdf`,
      });
      editor.state.notice = shown.draft
        ? { text: 'PDF heruntergeladen. Die Dispo ist noch nicht gespeichert.', kind: 'warning' }
        : { text: 'PDF heruntergeladen.', kind: 'success' };
    } catch (error) {
      editor.state.notice = { text: errorMessage(error, PDF_ERROR), kind: 'error' };
    } finally {
      exporting = false;
    }
  }

  async function save(): Promise<void> {
    if (!plan || !data) return;
    // Saved for the route view, so it shows the drives of this very plan; only real driving
    // times between found addresses, an estimate stays empty there
    const located = new Set(data.stops.filter((stop) => stop.location).map((stop) => stop.id));
    const routed = (from: string, to: string): boolean =>
      data.travelSource === 'route' && located.has(from) && located.has(to);
    const entries = plan.routes.flatMap((route) => {
      const drives = drivesToNext(route, routed);
      return route.stops.map((stop, i) => ({
        bookingId: stop.id,
        team: route.team,
        order: i + 1,
        plannedArrival: minutesToTime(stop.start),
        fixed: fixed[stop.id] === route.team,
        driveToNext: drives[i],
      }));
    });
    await editor.save(async () => {
      const saved = await sendApi<StaffNikolausDispoSaved>(
        'PUT',
        `/intern/pflege/nikolaus-dispo?date=${encodeURIComponent(date)}`,
        {
          version: data.version,
          entries,
          // The check-offs this plan is built on; the server refuses it if they changed
          done: data.rows
            .filter((row) => row.visited && stopsById.has(row.bookingId))
            .map((row) => ({ bookingId: row.bookingId, checkedOffAt: row.checkedOffAt ?? '' })),
        }
      );
      nikolausDispoStore.data = { ...data, rows: saved.rows, version: saved.version };
    }, 'Dispo gespeichert.');
  }
</script>

<StaffPageHead href="/leitendenbereich/nikolaus-dispo">
  {#snippet actions()}
    <PlanToolbar
      loadedAt={nikolausDispoStore.loadedAt}
      loading={nikolausDispoStore.loading}
      saveDisabled={!data ||
        !dirty ||
        locked ||
        editor.state.saving ||
        editor.state.conflict ||
        calculating}
      saving={editor.state.saving}
      info={[
        'Verteilt die Termine neu auf die Teams, mit möglichst wenig Fahrzeit, ohne Verspätungen und mit ähnlich viel Arbeit für jedes Team.',
        'Passt ein Merkmal der Familie nicht zu jemandem im Team, bekommt dieses Team den Termin nie – auch wenn die Route dadurch länger wird.',
        'Festgehaltene Termine bleiben bei ihrem Team, außer ein Merkmal passt dort nicht.',
        'Abgehakte Besuche bleiben, wo sie sind. Die übrigen Termine eines Teams plant die Dispo ab dem letzten Abhaken.',
      ]}
      onrecalculate={recalculate}
      onreload={reload}
      onsave={save}
      recalculateDisabled={!data || calculating || locked}
      {calculating}
      class="items-center"
    >
      <ActionButton
        variant="secondary"
        type="button"
        disabled={!plan || exporting}
        onclick={() => void exportPdf()}
      >
        {exporting ? 'Erstellt PDF …' : 'PDF herunterladen'}
      </ActionButton>
    </PlanToolbar>
  {/snippet}
</StaffPageHead>
<div class="space-y-6">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <FilterTabs
      label="Tag wählen"
      options={dates.map((date) => ({ value: date, label: formatShortDate(date) }))}
      value={date}
      onselect={selectDate}
      class="border-b border-neutral-200"
    />
    <FilterTabs
      label="Ansicht"
      variant="segmented"
      options={[
        { value: 'liste', label: 'Liste' },
        { value: 'karte', label: 'Karte' },
      ]}
      value={view}
      onselect={selectView}
    />
  </div>

  <!-- Takes room only while a notice is shown; the live region stays for screen readers -->
  <div class="mb-0! has-[p]:mb-6!">
    <StatusNotice
      message={editor.state.notice?.text ?? null}
      kind={editor.state.notice?.kind}
      popup
    />
  </div>

  <LoadState
    {data}
    loading={nikolausDispoStore.loading}
    error={nikolausDispoStore.error}
    loadingText="Dispo wird geladen …"
    onretry={nikolausStatusStore.data?.staffActive === false ? undefined : () => void reload()}
  >
    {#snippet skeleton()}
      <div class="surface p-6">
        <div class="skeleton-element h-6 w-56 rounded"></div>
        <div class="skeleton-element mt-4 h-4 w-72 rounded"></div>
      </div>
    {/snippet}
    {#snippet children(data)}
      {#if data.rows.length > 0 || data.lock}
        <DayLockSwitch
          {date}
          lock={data.lock ?? null}
          {dirty}
          version={data.version}
          pendingCount={data.pendingCount}
          onchange={(lock) => {
            // Locking drops a draft: the page shows the saved Dispo again, as it is now
            dirty = false;
            editor.state.notice = null;
            nikolausDispoStore.data = { ...data, lock };
            void fetchNikolausDispo(date);
          }}
        />
      {/if}
      {#if plan}
        <section aria-labelledby="dispo-summary-heading" class="text-sm text-neutral-800">
          <h2 id="dispo-summary-heading" class="sr-only">Überblick</h2>
          <p>
            <strong>{data.stops.length}</strong>
            {data.stops.length === 1 ? 'bestätigter Termin' : 'bestätigte Termine'} ·
            <strong>{data.teams.length}</strong>
            {data.teams.length === 1 ? 'Team' : 'Teams'} · Fahrzeit gesamt ca.
            <strong>{totals.drive} Min</strong>
            {#if totals.lateAfterSlot > 0}
              · <a
                class="text-danger inline-flex min-h-11 items-center font-semibold underline"
                href="#dispo-stop-{plan?.routes
                  .flatMap((route) => route.stops)
                  .find((stop) => stop.lateAfterSlot > 0)?.id}"
                onclick={(event) => {
                  // The list is hidden behind the map, so switch to it first
                  if (view !== 'karte') return;
                  event.preventDefault();
                  const late = plan?.routes
                    .flatMap((route) => route.stops)
                    .find((stop) => stop.lateAfterSlot > 0);
                  if (late) void showInList(late.id);
                }}
              >
                {totals.lateAfterSlot} nach Ende des gebuchten Termins – Besuche ansehen
              </a>
            {/if}
            {#if dirty}· <span class="font-semibold text-warning">nicht gespeichert</span>{/if}
            <InfoHint
              label="Fahrzeit und Besuchsdauer"
              text="Pro Besuch {data.baseVisitMinutes} Min plus {data.minutesPerChild} Min je Kind, höchstens {data.maxVisitMinutes} Min. Bleiben vor einem Besuch keine {data.bufferMinutes} Min Luft, bekommt ihn lieber ein Team, das Zeit hat."
              class="ml-1"
            />
          </p>
          {#if data.travelSource !== 'route'}
            <p class="mt-1 text-warning">Fahrzeiten nur grob geschätzt (Luftlinie).</p>
          {/if}
          {#if data.pendingCount > 0}
            <p class="mt-1 text-warning">
              {data.pendingCount}
              {data.pendingCount === 1
                ? 'unbestätigte Anmeldung ist nicht eingeplant.'
                : 'unbestätigte Anmeldungen sind nicht eingeplant.'}
            </p>
          {/if}
        </section>

        {#if changes.length > 0}
          <section
            aria-labelledby="dispo-changes-heading"
            class="border-l-4 border-warning py-1 pl-4 text-sm text-neutral-900"
          >
            <h2 id="dispo-changes-heading" class="font-semibold text-warning">
              Änderungen seit dem letzten Speichern
            </h2>
            <ul class="mt-1 list-disc space-y-1 pl-5">
              {#each changes as change, i (i)}
                <li>{change}</li>
              {/each}
            </ul>
          </section>
        {/if}

        {#if blocked.length > 0}
          <section
            aria-labelledby="dispo-blocked-heading"
            class="border-l-4 border-danger py-1 pl-4 text-sm text-neutral-900"
          >
            <h2 id="dispo-blocked-heading" class="font-semibold text-danger">
              Passt nicht zu den Merkmalen
            </h2>
            <ul class="mt-1 list-disc space-y-1 pl-5">
              {#each blocked as hint, i (i)}
                <li>{hint}</li>
              {/each}
            </ul>
          </section>
        {/if}

        {#if data.stops.length === 0}
          <p class="surface p-6 text-sm text-neutral-800">
            Für diesen Tag gibt es noch keine bestätigten Termine.
          </p>
        {:else}
          {#if view === 'karte'}
            <DispoMapView
              teams={mapTeams}
              options={data.teams}
              {base}
              focus={mapFocus}
              onteam={changeTeam}
              onpin={toggleFixed}
              {locked}
              blocked={(id) => (problem ? blockedTeams(problem, id) : [])}
              onlist={(id) => void showInList(id)}
            />
          {:else}
            <div
              class="grid gap-x-8 gap-y-10 md:grid-cols-2 {data.teams.length >= 3
                ? 'xl:grid-cols-3'
                : ''} {data.teams.length >= 4 ? '2xl:grid-cols-4' : ''}"
            >
              {#each plan.routes as route (route.team)}
                {@const ids = assignment[route.team] ?? []}
                <DispoTeamColumn
                  {route}
                  {ids}
                  {data}
                  color={teamColor.get(route.team)}
                  {base}
                  {fixed}
                  {dirty}
                  {date}
                  onteam={changeTeam}
                  onpin={toggleFixed}
                  {locked}
                  blocked={(id) => (problem ? blockedTeams(problem, id) : [])}
                  onmap={(id) => void showOnMap(id)}
                  onrename={(names, day) => {
                    // Only the labels change; the plan and a draft stay as they are. An answer
                    // for a day no longer shown changes nothing here
                    if (date === day && nikolausDispoStore.data?.date === day) {
                      keepDraft = true;
                      const shown = nikolausDispoStore.data;
                      nikolausDispoStore.data = { ...shown, teams: relabel(shown.teams, names) };
                    }
                  }}
                  km={teamKmLabel(
                    mapTeams.find((team) => team.name === route.team) ?? {
                      km: null,
                      kmAlongRoads: false,
                    }
                  )}
                />
              {/each}
            </div>

            <NikolausDispoMap routes={mapRoutes} {base} />
          {/if}
        {/if}
      {/if}
    {/snippet}
  </LoadState>
</div>
