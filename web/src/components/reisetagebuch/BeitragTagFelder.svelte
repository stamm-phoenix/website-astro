<script lang="ts">
  import FormField from '../pflege/FormField.svelte';
  import GermanDateInput from '../ui/GermanDateInput.svelte';
  import type { ReihenfolgeOption } from '../../lib/reiseUnterwegs';

  /** Day of a post and its place among the other posts of that day. */
  interface Props {
    datum: string;
    nach: number | null;
    optionen: ReihenfolgeOption[];
    /** Shown under the day while it lies far outside the trip. */
    hinweis?: string | null;
    errorDatum?: string;
    errorNach?: string;
    ondatum: (datum: string) => void;
    onnach: (nach: number | null) => void;
  }
  let { datum, nach, optionen, hinweis, errorDatum, errorNach, ondatum, onnach }: Props = $props();
</script>

<div class="grid gap-4 sm:grid-cols-2">
  <FormField id="reise-datum" label="Tag" error={errorDatum}>
    {#snippet children(attrs)}
      <GermanDateInput
        id={attrs.id}
        aria-invalid={attrs['aria-invalid']}
        aria-describedby={attrs['aria-describedby']}
        value={datum}
        required
        onchange={ondatum}
      />
      {#if hinweis}<p role="status" class="mt-1 text-sm text-warning">{hinweis}</p>{/if}
    {/snippet}
  </FormField>

  {#if optionen.length > 1}
    <FormField id="reise-reihenfolge" label="Reihenfolge am Tag" error={errorNach}>
      {#snippet children(attrs)}
        <select
          {...attrs}
          class="form-input"
          value={nach === null ? '' : String(nach)}
          onchange={(event) => {
            const wert = event.currentTarget.value;
            onnach(wert === '' ? null : Number(wert));
          }}
        >
          {#each optionen as option (option.nach ?? 'anfang')}
            <option value={option.nach === null ? '' : String(option.nach)}>{option.text}</option>
          {/each}
        </select>
      {/snippet}
    </FormField>
  {/if}
</div>
