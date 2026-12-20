<script lang="ts">
  import ReloadAction from './ui/ReloadAction.svelte';
  import { onMount } from 'svelte';
  import ActionButton from './ui/ActionButton.svelte';
  import Aktionsraster from './ui/Aktionsraster.svelte';
  import LoadState from './ui/LoadState.svelte';
  import FilterTabs from './ui/FilterTabs.svelte';
  import Toast from './ui/Toast.svelte';
  import InfoHint from './ui/InfoHint.svelte';
  import FahrtenExport from './aktionen/FahrtenExport.svelte';
  import FahrtenMailDialog from './aktionen/FahrtenMailDialog.svelte';
  import FahrtPersonDialog from './aktionen/FahrtPersonDialog.svelte';
  import {
    campflowDetailStore,
    campflowEventsStore,
    fetchCampflowEvent,
    fetchCampflowEvents,
  } from '../lib/campflowStore.svelte';
  import { nurAktionen } from '../lib/aktionArt';
  import { formatEventRange } from '../lib/campflowFields';
  import { localDate } from '../lib/dateUtils';
  import { mapGroupToStufe } from '../lib/campflowGroups';
  import {
    FAHRTEN,
    FAHRT_LABEL,
    KEINE_ANPASSUNGEN,
    fahrtPersonen,
    freiePlaetze,
    guessSeatColumn,
    planFahrt,
    withRemoved,
  } from '../lib/fahrtenPlan';
  import type { Fahrt, FahrtAnpassungen, FahrtPerson } from '../lib/fahrtenPlan';
  import { PRIORITAET_MARKE, withPrioritaet } from '../lib/fahrtenPrioritaet';
  import type { FahrerPrioritaet } from '../lib/fahrtenPrioritaet';
  import {
    readAnpassungen,
    readPrioritaeten,
    writeAnpassungen,
    writePrioritaeten,
  } from '../lib/fahrtenUrl';
  import { GROUP_CONFIG, STUFE_TO_KEY } from '../lib/types/stufen';
  import { confirmAction } from '../lib/confirm';
  import { isIchCampflow } from '../lib/ichStore.svelte';
  import { autosText } from '../lib/fahrtenStatus';

  /** The URL holds the whole plan, so reloading keeps it and a link shares it. */
  let search = $state(window.location.search);
  /** The person picked in the plan. */
  let auswahl = $state<FahrtPerson | null>(null);
  let toast = $state<{ message: string; kind: 'success' | 'error' } | null>(null);

  const params = $derived(new URLSearchParams(search));
  const id = $derived(params.get('id') ?? '');
  const fahrt = $derived<Fahrt>(params.get('fahrt') === 'rueck' ? 'rueck' : 'hin');
  const detail = $derived(id ? (campflowDetailStore.data[id] ?? null) : null);
  const columns = $derived(detail?.columns ?? []);
  const seatColumns = $derived<Record<Fahrt, string>>({
    hin: params.get('spalte-hin') ?? guessSeatColumn(columns, 'hin'),
    rueck: params.get('spalte-rueck') ?? guessSeatColumn(columns, 'rueck'),
  });
  const personen = $derived(detail ? fahrtPersonen(detail.persons, columns, seatColumns) : []);
  /** IDs of the own registrations, marked with „(ich)“. */
  const ichIds = $derived(
    new Set(
      (detail?.persons ?? [])
        .filter((person) => isIchCampflow(person, detail?.ich))
        .map((p) => p.id)
    )
  );
  const anpassungen = $derived<Record<Fahrt, FahrtAnpassungen>>({
    hin: readAnpassungen(params, 'hin'),
    rueck: readAnpassungen(params, 'rueck'),
  });
  const prioritaeten = $derived(readPrioritaeten(params));
  const plans = $derived({
    hin: planFahrt(personen, 'hin', anpassungen.hin, prioritaeten),
    rueck: planFahrt(personen, 'rueck', anpassungen.rueck, prioritaeten),
  });
  const plan = $derived(plans[fahrt]);
  const changed = $derived(
    Object.keys(prioritaeten).length > 0 ||
      FAHRTEN.some(
        (f) =>
          params.has(`spalte-${f}`) || Object.values(anpassungen[f]).some((list) => list.length)
      )
  );

  const today = localDate();
  const upcoming = $derived(
    nurAktionen(campflowEventsStore.data ?? [])
      // Without a date there is nothing to plan yet
      .filter(
        (event) =>
          !event.archived && event.start_date && (event.end_date ?? event.start_date) >= today
      )
      .sort((a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'))
  );

  onMount(() => {
    if (id) fetchCampflowEvent(id);
    else fetchCampflowEvents();
  });

  /** Events whose participants could not be read, so the row says so instead of staying empty. */
  let failed = $state<Record<string, boolean>>({});
  const queued: Record<string, true> = {};

  // Whether cars are planned follows from the participants: read three events at a time, cached
  $effect(() => {
    if (id) return;
    const todo = upcoming.map((e) => e.id).filter((eventId) => !queued[eventId]);
    for (const eventId of todo) queued[eventId] = true;
    void (async () => {
      const workers = Array.from({ length: Math.min(3, todo.length) }, async () => {
        for (let next = todo.shift(); next; next = todo.shift()) {
          await fetchCampflowEvent(next);
          failed[next] = !campflowDetailStore.data[next];
        }
      });
      await Promise.all(workers);
    })();
  });

  function update(change: (next: URLSearchParams) => void): void {
    const next = new URLSearchParams(search);
    change(next);
    search = `?${next.toString()}`;
    history.replaceState(history.state, '', `${window.location.pathname}${search}`);
  }

  function setAnpassungen(next: FahrtAnpassungen): void {
    update((p) => writeAnpassungen(p, fahrt, next));
    auswahl = null;
  }

  /** Applies to Hin- and Rückfahrt; the dialog stays open and shows the new seat. */
  function setPrioritaet(personId: string, prioritaet: FahrerPrioritaet): void {
    update((p) => writePrioritaeten(p, withPrioritaet(prioritaeten, personId, prioritaet)));
  }

  function setSeatColumn(f: Fahrt, column: string): void {
    update((p) => p.set(`spalte-${f}`, column));
  }

  async function reset(): Promise<void> {
    if (
      !(await confirmAction({
        title: 'Änderungen verwerfen?',
        message:
          'Spaltenwahl, wer gern oder nur wenn nötig fährt, und alle Änderungen an Hin- und Rückfahrt verwerfen?',
        confirmLabel: 'Änderungen verwerfen',
      }))
    )
      return;
    update((p) => {
      for (const f of FAHRTEN) {
        p.delete(`spalte-${f}`);
        writeAnpassungen(p, f, KEINE_ANPASSUNGEN);
      }
      writePrioritaeten(p, {});
    });
    toast = { message: 'Die automatische Planung gilt wieder.', kind: 'success' };
  }

  async function copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast = { message: 'Link zur Planung kopiert.', kind: 'success' };
    } catch {
      toast = {
        message: 'Kopieren ging nicht. Kopiere die Adresse aus der Adresszeile.',
        kind: 'error',
      };
    }
  }

  function groupColor(gruppe: string): string {
    const key = STUFE_TO_KEY[mapGroupToStufe(gruppe) ?? ''];
    return key ? GROUP_CONFIG[key].color : 'var(--color-brand-800)';
  }

  /** The Stufe as everywhere else („Wölflinge“); other groups without the emoji CampFlow adds. */
  function groupName(gruppe: string): string {
    return mapGroupToStufe(gruppe) ?? gruppe.replace(/^[^\p{L}]+/u, '');
  }
</script>

{#snippet person(p: FahrtPerson, isDriver = false)}
  <button
    type="button"
    class="flex min-h-11 w-full items-center gap-2 py-2 text-left hover:text-brand-900 hover:underline"
    onclick={() => (auswahl = p)}
  >
    <span
      aria-hidden="true"
      class="stufe-marker size-2.5 shrink-0 rounded-full"
      style:background-color={groupColor(p.gruppe)}
    ></span>
    <span class={isDriver ? 'font-semibold text-brand-900' : ''}>{p.name}</span>
    {#if ichIds.has(p.id)}<span class="text-neutral-700">(ich)</span>{/if}
    {#if p.gruppe}<span class="text-sm text-neutral-700">{groupName(p.gruppe)}</span>{/if}
    {#if prioritaeten[p.id]}<span class="text-sm text-neutral-700">
        · {PRIORITAET_MARKE[prioritaeten[p.id]]}
      </span>{/if}
    <span class="ml-auto shrink-0 text-sm text-link underline underline-offset-2">ändern</span>
  </button>
{/snippet}

{#if !id}
  <section aria-labelledby="fahrten-events-heading" class="space-y-4">
    <div>
      <h1
        id="fahrten-events-heading"
        class="font-serif text-3xl font-semibold text-brand-900 md:text-4xl"
      >
        Fahrten
      </h1>
    </div>
    <LoadState
      data={campflowEventsStore.data}
      loading={campflowEventsStore.loading}
      error={campflowEventsStore.error}
      loadingText="Aktionen werden geladen …"
      onretry={() => fetchCampflowEvents({ force: true })}
      isEmpty={() => upcoming.length === 0}
    >
      {#snippet empty()}
        <p class="text-sm text-neutral-700">In CampFlow gibt es keine offenen Aktionen.</p>
      {/snippet}
      <ul class="divide-y divide-neutral-200 border-y border-neutral-200">
        {#each upcoming as event (event.id)}
          <li>
            <a
              class="flex flex-wrap items-baseline justify-between gap-x-4 py-3 hover:underline"
              href={`?id=${encodeURIComponent(event.id)}`}
            >
              <span class="font-semibold text-brand-900">{event.title}</span>
              <span class="text-sm text-neutral-700">
                {formatEventRange(event)}{#if failed[event.id]}
                  · Autos nicht geladen{:else if autosText(campflowDetailStore.data[event.id])}
                  · {autosText(campflowDetailStore.data[event.id])}{/if}
              </span>
            </a>
          </li>
        {/each}
      </ul>
    </LoadState>
  </section>
{:else}
  <LoadState
    data={detail}
    loading={campflowDetailStore.loading}
    error={campflowDetailStore.error}
    loadingText="Aktion wird geladen …"
    onretry={() => fetchCampflowEvent(id, { force: true })}
  >
    {#snippet skeleton()}
      <div class="skeleton-element h-8 w-72 max-w-full rounded"></div>
      <div class="skeleton-element mt-8 h-40 w-full rounded"></div>
    {/snippet}
    {#snippet children(detail)}
      {@const event = detail.event}
      <div class="space-y-8">
        <section
          aria-labelledby="fahrten-heading"
          class="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-6"
        >
          <div>
            <h1
              id="fahrten-heading"
              class="font-serif text-3xl font-semibold text-brand-900 md:text-4xl"
            >
              Fahrten: {event.title}
            </h1>
            <p class="mt-2 font-semibold text-brand-800">{formatEventRange(event)}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <a
              class="btn-secondary"
              href={`/leitendenbereich/aktionen/aktion?id=${encodeURIComponent(id)}`}
            >
              Teilnehmende
            </a>
            <ReloadAction
              disabled={campflowDetailStore.loading}
              onclick={() => fetchCampflowEvent(id, { force: true })}
            >
              {campflowDetailStore.loading ? 'Lädt …' : 'Neu laden'}
            </ReloadAction>
          </div>
        </section>

        <section aria-labelledby="fahrten-spalten-heading" class="space-y-3">
          <h2 id="fahrten-spalten-heading" class="font-serif text-2xl font-semibold text-brand-900">
            Angebotene Plätze
          </h2>
          <div class="grid gap-4 sm:grid-cols-2">
            {#each FAHRTEN as f (f)}
              <label class="block text-sm">
                <span class="form-label">Angebotene Plätze {FAHRT_LABEL[f]}</span>
                <select
                  class="form-input"
                  value={seatColumns[f]}
                  onchange={(e) => setSeatColumn(f, e.currentTarget.value)}
                >
                  <option value="">Keine Spalte</option>
                  {#each columns as column (column.id)}
                    <option value={column.id}>{column.name}</option>
                  {/each}
                </select>
              </label>
            {/each}
          </div>
          {#if !seatColumns.hin && !seatColumns.rueck}
            <p class="border-l-2 border-warning py-1 pl-4 text-sm text-neutral-700">
              Ohne diese Felder hat niemand einen Platz: Wähle die Felder des Anmeldeformulars, in
              die Eltern und Leitende ihre freien Plätze eintragen.
            </p>
          {/if}
        </section>

        <section aria-labelledby="fahrten-plan-heading" class="space-y-4">
          <div class="space-y-3">
            <div class="flex items-center gap-1">
              <h2
                id="fahrten-plan-heading"
                class="font-serif text-2xl font-semibold text-brand-900"
              >
                Planung
              </h2>
              <InfoHint label="Planung" class="ml-1">
                <p>
                  Leitende, die Plätze angeboten haben, fahren immer, notfalls allein, außer bei
                  „Nur wenn nötig“.
                </p>
                <p>
                  Von den Familien fahren so wenige Autos wie nötig: zuerst wer gern fährt, zuletzt
                  wer nur fährt, wenn nötig, und große Autos vor kleinen. Das stellst du ein, wenn
                  du auf einen Namen tippst.
                </p>
                <p>
                  Geschwister fahren im Familienauto, Leitende sonst bei Leitenden oder den ältesten
                  Kindern.
                </p>
              </InfoHint>
            </div>
            <Aktionsraster>
              <FahrtenExport
                title={event.title}
                range={formatEventRange(event)}
                plans={[plans.hin, plans.rueck]}
                onresult={(result) => (toast = result)}
              />
              <FahrtenMailDialog
                class="col-span-2"
                eventId={id}
                {plans}
                onresult={(result) => (toast = result)}
              />
              <ActionButton onclick={copyLink}>Link kopieren</ActionButton>
              {#if changed}
                <ActionButton class="col-span-2" variant="danger" onclick={reset}>
                  Änderungen verwerfen
                </ActionButton>
              {/if}
            </Aktionsraster>
          </div>

          <FilterTabs
            label="Fahrt"
            options={FAHRTEN.map((f) => ({ value: f, label: FAHRT_LABEL[f] }))}
            value={fahrt}
            onselect={(value) => update((p) => p.set('fahrt', value))}
          />

          <dl
            class="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-x-6 gap-y-4 border-b border-neutral-200 pb-4"
          >
            {#snippet stat(label: string, value: number, tone = 'text-brand-900')}
              <div>
                <dt class="text-sm text-neutral-700">{label}</dt>
                <dd class="mt-0.5 text-2xl font-semibold tabular-nums {tone}">{value}</dd>
              </div>
            {/snippet}
            {@render stat('Autos', plan.autos.length)}
            {@render stat(
              'Mitfahrende',
              plan.autos.reduce((n, a) => n + a.mitfahrende.length, 0)
            )}
            {@render stat(
              'Freie Plätze',
              plan.autos.reduce((n, a) => n + freiePlaetze(a), 0)
            )}
            {@render stat(
              'Ohne Platz',
              plan.ohnePlatz.length,
              plan.ohnePlatz.length > 0 ? 'text-danger' : 'text-success'
            )}
          </dl>

          {#if plan.autos.length === 0}
            <p class="text-sm text-neutral-700">
              Für die {FAHRT_LABEL[fahrt]} hat niemand Plätze angeboten.
            </p>
          {:else}
            <ol class="grid gap-x-8 lg:grid-cols-2">
              {#each plan.autos as auto, index (auto.fahrer.id)}
                <li class="border-t border-neutral-200 py-3">
                  <div class="flex items-baseline justify-between gap-3">
                    <h3 class="text-sm font-semibold text-neutral-700">Auto {index + 1}</h3>
                    <span class="text-sm tabular-nums text-neutral-700">
                      {auto.mitfahrende.length + 1} von {auto.plaetze}
                      {auto.plaetze === 1 ? 'Platz' : 'Plätzen'} belegt
                    </span>
                  </div>
                  {@render person(auto.fahrer, true)}
                  {#if auto.mitfahrende.length > 0}
                    <ul class="ml-4 border-l border-neutral-200 pl-3">
                      {#each auto.mitfahrende as p (p.id)}
                        <li>{@render person(p)}</li>
                      {/each}
                    </ul>
                  {/if}
                </li>
              {/each}
            </ol>
          {/if}

          <section
            aria-labelledby="fahrten-ohne-heading"
            class="border-t-2 border-neutral-300 pt-4"
          >
            <h3 id="fahrten-ohne-heading" class="font-semibold text-brand-900">
              Ohne Platz <span class="tabular-nums">({plan.ohnePlatz.length})</span>
            </h3>
            {#if plan.ohnePlatz.length === 0}
              <p class="mt-1 text-sm text-success">Alle haben einen Platz.</p>
            {:else}
              <ul class="mt-1">
                {#each plan.ohnePlatz as p (p.id)}
                  <li>{@render person(p)}</li>
                {/each}
              </ul>
            {/if}
          </section>

          {#if plan.entfernt.length > 0}
            <section
              aria-labelledby="fahrten-entfernt-heading"
              class="border-t border-neutral-200 pt-4"
            >
              <h3 id="fahrten-entfernt-heading" class="font-semibold text-brand-900">
                Nicht eingeplant <span class="tabular-nums">({plan.entfernt.length})</span>
              </h3>
              <ul class="mt-1 divide-y divide-neutral-200">
                {#each plan.entfernt as p (p.id)}
                  <li class="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {p.name}{#if ichIds.has(p.id)}
                        <span class="text-neutral-700">(ich)</span>{/if}
                    </span>
                    <ActionButton
                      onclick={() => setAnpassungen(withRemoved(anpassungen[fahrt], p.id, false))}
                    >
                      Wieder einplanen<span class="sr-only">: {p.name}</span>
                    </ActionButton>
                  </li>
                {/each}
              </ul>
            </section>
          {/if}
        </section>
      </div>

      <FahrtPersonDialog
        person={auswahl}
        {fahrt}
        {plan}
        anpassungen={anpassungen[fahrt]}
        prioritaet={auswahl ? (prioritaeten[auswahl.id] ?? 'normal') : 'normal'}
        onanpassungen={setAnpassungen}
        onprioritaet={(next) => auswahl && setPrioritaet(auswahl.id, next)}
        onclose={() => (auswahl = null)}
      />
    {/snippet}
  </LoadState>
{/if}

<Toast
  message={toast?.message ?? null}
  kind={toast?.kind ?? 'success'}
  onclose={() => (toast = null)}
/>
