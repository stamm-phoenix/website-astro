<script lang="ts">
  import { ApiError, sendApi } from '../../lib/api';
  import { formatSlotKey } from '../../lib/nikolausAdmin';
  import type { StaffNikolausBooking } from '../../lib/types/nikolaus';
  import EditDialog from '../pflege/EditDialog.svelte';
  import LazyTextEditor from '../ui/LazyTextEditor.svelte';

  interface Props {
    /** Booking to cancel; the dialog is open while set. */
    booking: StaffNikolausBooking | null;
    onclose: () => void;
    ondone: (booking: StaffNikolausBooking, mailSent: boolean) => void;
    /** Called when the server rejected the cancellation because the data was outdated. */
    onstale: () => void;
  }

  let { booking, onclose, ondone, onstale }: Props = $props();

  let message = $state('');
  let errors = $state<Record<string, string>>({});
  let busy = $state(false);
  let error = $state<string | null>(null);
  /** Booking the form was prepared for, to reset it for another one. */
  let preparedFor = $state<StaffNikolausBooking | null>(null);

  // Before the dialog opens, which puts back what a new login interrupted
  $effect.pre(() => {
    if (booking && booking !== preparedFor) {
      preparedFor = booking;
      message = '';
      errors = {};
      error = null;
    }
  });

  function close(): void {
    if (busy) return;
    preparedFor = null;
    onclose();
  }

  async function submit(): Promise<void> {
    if (!booking) return;
    busy = true;
    error = null;
    try {
      const result = await sendApi<{ mailSent: boolean }>(
        'POST',
        `/intern/nikolaus/bookings/${booking.id}/cancel`,
        { etag: booking.etag, fromSlot: booking.slotKey, message }
      );
      const cancelled = booking;
      preparedFor = null;
      ondone(cancelled, result.mailSent);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.fields) errors = { ...errors, ...err.fields };
        error = err.message;
        if (err.status === 409) onstale();
      } else {
        error = 'Das Absagen hat nicht geklappt. Bitte prüfe deine Verbindung.';
      }
    } finally {
      busy = false;
    }
  }
</script>

<EditDialog
  open={booking !== null}
  title="Termin absagen – Familie {booking?.familyName ?? ''}"
  rescueKey={booking ? `nikolaus-absagen:${booking.id}` : undefined}
  rescueVersion={booking?.etag}
  {busy}
  {error}
  submitLabel={busy ? 'Wird abgesagt …' : 'Absagen und benachrichtigen'}
  onsubmit={submit}
  onclose={close}
>
  {#if booking}
    <p role="note" class="border-l-4 border-danger py-1 pl-3 text-sm text-danger">
      Termin <strong>{formatSlotKey(booking.slotKey)}</strong> absagen – das lässt sich nicht rückgängig
      machen; die Familie müsste neu buchen.
    </p>

    <div>
      <span id="cancel-message-label" class="form-label">
        Erklärung für die Familie <span class="font-normal text-neutral-700">(optional)</span>
      </span>
      <LazyTextEditor
        format="html"
        id="cancel-message"
        labelledBy="cancel-message-label"
        describedBy={errors.message ? 'cancel-message-error' : undefined}
        invalid={!!errors.message}
        bind:value={message}
      />
      {#if errors.message}
        <p id="cancel-message-error" class="mt-1 text-sm text-danger">
          {errors.message}
        </p>
      {/if}
    </div>
  {/if}
</EditDialog>
