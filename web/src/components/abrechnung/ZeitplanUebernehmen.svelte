<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import { zeitplanFreitext } from '../../lib/abrechnungStore.svelte';
  import type { AbrechnungSession } from '../../lib/abrechnungStore.svelte';
  import { errorMessage } from '../../lib/api';
  import { confirmAction } from '../../lib/confirm';
  import { MAX_ZEITBLOECKE_PRO_TAG, mitAktionTagen } from '../../lib/kurzbeschreibung';
  import {
    MAX_ZEITPLAN_SEITEN,
    ZEITPLAN_DATEITYPEN,
    ZeitplanDateiError,
    beschreibeZeitplan,
    leseZeitplan,
  } from '../../lib/zeitplanDatei';
  import type { GelesenerZeitplan } from '../../lib/zeitplanDatei';
  import type { Abrechnung } from '../../lib/types/abrechnung';

  interface Props {
    abrechnung: Abrechnung;
    session: AbrechnungSession;
    /** The lines typed per day in „Zeilen einfügen“ that are not taken over yet. */
    zeilen: Record<string, string>;
    blockCount: number;
    /** Shows the result of an action next to the Zeitplan. */
    say: (text: string, kind?: 'success' | 'error' | 'warning') => void;
    /** Called when reading starts, to clear the previous result. */
    onstart: () => void;
    /** Receives `reset`, which aborts a running read and clears the description. */
    reset?: () => void;
  }

  let {
    abrechnung,
    session,
    zeilen,
    blockCount,
    say,
    onstart,
    reset = $bindable(),
  }: Props = $props();

  const FREITEXT_BEISPIEL =
    'z. B. Wir fahren mit den Jupfis ins Zeltlager, damit sie lernen, selbst ein Lager aufzubauen. Am Samstag reisen wir um 10 Uhr an und bauen auf, nachmittags gibt es ein Geländespiel und abends Lagerfeuer. Am Sonntag nach dem Frühstück um 8 bauen wir ab und fahren gegen 13 Uhr heim.';

  const event = $derived(abrechnung.event);
  const kurz = $derived(session.kurzbeschreibung);

  let reading = $state<string | null>(null);
  let fileInput = $state<HTMLInputElement | null>(null);
  let controller: AbortController | null = null;
  onDestroy(() => controller?.abort());

  // The description typed in the free text mode; kept in the store so it survives a change of tab
  let freitextOffen = $state(untrack(() => !!zeitplanFreitext[abrechnung.event.id]?.trim()));
  const freitext = $derived(zeitplanFreitext[event.id] ?? '');

  reset = () => {
    controller?.abort();
    delete zeitplanFreitext[event.id];
    freitextOffen = false;
  };

  /** How a result names its source in the messages, e.g. „aus „Plan.pdf““. */
  interface Herkunft {
    /** „aus „Plan.pdf““ or „aus deiner Beschreibung“ */
    aus: string;
    /** „In „Plan.pdf““ or „In deiner Beschreibung“ */
    in: string;
    /** What to do instead when nothing was found. */
    sonst: string;
  }

  /**
   * Reads a Zeitplan from a file or a description and takes it over, after asking when it would
   * replace one. Returns whether everything read was taken over.
   */
  async function uebernehmen(
    herkunft: Herkunft,
    lesen: (signal: AbortSignal) => Promise<GelesenerZeitplan | null>,
    label: string
  ): Promise<boolean> {
    // The days read replace the shown ones; lines not taken over must not lose their day
    if (Object.values(zeilen).some((text) => text.trim() !== '')) {
      say(
        'Übernimm oder verwirf zuerst die Zeilen unter „Zeilen einfügen“ und versuche es dann noch einmal.',
        'warning'
      );
      return false;
    }
    controller?.abort();
    controller = new AbortController();
    reading = label;
    onstart();
    // Changed or reset while reading: the answer belongs to an older state and is dropped
    const vorher = JSON.stringify(session.kurzbeschreibung);
    try {
      const zeitplan = await lesen(controller.signal);
      if (JSON.stringify(session.kurzbeschreibung) !== vorher) {
        say(
          'Die Kurzbeschreibung wurde geändert, während der Zeitplan gelesen wurde. Es wurde nichts übernommen; versuche es noch einmal.',
          'warning'
        );
        return false;
      }
      if (!zeitplan) {
        say(
          'Zeitpläne lesen lassen ist gerade nicht möglich. Trage den Zeitplan bitte selbst ein.',
          'warning'
        );
        return false;
      }
      const count = zeitplan.tage.reduce((sum, tag) => sum + tag.bloecke.length, 0);
      // Found, including blocks beyond 30 a day the page cannot take
      const gefunden = count + (zeitplan.ausgelassen ?? 0);
      const fehlen =
        gefunden > count
          ? ` ${gefunden - count} der ${gefunden} gefundenen Blöcke passen nicht (höchstens ${MAX_ZEITBLOECKE_PRO_TAG} pro Tag) und fehlen danach.`
          : '';
      if (count === 0 && !zeitplan.einleitung) {
        say(`${herkunft.in} wurde kein Zeitplan gefunden. ${herkunft.sonst}`, 'warning');
        return false;
      }
      if (
        count > 0 &&
        blockCount > 0 &&
        !(await confirmAction({
          title: 'Zeitplan ersetzen?',
          message: `Den bisherigen Zeitplan (${blockCount} ${blockCount === 1 ? 'Block' : 'Blöcke'}) durch die ${count} Blöcke ${herkunft.aus} ersetzen?${fehlen}`,
          confirmLabel: 'Zeitplan ersetzen',
          tone: 'neutral',
        }))
      ) {
        say('Zeitplan nicht übernommen. Es wurde nichts geändert.', 'warning');
        return false;
      }
      const neu = mitAktionTagen(zeitplan.tage, event.start_date, event.end_date);
      const days = neu.filter((tag) => tag.bloecke.length > 0).length;
      const taken = neu.reduce((sum, tag) => sum + tag.bloecke.length, 0);
      if (count > 0) session.kurzbeschreibung.tage = neu;
      const einleitung = !!zeitplan.einleitung && !kurz.einleitung.trim();
      if (einleitung) session.kurzbeschreibung.einleitung = zeitplan.einleitung!;
      if (count > 0) {
        say(
          `Zeitplan ${herkunft.aus} übernommen: ${days} ${days === 1 ? 'Tag' : 'Tage'}, ${taken} ${taken === 1 ? 'Block' : 'Blöcke'}${taken < gefunden ? ` von ${gefunden}` : ''}${einleitung ? ' und die Zielsetzung' : ''}. ${taken < gefunden ? `Mehr als ${MAX_ZEITBLOECKE_PRO_TAG} Blöcke passen nicht an einen Tag; trage die fehlenden zusammengefasst selbst ein.` : 'Prüfe ihn bitte und passe ihn an.'}`,
          taken < gefunden ? 'warning' : 'success'
        );
        // Only a complete result lets go of the description; otherwise it stays to be shortened
        return taken >= gefunden;
      }
      if (einleitung) {
        say(`Zielsetzung ${herkunft.aus} übernommen. Einen Zeitplan enthält sie nicht.`);
        return true;
      }
      say(
        `${herkunft.in} steht kein Zeitplan, nur eine Zielsetzung. Deine Zielsetzung bleibt unverändert; nichts wurde übernommen.`,
        'warning'
      );
      return false;
    } catch (error: unknown) {
      if (controller?.signal.aborted) return false;
      say(
        error instanceof ZeitplanDateiError
          ? error.message
          : errorMessage(
              error,
              'Der Zeitplan konnte nicht gelesen werden. Es wurde nichts geändert. Versuche es noch einmal oder trage ihn selbst ein.'
            ),
        'error'
      );
      return false;
    } finally {
      reading = null;
    }
  }

  async function readFile(file: File): Promise<void> {
    await uebernehmen(
      {
        aus: `aus „${file.name}“`,
        in: `In „${file.name}“`,
        sonst: 'Wähle eine andere Datei oder trage ihn selbst ein.',
      },
      (signal) => leseZeitplan(event.id, file, signal),
      `„${file.name}“ wird gelesen`
    );
    if (fileInput) fileInput.value = '';
  }

  async function toggleFreitext(): Promise<void> {
    freitextOffen = !freitextOffen;
    if (freitextOffen) {
      await tick();
      document.getElementById('zeitplan-freitext')?.focus();
    }
  }

  async function sendFreitext(): Promise<void> {
    const text = freitext.trim();
    if (!text) return;
    const done = await uebernehmen(
      {
        aus: 'aus deiner Beschreibung',
        in: 'In deiner Beschreibung',
        sonst: 'Ergänze Tage, Uhrzeiten und Programmpunkte und versuche es noch einmal.',
      },
      (signal) => beschreibeZeitplan(event.id, text, signal),
      'Kurzbeschreibung wird erstellt'
    );
    if (done) {
      delete zeitplanFreitext[event.id];
      freitextOffen = false;
    }
  }
</script>

<div class="flex flex-wrap items-center justify-between gap-3">
  <h2 id="zeitplan-titel" class="font-serif text-lg font-semibold text-brand-900">
    Zeitplan
    {#if blockCount > 0}
      <span class="ml-1 font-sans text-sm font-normal text-neutral-700">
        ({blockCount}
        {blockCount === 1 ? 'Block' : 'Blöcke'})
      </span>
    {/if}
  </h2>
  <div class="flex flex-wrap items-center gap-2">
    <input
      bind:this={fileInput}
      type="file"
      accept={ZEITPLAN_DATEITYPEN}
      class="sr-only"
      id="zeitplan-datei"
      tabindex="-1"
      onchange={(e) => {
        const file = e.currentTarget.files?.[0];
        if (file) void readFile(file);
      }}
    />
    <ActionButton
      variant="secondary"
      disabled={reading !== null}
      onclick={() => fileInput?.click()}
    >
      Aus Datei übernehmen
    </ActionButton>
    <ActionButton
      variant="secondary"
      disabled={reading !== null}
      aria-expanded={freitextOffen}
      aria-controls="zeitplan-freitext-bereich"
      onclick={toggleFreitext}
    >
      In eigenen Worten beschreiben
    </ActionButton>
    <InfoHint label="Zeitplan übernehmen">
      <p>
        Hast du den Zeitplan schon als Foto, PDF (die ersten {MAX_ZEITPLAN_SEITEN} Seiten) oder Excel-Tabelle?
        Dann wird er daraus gelesen und hier eingetragen. Die Datei selbst wird nicht gespeichert.
      </p>
      <p class="mt-2">
        Oder beschreibe den Ablauf in eigenen Worten. Daraus werden einmal Zielsetzung und Zeitplan
        erstellt, ohne Rückfragen.
      </p>
      <p class="mt-2">Prüfe die übernommenen Blöcke, bevor du das PDF herunterlädst.</p>
    </InfoHint>
  </div>
</div>

{#if freitextOffen}
  <div id="zeitplan-freitext-bereich" class="mt-4 max-w-3xl">
    <label class="block">
      <span class="form-label">Ablauf der Aktion</span>
      <textarea
        id="zeitplan-freitext"
        class="form-input min-h-40"
        rows="7"
        maxlength={10_000}
        disabled={reading !== null}
        value={freitext}
        oninput={(e) => (zeitplanFreitext[event.id] = e.currentTarget.value)}
        placeholder={FREITEXT_BEISPIEL}></textarea>
    </label>
    <div class="mt-2 flex flex-wrap gap-2">
      <ActionButton
        variant="primary"
        disabled={reading !== null || !freitext.trim()}
        onclick={sendFreitext}
      >
        Kurzbeschreibung erstellen
      </ActionButton>
      <ActionButton
        variant="secondary"
        disabled={reading !== null}
        onclick={() => (freitextOffen = false)}
      >
        Schließen
      </ActionButton>
    </div>
  </div>
{/if}

{#if reading}
  <div role="status" class="mt-3 text-sm text-neutral-700">
    <p>{reading}. Das dauert bis zu einer halben Minute …</p>
    <div class="mt-2 h-1.5 w-full max-w-md overflow-hidden rounded bg-neutral-200">
      <div class="zeitplan-progress h-full w-1/3 rounded bg-brand-900"></div>
    </div>
  </div>
{/if}

<style>
  .zeitplan-progress {
    animation: zeitplan-progress 1.4s ease-in-out infinite;
  }
  @keyframes zeitplan-progress {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(300%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .zeitplan-progress {
      animation: none;
      width: 100%;
      opacity: 0.4;
    }
  }
</style>
