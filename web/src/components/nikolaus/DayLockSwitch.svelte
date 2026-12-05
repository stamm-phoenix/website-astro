<script lang="ts">
  /**
   * Locks a finished visit day: then nobody changes its bookings, helpers, Einteilung or Dispo
   * until someone unlocks it; checking visits off keeps working. Asks before both.
   */
  import Schalter from '../ui/Schalter.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import { errorMessage, sendApi } from '../../lib/api';
  import { confirmAction } from '../../lib/confirm';
  import { formatShortDate } from '../../lib/nikolausAdmin';
  import type { Notice } from '../../lib/status';
  import type { DayLock } from '../../../../api/lib/nikolaus-day-lock-model';

  interface Props {
    date: string;
    lock: DayLock | null;
    /** Version of the Dispo shown; locking refuses a Dispo changed meanwhile. */
    version: string;
    /** Reservations of the day not confirmed yet; they cannot be confirmed once it is locked. */
    pendingCount: number;
    /** Unsaved changes of the Dispo; locking drops them. */
    dirty: boolean;
    onchange: (lock: DayLock | null) => void;
  }
  let { date, lock, version, pendingCount, dirty, onchange }: Props = $props();

  let busy = $state(false);
  /** What the switch shows: the saved state, except while a change is asked for or sent. */
  let checked = $derived(!!lock);
  let notice = $state<Notice | null>(null);

  const lockedAt = $derived.by(() => {
    if (!lock) return '';
    const at = new Date(lock.at);
    const zone = { timeZone: 'Europe/Berlin' } as const;
    const time = at.toLocaleTimeString('de-DE', { ...zone, hour: '2-digit', minute: '2-digit' });
    const day = (d: Date) =>
      d.toLocaleDateString('de-DE', { ...zone, day: 'numeric', month: 'numeric' });
    // The day only when it was not today, so an older lock does not look like one of today
    const when = day(at) === day(new Date()) ? `um ${time} Uhr` : `am ${day(at)} um ${time} Uhr`;
    return `Gesperrt von ${lock.by} ${when}.`;
  });

  async function toggle(locked: boolean): Promise<void> {
    if (busy || locked === !!lock) return;
    checked = locked;
    const day = formatShortDate(date);
    const confirmed = await confirmAction(
      locked
        ? {
            title: `${day} sperren?`,
            message: 'Danach kann niemand mehr etwas an diesem Tag ändern. Abhaken geht weiter.',
            items: [
              'Keine neuen Termine, kein Verlegen oder Absagen',
              'Helfende, Einteilung und Dispo bleiben, wie sie sind',
              ...(pendingCount > 0
                ? [
                    pendingCount === 1
                      ? '1 unbestätigte Anmeldung kann dann nicht mehr bestätigt werden'
                      : `${pendingCount} unbestätigte Anmeldungen können dann nicht mehr bestätigt werden`,
                  ]
                : []),
              ...(dirty ? ['Deine ungespeicherten Änderungen an der Dispo gehen verloren'] : []),
            ],
            confirmLabel: 'Tag sperren',
            tone: dirty ? 'danger' : 'neutral',
          }
        : {
            title: `${day} entsperren?`,
            message: 'Danach kann man den Tag wieder ändern. Sperre ihn danach wieder.',
            confirmLabel: 'Tag entsperren',
            tone: 'neutral',
          }
    );
    if (!confirmed) {
      checked = !!lock;
      return;
    }
    busy = true;
    notice = null;
    try {
      const saved = await sendApi<{ lock: DayLock | null }>(
        'PUT',
        `/intern/pflege/nikolaus-dispo/sperre?date=${encodeURIComponent(date)}`,
        locked ? { locked, version } : { locked }
      );
      checked = !!saved.lock;
      onchange(saved.lock);
      notice = { text: saved.lock ? 'Tag gesperrt.' : 'Tag entsperrt.', kind: 'success' };
    } catch (error) {
      // Shows the saved state again
      checked = !!lock;
      notice = {
        text: errorMessage(
          error,
          locked
            ? 'Der Tag wurde nicht gesperrt. Bitte noch einmal versuchen.'
            : 'Der Tag wurde nicht entsperrt. Bitte noch einmal versuchen.'
        ),
        kind: 'error',
      };
    } finally {
      busy = false;
    }
  }
</script>

<div class="text-sm">
  <div class="flex flex-wrap items-center gap-x-3">
    <Schalter
      label="Tag gesperrt"
      bind:checked={() => checked, (value) => void toggle(value)}
      disabled={busy}
    />
    <InfoHint
      label="Was das Sperren bewirkt"
      text="Wenn der Tag fertig geplant ist: Termine, Helfende, Einteilung und Dispo bleiben dann, wie sie sind. Abhaken geht weiter. Zum Ändern erst entsperren."
    />
    {#if lock}
      <span class="text-neutral-800">{lockedAt}</span>
    {/if}
  </div>
  <StatusNotice message={notice?.text ?? null} kind={notice?.kind} />
</div>
