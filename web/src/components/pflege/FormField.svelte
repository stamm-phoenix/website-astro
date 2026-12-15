<script lang="ts">
  import type { Snippet } from 'svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import { onFormAttempt } from '../../lib/formFeedback';

  interface Props {
    /** Id of the input; used for the label and the ids of hint and error. */
    id: string;
    name?: string;
    label: string;
    /** Contenteditable controls receive their name through aria-labelledby. */
    labelAs?: 'label' | 'span';
    error?: string;
    /** Short note under the field, for what the input needs (format, example). */
    hint?: string;
    /** Explanation behind an „(i)“ next to the label, for a rule the field cannot show. */
    info?: string;
    optional?: boolean;
    class?: string;
    /** Receives the attributes to spread onto the input. */
    children: Snippet<
      [
        {
          id: string;
          name: string | undefined;
          'aria-invalid': 'true' | undefined;
          'aria-describedby': string | undefined;
        },
      ]
    >;
  }

  let {
    id,
    name = id,
    label,
    labelAs = 'label',
    error,
    hint,
    info,
    optional = false,
    class: className = '',
    children,
  }: Props = $props();

  let root = $state<HTMLElement | null>(null);
  /** The message the person corrected by editing the field; the next attempt shows it again. */
  let corrected = $state<string | undefined>();
  /** Only errors of a save attempt are taken back on edit; checks while typing stay visible. */
  let attempted = $state(false);
  const shownError = $derived(error && error !== corrected ? error : undefined);

  $effect(() => {
    const form = root?.closest('form');
    if (form)
      return onFormAttempt(form, () => {
        corrected = undefined;
        attempted = true;
      });
  });

  function edited(): void {
    if (attempted) corrected = error;
  }

  const describedBy = $derived(
    [hint ? `${id}-hint` : '', shownError ? `${id}-error` : ''].filter(Boolean).join(' ') ||
      undefined
  );
</script>

<!-- An edit takes back the field's error at once, like in the Belege -->
<div class="form-field {className}" bind:this={root} oninput={edited} onchange={edited}>
  <svelte:element
    this={labelAs}
    for={labelAs === 'label' ? id : undefined}
    id="{id}-label"
    class="form-label {info ? 'inline' : ''}"
  >
    {label}
    {#if optional}<span class="font-normal text-neutral-700">(optional)</span>{/if}
  </svelte:element>
  {#if info}<InfoHint {label} text={info} class="ml-1" />{/if}
  {@render children({
    id,
    name,
    'aria-invalid': shownError ? 'true' : undefined,
    'aria-describedby': describedBy,
  })}
  {#if hint}
    <p id="{id}-hint" class="mt-1 text-xs text-neutral-700">{hint}</p>
  {/if}
  {#if shownError}
    <p id="{id}-error" class="mt-1 text-sm text-danger">{shownError}</p>
  {/if}
</div>
