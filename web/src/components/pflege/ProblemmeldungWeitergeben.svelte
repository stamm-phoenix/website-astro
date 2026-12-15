<script lang="ts">
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import { buildIssueBody, PROBLEM_LABELS } from '../../lib/problemMelden';
  import type { StaffProblemMeldung } from '../../lib/problemMelden';

  /** The last look at what leaves the website before a report is passed on to the technicians. */
  interface Props {
    meldung: StaffProblemMeldung;
    /** Where the entry is created, e.g. `stamm-phoenix/website-astro`. */
    ziel?: string;
    busy: boolean;
    error: string | null;
    onclose: () => void;
    onconfirm: () => void;
  }
  let { meldung, ziel, busy, error, onclose, onconfirm }: Props = $props();

  const text = $derived(
    buildIssueBody(meldung.draft.body, {
      id: Number(meldung.id),
      createdAt: meldung.createdAt,
      entry: meldung.entry,
      environment: meldung.environment,
      context: meldung.context,
      contact: meldung.contact,
    })
  );
  const art = $derived(
    PROBLEM_LABELS.find((label) => label.id === meldung.draft.label)?.label ?? meldung.draft.label
  );
</script>

<ConfirmDialog
  open
  title="An die Technik weitergeben?"
  tone="neutral"
  submitLabel="An die Technik weitergeben"
  busyLabel="Wird weitergegeben …"
  {busy}
  {error}
  {onclose}
  {onconfirm}
>
  <div class="space-y-3">
    {#if ziel}
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt class="text-neutral-700">Eintrag in</dt>
        <dd class="min-w-0 [overflow-wrap:anywhere]">{ziel}</dd>
      </dl>
    {/if}
    <InfoHint
      label="An die Technik weitergeben"
      text="Der Eintrag ist öffentlich sichtbar. Die E-Mail-Adresse für Rückfragen und die Meldung im Original werden nicht mitgesendet."
    />
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt class="text-neutral-700">Art</dt>
      <dd>{art}</dd>
      <dt class="text-neutral-700">Titel</dt>
      <dd class="[overflow-wrap:anywhere]">{meldung.draft.title}</dd>
    </dl>
    <pre
      class="surface-muted max-h-64 overflow-auto whitespace-pre-wrap p-3 text-sm [overflow-wrap:anywhere]">{text}</pre>
  </div>
</ConfirmDialog>
