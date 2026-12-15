<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import { problemDetails } from '../../lib/problemDetails';
  import { assessment, assessmentFailure } from '../../lib/problemAnzeige';
  import type { StaffProblemMeldung } from '../../lib/problemMelden';

  /** What a visitor reported, the technical details and the automatic assessment. */
  interface Props {
    meldung: StaffProblemMeldung;
    /** The report is still open, so it can be assessed again. */
    open: boolean;
    busy: boolean;
    onassess: () => void;
  }
  let { meldung, open, busy, onassess }: Props = $props();

  const details = $derived(problemDetails(meldung));
</script>

<section aria-labelledby="pm-original" class="space-y-2">
  <h3 id="pm-original" class="font-serif text-lg text-brand-900">Meldung</h3>
  <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{meldung.description}</p>
  {#if meldung.steps}
    <p class="text-sm font-semibold">Vorher gemacht</p>
    <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{meldung.steps}</p>
  {/if}
  {#if meldung.expected}
    <p class="text-sm font-semibold">Erwartet</p>
    <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{meldung.expected}</p>
  {/if}
  {#if meldung.contact}
    <p class="text-sm font-semibold">Rückfragen an</p>
    <p>
      <a
        class="text-link [overflow-wrap:anywhere]"
        href={`mailto:${encodeURIComponent(meldung.contact)}`}
      >
        {meldung.contact}
      </a>
    </p>
  {/if}
</section>

<section aria-labelledby="pm-details" class="space-y-2">
  <h3 id="pm-details" class="font-serif text-lg text-brand-900">Technische Angaben</h3>
  <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
    {#each details as [name, value] (name)}
      <dt class="text-neutral-700">{name}</dt>
      <dd class="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
    {/each}
  </dl>
</section>

<section aria-labelledby="pm-ai" class="space-y-2">
  <h3 id="pm-ai" class="font-serif text-lg text-brand-900">Automatische Einschätzung</h3>
  {#if meldung.ai.status === 'fertig'}
    {@const ai = assessment(meldung)}
    {#if ai}<StatusLabel label={ai.label} tone={ai.tone} dot />{/if}
    <p class="text-sm">{meldung.ai.reason}</p>
  {:else if meldung.ai.status === 'fehler'}
    <p class="text-sm text-danger">
      Die Einschätzung ist fehlgeschlagen: {assessmentFailure(meldung.ai.error)}. Die Meldung ist
      gespeichert.
    </p>
  {:else if meldung.ai.status === 'nicht_eingerichtet'}
    <p class="text-sm">Es ist keine automatische Einschätzung eingerichtet.</p>
  {:else}
    <p class="text-sm">Die Einschätzung steht noch aus.</p>
  {/if}
  {#if open && meldung.ai.status !== 'fertig'}
    <ActionButton variant="secondary" type="button" disabled={busy} onclick={onassess}>
      Noch einmal einschätzen
    </ActionButton>
  {/if}
</section>
