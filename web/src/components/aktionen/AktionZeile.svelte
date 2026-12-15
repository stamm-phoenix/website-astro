<script lang="ts">
  import StatusLabel from '../ui/StatusLabel.svelte';
  import { formatDate, formatEventRange } from '../../lib/campflowFields';
  import type { AktionRow, AktionTarget } from '../../lib/types/aktionen';

  /**
   * One Aktion of the list: date, title, a line with the facts, and at most one status next to the
   * one button that is the next step. Only what is unusual gets a status of its own.
   */

  interface Props {
    row: AktionRow;
    /** Whether the event is no real Aktion, e.g. an order of jumpers. */
    sonstiges: boolean;
    /** The calendar entry is only for the Leitenden-Kalender. */
    nurLeitende: boolean;
    /** The CampFlow events were loaded, so a missing event can be told from one not yet loaded. */
    campflowGeladen: boolean;
    past: boolean;
    /** Whether the calendar is loaded and the button can open the dialog. */
    canOpen: boolean;
    busy: boolean;
    onopen: (target: AktionTarget) => void;
  }
  let { row, sonstiges, nurLeitende, campflowGeladen, past, canOpen, busy, onopen }: Props =
    $props();

  const badgeMonth = new Intl.DateTimeFormat('de-DE', { month: 'short', timeZone: 'UTC' });

  function formatRange(): string {
    if (row.event) return formatEventRange(row.event);
    const start = formatDate(row.start);
    const end = formatDate(row.end);
    if (!start || !end || start === end) return start || end || 'Ohne Datum';
    return `${start} – ${end}`;
  }

  /** The facts under the title: date, places, and what is not as usual. */
  const facts = $derived(
    [
      formatRange(),
      row.event?.max_persons ? `max. ${row.event.max_persons} Plätze` : null,
      row.event && !row.event.published ? 'Anmeldung geschlossen' : null,
      row.entry?.stufen.length ? row.entry.stufen.join(', ') : null,
    ].filter((part): part is string => !!part)
  );

  const label = $derived(
    row.vermutet
      ? 'Mit Kalendereintrag verknüpfen'
      : row.entry
        ? 'Kalendereintrag bearbeiten'
        : 'Im öffentlichen Kalender veröffentlichen'
  );
</script>

<li class="flex flex-col gap-3 py-4 sm:flex-row sm:items-center" class:opacity-70={past}>
  <div class="flex min-w-0 flex-1 items-start gap-4">
    <span
      class="flex size-14 shrink-0 flex-col items-center justify-center rounded-md border border-[var(--color-neutral-200)] bg-neutral-100"
      aria-hidden="true"
    >
      {#if row.start}
        <span class="text-xs font-semibold text-brand-900">
          {badgeMonth.format(new Date(`${row.start}T00:00:00Z`))}
        </span>
        <span class="text-xl leading-none font-bold text-brand-900">
          {Number(row.start.slice(8, 10))}
        </span>
      {:else}
        <span class="text-xl font-bold text-brand-900">?</span>
      {/if}
    </span>
    <span class="min-w-0 flex-1">
      {#if row.event}
        <a
          href="/leitendenbereich/aktionen/aktion?id={encodeURIComponent(row.event.id)}"
          class="block leading-snug font-semibold text-brand-900 underline-offset-2 hover:underline"
        >
          {row.title}<span aria-hidden="true" class="ml-1 text-brand-700">→</span>
        </a>
      {:else}
        <span class="block leading-snug font-semibold text-brand-900">
          {row.title || 'Aktion ohne Titel'}
        </span>
      {/if}
      <span class="mt-1 block text-sm text-neutral-700">{facts.join(' · ')}</span>
      {#if row.vermutet || row.entry || row.event?.archived || row.event?.keineAktion || (row.event && !row.event.zuschussfaehig) || (!row.event && row.entry?.campflowId && campflowGeladen)}
        <span class="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {#if row.vermutet}
            <StatusLabel tone="warning" label="Schon im Kalender? „{row.vermutet.title}“" />
          {:else if row.entry && sonstiges}
            <StatusLabel label="Im Kalender ausgeblendet" />
          {:else if row.entry}
            <StatusLabel
              tone={nurLeitende ? 'neutral' : 'success'}
              label={nurLeitende ? 'Leitenden-Kalender' : 'Öffentlich im Kalender'}
            />
          {/if}
          {#if row.event?.archived}<StatusLabel label="Archiviert" />{/if}
          {#if row.event?.keineAktion}
            <span data-testid="keine-aktion"><StatusLabel label="Keine Aktion" /></span>
          {:else if row.event && !row.event.zuschussfaehig}
            <span data-testid="ohne-kjr-zuschuss"><StatusLabel label="Ohne KJR-Zuschuss" /></span>
          {/if}
          {#if !row.event && row.entry?.campflowId && campflowGeladen}
            <StatusLabel tone="warning" label="CampFlow-Aktion gelöscht" />
          {/if}
        </span>
      {/if}
    </span>
  </div>
  <!-- Events that are no Aktion are not published; an entry from before can still be removed -->
  {#if canOpen}
    <button
      type="button"
      class="{row.entry ? 'btn-secondary' : 'btn-primary'} shrink-0 self-start sm:self-center"
      aria-label="{label}: {row.title}"
      disabled={busy}
      onclick={() => onopen({ event: row.event, entry: row.entry, vermutet: row.vermutet })}
    >
      {row.vermutet ? 'Verknüpfen' : row.entry ? 'Bearbeiten' : 'Veröffentlichen'}
    </button>
  {/if}
</li>
