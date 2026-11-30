<script lang="ts">
  import FormField from '../pflege/FormField.svelte';

  interface Props {
    /** Name and mobile number of the contact on the visit days; both empty means none. */
    name: string;
    phone: string;
    nameError?: string;
    phoneError?: string;
  }
  let { name = $bindable(), phone = $bindable(), nameError, phoneError }: Props = $props();
</script>

<section class="surface p-5 md:p-6" aria-labelledby="contact-heading">
  <h2 id="contact-heading" class="font-serif text-xl font-bold text-brand-900">
    Kontakt am Besuchstag
  </h2>
  <p class="mt-1 text-sm text-neutral-700">
    Notfallnummer für Familien am Besuchstag; sie sehen sie ab zwei Stunden vor ihrem Termin.
  </p>
  <div class="mt-4 grid gap-5 md:grid-cols-2">
    <FormField id="contactName" label="Name" optional error={nameError}>
      {#snippet children(attrs)}
        <input {...attrs} type="text" autocomplete="off" class="form-input" bind:value={name} />
      {/snippet}
    </FormField>
    <FormField id="contactPhone" label="Handynummer" optional error={phoneError}>
      {#snippet children(attrs)}
        <input {...attrs} type="tel" autocomplete="off" class="form-input" bind:value={phone} />
      {/snippet}
    </FormField>
  </div>
</section>
