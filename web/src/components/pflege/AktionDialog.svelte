<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { ApiError, sendApi } from '../../lib/api';
  import { formatDate, formatEventRange } from '../../lib/campflowFields';
  import { dateDistance, isLikelyMatch } from '../../lib/aktionMatch';
  import { aktionSaveFeedback } from '../../lib/aktionDialogFeedback';
  import { eventGroupNames, stufenFromGroups } from '../../lib/campflowGroups';
  import { campflowDetailStore, fetchCampflowEvent } from '../../lib/campflowStore.svelte';
  import { createDialogForm, dialogMessage } from '../../lib/dialogForm.svelte';
  import { aktionenPflege } from '../../lib/pflegeStore.svelte';
  import type { AktionTarget, CampflowEvent } from '../../lib/types/aktionen';
  import type { StaffAktion } from '../../../../api/lib/aktionen-model';
  import AktionUnterlagenFields from './AktionUnterlagenFields.svelte';
  import EditDialog from './EditDialog.svelte';
  import FormField from './FormField.svelte';
  import LazyTextEditor from '../ui/LazyTextEditor.svelte';
  import type { RescueDependency } from '../../lib/geretteteEingaben';

  interface Props {
    target: AktionTarget | null;
    stufen: string[];
    /** CampFlow events without calendar entry; an entry without CampFlow can be linked to one. */
    linkable: CampflowEvent[];
    /** Calendar entries without CampFlow event; publishing an event can take one over. */
    adoptable: StaffAktion[];
    onsaved: (message: string) => void;
    onclose: () => void;
  }

  interface Form {
    title: string;
    start: string;
    end: string;
    link: string;
    stufen: string[];
    description: string;
    meetingPoint: string;
    packingText: string;
    downloadIds: string[];
  }

  let { target, stufen, linkable, adoptable, onsaved, onclose }: Props = $props();

  let form = $state<Form | null>(untrack(() => formFrom(target?.entry ?? null)));
  // The CampFlow select is not always shown, so its message goes above the buttons
  const dialog = createDialogForm(
    (error, fallback) =>
      (error instanceof ApiError && (error.fields?.campflowId ?? error.fields?.etag)) ||
      dialogMessage(error, fallback)
  );
  const errors = $derived(dialog.state.fields);
  const busy = $derived(dialog.state.busy);
  /** CampFlow event chosen to link an entry without (existing) CampFlow event to. */
  let linkId = $state('');
  /** Existing entry without CampFlow that publishing a CampFlow event takes over. */
  let adoptId = $state('');
  let adoptionVersion = $state<RescueDependency | null>(null);

  /** Replaced by the current version when the entry is reloaded after a conflict. */
  let targetEntry = $state(untrack(() => target?.entry ?? null));
  const targetEvent = $derived(target?.event ?? null);
  /** Publishing a CampFlow event can take over an entry created before the event existed. */
  const canAdopt = $derived(!!targetEvent && !targetEntry);
  const adoptedEntry = $derived(
    canAdopt ? (adoptable.find((e) => e.id === adoptId) ?? null) : null
  );
  /** The calendar entry that is saved: the opened one or the one taken over. */
  const entry = $derived(targetEntry ?? adoptedEntry);
  /** Entries without CampFlow event can be linked to one; then CampFlow owns its fields. */
  const canLink = $derived(!!targetEntry && !targetEvent);
  const linkedEvent = $derived(canLink ? (linkable.find((e) => e.id === linkId) ?? null) : null);
  const event = $derived(targetEvent ?? linkedEvent);
  /** The guess of the list was taken over: the dialog links the entry instead of publishing. */
  const linksGuess = $derived(!!target?.vermutet && adoptedEntry?.id === target.vermutet.id);
  const saveFeedback = $derived(aktionSaveFeedback(!!targetEntry, !!event, linksGuess));
  /** Whether the Stufen were chosen by hand (or taken over); then they are never prefilled. */
  let stufenTouched = $state(false);
  /**
   * Stufen of the CampFlow event, from the groups the event carries (if CampFlow sends them) and
   * the groups its participants registered in; only Stufen of the calendar list count.
   */
  const suggestedStufen = $derived.by(() => {
    if (!event) return [];
    const persons = campflowDetailStore.data[event.id]?.persons ?? [];
    const names = [
      ...eventGroupNames(event),
      ...persons.flatMap((p) => (Array.isArray(p.group_names) ? p.group_names : [])),
    ];
    return stufenFromGroups(names).filter((s) => stufen.includes(s));
  });
  const selectedStufen = $derived(
    !stufenTouched && !targetEntry && !adoptedEntry && !form?.stufen.length
      ? suggestedStufen
      : (form?.stufen ?? [])
  );
  const suggestionApplied = $derived(
    !!form &&
      suggestedStufen.length === selectedStufen.length &&
      suggestedStufen.every((s) => selectedStufen.includes(s))
  );
  /** Only then does the entry stay off the website, which the Stufen alone do not show. */
  const leitendeOnly = $derived(selectedStufen.length === 1 && selectedStufen[0] === 'Leitende');

  $effect(() => {
    // The participants of the event tell its groups; loaded once per event and then cached
    const id = event?.id;
    if (id && target) untrack(() => fetchCampflowEvent(id));
  });

  /** A calendar entry whose CampFlow event no longer exists; saving unlinks it. */
  const orphaned = $derived(!targetEvent && !!entry?.campflowId);
  /** Likely matches first, as they most likely belong together; then newest first. */
  const linkOptions = $derived(
    linkable
      .map((option) => ({
        option,
        match: !!targetEntry && isLikelyMatch(option, targetEntry),
        distance: dateDistance(option.start_date, targetEntry?.start),
      }))
      .sort(
        (a, b) =>
          Number(b.match) - Number(a.match) ||
          (a.distance === b.distance ? 0 : a.distance - b.distance)
      )
  );
  const adoptOptions = $derived(
    adoptable
      .map((option) => ({
        option,
        match: !!targetEvent && isLikelyMatch(targetEvent, option),
        distance: dateDistance(targetEvent?.start_date, option.start),
      }))
      .sort(
        (a, b) =>
          Number(b.match) - Number(a.match) ||
          (a.distance === b.distance ? 0 : a.distance - b.distance)
      )
  );
  // A guess from the list is offered first, so one step links the entry instead of doubling it
  untrack(() => {
    const guess = target?.vermutet;
    if (guess && !target?.entry && adoptable.some((e) => e.id === guess.id)) adopt(guess.id);
  });

  const title = $derived(
    event
      ? targetEntry
        ? 'Kalendereintrag bearbeiten'
        : linksGuess
          ? 'Mit Kalendereintrag verknüpfen'
          : 'Im öffentlichen Kalender veröffentlichen'
      : entry
        ? 'Aktion bearbeiten'
        : 'Aktion anlegen'
  );

  function formFrom(source: StaffAktion | null): Form {
    return {
      title: source?.title ?? '',
      start: source?.start ?? '',
      end: source?.end ?? '',
      link: source?.link ?? '',
      stufen: [...(source?.stufen ?? [])],
      description: source?.description ?? '',
      meetingPoint: source?.meetingPoint ?? '',
      packingText: (source?.packingList ?? []).join('\n'),
      downloadIds: [...(source?.downloadIds ?? [])],
    };
  }

  function fill(source: StaffAktion | null): void {
    form = formFrom(source);
    dialog.reset();
    linkId = '';
    adoptId = '';
    adoptionVersion = null;
    stufenTouched = false;
  }

  /**
   * After a conflict: replaces the input with the current version of the calendar entry, or with
   * the entry that was published for the CampFlow event meanwhile.
   */
  async function reloadCurrent(): Promise<boolean> {
    const id = targetEntry?.id;
    const eventId = targetEvent?.id;
    const adopted = adoptId;
    await aktionenPflege.load({ force: true });
    if (aktionenPflege.state.error) {
      dialog.state.error = `${aktionenPflege.state.error} Deine Eingaben sind noch da.`;
      return false;
    }
    const items = aktionenPflege.state.data?.items ?? [];
    const fresh = id
      ? items.find((item) => item.id === id)
      : eventId
        ? items.find((item) => item.campflowId === eventId)
        : undefined;
    if (fresh) {
      targetEntry = fresh;
      fill(fresh);
      return true;
    }
    if (id) {
      onsaved('Die Aktion wurde inzwischen gelöscht.');
      return false;
    }
    // Not published yet: start again, taking over the chosen entry if it is still available
    fill(null);
    if (adopted && adoptable.some((e) => e.id === adopted)) adopt(adopted);
    return true;
  }

  /** Taking over an entry keeps its Stufen and description; CampFlow replaces the rest. */
  function adopt(id: string): void {
    adoptId = id;
    stufenTouched = id !== '';
    const chosen = adoptable.find((e) => e.id === id);
    adoptionVersion = chosen ? { key: chosen.id, version: chosen.etag } : null;
    if (!form) return;
    form.stufen = [...(chosen?.stufen ?? [])];
    form.description = chosen?.description ?? '';
    form.meetingPoint = chosen?.meetingPoint ?? '';
    form.packingText = (chosen?.packingList ?? []).join('\n');
    form.downloadIds = [...(chosen?.downloadIds ?? [])];
  }

  function toggleStufe(stufe: string): void {
    if (!form) return;
    const current = selectedStufen;
    stufenTouched = true;
    form.stufen = current.includes(stufe)
      ? current.filter((s) => s !== stufe)
      : [...current, stufe];
  }

  function close(): void {
    if (!busy) onclose();
  }

  async function save(): Promise<void> {
    if (!form || busy) return;
    const invalid: Record<string, string> = {};
    if (!event) {
      if (!form.title.trim()) invalid.title = 'Bitte einen Titel angeben.';
      if (!form.start) invalid.start = 'Bitte ein Startdatum angeben.';
      if (form.end && form.start && form.end < form.start)
        invalid.end = 'Das Enddatum darf nicht vor dem Startdatum liegen.';
      if (form.link.trim() && !/^https:\/\//i.test(form.link.trim()))
        invalid.link = 'Der Anmeldelink muss mit https:// beginnen.';
    }
    if (selectedStufen.length === 0) invalid.stufen = 'Bitte mindestens eine Stufe auswählen.';
    if (dialog.invalid(invalid)) {
      const first = ['title', 'start', 'end', 'link', 'stufen'].find((field) => invalid[field]);
      await tick();
      document.getElementById(`aktion-${first}`)?.focus();
      return;
    }

    const body = {
      ...form,
      packingList: form.packingText
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter(Boolean),
      stufen: stufen.filter((s) => selectedStufen.includes(s)),
      campflowId: event?.id ?? null,
      etag: entry?.etag,
    };
    const current = entry;
    const message = linkedEvent
      ? `Mit „${linkedEvent.title}“ aus CampFlow verknüpft. Titel, Datum und Anmeldelink kommen ab jetzt aus CampFlow.`
      : adoptedEntry
        ? `„${adoptedEntry.title}“ ist jetzt mit der CampFlow-Aktion verknüpft. Titel, Datum und Anmeldelink kommen ab jetzt aus CampFlow.`
        : current
          ? 'Kalendereintrag gespeichert. Die Website wird in wenigen Minuten aktualisiert.'
          : event
            ? 'Aktion veröffentlicht. Sie erscheint in wenigen Minuten im öffentlichen Kalender.'
            : 'Aktion angelegt.';
    await dialog.run(async () => {
      if (current) await sendApi('PATCH', `/intern/pflege/aktionen/${current.id}`, body);
      else await sendApi('POST', '/intern/pflege/aktionen', body);
      onsaved(message);
    }, saveFeedback.failure);
  }

  async function remove(): Promise<void> {
    const current = targetEntry;
    if (!current || busy) return;
    const message = targetEvent
      ? 'Die Aktion ist nicht mehr öffentlich. In CampFlow bleibt sie unverändert.'
      : 'Aktion gelöscht. Sie erscheint nicht mehr im öffentlichen Kalender.';
    await dialog.run(async () => {
      await sendApi('DELETE', `/intern/pflege/aktionen/${current.id}`, undefined, {
        etag: current.etag,
      });
      onsaved(message);
    }, 'Die Aktion wurde nicht gelöscht. Prüfe deine Internetverbindung und tippe noch einmal auf „Löschen“ oder „Nicht mehr veröffentlichen“.');
  }
</script>

<EditDialog
  open={target !== null}
  {title}
  rescueKey={`aktion:${targetEntry?.id ?? 'neu'}:${targetEvent?.id ?? ''}`}
  rescueVersion={targetEntry?.etag}
  rescueDependencies={adoptionVersion ? [adoptionVersion] : []}
  rescueDependencyVersion={(key) => adoptable.find((candidate) => candidate.id === key)?.etag}
  {busy}
  error={dialog.state.error}
  submitDisabled={dialog.state.conflict}
  onreload={dialog.state.conflict ? reloadCurrent : undefined}
  submitLabel={saveFeedback.label}
  onsubmit={save}
  onclose={close}
  ondelete={targetEntry ? remove : undefined}
  deleteLabel={targetEvent ? 'Nicht mehr veröffentlichen' : 'Löschen'}
  deleteTitle={targetEvent
    ? `Aktion „${targetEvent.title}“ nicht mehr veröffentlichen?`
    : `Aktion „${targetEntry?.title || 'Ohne Titel'}“ löschen?`}
  deleteQuestion={targetEvent
    ? 'Aus dem öffentlichen Kalender entfernen? In CampFlow bleibt die Aktion erhalten.'
    : 'Die Aktion endgültig löschen?'}
>
  {#if form && target}
    {#if canLink && linkable.length > 0}
      <FormField
        id="aktion-campflow"
        label="Mit CampFlow-Aktion verknüpfen"
        optional
        info="Titel, Datum und Anmeldelink kommen dann aus CampFlow."
        error={errors.campflowId}
      >
        {#snippet children(attrs)}
          <select {...attrs} class="form-input" disabled={busy} bind:value={linkId}>
            <option value="">Nicht verknüpfen</option>
            {#each linkOptions as { option, match } (option.id)}
              <option value={option.id}>
                {option.title} ({formatEventRange(option)}){match ? ' – passt vermutlich' : ''}
              </option>
            {/each}
          </select>
        {/snippet}
      </FormField>
    {/if}
    {#if event}
      <div class="rounded-md bg-[var(--color-brand-50)] px-3 py-2 text-sm text-brand-900">
        <p class="font-semibold">{event.title}</p>
        <p class="mt-0.5">{formatEventRange(event)}</p>
        {#if event.url}
          <p class="mt-0.5">
            <a href={event.url} target="_blank" rel="noopener noreferrer">Anmeldeseite öffnen</a>
          </p>
        {:else}
          <p class="mt-0.5">Kein Anmeldelink in CampFlow.</p>
        {/if}
      </div>
    {:else if orphaned}
      <p role="note" class="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
        Die CampFlow-Aktion gibt es nicht mehr; Speichern löst die Verknüpfung.
      </p>
    {/if}

    {#if canAdopt && adoptable.length > 0}
      <FormField
        id="aktion-adopt"
        label="Vorhandenen Kalendereintrag übernehmen"
        optional
        info="Verknüpft den Eintrag, statt ihn doppelt anzulegen; Stufen und Beschreibung bleiben erhalten."
      >
        {#snippet children(attrs)}
          <select
            {...attrs}
            class="form-input"
            disabled={busy}
            value={adoptId}
            onchange={(e) => adopt(e.currentTarget.value)}
          >
            <option value="">Neuen Eintrag anlegen</option>
            {#each adoptOptions as { option, match } (option.id)}
              <option value={option.id}>
                {option.title || 'Ohne Titel'} ({formatDate(option.start) || 'ohne Datum'}){match
                  ? ' – passt vermutlich'
                  : ''}
              </option>
            {/each}
          </select>
        {/snippet}
      </FormField>
    {/if}

    <fieldset disabled={busy} class="min-w-0 space-y-4">
      <legend class="sr-only">Angaben für den öffentlichen Kalender</legend>

      {#if !event}
        <FormField id="aktion-title" label="Titel" error={errors.title}>
          {#snippet children(attrs)}<input
              {...attrs}
              class="form-input"
              maxlength="255"
              bind:value={form!.title}
            />{/snippet}
        </FormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField id="aktion-start" label="Beginn" error={errors.start}>
            {#snippet children(attrs)}<input
                {...attrs}
                type="date"
                class="form-input"
                bind:value={form!.start}
              />{/snippet}
          </FormField>
          <FormField id="aktion-end" label="Ende" optional error={errors.end}>
            {#snippet children(attrs)}<input
                {...attrs}
                type="date"
                class="form-input"
                min={form!.start || undefined}
                bind:value={form!.end}
              />{/snippet}
          </FormField>
        </div>
        <FormField id="aktion-link" label="Anmeldelink" optional error={errors.link}>
          {#snippet children(attrs)}<input
              {...attrs}
              type="url"
              class="form-input"
              maxlength="255"
              placeholder="https://"
              bind:value={form!.link}
            />{/snippet}
        </FormField>
      {/if}

      <fieldset
        data-form-error-group
        aria-describedby={[
          leitendeOnly ? 'aktion-stufen-hint' : '',
          errors.stufen ? 'aktion-stufen-error' : '',
        ]
          .filter(Boolean)
          .join(' ') || undefined}
      >
        <legend class="form-label">Stufen</legend>
        <div class="mt-1 flex flex-wrap gap-x-4 gap-y-2">
          {#each stufen as stufe, index (stufe)}
            <label class="inline-flex items-center gap-2 text-sm">
              <input
                id={index === 0 ? 'aktion-stufen' : undefined}
                type="checkbox"
                aria-invalid={errors.stufen ? 'true' : undefined}
                checked={selectedStufen.includes(stufe)}
                onchange={() => toggleStufe(stufe)}
              />
              {stufe}
            </label>
          {/each}
        </div>
        {#if leitendeOnly}
          <p id="aktion-stufen-hint" class="mt-1 text-xs text-neutral-700">
            Erscheint nur im Leitenden-Kalender, nicht auf der Website.
          </p>
        {/if}
        {#if suggestedStufen.length > 0 && !suggestionApplied}
          <p class="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-neutral-700">
            <span>In CampFlow: {suggestedStufen.join(', ')}</span>
            <button
              type="button"
              class="font-semibold text-brand-800 underline underline-offset-2"
              onclick={() => {
                form!.stufen = [...suggestedStufen];
                stufenTouched = true;
              }}
            >
              Übernehmen
            </button>
          </p>
        {/if}
        {#if errors.stufen}<p id="aktion-stufen-error" class="mt-1 text-sm text-danger">
            {errors.stufen}
          </p>{/if}
      </fieldset>

      <AktionUnterlagenFields
        bind:meetingPoint={form.meetingPoint}
        bind:packingText={form.packingText}
        bind:downloadIds={form.downloadIds}
        {errors}
      />

      <div inert={busy}>
        <FormField
          id="aktion-description"
          label="Beschreibung"
          labelAs="span"
          error={errors.description}
          optional
        >
          {#snippet children(attrs)}
            <LazyTextEditor
              format="html"
              id={attrs.id}
              labelledBy="aktion-description-label"
              describedBy={attrs['aria-describedby']}
              invalid={!!attrs['aria-invalid']}
              bind:value={form!.description}
            />
          {/snippet}
        </FormField>
      </div>
    </fieldset>
  {/if}
</EditDialog>
