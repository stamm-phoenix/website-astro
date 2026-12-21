<script lang="ts">
  import FilterReset from '../ui/FilterReset.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import Aktionsraster from '../ui/Aktionsraster.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import { errorMessage } from '../../lib/api';
  import type { Notice } from '../../lib/status';
  import { formatEuro } from '../../lib/format';
  import { isErledigt, sammlungStand, sammlungZahlen, summen } from '../../lib/beitraege';
  import type { Beitrag, BeitragSammlung } from '../../../../api/lib/beitraege-model';

  interface Props {
    batches: BeitragSammlung[];
    /** All Beiträge, to count the paid and cancelled ones per Sammlung. */
    fees: Beitrag[];
    /** When the Beiträge were read from CampFlow. */
    loadedAt: string;
    /** Opens a Sammlung by its ID, or all Beiträge with `alle`. */
    onopen: (view: string) => void;
  }
  let { batches, fees, loadedAt, onopen }: Props = $props();

  /** Counts and amount due per Sammlung, both without the cancelled Beiträge. */
  const staende = $derived(
    new Map(
      batches.map((batch) => {
        const own = fees.filter((fee) => fee.batchId === batch.id);
        return [batch.id, { zahlen: sammlungZahlen(own), dueCent: summen(own).dueCent }];
      })
    )
  );

  let search = $state('');
  let searchInput = $state<HTMLInputElement>();
  let hideDone = $state(false);

  const visible = $derived.by(() => {
    const query = search.trim().toLowerCase();
    return batches
      .filter((batch) => !hideDone || !isErledigt(batch))
      .filter((batch) => !query || batch.name.toLowerCase().includes(query));
  });

  let pdfBusy = $state(false);
  let pdfNotice = $state<Notice | null>(null);

  /** The Sammlungen as shown, with how far each one is paid. */
  async function exportPdf(): Promise<void> {
    pdfBusy = true;
    pdfNotice = null;
    try {
      const shown = { batches: visible, fees, search, hideDone, loadedAt };
      const { downloadSammlungen } = await import('../../lib/beitraegePdf');
      await downloadSammlungen(shown);
      pdfNotice = { text: 'PDF heruntergeladen.', kind: 'success' };
    } catch (error) {
      pdfNotice = {
        text: errorMessage(
          error,
          'Das PDF der Sammlungen konnte nicht erstellt werden. Lade die Seite neu und versuche es noch einmal.'
        ),
        kind: 'error',
      };
    } finally {
      pdfBusy = false;
    }
  }

  /** Follows the link without reloading the page; a new tab still gets the real link. */
  function follow(event: MouseEvent, view: string): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    onopen(view);
  }
</script>

<section aria-labelledby="beitraege-sammlungen" class="space-y-4">
  <h2
    id="beitraege-sammlungen"
    tabindex="-1"
    class="outline-none font-serif text-xl text-brand-900"
  >
    Sammlungen ({batches.length})
  </h2>
  <Aktionsraster>
    <a href="?ansicht=alle" class="btn-secondary" onclick={(event) => follow(event, 'alle')}>
      Alle Beiträge
    </a>
    <ActionButton
      variant="secondary"
      type="button"
      disabled={pdfBusy || visible.length === 0}
      onclick={() => void exportPdf()}
    >
      {pdfBusy ? 'Erstellt PDF …' : 'PDF herunterladen'}
    </ActionButton>
  </Aktionsraster>
  <StatusNotice message={pdfNotice?.text ?? null} kind={pdfNotice?.kind} popup />
  <div class="flex flex-wrap items-end gap-x-6 gap-y-2">
    <label class="block w-full text-sm sm:w-72">
      <span class="font-semibold text-neutral-700">Suche</span>
      <input
        type="search"
        bind:this={searchInput}
        bind:value={search}
        placeholder="Name der Aktion"
        class="form-input mt-1 w-full"
      />
    </label>
    <label class="flex min-h-11 items-center gap-3 text-sm text-neutral-700">
      <input type="checkbox" bind:checked={hideDone} class="size-5" />
      Erledigte ausblenden
    </label>
  </div>

  <FilterReset
    active={Boolean(search.trim() || hideDone)}
    input={searchInput}
    count={visible.length}
    onreset={() => {
      search = '';
      hideDone = false;
    }}
  />
  {#if visible.length === 0}
    <p class="surface p-6 text-sm text-neutral-700">
      {search.trim()
        ? 'Keine Sammlung passt zur Suche.'
        : batches.length === 0 && fees.length > 0
          ? 'Die Beiträge gehören zu keiner Sammlung. Du findest sie unter „Alle Beiträge“.'
          : hideDone
            ? 'Bei allen Sammlungen ist alles bezahlt.'
            : 'In CampFlow gibt es noch keine Beiträge.'}
    </p>
  {:else}
    <ul class="divide-y divide-neutral-200 border-y border-neutral-200" aria-label="Sammlungen">
      {#each visible as batch (batch.id)}
        {@const { zahlen: stand, dueCent } = staende.get(batch.id) ?? {
          zahlen: { paid: 0, refund: 0, cancelled: 0, due: 0 },
          dueCent: 0,
        }}
        <li>
          <a
            href={`?sammlung=${encodeURIComponent(batch.id)}`}
            class="group flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:gap-6"
            onclick={(event) => follow(event, batch.id)}
          >
            <span class="min-w-0 sm:w-1/2">
              <span class="block font-semibold text-link underline-offset-4 group-hover:underline">
                {batch.name}
              </span>
              {#if stand.due > 0}<span class="mt-1 block text-sm text-neutral-700">
                  {stand.due}
                  {stand.due === 1 ? 'Beitrag' : 'Beiträge'} · fällig {formatEuro(dueCent)}
                </span>{/if}
            </span>
            <span class="block min-w-0 flex-1">
              <progress
                class="beitrag-progress h-2 w-full"
                class:done={stand.paid + stand.refund >= stand.due}
                max={stand.due || 1}
                value={stand.due === 0 ? 1 : stand.paid + stand.refund}
                aria-hidden="true"
              ></progress>
              <span
                class="mt-1 block text-sm {isErledigt(batch) ? 'text-success' : 'text-neutral-700'}"
              >
                {sammlungStand(batch, stand)}
              </span>
            </span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .beitrag-progress {
    display: block;
    appearance: none;
    overflow: hidden;
    border-radius: 9999px;
    background: var(--color-neutral-200);
  }
  .beitrag-progress::-webkit-progress-bar {
    background: var(--color-neutral-200);
  }
  .beitrag-progress::-webkit-progress-value {
    background: var(--color-brand-900);
  }
  .beitrag-progress::-moz-progress-bar {
    background: var(--color-brand-900);
  }
  .beitrag-progress.done::-webkit-progress-value {
    background: var(--color-success);
  }
  .beitrag-progress.done::-moz-progress-bar {
    background: var(--color-success);
  }
</style>
