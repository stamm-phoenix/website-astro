<script lang="ts">
  import FilterReset from '../ui/FilterReset.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import { errorMessage } from '../../lib/api';
  import type { Notice } from '../../lib/status';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import CopyCode from '../ui/CopyCode.svelte';
  import { formatDate } from '../../lib/campflowFields';
  import { formatEuro } from '../../lib/format';
  import {
    gemeinsam,
    kostenstellen,
    matchesFilter,
    matchesSearch,
    statusLabel,
    summen,
    type BeitragFilter,
  } from '../../lib/beitraege';
  import type { Beitrag } from '../../../../api/lib/beitraege-model';
  import { isIch } from '../../lib/ichStore.svelte';

  interface Props {
    fees: Beitrag[];
    title: string;
    /** When the Beiträge were read from CampFlow. */
    loadedAt: string;
    onback: () => void;
  }
  let { fees, title, loadedAt, onback }: Props = $props();

  /** Rows shown at first and added per click, so a phone stays quick with hundreds of them. */
  const PAGE = 100;
  const ALL = '';

  let filter = $state<BeitragFilter>('alle');
  let kostenstelle = $state(ALL);
  let search = $state('');
  let searchInput = $state<HTMLInputElement>();
  let shown = $state(PAGE);

  const units = $derived(kostenstellen(fees));

  $effect(() => {
    // A Kostenstelle that is gone after reloading would hide Beiträge without a visible filter.
    if (kostenstelle !== ALL && !units.some((unit) => unit.id === kostenstelle)) kostenstelle = ALL;
  });
  const inUnit = $derived(
    kostenstelle === ALL ? fees : fees.filter((fee) => fee.costUnit?.id === kostenstelle)
  );
  const searched = $derived(inUnit.filter((fee) => matchesSearch(fee, search)));
  const visible = $derived(searched.filter((fee) => matchesFilter(fee, filter)));
  const sums = $derived(summen(visible));
  const common = $derived(gemeinsam(visible));
  /** The counts without the cancelled ones, which are not due: they add up to the filter „Alle“. */
  const cancelled = $derived(visible.filter((fee) => fee.status === 'cancelled').length);
  const due = $derived(visible.length - cancelled);
  const summary = $derived(
    [
      due > 0 ? `${due} ${due === 1 ? 'Beitrag' : 'Beiträge'}` : '',
      cancelled > 0 ? `${cancelled} storniert` : '',
      due > 0 ? `fällig ${formatEuro(sums.dueCent)}` : '',
      due > 0 ? `bezahlt ${formatEuro(sums.paidCent)}` : '',
      sums.openCent > 0 ? `offen ${formatEuro(sums.openCent)}` : '',
      sums.refundCent > 0 ? `zu erstatten ${formatEuro(sums.refundCent)}` : '',
    ]
      .filter(Boolean)
      .join(' · ')
  );
  const count = (value: BeitragFilter) =>
    searched.filter((fee) => matchesFilter(fee, value)).length;

  $effect(() => {
    // Back to the first rows whenever the filters change.
    void [filter, kostenstelle, search];
    shown = PAGE;
  });

  let pdfBusy = $state(false);
  let pdfNotice = $state<Notice | null>(null);

  /** The Beiträge as filtered, with all rows and not only the ones shown so far. */
  async function exportPdf(): Promise<void> {
    pdfBusy = true;
    pdfNotice = null;
    try {
      const shown = {
        title,
        fees: visible,
        filter,
        kostenstelle: units.find((unit) => unit.id === kostenstelle)?.name ?? '',
        search,
        loadedAt,
      };
      const { downloadBeitraegeListe } = await import('../../lib/beitraegePdf');
      await downloadBeitraegeListe(shown);
      pdfNotice = { text: 'PDF heruntergeladen.', kind: 'success' };
    } catch (error) {
      pdfNotice = {
        text: errorMessage(
          error,
          'Das PDF der Beiträge konnte nicht erstellt werden. Lade die Seite neu und versuche es noch einmal.'
        ),
        kind: 'error',
      };
    } finally {
      pdfBusy = false;
    }
  }

  function back(event: MouseEvent): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    onback();
  }
</script>

<section aria-labelledby="beitraege-liste" class="space-y-4">
  <a
    href="?"
    class="inline-flex min-h-11 items-center text-sm text-link underline underline-offset-4"
    onclick={back}
  >
    ← Alle Sammlungen
  </a>
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h2 id="beitraege-liste" tabindex="-1" class="outline-none font-serif text-2xl text-brand-900">
      {title}
    </h2>
    <ActionButton
      variant="secondary"
      type="button"
      disabled={pdfBusy || visible.length === 0}
      onclick={() => void exportPdf()}
    >
      {pdfBusy ? 'Erstellt PDF …' : 'PDF herunterladen'}
    </ActionButton>
  </div>
  <StatusNotice message={pdfNotice?.text ?? null} kind={pdfNotice?.kind} popup />

  <div class="flex flex-wrap items-end gap-x-6 gap-y-3">
    <label class="block w-full text-sm sm:w-72">
      <span class="font-semibold text-neutral-700">Suche</span>
      <input
        type="search"
        bind:this={searchInput}
        bind:value={search}
        placeholder="Name oder Verwendungszweck"
        class="form-input mt-1 w-full"
      />
    </label>
    {#if units.length > 1 || kostenstelle !== ALL}
      <label class="block w-full text-sm sm:w-72">
        <span class="font-semibold text-neutral-700">Kostenstelle</span>
        <select bind:value={kostenstelle} class="form-input mt-1 w-full">
          <option value={ALL}>Alle Kostenstellen</option>
          {#each units as unit (unit.id)}<option value={unit.id}>{unit.name}</option>{/each}
        </select>
      </label>
    {/if}
  </div>
  <FilterTabs
    label="Nach Zahlungsstand filtern"
    options={[
      { value: 'alle', label: 'Alle', count: count('alle') },
      { value: 'offen', label: 'Noch offen', count: count('offen') },
      { value: 'bezahlt', label: 'Bezahlt', count: count('bezahlt') },
      { value: 'erstatten', label: 'Zu erstatten', count: count('erstatten') },
      { value: 'storniert', label: 'Storniert', count: count('storniert') },
    ]}
    value={filter}
    onselect={(value) => (filter = value)}
    countNouns={['Beitrag', 'Beiträge']}
    class="grid! grid-cols-3 gap-x-2! sm:flex! sm:gap-x-5!"
  />

  <FilterReset
    active={Boolean(search.trim() || filter !== 'alle' || kostenstelle !== ALL)}
    input={searchInput}
    count={visible.length}
    onreset={() => {
      search = '';
      filter = 'alle';
      kostenstelle = ALL;
    }}
  />
  {#if visible.length === 0}
    <p class="surface p-6 text-sm text-neutral-700">
      {search.trim() ? 'Kein Beitrag passt zur Suche.' : 'Keine Beiträge mit diesem Zahlungsstand.'}
    </p>
  {:else}
    {@const shared = [
      common.costUnit,
      common.description,
      common.date ? `angelegt am ${formatDate(common.date)}` : '',
    ].filter(Boolean)}
    {#if shared.length}<p class="text-sm text-neutral-700">{shared.join(' · ')}</p>{/if}
    <p class="text-sm text-neutral-700" data-testid="beitraege-summe">{summary}</p>
    <ul class="divide-y divide-neutral-200 border-y border-neutral-200" aria-label="Beiträge">
      {#each visible.slice(0, shown) as fee (fee.id)}
        {@const state = statusLabel(fee)}
        {@const own = [
          common.costUnit ? '' : fee.costUnit?.name,
          common.description ? '' : fee.description,
          common.date ? '' : `angelegt am ${formatDate(fee.date)}`,
        ].filter(Boolean)}
        <li class="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          <div class="min-w-0">
            <p class="font-semibold text-brand-900">
              {fee.payer || 'Ohne Namen'}{#if isIch({ name: fee.payer })}
                <span class="font-normal text-neutral-700">(ich)</span>{/if}
            </p>
            {#if own.length}<p class="text-sm text-neutral-700">{own.join(' · ')}</p>{/if}
            {#if fee.reference}
              <p class="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-neutral-700">
                Verwendungszweck <CopyCode code={fee.reference} />
              </p>
            {/if}
          </div>
          <div class="shrink-0 sm:text-right">
            <p class="font-semibold tabular-nums text-brand-900">
              {#if fee.status === 'cancelled'}<s>{formatEuro(fee.amountCent)}</s>{:else}{formatEuro(
                  fee.dueCent
                )}{/if}
            </p>
            <StatusLabel label={state.label} tone={state.tone} dot />
            {#if fee.paidAt && fee.status !== 'unpaid'}
              <p class="text-sm text-neutral-700">Zahlung am {formatDate(fee.paidAt)}</p>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
    {#if visible.length > shown}
      <button type="button" class="btn-secondary" onclick={() => (shown += PAGE)}>
        Weitere {Math.min(PAGE, visible.length - shown)} von {visible.length - shown} anzeigen
      </button>
    {/if}
  {/if}
</section>
