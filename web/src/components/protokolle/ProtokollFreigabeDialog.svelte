<script lang="ts">
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import { aufgabenAnzahl } from '../../lib/protokollEditor';

  /**
   * Confirms the approval of minutes. Every leader may approve; one's own minutes need the box
   * „ohne zweite Person“ ticked, so skipping the review is a deliberate choice.
   */
  interface Props {
    open: boolean;
    /** Title of the minutes, named in the question. */
    title: string;
    /** Whether the user wrote the minutes. */
    own: boolean;
    /** Whether the minutes are still a draft, i.e. nobody reviewed them. */
    draft: boolean;
    /** What the approval does and whether the minutes can still change. */
    consequence: string;
    /** Tasks of the minutes that the approval creates in the module Aufgaben. */
    aufgaben?: number;
    /** Names of the people mentioned with `@`, who get a note after the approval (#547). */
    erwaehnte?: string[];
    /** Proposals of the check for corrections nobody took over or dropped yet. */
    offeneKorrekturen?: number;
    /** Version of the minutes being approved; a new version needs the box ticked again. */
    version: string;
    busy: boolean;
    error: string | null;
    onclose: () => void;
    onconfirm: (ownConfirmed: boolean) => void;
    /** Loads the current version after a conflict; the box must then be ticked again. */
    onreload?: () => Promise<void>;
  }
  let {
    open,
    title,
    own,
    draft,
    consequence,
    aufgaben = 0,
    erwaehnte = [],
    offeneKorrekturen = 0,
    version,
    busy,
    error,
    onclose,
    onconfirm,
    onreload,
  }: Props = $props();

  let ownConfirmed = $state(false);
  let missing = $state(false);

  // Opening the dialog or loading another version clears the tick: it confirms only the
  // version the user saw
  $effect(() => {
    void version;
    if (open) {
      ownConfirmed = false;
      missing = false;
    }
  });
</script>

<ConfirmDialog
  {open}
  title={`„${title}“ freigeben?`}
  tone="neutral"
  submitLabel="Freigeben"
  busyLabel="Wird freigegeben …"
  {busy}
  error={missing
    ? 'Setz erst das Häkchen, wenn du dein Protokoll ohne zweite Person freigeben willst.'
    : error}
  {onclose}
  onreload={onreload
    ? async () => {
        await onreload();
        ownConfirmed = false;
        missing = false;
      }
    : undefined}
  onconfirm={() => {
    if (own && !ownConfirmed) {
      missing = true;
      return;
    }
    onconfirm(ownConfirmed);
  }}
>
  <p>{consequence}</p>
  {#if aufgaben > 0}
    <p class="text-sm text-neutral-700">
      Dabei {aufgaben === 1 ? 'wird' : 'werden'} aus dem Protokoll {aufgabenAnzahl(aufgaben)} im Modul
      Aufgaben angelegt.
    </p>
  {/if}
  {#if erwaehnte.length > 0}
    <p class="text-sm text-neutral-700">
      Eine Mail bekommen nach der Freigabe: {erwaehnte.join(', ')}.
    </p>
  {/if}
  {#if offeneKorrekturen > 0}
    <p class="text-sm text-warning">
      {offeneKorrekturen === 1
        ? 'Ein Korrekturvorschlag ist noch offen.'
        : `${offeneKorrekturen} Korrekturvorschläge sind noch offen.`}
    </p>
  {/if}
  {#if draft && !own}
    <p class="text-sm text-neutral-700">
      Noch nicht im Review: Gib es nur frei, wenn du es selbst durchgesehen hast.
    </p>
  {/if}
  {#if own}
    <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input
        type="checkbox"
        class="size-5 shrink-0"
        bind:checked={ownConfirmed}
        onchange={() => (missing = false)}
      />
      Ich habe mein Protokoll selbst geprüft und gebe es ohne zweite Person frei.
    </label>
  {/if}
</ConfirmDialog>
