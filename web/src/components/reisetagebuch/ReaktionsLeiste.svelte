<script lang="ts">
  import { errorMessage } from '../../lib/api';
  import { reaktionNamen } from '../../lib/reisetagebuchResonanz';
  import { REISE_EMOJIS, type ReiseReaktion } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    /** The reactions of this post or photo. */
    reaktionen: ReiseReaktion[];
    onreagiere: (emoji: string) => Promise<void>;
    /** Light text for the dark large view of the photos. */
    dunkel?: boolean;
  }
  let { reaktionen, onreagiere, dunkel = false }: Props = $props();

  let alle = $state(false);
  let busy = $state(false);
  let fehler = $state<string | null>(null);

  const gezeigt = $derived(
    alle
      ? REISE_EMOJIS.map((emoji) => reaktionen.find((r) => r.emoji === emoji) ?? emoji)
      : reaktionen
  );

  async function reagiere(emoji: string): Promise<void> {
    busy = true;
    fehler = null;
    try {
      await onreagiere(emoji);
      alle = false;
    } catch (e) {
      fehler = errorMessage(e, 'Die Reaktion wurde nicht gespeichert. Versuche es noch einmal.');
    } finally {
      busy = false;
    }
  }
</script>

<div class="space-y-1">
  <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Reaktionen">
    {#each gezeigt as eintrag (typeof eintrag === 'string' ? eintrag : eintrag.emoji)}
      {@const emoji = typeof eintrag === 'string' ? eintrag : eintrag.emoji}
      {@const reaktion = typeof eintrag === 'string' ? null : eintrag}
      <button
        type="button"
        class="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full border px-2 text-sm {reaktion?.ich
          ? 'border-[var(--color-dpsg-blue)] bg-[var(--color-dpsg-blue)]/10 font-semibold'
          : dunkel
            ? 'border-white/30'
            : 'border-neutral-300'} {dunkel ? 'text-white' : 'text-neutral-900'}"
        aria-pressed={reaktion?.ich ?? false}
        aria-label={reaktion
          ? `${emoji} ${reaktion.anzahl}: ${reaktionNamen(reaktion.namen)}`
          : `Mit ${emoji} reagieren`}
        title={reaktion ? reaktionNamen(reaktion.namen) : undefined}
        disabled={busy}
        onclick={() => void reagiere(emoji)}
      >
        <span aria-hidden="true">{emoji}</span>
        {#if reaktion}<span aria-hidden="true">{reaktion.anzahl}</span>{/if}
      </button>
    {/each}
    <button
      type="button"
      class="inline-flex min-h-11 items-center rounded-full px-3 text-sm underline {dunkel
        ? 'text-white'
        : 'text-link'}"
      aria-expanded={alle}
      onclick={() => (alle = !alle)}
    >
      {alle ? 'Weniger' : reaktionen.length === 0 ? 'Reagieren' : 'Mehr'}
    </button>
  </div>
  {#if fehler}<p class="text-sm {dunkel ? 'text-white' : 'text-danger'}" role="alert">
      {fehler}
    </p>{/if}
</div>
