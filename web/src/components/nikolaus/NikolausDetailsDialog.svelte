<script lang="ts">
  import { ApiError, sendApi } from '../../lib/api';
  import { formatSlotKey } from '../../lib/nikolausAdmin';
  import { decideCatchUp } from '../../lib/nikolausStaffDetailsCatchUp';
  import { fetchNikolausOverview, nikolausAdminStore } from '../../lib/nikolausAdminStore.svelte';
  import { validateDetailsForm } from '../../lib/nikolausForm';
  import {
    addressChanged,
    describeDetailChanges,
    emailChanged,
    classifySaveError,
    staffDetailsForm,
    toStaffDetailsErrors,
  } from '../../lib/nikolausStaffDetails';
  import type { NikolausBookingDetails, NikolausDetailsField } from '../../lib/nikolausConfig';
  import type { NikolausDetailsForm, StaffNikolausBooking } from '../../lib/types/nikolaus';
  import type { NikolausDetailsResult } from '../../lib/types/nikolausStaff';
  import EditDialog from '../pflege/EditDialog.svelte';
  import LazyTextEditor from '../ui/LazyTextEditor.svelte';
  import StaffDetailsFields from './StaffDetailsFields.svelte';

  interface Props {
    /** Booking whose details are changed; the dialog is open while set. */
    booking: StaffNikolausBooking | null;
    onclose: () => void;
    ondone: (result: NikolausDetailsResult) => void;
  }

  let { booking, onclose, ondone }: Props = $props();

  /** The saved state the form is based on; replaced when someone else changed it meanwhile. */
  let base = $state<StaffNikolausBooking | null>(null);
  let form = $state<NikolausDetailsForm>(staffDetailsForm(emptyDetails()));
  let errors = $state<Partial<Record<NikolausDetailsField | 'message', string>>>({});
  let message = $state('');
  let busy = $state(false);
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  /** A save got no answer (server error, connection): it may have been written or not. */
  let uncertain = $state(false);
  /** Some save of the open dialog got no answer, so it may have been written later. */
  let unclearAttempt = $state(false);
  /** Booking the form was prepared for, to reset it for another one. */
  let preparedFor = $state<StaffNikolausBooking | null>(null);

  function emptyDetails(): NikolausBookingDetails {
    return {
      familyName: '',
      email: '',
      phone: '',
      street: '',
      postalCode: '',
      city: '',
      addressNotes: '',
      childrenCount: 1,
      withKrampus: false,
      hidingPlace: '',
      notes: '',
    };
  }

  $effect(() => {
    if (booking && booking !== preparedFor) {
      preparedFor = booking;
      base = booking;
      form = staffDetailsForm(booking);
      message = '';
      errors = {};
      error = null;
      notice = null;
      uncertain = false;
      unclearAttempt = false;
    }
  });

  const validation = $derived(validateDetailsForm(form));
  /** What the family's mail will list; `null` while an input is invalid. */
  const changes = $derived(
    base && validation.details ? describeDetailChanges(base, validation.details) : null
  );
  const movesAddress = $derived(
    base !== null && validation.details !== null && addressChanged(base, validation.details)
  );
  const changesEmail = $derived(
    base !== null && validation.details !== null && emailChanged(base, validation.details)
  );

  function close(): void {
    if (busy) return;
    preparedFor = null;
    base = null;
    onclose();
  }

  /**
   * Someone else saved the booking since the dialog opened: load it and put this leader's edits
   * on top, so neither the other change nor the input here gets lost.
   */
  async function catchUp(current: StaffNikolausBooking): Promise<void> {
    await fetchNikolausOverview({ force: true });
    if (nikolausAdminStore.error) {
      error = uncertain
        ? 'Ob deine Änderungen gespeichert sind, ist unklar. Deine Eingaben sind noch da. Prüfe deine Verbindung und tippe noch einmal auf „Speichern und benachrichtigen“, es wird nichts doppelt gespeichert.'
        : `Der aktuelle Stand konnte nicht geladen werden. Deine Eingaben sind noch da. ${nikolausAdminStore.error}`;
      return;
    }
    const fresh = nikolausAdminStore.data?.bookings.find((b) => b.id === current.id);
    const outcome = decideCatchUp({
      current,
      fresh,
      form,
      sent: validation.details,
      noAnswerNow: uncertain,
      noAnswerBefore: unclearAttempt,
    });
    uncertain = false;
    if (outcome.kind === 'stop') {
      error = outcome.error;
    } else if (outcome.kind === 'savedAfterAll' && fresh) {
      // Closes like after a save; the list says what the leader still has to do
      preparedFor = null;
      base = null;
      ondone({
        booking: fresh,
        previous: current,
        mailSent: false,
        noticeSent: null,
        mailUnknown: true,
      });
    } else if (outcome.kind === 'alreadyAsEntered' && fresh) {
      base = fresh;
      form = staffDetailsForm(fresh);
      notice = null;
      error = outcome.error;
    } else if (outcome.kind === 'merged' && fresh) {
      form = outcome.form;
      base = fresh;
      error = outcome.error;
      notice = outcome.notice;
    }
  }

  async function submit(): Promise<void> {
    if (!base || busy) return;
    const current = base;
    if (!validation.details) {
      errors = toStaffDetailsErrors(validation.errors);
      return;
    }
    if (changes?.length === 0) {
      error = 'Du hast nichts geändert.';
      return;
    }
    errors = {};
    error = null;
    notice = null;
    busy = true;
    try {
      const result = await sendApi<Omit<NikolausDetailsResult, 'previous'>>(
        'POST',
        `/intern/nikolaus/bookings/${current.id}/details`,
        { etag: current.etag, details: validation.details, message }
      );
      preparedFor = null;
      base = null;
      ondone({ ...result, previous: current });
    } catch (err: unknown) {
      const outcome = classifySaveError(err);
      if (outcome === 'conflict') {
        await catchUp(current);
      } else if (outcome === 'refused' && err instanceof ApiError) {
        if (err.fields) errors = { ...errors, ...err.fields };
        error = err.fields
          ? 'Bitte prüfe die markierten Felder. Es wurde nichts gespeichert.'
          : `${err.message} Es wurde nichts gespeichert.`;
      } else {
        // No answer: the change may be saved. The current state shows it; a second save is safe,
        // because it is refused (409) if the first one was written
        uncertain = true;
        unclearAttempt = true;
        await catchUp(current);
      }
    } finally {
      busy = false;
    }
  }
</script>

<EditDialog
  open={booking !== null && preparedFor === booking && base !== null}
  title="Angaben ändern – Familie {base?.familyName ?? booking?.familyName ?? ''}"
  rescueKey={base ? `nikolaus-angaben:${base.id}` : undefined}
  rescueVersion={base?.etag}
  {busy}
  {error}
  {notice}
  submitDisabled={changes?.length === 0}
  dirty={message.replace(/<[^>]*>/g, '').trim() !== ''}
  submitLabel={busy ? 'Wird gespeichert …' : 'Speichern und benachrichtigen'}
  onsubmit={submit}
  onclose={close}
>
  {#if base}
    <p class="text-sm">
      Termin: <span class="font-semibold text-brand-900">{formatSlotKey(base.slotKey)}</span>
    </p>

    <StaffDetailsFields
      bind:form
      bind:errors
      emailNote={changesEmail
        ? 'Die neue Adresse bekommt einen neuen Link zum Termin, die bisherige einen Hinweis.'
        : undefined}
    />

    {#if movesAddress}
      <p role="note" class="border-l-4 border-warning py-1 pl-3 text-sm text-warning">
        Neue Adresse: Prüfe nach dem Speichern die Route in der Dispo.
      </p>
    {/if}

    <section aria-labelledby="nd-changes-heading" class="text-sm">
      <h3 id="nd-changes-heading" class="font-semibold text-brand-900">
        Änderungen für die E-Mail an die Familie
      </h3>
      {#if changes && changes.length > 0}
        <dl class="mt-1 grid gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr]">
          {#each changes as change (change.label)}
            <dt class="font-semibold">{change.label}</dt>
            <dd class="break-words">
              <span class="whitespace-pre-line">{change.after || '–'}</span>
              <span class="block text-xs whitespace-pre-line text-neutral-700">
                bisher: {change.before || '–'}
              </span>
            </dd>
          {/each}
        </dl>
      {:else if changes}
        <p class="mt-1 text-neutral-700">Noch keine.</p>
      {/if}
    </section>

    <div>
      <span id="nd-message-label" class="form-label">
        Erklärung für die Familie <span class="font-normal text-neutral-700">(optional)</span>
      </span>
      <LazyTextEditor
        format="html"
        id="nd-message"
        labelledBy="nd-message-label"
        describedBy={errors.message ? 'nd-message-error' : undefined}
        invalid={!!errors.message}
        bind:value={message}
      />
      {#if errors.message}
        <p id="nd-message-error" class="mt-1 text-sm text-danger">{errors.message}</p>
      {/if}
    </div>
  {/if}
</EditDialog>
