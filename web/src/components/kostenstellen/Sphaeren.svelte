<script lang="ts">
  import { onMount } from 'svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import ReloadAction from '../ui/ReloadAction.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import { errorMessage } from '../../lib/api';
  import type { Notice } from '../../lib/status';
  import KostenstellenZahlen from './KostenstellenZahlen.svelte';
  import { kostenstellenStore } from '../../lib/pflegeStore.svelte';
  import {
    buchungen,
    gesamt,
    imJahr,
    imJahrGesehen,
    inAnsicht,
    jahre,
    keineImJahr,
    SORTIERUNGEN,
    type KostenstellenAnsicht,
    type KostenstellenSortierung,
  } from '../../lib/kostenstellen';
  import { sphaeren, type SphaereStatistik } from '../../lib/sphaeren';
  import type { KostenstellenData } from '../../lib/types/abrechnung';

  const store = kostenstellenStore.state;
  let ansicht = $state<KostenstellenAnsicht>('aktuell');
  let sortierung = $state<KostenstellenSortierung>('name');
  /** Only bookings of this year; `null` for all. */
  let yearSelect = $state<HTMLSelectElement>();
  let jahr = $state<number | null>(null);
  let refreshed = $state('');
  /** Whether the last load asked CampFlow again, so „Erneut versuchen“ repeats that. */
  let refreshing = false;

  async function refresh(): Promise<void> {
    refreshed = '';
    refreshing = true;
    await kostenstellenStore.refresh();
    if (store.error || !store.data) return;
    // A year without bookings any more is no longer offered, so it must not keep filtering
    if (jahr !== null && !jahre(store.data.costUnits).includes(jahr)) jahr = null;
    refreshed = 'Zahlen neu aus CampFlow geladen.';
  }

  onMount(() => {
    void kostenstellenStore.load();
  });

  function kostenstellenAnzahl(data: KostenstellenData): number {
    return data.costUnits.filter((k) => inAnsicht(k, ansicht) && imJahr(k, jahr)).length;
  }

  function sichtbar(data: KostenstellenData): SphaereStatistik[] {
    // With a year chosen, every number on the page is that year's
    return sphaeren(
      data.costUnits
        .filter((k) => inAnsicht(k, ansicht) && imJahr(k, jahr))
        .map((k) => imJahrGesehen(k, jahr)),
      sortierung
    );
  }

  let pdfBusy = $state(false);
  let pdfNotice = $state<Notice | null>(null);

  async function exportPdf(liste: SphaereStatistik[], loadedAt: string): Promise<void> {
    pdfBusy = true;
    pdfNotice = null;
    try {
      // The filters as they were on the click, also if one changes while the PDF loads
      const shown = { sphaeren: liste, ansicht, jahr, sortierung, loadedAt };
      const { downloadSphaeren } = await import('../../lib/sphaerenPdf');
      await downloadSphaeren(shown);
      pdfNotice = { text: 'PDF heruntergeladen.', kind: 'success' };
    } catch (error) {
      pdfNotice = {
        text: errorMessage(
          error,
          'Das PDF der Sphären konnte nicht erstellt werden. Lade die Seite neu und versuche es noch einmal.'
        ),
        kind: 'error',
      };
    } finally {
      pdfBusy = false;
    }
  }

  function tabs(data: KostenstellenData) {
    const count = (value: KostenstellenAnsicht): number =>
      data.costUnits.filter((k) => inAnsicht(k, value) && imJahr(k, jahr)).length;
    return [
      { value: 'aktuell' as const, label: 'Aktuelle', count: count('aktuell') },
      { value: 'archiviert' as const, label: 'Archivierte', count: count('archiviert') },
      { value: 'alle' as const, label: 'Alle', count: count('alle') },
    ];
  }
</script>

<div class="space-y-5">
  <div
    class="flex flex-col gap-2 border-b border-neutral-200 pb-4 text-sm text-neutral-700 sm:flex-row sm:items-center sm:justify-between"
  >
    <a
      href="/leitendenbereich/kostenstellen"
      class="inline-flex min-h-11 items-center text-link underline underline-offset-4"
    >
      Nach Kostenstellen ansehen
    </a>
    {#if store.data}
      <ReloadAction
        loadedAt={Date.parse(store.data.loadedAt)}
        disabled={store.loading}
        onclick={refresh}
      >
        {store.loading ? 'Lädt … (bis zu 20 Sekunden)' : 'Neu laden'}
      </ReloadAction>
    {/if}
  </div>
  <p role="status" aria-live="polite" class="text-sm font-semibold text-success empty:hidden">
    {refreshed}
  </p>

  <LoadState
    data={store.data}
    loading={store.loading}
    error={store.error}
    loadingText="Zahlen werden aus CampFlow geladen …"
    onretry={() => (refreshing ? refresh() : kostenstellenStore.load({ force: true }))}
  >
    {#snippet skeleton()}
      <p class="mb-4 text-sm text-neutral-700">
        Zahlen werden aus CampFlow geladen. Das kann bis zu 20 Sekunden dauern.
      </p>
      <div class="space-y-3">
        {#each [1, 2, 3, 4] as n (n)}<div
            class="skeleton-element h-20 rounded-[var(--radius-lg)]"
          ></div>{/each}
      </div>
    {/snippet}
    {#snippet children(data: KostenstellenData)}
      {@const liste = sichtbar(data)}
      {@const summe = gesamt(liste)}
      {@const anzahl = kostenstellenAnzahl(data)}
      <div class="space-y-3">
        <FilterTabs
          label="Kostenstellen zeigen"
          options={tabs(data)}
          value={ansicht}
          onselect={(value) => (ansicht = value)}
          countNouns={['Kostenstelle', 'Kostenstellen']}
        />
        <div class="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap sm:gap-x-6">
          <label class="block min-w-0 text-sm sm:w-56">
            <span class="font-semibold text-neutral-700">Buchungen im Jahr</span>
            <select bind:this={yearSelect} bind:value={jahr} class="form-input mt-1 w-full">
              <option value={null}>Alle Jahre</option>
              {#each jahre(data.costUnits) as option (option)}
                <option value={option}>{option}</option>
              {/each}
            </select>
          </label>
          <label class="block min-w-0 text-sm sm:w-56">
            <span class="font-semibold text-neutral-700">Kostenstellen sortieren nach</span>
            <select bind:value={sortierung} class="form-input mt-1 w-full">
              {#each SORTIERUNGEN as option (option.value)}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          </label>
        </div>
        {#if jahr !== null || ansicht !== 'aktuell'}
          <ActionButton
            type="button"
            onclick={() => {
              jahr = null;
              ansicht = 'aktuell';
              yearSelect?.focus();
            }}
          >
            Filter zurücksetzen
          </ActionButton>
        {/if}
      </div>

      <section aria-labelledby="sphaeren-gesamt" class="surface-muted space-y-2 p-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="sphaeren-gesamt" class="font-semibold text-brand-900">
            Summe aller Sphären{jahr !== null ? ` in ${jahr}` : ''}
          </h2>
          <ActionButton
            variant="secondary"
            type="button"
            disabled={pdfBusy || anzahl === 0}
            onclick={() => void exportPdf(liste, data.loadedAt)}
          >
            {pdfBusy ? 'Erstellt PDF …' : 'PDF herunterladen'}
          </ActionButton>
        </div>
        <KostenstellenZahlen summen={summe} gross />
      </section>
      <StatusNotice message={pdfNotice?.text ?? null} kind={pdfNotice?.kind} popup />

      {#if anzahl === 0}
        <p class="surface p-6 text-sm text-neutral-700">
          {jahr !== null
            ? keineImJahr(ansicht, jahr)
            : ansicht === 'archiviert'
              ? 'In CampFlow ist keine Kostenstelle archiviert.'
              : ansicht === 'aktuell' && data.costUnits.length > 0
                ? 'In CampFlow sind alle Kostenstellen archiviert.'
                : 'In CampFlow gibt es noch keine Kostenstellen.'}
        </p>
      {:else}
        <ul class="space-y-3" aria-label="Sphären">
          {#each liste as sphaere (sphaere.sphere)}
            <li class="surface">
              <details class="group">
                <summary
                  class="flex min-h-11 cursor-pointer list-none flex-col gap-3 p-4 [&::-webkit-details-marker]:hidden"
                >
                  <span class="flex items-start gap-2">
                    <span class="min-w-0 flex-1">
                      <span class="block font-semibold break-words text-brand-900">
                        {sphaere.name}
                      </span>
                      <span class="block text-sm text-neutral-700">
                        {buchungen(sphaere.bookings)} · {sphaere.kostenstellen.length}
                        {sphaere.kostenstellen.length === 1 ? 'Kostenstelle' : 'Kostenstellen'}
                      </span>
                    </span>
                    <svg
                      class="mt-1 size-5 shrink-0 text-neutral-700 transition-transform group-open:rotate-180"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </span>
                  <KostenstellenZahlen summen={sphaere} />
                </summary>

                <div class="border-t border-neutral-200 px-4 pb-4">
                  <h3 class="sr-only">Kostenstellen im Bereich {sphaere.name}</h3>
                  {#if sphaere.kostenstellen.length === 0}
                    <p class="pt-3 text-sm text-neutral-700">Keine Buchungen in dieser Sphäre.</p>
                  {:else}
                    <ul class="divide-y divide-neutral-200">
                      {#each sphaere.kostenstellen as kostenstelle (kostenstelle.key)}
                        <li class="space-y-2 py-3">
                          <p class="flex items-start gap-2 text-sm">
                            <span
                              class="mt-1 size-3 shrink-0 rounded-full border border-neutral-300"
                              style:background={kostenstelle.color ?? 'transparent'}
                              aria-hidden="true"
                            ></span>
                            <span class="min-w-0">
                              <span class="font-semibold break-words text-brand-900">
                                {kostenstelle.name}
                              </span>
                              <span class="text-neutral-700">
                                · {[
                                  buchungen(kostenstelle.bookings),
                                  kostenstelle.archived && 'Archiviert',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                              <span class="block break-words text-neutral-700">
                                {kostenstelle.kategorien.length === 1 ? 'Kategorie' : 'Kategorien'}:
                                {kostenstelle.kategorien.join(', ')}
                              </span>
                            </span>
                          </p>
                          <KostenstellenZahlen summen={kostenstelle} />
                        </li>
                      {/each}
                    </ul>
                  {/if}
                </div>
              </details>
            </li>
          {/each}
        </ul>
      {/if}
    {/snippet}
  </LoadState>
</div>
