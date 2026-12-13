<script lang="ts">
  import { umfangText } from '../../lib/reisetagebuch';
  import { autorenText, dauerText, geteiltText, laender } from '../../lib/reiseUebersicht';
  import type { ReiseTagebuch } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    tagebuch: ReiseTagebuch;
    /** Guests do not see with whom the diary is shared. */
    gast?: boolean;
  }
  let { tagebuch, gast = false }: Props = $props();

  const fotos = $derived(tagebuch.beitraege.reduce((n, b) => n + b.fotos.length, 0));
  const zeilen = $derived(
    [
      { icon: 'ort', text: laender(tagebuch).join(', ') },
      {
        icon: 'tag',
        text: dauerText(
          tagebuch.beitraege[0]?.datum ?? null,
          tagebuch.beitraege.at(-1)?.datum ?? null
        ),
      },
      {
        icon: 'beitrag',
        text: tagebuch.beitraege.length > 0 ? umfangText(tagebuch.beitraege.length, fotos) : '',
      },
      { icon: 'autoren', text: autorenText(tagebuch) },
      { icon: 'geteilt', text: gast ? '' : geteiltText(tagebuch) },
    ].filter((zeile) => zeile.text)
  );
</script>

<ul class="mt-3 space-y-1.5 text-neutral-800" aria-label="Überblick">
  {#each zeilen as zeile (zeile.icon)}
    <li class="flex items-start gap-2 [overflow-wrap:anywhere]">
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="mt-0.5 shrink-0 text-neutral-700"
        aria-hidden="true"
      >
        {#if zeile.icon === 'ort'}
          <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle
            cx="12"
            cy="10"
            r="2.5"
          />
        {:else if zeile.icon === 'tag'}
          <rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" />
        {:else if zeile.icon === 'beitrag'}
          <rect x="3.5" y="4" width="17" height="16" rx="2" /><path
            d="M7.5 9h9M7.5 13h9M7.5 17h5"
          />
        {:else if zeile.icon === 'autoren'}
          <path d="M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20" /><circle
            cx="9.5"
            cy="7.5"
            r="3.5"
          /><path d="M21 20v-1.5a4 4 0 0 0-3-3.9M15.5 4.1a3.5 3.5 0 0 1 0 6.8" />
        {:else}
          <circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle
            cx="18"
            cy="19"
            r="2.5"
          /><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
        {/if}
      </svg>
      <span>{zeile.text}</span>
    </li>
  {/each}
</ul>
