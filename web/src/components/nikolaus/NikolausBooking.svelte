<script lang="ts">
  import { scrollBehavior } from '../../lib/motion';
  import ActionButton from '../ui/ActionButton.svelte';
  import AltchaWidget from '../AltchaWidget.svelte';
  import { tick, untrack } from 'svelte';
  import { nikolausStore, fetchNikolausSlots } from '../../lib/nikolausStore.svelte';
  import { ApiError, postApi } from '../../lib/api';
  import { formatNikolausDate } from '../../lib/nikolausConfig';
  import type { NikolausConfig } from '../../lib/nikolausConfig';
  import {
    fetchNikolausSettings,
    nikolausSettingsStore,
  } from '../../lib/nikolausSettingsStore.svelte';
  import { withBaked } from '../../lib/storeView';
  import { emptyDetailsForm, validateDetailsForm } from '../../lib/nikolausForm';
  import type { NikolausDetailsField } from '../../lib/nikolausConfig';
  import type {
    NikolausBookingCreated,
    NikolausBookingRequest,
    NikolausSlot,
  } from '../../lib/types/nikolaus';
  import NikolausSlotPicker from './NikolausSlotPicker.svelte';
  import NikolausDetailsFields from './NikolausDetailsFields.svelte';
  import NikolausLinkRequest from './NikolausLinkRequest.svelte';
  import ProblemMeldenLink from '../ui/ProblemMeldenLink.svelte';

  interface Props {
    /** Settings baked into the page; refreshed from the API. */
    config: NikolausConfig;
  }
  let { config }: Props = $props();

  const settings = $derived(withBaked(nikolausSettingsStore, config).data ?? config);

  const ID_PREFIX = 'nikolaus';
  const REFRESH_INTERVAL_MS = 60_000;

  let selectedSlot = $state<string | null>(null);
  let details = $state(emptyDetailsForm());
  let website = $state('');
  let altchaWidget = $state<AltchaWidget | null>(null);

  let slotError = $state<string | undefined>(undefined);
  let errors = $state<Partial<Record<NikolausDetailsField, string>>>({});
  let submitting = $state(false);
  let submitError = $state<string | null>(null);
  let slotNotice = $state<string | null>(null);
  let submitted = $state<{ email: string; slot: NikolausSlot } | null>(null);
  /** Address that already has a booking; the form is replaced by a hint. */
  let duplicateEmail = $state<string | null>(null);

  const slots = $derived(nikolausStore.data ?? []);
  const fullyBooked = $derived(
    nikolausStore.data !== null && !slots.some((slot) => slot.available > 0)
  );
  const chosenSlot = $derived(slots.find((s) => s.key === selectedSlot) ?? null);

  const holdText = $derived(
    settings.pendingHoldMinutes === 60
      ? '1 Stunde'
      : settings.pendingHoldMinutes % 60 === 0
        ? `${settings.pendingHoldMinutes / 60} Stunden`
        : `${settings.pendingHoldMinutes} Minuten`
  );

  $effect(() => {
    untrack(() => {
      void fetchNikolausSlots();
      void fetchNikolausSettings();
    });
    const interval = setInterval(() => {
      if (!submitted && !duplicateEmail && document.visibilityState === 'visible') refreshSlots();
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  });

  async function refreshSlots(): Promise<void> {
    await fetchNikolausSlots(true);
    const current = nikolausStore.data?.find((s) => s.key === selectedSlot);
    if (selectedSlot && (!current || current.available === 0)) {
      selectedSlot = null;
      slotNotice =
        'Der gewählte Termin ist inzwischen leider vergeben. Bitte wählen Sie einen anderen Termin.';
    }
  }

  function handleSlotSelect(): void {
    slotNotice = null;
    slotError = undefined;
  }

  function focusFirstError(): void {
    const order: NikolausDetailsField[] = [
      'familyName',
      'email',
      'phone',
      'street',
      'postalCode',
      'city',
      'addressNotes',
      'childrenCount',
      'withKrampus',
      'hidingPlace',
      'notes',
    ];
    const first = order.find((name) => errors[name]);
    const target = slotError
      ? document.querySelector<HTMLElement>(`#${ID_PREFIX}-slots input:not(:disabled)`)
      : first === 'withKrampus'
        ? document.querySelector<HTMLElement>(`input[name="${ID_PREFIX}-krampus"]`)
        : first
          ? document.getElementById(`${ID_PREFIX}-${first}`)
          : null;
    target?.focus();
  }

  /** Moves focus to the message that answers the send and scrolls it into view. */
  async function showResult(id: string): Promise<void> {
    await tick();
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    // Instant: the form above may be replaced by a shorter message, which cancels smooth scrolling
    target?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (submitting || fullyBooked) return;

    submitError = null;
    const validation = validateDetailsForm(details);
    errors = validation.errors;
    slotError = chosenSlot ? undefined : 'Bitte wählen Sie einen Termin aus.';
    if (!validation.details || !chosenSlot) {
      focusFirstError();
      return;
    }

    const slot = chosenSlot;
    submitting = true;
    try {
      const altcha = await altchaWidget?.solve();
      if (!altcha) {
        submitError =
          'Die Prüfung, ob Sie ein Mensch sind, hat nicht geklappt. Bitte setzen Sie das Häkchen und versuchen Sie es noch einmal.';
        await showResult('nikolaus-submit-error');
        return;
      }
      const request: NikolausBookingRequest = {
        ...validation.details,
        slot: slot.key,
        website,
        altcha,
      };
      await postApi<NikolausBookingCreated>('/nikolaus/bookings', request);
      submitted = { email: request.email, slot };
      fetchNikolausSlots(true);
      await showResult('nikolaus-submitted');
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === 'SLOT_FULL') {
        selectedSlot = null;
        slotNotice = error.message;
        await fetchNikolausSlots(true);
        document
          .getElementById('nikolaus-slot-heading')
          ?.scrollIntoView({ behavior: scrollBehavior() });
      } else if (error instanceof ApiError && error.code === 'EMAIL_EXISTS') {
        duplicateEmail = validation.details.email;
        await tick();
        // Scroll instantly: the form is replaced by a much shorter hint, which cancels smooth scrolling
        document
          .getElementById('nikolaus-duplicate')
          ?.scrollIntoView({ block: 'start', behavior: 'instant' });
      } else {
        submitError =
          error instanceof ApiError && error.code
            ? error.message
            : 'Die Anmeldung konnte leider nicht gespeichert werden. Bitte versuchen Sie es später erneut.';
        await showResult('nikolaus-submit-error');
      }
    } finally {
      submitting = false;
      // Each solved challenge is accepted only once.
      altchaWidget?.reset();
    }
  }
</script>

{#if submitted}
  <div
    id="nikolaus-submitted"
    tabindex="-1"
    class="surface scroll-mt-32 p-6 md:p-8 border-l-4! border-l-success! focus:outline-none"
    role="status"
    aria-live="polite"
  >
    <h3 class="font-serif text-2xl font-semibold text-brand-900">Fast geschafft!</h3>
    <p class="mt-3 text-neutral-800 leading-relaxed">
      Wir haben Ihnen eine E-Mail an <strong>{submitted.email}</strong> geschickt. Ihr Termin am
      <strong>{formatNikolausDate(submitted.slot.date)}</strong> um
      <strong>{submitted.slot.time} Uhr</strong> ist für Sie reserviert.
    </p>
    <p class="mt-3 text-neutral-800 leading-relaxed">
      <strong>Bitte bestätigen Sie den Termin innerhalb von {holdText}</strong> über den Link in der E-Mail
      – erst dann ist er verbindlich gebucht. Keine E-Mail erhalten? Bitte schauen Sie auch im Spam-Ordner
      nach.
    </p>
    <p class="mt-3 text-sm text-neutral-700 leading-relaxed">
      Über den Link in der E-Mail können Sie Ihre Angaben später auch ändern oder auf einen anderen
      freien Termin umbuchen – bis {settings.changeDeadlineHours} Stunden vor Ihrem Termin.
    </p>
  </div>
{:else if duplicateEmail}
  <div
    id="nikolaus-duplicate"
    class="surface scroll-mt-32 p-6 md:p-8 border-l-4! border-l-warning!"
    role="alert"
  >
    <h3 class="font-serif text-2xl font-semibold text-brand-900">
      Für diese Adresse gibt es schon einen Termin
    </h3>
    <p class="mt-3 text-neutral-800 leading-relaxed">
      Unter <strong>{duplicateEmail}</strong> ist bereits ein Nikolaus-Termin gebucht. Pro E-Mail-Adresse
      ist nur ein Termin möglich. Über die Terminverwaltung können Sie Ihren bestehenden Termin aber jederzeit
      ändern oder auf einen anderen freien Termin umbuchen.
    </p>
    <p class="mt-3 text-neutral-800 leading-relaxed">
      Sollen wir Ihnen einen neuen Link zu Ihrer Terminverwaltung an diese Adresse schicken?
    </p>
    <div class="mt-5">
      <NikolausLinkRequest idPrefix="nikolaus-duplicate" email={duplicateEmail} />
    </div>
    <button
      type="button"
      class="mt-5 text-sm font-semibold text-brand-800 underline underline-offset-2 hover:text-brand-900"
      onclick={async () => {
        duplicateEmail = null;
        await tick();
        document.getElementById(`${ID_PREFIX}-email`)?.focus();
      }}
    >
      Stattdessen eine andere E-Mail-Adresse verwenden
    </button>
  </div>
{:else if nikolausStore.loading}
  <div role="status" aria-live="polite" class="surface p-6">
    <span class="sr-only">Freie Termine werden geladen …</span>
    <div class="skeleton-element h-6 w-48 rounded"></div>
    <div class="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {#each [1, 2, 3, 4, 5, 6, 7, 8] as i (i)}
        <div class="skeleton-element h-16 rounded-md"></div>
      {/each}
    </div>
  </div>
{:else if nikolausStore.error || slots.length === 0}
  <article role="alert" class="surface p-6 border-l-4! border-l-danger!">
    <h3 class="text-lg font-semibold text-brand-900">Termine konnten nicht geladen werden</h3>
    <p class="mt-1 text-sm text-neutral-700">
      Bitte laden Sie die Seite neu oder versuchen Sie es später erneut. Bei Problemen erreichen Sie
      uns unter <a class="underline" href="mailto:kontakt@stamm-phoenix.de">
        kontakt@stamm-phoenix.de
      </a>.
    </p>
    <ProblemMeldenLink class="text-link inline-flex min-h-11 items-center text-sm" />
  </article>
{:else}
  {#if fullyBooked}
    <div role="status" class="surface border-l-4! border-l-warning! p-5">
      <h3 class="text-lg font-semibold text-brand-900">Alle Termine sind derzeit ausgebucht</h3>
      <p class="mt-2 text-sm text-neutral-700">
        Bitte schauen Sie später noch einmal vorbei. Wird ein Termin frei, können Sie ihn hier
        buchen. Bei Fragen schreiben Sie an <a
          class="text-link underline"
          href="mailto:kontakt@stamm-phoenix.de"
        >
          kontakt@stamm-phoenix.de
        </a>.
      </p>
    </div>
  {/if}
  <form class="space-y-8" novalidate onsubmit={handleSubmit}>
    <!-- Step 1: slot selection -->
    <fieldset class="surface p-5 md:p-6" aria-describedby="nikolaus-slot-hint">
      <legend class="sr-only">Termin wählen</legend>
      <h3
        id="nikolaus-slot-heading"
        class="scroll-mt-32 font-serif text-xl font-semibold text-brand-900"
      >
        1. Termin wählen
      </h3>
      <p id="nikolaus-slot-hint" class="mt-1 text-sm text-neutral-700">
        Jeder Besuch dauert maximal 30 Minuten. Bereits ausgebuchte Zeiten sind ausgegraut.
      </p>

      <NikolausSlotPicker
        {slots}
        bind:selected={selectedSlot}
        idPrefix={ID_PREFIX}
        error={slotError}
        notice={slotNotice}
        onselect={handleSlotSelect}
      />
    </fieldset>

    <!-- Step 2: contact data -->
    <fieldset class="surface p-5 md:p-6" disabled={fullyBooked}>
      <legend class="sr-only">Ihre Angaben</legend>
      <h3 class="font-serif text-xl font-semibold text-brand-900">2. Ihre Angaben</h3>

      <div class="mt-5">
        <NikolausDetailsFields bind:details bind:errors idPrefix={ID_PREFIX} area={settings.area} />

        <!-- Honeypot for bots, hidden from humans and assistive technology -->
        <div class="hp" aria-hidden="true">
          <label for="nikolaus-website">Website</label>
          <input
            id="nikolaus-website"
            type="text"
            tabindex="-1"
            autocomplete="off"
            bind:value={website}
          />
        </div>
      </div>
    </fieldset>

    <AltchaWidget bind:this={altchaWidget} />

    <!-- Step 3: submit -->
    <div class="flex flex-col gap-4 border-t border-neutral-200 pt-6 md:flex-row md:items-center">
      <div class="flex-1 text-sm text-neutral-800" aria-live="polite">
        {#if chosenSlot}
          Gewählter Termin: <strong>
            {formatNikolausDate(chosenSlot.date)}, {chosenSlot.time}–{chosenSlot.endTime} Uhr
          </strong>
        {:else}
          Noch kein Termin gewählt.
        {/if}
      </div>
      <ActionButton
        variant="primary"
        type="submit"
        class="px-6 disabled:cursor-wait"
        disabled={submitting || fullyBooked || !chosenSlot || chosenSlot.available === 0}
        aria-busy={submitting}
      >
        {submitting ? 'Wird gesendet …' : 'Termin verbindlich anfragen'}
      </ActionButton>
    </div>

    {#if submitError}
      <p
        id="nikolaus-submit-error"
        tabindex="-1"
        class="scroll-mt-32 border-l-4 border-danger py-1 pl-4 text-sm font-semibold text-danger focus:outline-none"
        role="alert"
      >
        {submitError}
      </p>
    {/if}

    <p class="text-xs leading-relaxed text-neutral-700">
      Wir verwenden Ihre Angaben ausschließlich für die Planung und Durchführung des Nikolausbesuchs
      und löschen sie spätestens einen Monat nach dem letzten Besuch der Saison. Für die
      Kartenanzeige wird Ihre Adresse an Microsoft Azure Maps übermittelt. Die Prüfung, ob Sie ein
      Mensch sind, rechnet kurz in Ihrem Browser – ohne Cookies und ohne Drittanbieter. Mehr dazu
      unter
      <a class="underline" href="/datenschutz#nikolaus">Datenschutz</a>.
    </p>
  </form>
{/if}

<style>
  .hp {
    position: absolute;
    left: -10000px;
    width: 1px;
    height: 1px;
    overflow: hidden;
  }
</style>
