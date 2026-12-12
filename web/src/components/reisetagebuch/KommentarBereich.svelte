<script lang="ts">
  import { ApiError, errorMessage } from '../../lib/api';
  import { confirmAction } from '../../lib/confirm';
  import { formatDateTime } from '../../lib/format';
  import {
    REISE_KOMMENTAR_MAX,
    type ReiseKommentar,
  } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    /** Unique per post or photo, for the ids of the fields. */
    id: string;
    /** The comments of this post or photo, oldest first. */
    kommentare: ReiseKommentar[];
    onsenden: (text: string) => Promise<void>;
    onloeschen: (kommentarId: number) => Promise<void>;
    /** Light text for the dark large view of the photos. */
    dunkel?: boolean;
  }
  let { id, kommentare, onsenden, onloeschen, dunkel = false }: Props = $props();

  let offen = $state(false);
  let text = $state('');
  let busy = $state(false);
  let fehler = $state<string | null>(null);

  const knopf = $derived(
    kommentare.length === 0
      ? 'Kommentieren'
      : `${kommentare.length} ${kommentare.length === 1 ? 'Kommentar' : 'Kommentare'}`
  );

  async function senden(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!text.trim()) {
      fehler = 'Bitte schreib einen Kommentar.';
      return;
    }
    busy = true;
    fehler = null;
    try {
      await onsenden(text);
      text = '';
    } catch (e) {
      fehler =
        e instanceof ApiError && e.fields?.text
          ? e.fields.text
          : errorMessage(
              e,
              'Dein Kommentar wurde nicht gesendet. Er steht noch im Feld; versuche es noch einmal.'
            );
    } finally {
      busy = false;
    }
  }

  async function loeschen(kommentar: ReiseKommentar): Promise<void> {
    const ok = await confirmAction({
      title: 'Kommentar löschen?',
      message: `„${kommentar.text.slice(0, 80)}${kommentar.text.length > 80 ? ' …' : ''}“ von ${kommentar.name}`,
    });
    if (!ok) return;
    busy = true;
    fehler = null;
    try {
      await onloeschen(kommentar.id);
    } catch (e) {
      fehler = errorMessage(e, 'Der Kommentar wurde nicht gelöscht. Versuche es noch einmal.');
    } finally {
      busy = false;
    }
  }
</script>

<div class="space-y-2 {dunkel ? 'text-white' : ''}">
  <button
    type="button"
    class="min-h-11 text-sm font-medium underline {dunkel ? 'text-white' : 'text-link'}"
    aria-expanded={offen}
    aria-controls={`${id}-kommentare`}
    onclick={() => (offen = !offen)}
  >
    {knopf}
  </button>
  {#if offen}
    <div id={`${id}-kommentare`} class="space-y-3">
      {#if kommentare.length > 0}
        <ul class="space-y-2" aria-label="Kommentare">
          {#each kommentare as kommentar (kommentar.id)}
            <li class="rounded-lg px-3 py-2 {dunkel ? 'bg-white/10' : 'surface-muted'}">
              <p class="text-sm {dunkel ? 'text-white/80' : 'text-neutral-700'}">
                <span class="font-semibold {dunkel ? 'text-white' : 'text-neutral-900'}">
                  {kommentar.name}
                </span>
                {#if kommentar.gast}
                  <span
                    class="rounded px-1 text-xs {dunkel
                      ? 'bg-white/20 text-white'
                      : 'bg-neutral-200 text-neutral-800'}"
                  >
                    Gast
                  </span>
                {/if}
                · {formatDateTime(kommentar.am)}
              </p>
              <p class="whitespace-pre-line [overflow-wrap:anywhere]">{kommentar.text}</p>
              {#if kommentar.darfLoeschen}
                <button
                  type="button"
                  class="min-h-11 text-sm underline {dunkel ? 'text-white' : 'text-danger'}"
                  disabled={busy}
                  onclick={() => void loeschen(kommentar)}
                >
                  Löschen
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      <form class="space-y-2" novalidate onsubmit={senden}>
        <label for={`${id}-text`} class="sr-only">Dein Kommentar</label>
        <textarea
          id={`${id}-text`}
          class="form-input min-h-20"
          maxlength={REISE_KOMMENTAR_MAX}
          placeholder="Schreib einen Kommentar"
          bind:value={text}></textarea>
        {#if fehler}<p class="text-sm {dunkel ? 'text-white' : 'text-danger'}" role="alert">
            {fehler}
          </p>{/if}
        <button
          type="submit"
          class="min-h-11 rounded-md px-4 font-semibold {dunkel
            ? 'bg-white text-black'
            : 'bg-[var(--color-dpsg-blue)] text-white'}"
          disabled={busy}
        >
          {busy ? 'Wird gesendet …' : 'Kommentar senden'}
        </button>
      </form>
    </div>
  {/if}
</div>
