<script lang="ts">
  import type { ReiseBeitragArt } from '../../../../api/lib/reisetagebuch-model';

  /** Whether a post is at a place (a pin) or on the way between two places (a line). */
  interface Props {
    art: ReiseBeitragArt;
    onchange?: () => void;
  }
  let { art = $bindable(), onchange }: Props = $props();

  const ARTEN: { id: ReiseBeitragArt; icon: string; name: string }[] = [
    { id: 'ort', icon: '📍', name: 'An einem Ort' },
    { id: 'unterwegs', icon: '🧭', name: 'Unterwegs' },
  ];
</script>

<fieldset>
  <legend class="form-label">Beitrag</legend>
  <div class="grid grid-cols-2 gap-2">
    {#each ARTEN as a (a.id)}
      <label
        class="flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 px-3 py-2 text-center sm:flex-row sm:gap-2 font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 {art ===
        a.id
          ? 'border-[var(--color-dpsg-blue)] text-brand-900'
          : 'border-neutral-300 text-neutral-700'}"
      >
        <input
          type="radio"
          name="reise-beitrag-art"
          value={a.id}
          class="sr-only"
          bind:group={art}
          onchange={() => onchange?.()}
        />
        <span aria-hidden="true">{a.icon}</span>
        <span>
          {a.name}
          {#if art === a.id}<span aria-hidden="true">✓</span>{/if}
        </span>
      </label>
    {/each}
  </div>
</fieldset>
