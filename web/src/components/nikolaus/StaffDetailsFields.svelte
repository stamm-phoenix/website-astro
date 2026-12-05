<script lang="ts">
  import FormField from '../pflege/FormField.svelte';
  import { NIKOLAUS_CHILDREN_RANGE, NIKOLAUS_MAX_LENGTH } from '../../lib/nikolausConfig';
  import type { NikolausDetailsField } from '../../lib/nikolausConfig';
  import type { NikolausDetailsForm } from '../../lib/types/nikolaus';

  /** The details of a Nikolaus booking as leaders change them, in the order of the booking form. */
  interface Props {
    form: NikolausDetailsForm;
    errors: Partial<Record<NikolausDetailsField, string>>;
    /** Shown under the e-mail field while the address differs from the saved one. */
    emailNote?: string;
  }

  let { form = $bindable(), errors = $bindable(), emailNote }: Props = $props();

  const max = NIKOLAUS_MAX_LENGTH;

  function clear(field: NikolausDetailsField): void {
    if (errors[field]) errors = { ...errors, [field]: undefined };
  }
</script>

<fieldset class="grid gap-4 sm:grid-cols-2">
  <legend class="mb-2 font-semibold text-brand-900">Kontakt</legend>
  <FormField
    id="nd-familyName"
    label="Familienname"
    error={errors.familyName}
    class="sm:col-span-2"
  >
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        maxlength={max.familyName}
        bind:value={form.familyName}
        oninput={() => clear('familyName')}
      />
    {/snippet}
  </FormField>
  <FormField id="nd-email" label="E-Mail" error={errors.email} hint={emailNote}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        type="email"
        class="form-input"
        maxlength={max.email}
        bind:value={form.email}
        oninput={() => clear('email')}
      />
    {/snippet}
  </FormField>
  <FormField id="nd-phone" label="Telefon" error={errors.phone}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        type="tel"
        class="form-input"
        maxlength={max.phone}
        bind:value={form.phone}
        oninput={() => clear('phone')}
      />
    {/snippet}
  </FormField>
</fieldset>

<fieldset class="grid gap-4 sm:grid-cols-[2fr_1fr_2fr]">
  <legend class="mb-2 font-semibold text-brand-900">Adresse</legend>
  <FormField id="nd-street" label="Straße und Hausnummer" error={errors.street}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        maxlength={max.street}
        bind:value={form.street}
        oninput={() => clear('street')}
      />
    {/snippet}
  </FormField>
  <FormField id="nd-postalCode" label="PLZ" error={errors.postalCode}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        inputmode="numeric"
        maxlength="5"
        bind:value={form.postalCode}
        oninput={() => clear('postalCode')}
      />
    {/snippet}
  </FormField>
  <FormField id="nd-city" label="Ort" error={errors.city}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        class="form-input"
        maxlength={max.city}
        bind:value={form.city}
        oninput={() => clear('city')}
      />
    {/snippet}
  </FormField>
  <FormField
    id="nd-addressNotes"
    label="Hinweise zur Adresse"
    optional
    error={errors.addressNotes}
    class="sm:col-span-3"
  >
    {#snippet children(attrs)}
      <textarea
        {...attrs}
        class="form-input"
        rows="2"
        maxlength={max.addressNotes}
        placeholder="z. B. Hinterhaus, Klingel „Müller/Huber“"
        bind:value={form.addressNotes}
        oninput={() => clear('addressNotes')}></textarea>
    {/snippet}
  </FormField>
</fieldset>

<fieldset class="grid gap-4 sm:grid-cols-2">
  <legend class="mb-2 font-semibold text-brand-900">Besuch</legend>
  <FormField id="nd-childrenCount" label="Kinder" error={errors.childrenCount}>
    {#snippet children(attrs)}
      <input
        {...attrs}
        type="number"
        class="form-input max-w-32"
        inputmode="numeric"
        min={NIKOLAUS_CHILDREN_RANGE.min}
        max={NIKOLAUS_CHILDREN_RANGE.max}
        step="1"
        bind:value={form.childrenCount}
        oninput={() => clear('childrenCount')}
      />
    {/snippet}
  </FormField>
  <fieldset aria-describedby={errors.withKrampus ? 'nd-withKrampus-error' : undefined}>
    <legend class="form-label">Krampus</legend>
    <div class="flex flex-wrap gap-x-6">
      <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="radio"
          name="nd-krampus"
          value="ja"
          class="size-6 shrink-0 accent-[var(--color-action)]"
          bind:group={form.withKrampus}
          onchange={() => clear('withKrampus')}
        />
        Darf mit reinkommen
      </label>
      <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="radio"
          name="nd-krampus"
          value="nein"
          class="size-6 shrink-0 accent-[var(--color-action)]"
          bind:group={form.withKrampus}
          onchange={() => clear('withKrampus')}
        />
        Bleibt draußen
      </label>
    </div>
    {#if errors.withKrampus}
      <p id="nd-withKrampus-error" class="mt-1 text-sm text-danger">{errors.withKrampus}</p>
    {/if}
  </fieldset>
  <FormField
    id="nd-hidingPlace"
    label="Ablageort für Geschenke, Zettel und Spende"
    error={errors.hidingPlace}
    class="sm:col-span-2"
  >
    {#snippet children(attrs)}
      <textarea
        {...attrs}
        class="form-input"
        rows="2"
        maxlength={max.hidingPlace}
        bind:value={form.hidingPlace}
        oninput={() => clear('hidingPlace')}></textarea>
    {/snippet}
  </FormField>
  <FormField id="nd-notes" label="Bemerkungen" optional error={errors.notes} class="sm:col-span-2">
    {#snippet children(attrs)}
      <textarea
        {...attrs}
        class="form-input"
        rows="2"
        maxlength={max.notes}
        bind:value={form.notes}
        oninput={() => clear('notes')}></textarea>
    {/snippet}
  </FormField>
</fieldset>
