<script lang="ts">
  import { ApiError, sendApi } from '../../lib/api';
  import { TECHNIK_HELP } from '../../lib/helpContacts';
  import { formatShortDate, getFreeSlots } from '../../lib/nikolausAdmin';
  import { validateDetailsForm } from '../../lib/nikolausForm';
  import { toStaffDetailsErrors } from '../../lib/nikolausStaffDetails';
  import type { NikolausDetailsField } from '../../lib/nikolausConfig';
  import type {
    NikolausDetailsForm,
    StaffNikolausBooking,
    StaffNikolausSlot,
  } from '../../lib/types/nikolaus';
  import type { NikolausAddResult } from '../../lib/types/nikolausStaff';
  import EditDialog from '../pflege/EditDialog.svelte';
  import FormField from '../pflege/FormField.svelte';
  import LazyTextEditor from '../ui/LazyTextEditor.svelte';
  import StaffDetailsFields from './StaffDetailsFields.svelte';

  /**
   * Enters a booking for a family, e.g. after a phone call. It is confirmed at once, also after
   * the change deadline; a locked day has to be unlocked in the Dispo first.
   */
  interface Props {
    open: boolean;
    slots: StaffNikolausSlot[];
    bookings: StaffNikolausBooking[];
    lockedDays: string[];
    onclose: () => void;
    ondone: (result: NikolausAddResult) => void;
    /** The server refused because the loaded overview was outdated (day locked, slot full). */
    onstale: () => void;
  }

  let { open, slots, bookings, lockedDays, onclose, ondone, onstale }: Props = $props();

  function emptyForm(): NikolausDetailsForm {
    return {
      familyName: '',
      email: '',
      phone: '',
      street: '',
      postalCode: '',
      city: '',
      addressNotes: '',
      childrenCount: null,
      withKrampus: null,
      hidingPlace: '',
      notes: '',
    };
  }

  let form = $state<NikolausDetailsForm>(emptyForm());
  let slotKey = $state('');
  let message = $state('');
  let errors = $state<Partial<Record<NikolausDetailsField | 'slotKey' | 'message', string>>>({});
  let busy = $state(false);
  let error = $state<string | null>(null);
  let wasOpen = $state(false);

  // Before the dialog opens, which puts back what a new login interrupted
  $effect.pre(() => {
    // A fresh form each time the dialog opens
    if (open && !wasOpen) {
      form = emptyForm();
      slotKey = '';
      message = '';
      errors = {};
      error = null;
    }
    wasOpen = open;
  });

  const locked = $derived(new Set(lockedDays));
  const optionsByDate = $derived([
    ...Map.groupBy(getFreeSlots(slots, bookings), (option) => option.slot.date),
  ]);
  const dirty = $derived(
    slotKey !== '' ||
      message.replace(/<[^>]*>/g, '').trim() !== '' ||
      Object.values(form).some((value) => value !== '' && value !== null && value !== undefined)
  );

  function close(): void {
    if (busy) return;
    onclose();
  }

  async function submit(): Promise<void> {
    if (busy) return;
    const validation = validateDetailsForm(form);
    const next: typeof errors = toStaffDetailsErrors(validation.errors);
    if (!slotKey) next.slotKey = 'Bitte einen Termin auswählen.';
    if (!validation.details || !slotKey) {
      // The dialog counts the marked fields itself
      errors = next;
      error = null;
      return;
    }
    errors = {};
    error = null;
    busy = true;
    try {
      const result = await sendApi<NikolausAddResult>('POST', '/intern/nikolaus/bookings/new', {
        slotKey,
        details: validation.details,
        message,
      });
      ondone(result);
    } catch (err: unknown) {
      // No answer, a timeout or a server error: the booking may have been written
      const unclear =
        !(err instanceof ApiError) ||
        err.status === 0 ||
        (err.status >= 500 && err.code !== 'MAINTENANCE');
      if (err instanceof ApiError && !unclear) {
        if (err.fields) errors = { ...errors, ...err.fields };
        error = err.fields ? null : err.message;
        if (err.status === 409) onstale();
      } else {
        // It may have been saved: the reloaded list shows it, a second try is refused for the address
        error = `Ob der Termin eingetragen ist, ist unklar. Schau in der Liste nach, ob Familie ${validation.details.familyName} dort steht. Wenn nicht, prüfe deine Verbindung und tippe noch einmal auf „Termin eintragen“. Deine Eingaben sind noch da. ${TECHNIK_HELP}`;
        onstale();
      }
    } finally {
      busy = false;
    }
  }
</script>

<EditDialog
  {open}
  title="Termin eintragen"
  rescueKey="nikolaus-termin:neu"
  {busy}
  {error}
  {dirty}
  submitLabel={busy ? 'Wird eingetragen …' : 'Termin eintragen'}
  onsubmit={submit}
  onclose={close}
>
  <FormField
    id="nb-slot"
    label="Termin"
    error={errors.slotKey}
    info="Der Termin ist sofort bestätigt. Die Familie bekommt eine E-Mail, dass ihr Termin eingetragen wurde, mit allen Angaben und dem Link zu ihrer Terminseite. Das geht auch kurz vor dem Besuch. Einen gesperrten Tag entsperrst du vorher in der Dispo."
  >
    {#snippet children(attrs)}
      {#if optionsByDate.length === 0}
        <p id={attrs.id} class="mt-1 text-sm text-neutral-700">
          Es gibt derzeit keinen freien Termin in der Zukunft.
        </p>
      {:else}
        <select
          {...attrs}
          class="form-input"
          bind:value={slotKey}
          onchange={() => (errors = { ...errors, slotKey: undefined })}
        >
          <option value="" disabled>Bitte wählen</option>
          {#each optionsByDate as [date, group] (date)}
            <optgroup
              label={locked.has(date)
                ? `${formatShortDate(date)} – gesperrt, erst in der Dispo entsperren`
                : formatShortDate(date)}
              disabled={locked.has(date)}
            >
              {#each group as option (option.slot.key)}
                <option value={option.slot.key}>
                  {formatShortDate(option.slot.date)} · {option.slot.time}–{option.slot.endTime} Uhr ({option.free}
                  frei)
                </option>
              {/each}
            </optgroup>
          {/each}
        </select>
      {/if}
    {/snippet}
  </FormField>

  <StaffDetailsFields bind:form bind:errors />

  <div>
    <span id="nb-message-label" class="form-label">
      Nachricht an die Familie <span class="font-normal text-neutral-700">(optional)</span>
    </span>
    <LazyTextEditor
      format="html"
      id="nb-message"
      labelledBy="nb-message-label"
      describedBy={errors.message ? 'nb-message-error' : undefined}
      invalid={!!errors.message}
      bind:value={message}
    />
    {#if errors.message}
      <p id="nb-message-error" class="mt-1 text-sm text-danger">{errors.message}</p>
    {/if}
  </div>
</EditDialog>
