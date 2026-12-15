<script lang="ts">
  import { ApiError, errorMessage } from '../../lib/api';
  import { reaktionNamen } from '../../lib/reisetagebuchResonanz';
  import { EMOJI_GRUPPEN } from '../../lib/reiseEmojiAuswahl';
  import type { ReiseReaktion } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    /** The reactions of this post or photo. */
    reaktionen: ReiseReaktion[];
    onreagiere: (emoji: string) => Promise<void>;
    /** Light text for the dark large view of the photos. */
    dunkel?: boolean;
    /** Shows who reacted with which emoji; for the people who write. */
    namenZeigen?: boolean;
    /** Unique per bar, for the ids of the panels. */
    id: string;
  }
  let { reaktionen, onreagiere, dunkel = false, namenZeigen = false, id }: Props = $props();

  let auswahl = $state(false);
  let wer = $state(false);
  let eigenes = $state('');
  let busy = $state(false);
  let fehler = $state<string | null>(null);

  async function reagiere(emoji: string): Promise<void> {
    busy = true;
    fehler = null;
    try {
      await onreagiere(emoji);
      auswahl = false;
      eigenes = '';
    } catch (e) {
      fehler =
        e instanceof ApiError && e.fields?.emoji
          ? e.fields.emoji
          : errorMessage(e, 'Die Reaktion wurde nicht gespeichert. Versuche es noch einmal.');
    } finally {
      busy = false;
    }
  }

  const rahmen = $derived(dunkel ? 'border-white/30' : 'border-neutral-300');
  const schrift = $derived(dunkel ? 'text-white' : 'text-neutral-900');
  const link = $derived(dunkel ? 'text-white' : 'text-link');
</script>

<div class="space-y-1">
  <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Reaktionen">
    {#each reaktionen as reaktion (reaktion.emoji)}
      <button
        type="button"
        class="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full border px-2 text-sm {reaktion.ich
          ? 'border-[var(--color-dpsg-blue)] bg-[var(--color-dpsg-blue)]/10 font-semibold'
          : rahmen} {schrift}"
        aria-pressed={reaktion.ich}
        aria-label={`${reaktion.emoji} ${reaktion.anzahl}: ${reaktionNamen(reaktion.namen)}`}
        title={reaktionNamen(reaktion.namen)}
        disabled={busy}
        onclick={() => void reagiere(reaktion.emoji)}
      >
        <span aria-hidden="true">{reaktion.emoji}</span>
        <span aria-hidden="true">{reaktion.anzahl}</span>
      </button>
    {/each}
    <button
      type="button"
      class="inline-flex min-h-11 items-center pr-3 text-sm underline {link} {reaktionen.length > 0
        ? 'pl-3'
        : ''}"
      aria-expanded={auswahl}
      aria-controls={`${id}-emojis`}
      onclick={() => (auswahl = !auswahl)}
    >
      {auswahl ? 'Schließen' : 'Reagieren'}
    </button>
    {#if namenZeigen && reaktionen.length > 0}
      <button
        type="button"
        class="inline-flex min-h-11 items-center rounded-full px-3 text-sm underline {link}"
        aria-expanded={wer}
        aria-controls={`${id}-wer`}
        onclick={() => (wer = !wer)}
      >
        Wer hat reagiert?
      </button>
    {/if}
  </div>

  {#if wer && namenZeigen}
    <ul id={`${id}-wer`} class="space-y-0.5 text-sm {dunkel ? 'text-white' : 'text-neutral-800'}">
      {#each reaktionen as reaktion (reaktion.emoji)}
        <li class="[overflow-wrap:anywhere]">
          <span aria-hidden="true">{reaktion.emoji}</span>
          <span class="sr-only">{reaktion.emoji}:</span>
          {reaktion.namen.join(', ')}
        </li>
      {/each}
    </ul>
  {/if}

  {#if auswahl}
    <div
      id={`${id}-emojis`}
      class="space-y-3 rounded-lg border p-3 {rahmen} {dunkel ? 'bg-black/60' : 'bg-surface'}"
    >
      {#each EMOJI_GRUPPEN as gruppe (gruppe.name)}
        <div role="group" aria-label={gruppe.name}>
          <p class="mb-1 text-xs font-semibold {dunkel ? 'text-white' : 'text-neutral-700'}">
            {gruppe.name}
          </p>
          <div class="flex flex-wrap gap-1">
            {#each gruppe.emojis as emoji (emoji)}
              {@const meine = reaktionen.find((r) => r.emoji === emoji)?.ich ?? false}
              <button
                type="button"
                class="inline-flex size-11 items-center justify-center rounded-lg text-xl {meine
                  ? 'bg-[var(--color-dpsg-blue)]/15'
                  : ''}"
                aria-pressed={meine}
                aria-label={`Mit ${emoji} reagieren`}
                disabled={busy}
                onclick={() => void reagiere(emoji)}
              >
                {emoji}
              </button>
            {/each}
          </div>
        </div>
      {/each}
      <form
        class="flex items-end gap-2"
        onsubmit={(event) => {
          event.preventDefault();
          if (eigenes.trim()) void reagiere(eigenes.trim());
        }}
      >
        <label class="min-w-0 flex-1 text-sm {schrift}">
          Anderes Emoji
          <input
            class="form-input mt-1 w-full text-xl"
            maxlength="16"
            autocomplete="off"
            placeholder="z. B. 🦔"
            bind:value={eigenes}
          />
        </label>
        <button
          type="submit"
          class="min-h-11 rounded-lg border px-4 text-sm font-medium {rahmen} {schrift}"
          disabled={busy || !eigenes.trim()}
        >
          Reagieren
        </button>
      </form>
    </div>
  {/if}
  {#if fehler}<p class="text-sm {dunkel ? 'text-white' : 'text-danger'}" role="alert">
      {fehler}
    </p>{/if}
</div>
