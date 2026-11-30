<script lang="ts">
  import FilterTabs from '../ui/FilterTabs.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import { MAX_TEAMS_PER_DAY, REQUIRED_ROLES } from '../../lib/nikolausEinteilung';
  import type { TeamCapacity } from '../../lib/nikolausEinteilung';
  import { teamsText } from '../../lib/nikolausTeamzahl';

  interface Props {
    /** Teams the day is planned with right now, maybe tried out. */
    tried: number;
    /** Teams the Steuerung offers. */
    official: number;
    /** How many teams the helpers of the day can staff. */
    cap: TeamCapacity;
    busy: boolean;
    /** Whether this day's number is being taken over right now. */
    applying: boolean;
    ontry: (count: number) => void;
    onapply: () => void;
  }
  let { tried, official, cap, busy, applying, ontry, onapply }: Props = $props();

  const TEAM_COUNT_OPTIONS = Array.from({ length: MAX_TEAMS_PER_DAY }, (_, i) => ({
    value: String(i + 1),
    label: String(i + 1),
  }));
</script>

<div class="surface-muted space-y-3 p-4 text-sm">
  <p class="text-neutral-800">
    {#if cap.ready === 0}
      Kein Team kann losfahren – dafür braucht es {REQUIRED_ROLES.join(' und ')}.
    {:else}
      Leute für
      <strong>
        {cap.ready >= MAX_TEAMS_PER_DAY ? 'mindestens' : 'höchstens'}
        {teamsText(cap.ready)}
      </strong>{cap.complete > 0 ? `, ${cap.complete} davon komplett` : ''}.
    {/if}
    {#if official > cap.ready}
      <span class="text-warning">
        Angeboten {official === 1 ? 'ist' : 'sind'}
        {teamsText(official)} – für
        {teamsText(official - cap.ready)} fehlen Leute.
      </span>
    {/if}
  </p>
  <FilterTabs
    variant="segmented"
    showLabel
    label="Teams zum Ausprobieren (ändert die Steuerung nicht)"
    options={TEAM_COUNT_OPTIONS}
    value={String(tried)}
    onselect={(value) => ontry(Number(value))}
    disabled={busy}
  />
  {#if tried !== official}
    <p class="text-warning">
      Ausprobiert: {teamsText(tried)} statt {official} – gilt erst nach dem Übernehmen.
      {#if tried > official}
        Speichern geht erst danach.
      {/if}
    </p>
    <div class="flex flex-wrap gap-3">
      <ActionButton variant="primary" type="button" disabled={busy} onclick={onapply}>
        {applying ? 'Wird übernommen …' : `${teamsText(tried)} in die Steuerung übernehmen`}
      </ActionButton>
      <ActionButton type="button" disabled={busy} onclick={() => ontry(official)}>
        Zurück auf {teamsText(official)}
      </ActionButton>
    </div>
  {/if}
</div>
