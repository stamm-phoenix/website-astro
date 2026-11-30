<script lang="ts">
  import PlanToolbar from './nikolaus/PlanToolbar.svelte';
  import EinteilungBoard from './nikolaus/EinteilungBoard.svelte';
  import { createPlanEditor } from '../lib/planEditor.svelte';
  import { untrack } from 'svelte';
  import { errorMessage, fetchApi, saveFile, sendApi } from '../lib/api';
  import { confirmAction } from '../lib/confirm';
  import FilterTabs from './ui/FilterTabs.svelte';
  import ActionButton from './ui/ActionButton.svelte';

  import { NIKOLAUS_TEAMS } from '../lib/nikolausConfig';
  import { formatShortDate } from '../lib/nikolausAdmin';
  import {
    KITCHEN,
    MAX_TEAMS_PER_DAY,
    REQUIRED_ROLES,
    completeEinteilung,
    readyTeams,
    solveEinteilung,
    teamCapacity,
  } from '../lib/nikolausEinteilung';
  import type {
    EinteilungAssignment,
    EinteilungDay,
    EinteilungPerson,
    EinteilungProblem,
  } from '../lib/nikolausEinteilung';
  import type {
    StaffNikolausEinteilungData,
    StaffNikolausEinteilungRow,
    StaffNikolausHelper,
  } from '../lib/types/nikolausStaff';
  import type { StaffNikolausSteuerung } from '../lib/types/nikolaus';
  import EinteilungEinsaetze from './nikolaus/EinteilungEinsaetze.svelte';
  import EinteilungWeggefallen from './nikolaus/EinteilungWeggefallen.svelte';
  import { strandedAhead, strandedRows } from '../lib/nikolausEinteilungTeams';
  import { todayIso } from '../lib/format';
  import { applyTeamCount } from '../lib/nikolausTeamzahl';
  import {
    applyParked,
    countEinsaetze,
    parkedFromRows,
    withoutParked,
  } from '../lib/nikolausEinteilungKacheln';
  import type { Parked } from '../lib/nikolausEinteilungKacheln';
  import { einteilungStore, fetchEinteilung } from '../lib/nikolausHelfendeStore.svelte';
  import StatusNotice from './pflege/StatusNotice.svelte';
  import {
    buildEinteilungBild,
    renderEinteilungBild,
    shareOrSaveImage,
  } from '../lib/nikolausEinteilungBild';

  interface Props {
    data: StaffNikolausEinteilungData;
    /** Whether the draft has changes that are not saved yet. */
    dirty?: boolean;
  }

  let { data, dirty = $bindable(false) }: Props = $props();

  /** Team posts only; kitchen and idle persons are derived. */
  let teamAssignments = $state<EinteilungAssignment[]>([]);
  /** Persons in the box „Ohne Posten“ per day: no post, not even the kitchen. */
  let parked = $state<Parked>({});

  const editor = createPlanEditor({
    dirty: () => dirty,
    field: 'assignments',
    conflictMessage:
      'Die Einteilung wurde inzwischen von jemand anderem geändert. Bitte neu laden – deine Änderungen gehen dabei verloren.',
    saveError:
      'Die Einteilung wurde nicht gespeichert. Dein Entwurf ist noch da. Tippe noch einmal auf „Speichern“.',
  });

  const teamColor = new Map(NIKOLAUS_TEAMS.map((team) => [team.name, team.color]));

  function toPerson(helper: StaffNikolausHelper): EinteilungPerson {
    return {
      id: helper.id,
      name: helper.name,
      availability: helper.availability,
      positiveTags: helper.positiveTags,
      negativeTags: helper.negativeTags,
    };
  }

  /**
   * Teams per day to plan with, while trying out another number than the Steuerung offers.
   * Only days that differ are listed.
   */
  let trial = $state<Record<string, number>>({});
  /** Set while the Steuerung takes over a number, so the draft survives the reload. */
  let keepDraft = false;
  let applying = $state<string | null>(null);

  function teamsOf(day: EinteilungDay): number {
    return trial[day.date] ?? day.teams.length;
  }

  /** The days with the tried number of teams; added teams have no families yet. */
  const plannedDays = $derived<EinteilungDay[]>(
    data.days.map((day) => {
      const count = teamsOf(day);
      if (count === day.teams.length) return day;
      const teams = NIKOLAUS_TEAMS.slice(0, count).map((team) => team.name);
      const familyTags = day.familyTags
        ? Object.fromEntries(teams.map((team) => [team, day.familyTags?.[team] ?? []]))
        : null;
      return { ...day, teams, familyTags };
    })
  );
  const tryingMore = $derived(data.days.some((day) => teamsOf(day) > day.teams.length));

  const problem = $derived<EinteilungProblem>({
    persons: data.persons.map(toPerson),
    days: plannedDays,
  });
  /** Per day: how many teams the helpers of the day could staff at most. */
  const capacity = $derived(
    Object.fromEntries(data.days.map((day) => [day.date, teamCapacity(problem.persons, day.date)]))
  );
  const personById = $derived(new Map(problem.persons.map((p) => [p.id, p])));
  const result = $derived(applyParked(completeEinteilung(problem, teamAssignments), parked));
  const ready = $derived(readyTeams(problem.days, teamAssignments));

  /** Posts per person over all days, the kitchen included. */
  const einsaetze = $derived(countEinsaetze(result.assignments));

  /** Saved posts whose team the Steuerung removed; the persons are free again. */
  const stranded = $derived(strandedRows(data.rows, data.days));
  /** Of those, the posts still ahead: their persons have to be told. */
  const strandedToTell = $derived(strandedAhead(stranded, todayIso()));
  /** Persons to tell about their new post; kept after saving, until the Einteilung is reloaded. */
  let toTell = $state<StaffNikolausEinteilungRow[]>([]);

  function fromRows(rows: StaffNikolausEinteilungRow[]): EinteilungAssignment[] {
    // One post per person and day
    const gone = new Set(stranded.map((row) => `${row.date}|${row.personId}`));
    return rows
      .filter((row) => row.team !== KITCHEN && personById.has(row.personId))
      .filter((row) => !gone.has(`${row.date}|${row.personId}`))
      .map((row) => ({ ...row }));
  }

  // Build the working state from the loaded data: the saved Einteilung or a new suggestion
  $effect(() => {
    const current = data;
    untrack(() => {
      if (keepDraft) {
        keepDraft = false;
        // A team count taken over from here may have freed persons to tell
        if (strandedToTell.length > 0) toTell = [...strandedToTell];
        return;
      }
      editor.state.conflict = false;
      if (current.rows.length === 0 && current.persons.length > 0) {
        teamAssignments = teamOnly(solveEinteilung(problem).assignments);
        parked = {};
        dirty = true;
        editor.state.notice = {
          text: 'Vorschlag berechnet – noch nicht gespeichert.',
          kind: 'warning',
        };
      } else {
        teamAssignments = fromRows(current.rows);
        // Persons of removed teams count as placed, so they are free instead of put aside
        parked = parkedFromRows(
          problem.persons,
          current.rows.filter((row) => personById.has(row.personId)),
          current.days.map((day) => day.date)
        );
        // Posts of removed teams are dropped; saving makes that the Einteilung. That counts for
        // days still shown (also past ones) and for those ahead; last season needs no save.
        const offered = new Set(current.days.map((day) => day.date));
        dirty = strandedToTell.length > 0 || stranded.some((row) => offered.has(row.date));
        if (strandedToTell.length > 0) toTell = [...strandedToTell];
        if (dirty) {
          editor.state.notice = {
            text: 'Leute aus weggefallenen Teams sind wieder frei – noch nicht gespeichert.',
            kind: 'warning',
          };
        }
      }
    });
  });

  function teamOnly(assignments: EinteilungAssignment[]): EinteilungAssignment[] {
    return assignments.filter((a) => a.team !== KITCHEN);
  }

  function recalculate(): void {
    const fixed = teamAssignments.filter((a) => a.fixed);
    teamAssignments = teamOnly(
      solveEinteilung({ ...withoutParked(problem, parked), fixed }).assignments
    );
    dirty = true;
    editor.state.notice = { text: 'Neu berechnet – noch nicht gespeichert.', kind: 'warning' };
  }

  function teamsText(count: number): string {
    return `${count} ${count === 1 ? 'Team' : 'Teams'}`;
  }

  function visitsText(count: number): string {
    return `${count} ${count === 1 ? 'Besuch' : 'Besuche'}`;
  }

  function withoutTrial(date: string): Record<string, number> {
    return Object.fromEntries(Object.entries(trial).filter(([key]) => key !== date));
  }

  /** Plans a day with another number of teams; posts of dropped teams are freed. */
  function tryTeams(date: string, count: number): void {
    // A running save replaces the draft with the saved rows when it returns
    if (editor.state.saving || applying !== null) return;
    const official = data.days.find((day) => day.date === date)?.teams.length ?? count;
    const rest = withoutTrial(date);
    trial = count === official ? rest : { ...rest, [date]: count };
    // Only this day is planned again; the other days count with their current posts only
    const kept = NIKOLAUS_TEAMS.slice(0, count).map((team) => team.name);
    const others = teamAssignments.filter((a) => a.date !== date);
    const pinned = teamAssignments.filter(
      (a) => a.date === date && a.fixed && kept.includes(a.team)
    );
    const solved = solveEinteilung({
      ...withoutParked(problem, parked),
      fixed: [...others, ...pinned],
      plannedDates: [date],
    }).assignments;
    teamAssignments = [
      ...others,
      ...pinned,
      ...teamOnly(solved).filter((a) => a.date === date && !a.fixed),
    ];
    dirty = true;
    editor.state.notice = {
      text: `Mit ${teamsText(count)} am ${formatShortDate(date)} neu berechnet – noch nicht gespeichert.`,
      kind: 'warning',
    };
  }

  /** Writes the tried number of teams of a day into the Steuerung, after asking. */
  async function applyTeams(date: string): Promise<void> {
    const count = trial[date];
    const day = data.days.find((d) => d.date === date);
    if (count === undefined || !day) return;
    const fewer = count < day.teams.length;
    if (
      !(await confirmAction({
        title: `${teamsText(count)} am ${formatShortDate(date)} anbieten?`,
        message: fewer
          ? `Bisher ${day.teams.length === 1 ? 'ist es' : 'sind es'} ${teamsText(day.teams.length)}. Familien können dann pro Termin nur noch ${visitsText(count)} buchen. Schon gebuchte Termine bleiben; passen sie nicht mehr, verlegst du sie danach.`
          : `Bisher ${day.teams.length === 1 ? 'ist es' : 'sind es'} ${teamsText(day.teams.length)}. Familien können dann pro Termin ${visitsText(count)} buchen.`,
        confirmLabel: 'In die Steuerung übernehmen',
        tone: 'neutral',
      }))
    ) {
      return;
    }
    // The day as it is sent; the choice cannot change while the request runs
    const planned = plannedDays.find((d) => d.date === date) ?? day;
    applying = date;
    editor.state.notice = null;
    const shortDate = formatShortDate(date).replace(/\.$/, '');
    try {
      const io = {
        load: () => fetchApi<StaffNikolausSteuerung>('/intern/nikolaus/steuerung'),
        save: (body: Record<string, unknown>) =>
          sendApi('PUT', '/intern/pflege/nikolaus-steuerung', body),
        confirm: confirmAction,
      };
      const applied = await applyTeamCount(io, date, count, {
        teams: teamsText(count),
        day: shortDate,
      });
      if (applied.status !== 'saved') {
        editor.state.notice = {
          text: {
            missing: `Den ${shortDate} gibt es in der Steuerung nicht mehr; die Teamzahl wurde nicht übernommen. Lade die Einteilung neu.`,
            declined: `Die Teamzahl am ${shortDate} wurde nicht übernommen.`,
            blocked: `Die Teamzahl am ${shortDate} wurde nicht übernommen. ${'conflicts' in applied ? applied.conflicts.join(' ') : ''}`,
            changed: `Inzwischen hat sich noch etwas geändert; die Teamzahl wurde nicht übernommen. Bitte noch einmal übernehmen.`,
          }[applied.status],
          kind: applied.status === 'declined' ? 'warning' : 'error',
        };
        return;
      }
      // The draft stays; the day now comes with the new teams
      trial = withoutTrial(date);
      keepDraft = true;
      einteilungStore.data = {
        ...data,
        days: data.days.map((d) => (d.date === date ? planned : d)),
      };
      editor.state.notice = {
        text: `In der Steuerung ${count === 1 ? 'steht' : 'stehen'} jetzt ${teamsText(count)} am ${shortDate}.${dirty ? ' Die Einteilung ist noch nicht gespeichert.' : ''}`,
        kind: dirty ? 'warning' : 'success',
      };
    } catch (error) {
      editor.state.notice = {
        text: errorMessage(
          error,
          'Die Teamzahl wurde nicht übernommen. Die Einteilung ist unverändert. Bitte noch einmal versuchen.'
        ),
        kind: 'error',
      };
    } finally {
      applying = null;
    }
  }

  /** Takes the posts and the box „Ohne Posten“ after a tile was moved. */
  function setAssignments(next: EinteilungAssignment[], nextParked: Parked): void {
    teamAssignments = next;
    parked = nextParked;
    dirty = true;
    editor.state.notice = null;
  }

  function toggleFixed(assignment: EinteilungAssignment): void {
    teamAssignments = teamAssignments.map((a) =>
      a === assignment ? { ...a, fixed: !a.fixed } : a
    );
    dirty = true;
  }

  const TEAM_COUNT_OPTIONS = Array.from({ length: MAX_TEAMS_PER_DAY }, (_, i) => ({
    value: String(i + 1),
    label: String(i + 1),
  }));

  function name(personId: string): string {
    return personById.get(personId)?.name ?? '?';
  }

  async function save(): Promise<void> {
    await editor.save(async () => {
      const saved = await sendApi<{ rows: StaffNikolausEinteilungRow[]; version: string }>(
        'PUT',
        '/intern/pflege/nikolaus-einteilung',
        {
          version: data.version,
          assignments: result.assignments.map((a) => ({
            personId: a.personId,
            date: a.date,
            team: a.team,
            role: a.role,
            fixed: a.fixed,
          })),
        }
      );
      einteilungStore.data = { ...data, rows: saved.rows, version: saved.version };
    }, 'Einteilung gespeichert.');
  }

  /** The export running, if any. */
  let exporting = $state<'bild' | 'pdf' | null>(null);
  const EXPORT_ERROR = {
    bild: 'Das Bild konnte nicht erstellt werden. Bitte noch einmal versuchen.',
    pdf: 'Das PDF konnte nicht erstellt werden. Bitte noch einmal versuchen.',
  };

  /**
   * Exports the Einteilung as shown: as a compact PNG, e.g. for a messenger group, or as a PDF
   * with one table per day.
   */
  async function exportEinteilung(kind: 'bild' | 'pdf'): Promise<void> {
    const message = kind === 'bild' ? 'Bild exportiert.' : 'PDF heruntergeladen.';
    if (
      dirty &&
      !(await confirmAction({
        title: 'Ungespeicherten Stand exportieren?',
        message: `Die Einteilung ist noch nicht gespeichert. ${kind === 'bild' ? 'Das Bild' : 'Das PDF'} zeigt den Entwurf, wie er gerade hier steht.`,
        confirmLabel: 'Trotzdem exportieren',
        tone: 'neutral',
      }))
    ) {
      return;
    }
    exporting = kind;
    try {
      const now = new Date();
      const stand = now.toLocaleString('de-DE', {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      const bild = {
        title: 'Nikolaus-Einteilung',
        subtitle: `Stand ${stand} Uhr${dirty ? ' · Entwurf, nicht gespeichert' : ''}`,
        days: buildEinteilungBild(
          plannedDays,
          result.assignments,
          name,
          (team) => teamColor.get(team) ?? '#5f6b7a',
          formatShortDate
        ),
      };
      const fileName = `nikolaus-einteilung-${now.toLocaleDateString('sv-SE')}`;
      let done = true;
      if (kind === 'pdf') {
        const { downloadEinteilungPdf } = await import('../lib/nikolausEinteilungPdf');
        await downloadEinteilungPdf(bild, `${fileName}.pdf`);
      } else {
        const blob = await renderEinteilungBild(bild);
        done = await shareOrSaveImage(blob, `${fileName}.png`, saveFile);
      }
      if (done) {
        editor.state.notice = dirty
          ? {
              text: `${message} Die Einteilung ist noch nicht gespeichert.`,
              kind: 'warning',
            }
          : { text: message, kind: 'success' };
      } else if (editor.state.notice?.text === EXPORT_ERROR[kind]) {
        editor.state.notice = null;
      }
    } catch (error) {
      editor.state.notice = {
        text: errorMessage(error, EXPORT_ERROR[kind]),
        kind: 'error',
      };
    } finally {
      exporting = null;
    }
  }

  async function reload(): Promise<void> {
    if (
      !(await editor.confirmReload(
        'Die Änderungen sind noch nicht gespeichert. Trotzdem neu laden?'
      ))
    )
      return;
    // The tried numbers of teams belong to the discarded draft
    trial = {};
    toTell = [];
    void fetchEinteilung();
  }
</script>

<div class="space-y-6">
  <div class="flex flex-wrap items-center justify-end gap-3">
    <PlanToolbar
      loading={einteilungStore.loading}
      saveDisabled={!dirty || editor.state.saving || editor.state.conflict || tryingMore}
      saving={editor.state.saving}
      info={[
        `Zuerst werden möglichst viele Teams einsatzfähig besetzt: Ein Team kann losfahren, wenn es ${REQUIRED_ROLES.join(' und ')} hat. Danach kommen Krampus und Engerl, dann wird die Arbeit auf möglichst viele Personen verteilt, zuletzt zählen die Wünsche zur Einteilung.`,
        'Festgehaltene Posten bleiben.',
      ]}
      onrecalculate={recalculate}
      onreload={reload}
      onsave={save}
    >
      <ActionButton
        variant="secondary"
        type="button"
        disabled={exporting !== null || data.persons.length === 0}
        onclick={() => exportEinteilung('pdf')}
      >
        {exporting === 'pdf' ? 'Erstellt PDF …' : 'PDF herunterladen'}
      </ActionButton>
      <ActionButton
        variant="secondary"
        type="button"
        disabled={exporting !== null || data.persons.length === 0}
        onclick={() => exportEinteilung('bild')}
      >
        {exporting === 'bild' ? 'Exportiert …' : 'Bild exportieren'}
      </ActionButton>
    </PlanToolbar>
  </div>

  <StatusNotice message={editor.state.notice?.text ?? null} kind={editor.state.notice?.kind} />

  <EinteilungWeggefallen rows={toTell} {name} />

  {#if data.persons.length === 0}
    <p class="surface p-6 text-sm text-neutral-800">Noch keine Helfenden eingetragen.</p>
  {:else}
    {#each plannedDays as day (day.date)}
      {@const official = data.days.find((d) => d.date === day.date)?.teams.length ?? 0}
      {@const cap = capacity[day.date]}
      {@const dayConflicts = result.conflicts.filter((c) => c.date === day.date)}
      <section aria-labelledby="einteilung-{day.date}" class="space-y-3">
        <h2 id="einteilung-{day.date}" class="font-serif text-2xl font-semibold text-brand-900">
          {formatShortDate(day.date)}
        </h2>

        <div class="surface-muted space-y-3 p-4 text-sm">
          <p class="text-neutral-800">
            {#if cap.ready === 0}
              Kein Team kann losfahren – dafür braucht es {REQUIRED_ROLES.join(' und ')}.
            {:else}
              Leute für
              <strong>
                {cap.ready >= MAX_TEAMS_PER_DAY ? 'mindestens' : 'höchstens'}
                {teamsText(cap.ready)}
              </strong>{cap.complete > 0 ? `, ${cap.complete} davon komplett` : ''}.
            {/if}
            {#if official > cap.ready}
              <span class="text-warning">
                Angeboten {official === 1 ? 'ist' : 'sind'}
                {teamsText(official)} – für
                {teamsText(official - cap.ready)} fehlen Leute.
              </span>
            {/if}
          </p>
          <FilterTabs
            variant="segmented"
            showLabel
            label="Teams zum Ausprobieren (ändert die Steuerung nicht)"
            options={TEAM_COUNT_OPTIONS}
            value={String(day.teams.length)}
            onselect={(value) => tryTeams(day.date, Number(value))}
            disabled={applying !== null || editor.state.saving}
          />
          {#if day.teams.length !== official}
            <p class="text-warning">
              Ausprobiert: {teamsText(day.teams.length)} statt {official} – gilt erst nach dem Übernehmen.
              {#if day.teams.length > official}
                Speichern geht erst danach.
              {/if}
            </p>
            <div class="flex flex-wrap gap-3">
              <ActionButton
                variant="primary"
                type="button"
                disabled={applying !== null || editor.state.saving}
                onclick={() => applyTeams(day.date)}
              >
                {applying === day.date
                  ? 'Wird übernommen …'
                  : `${teamsText(day.teams.length)} in die Steuerung übernehmen`}
              </ActionButton>
              <ActionButton
                type="button"
                disabled={applying !== null || editor.state.saving}
                onclick={() => tryTeams(day.date, official)}
              >
                Zurück auf {teamsText(official)}
              </ActionButton>
            </div>
          {/if}
        </div>

        {#if day.familyTags === null}
          <p class="border-l-4 border-warning py-1 pl-3 text-sm text-warning">
            Dispo für diesen Tag noch nicht gespeichert – Merkmale der Familien zählen noch nicht.
            <a
              class="font-semibold underline"
              href="/leitendenbereich/nikolaus-dispo?tag={day.date}"
            >
              Zur Dispo
            </a>
          </p>
        {/if}
        {#each dayConflicts as c (c.personId + c.team)}
          <p class="border-l-4 border-danger py-1 pl-3 text-sm font-semibold text-danger">
            <span aria-hidden="true">⚠</span>
            {name(c.personId)} ist in Team {c.team}, soll aber nicht zu Familien mit „{c.tags.join(
              '“, „'
            )}“.
          </p>
        {/each}

        <EinteilungBoard
          {day}
          persons={personById}
          assignments={teamAssignments}
          {parked}
          {result}
          {einsaetze}
          {ready}
          {teamColor}
          onchange={setAssignments}
          ontogglefixed={toggleFixed}
        />
      </section>
    {/each}

    <EinteilungEinsaetze persons={problem.persons} {einsaetze} />
  {/if}
</div>
