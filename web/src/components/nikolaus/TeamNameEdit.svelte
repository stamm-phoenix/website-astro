<script lang="ts">
  /**
   * Gives a team of a day a name (or changes or removes it), shown next to its letter. A name
   * changes no plan, so it works on locked days too.
   */
  import ActionButton from '../ui/ActionButton.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import { errorMessage, sendApi } from '../../lib/api';
  import { TEAM_NAME_MAX } from '../../lib/nikolausTeamName';
  import type { Notice } from '../../lib/status';

  interface Props {
    date: string;
    team: string;
    label?: string;
    /** The names of the day after saving, with the day they were saved for. */
    onsaved: (names: Record<string, string>, date: string) => void;
  }
  let { date, team, label, onsaved }: Props = $props();

  let editing = $state(false);
  let value = $state('');
  let busy = $state(false);
  let notice = $state<Notice | null>(null);
  const inputId = $derived(`teamname-${date}-${team}`);

  function open(): void {
    value = label ?? '';
    notice = null;
    editing = true;
  }

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    busy = true;
    notice = null;
    // The day as asked, also if the page shows another one when the answer comes
    const day = date;
    try {
      const saved = await sendApi<{ names: Record<string, string> }>(
        'PUT',
        `/intern/pflege/nikolaus-teamname?date=${encodeURIComponent(day)}`,
        { team, name: value }
      );
      onsaved(saved.names, day);
      editing = false;
      notice = {
        text: saved.names[team] ? 'Name gespeichert.' : 'Name entfernt.',
        kind: 'success',
      };
    } catch (error) {
      notice = {
        text: errorMessage(
          error,
          `Der Name von Team ${team} wurde nicht gespeichert. Deine Eingabe ist noch da. Versuch es noch einmal.`
        ),
        kind: 'error',
      };
    } finally {
      busy = false;
    }
  }
</script>

<div class="text-sm">
  {#if editing}
    <form class="flex flex-wrap items-end gap-2" onsubmit={save}>
      <label class="min-w-0 flex-1" for={inputId}>
        <span class="form-label">Name von Team {team}</span>
        <input
          id={inputId}
          class="form-input"
          maxlength={TEAM_NAME_MAX}
          placeholder="z. B. Rentiere"
          bind:value
        />
      </label>
      <ActionButton type="submit" variant="primary" disabled={busy}>
        {busy ? 'Speichert …' : 'Speichern'}
      </ActionButton>
      <ActionButton type="button" variant="secondary" onclick={() => (editing = false)}>
        Abbrechen
      </ActionButton>
    </form>
  {:else}
    <button
      type="button"
      class="inline-flex min-h-11 items-center font-semibold text-link underline"
      onclick={open}
    >
      {label ? 'Teamnamen ändern' : 'Teamnamen festlegen'}<span class="sr-only">
        (Team {team})
      </span>
    </button>
  {/if}
  <StatusNotice message={notice?.text ?? null} kind={notice?.kind} />
</div>
