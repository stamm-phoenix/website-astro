<script lang="ts">
  import { faktorText } from '../../lib/essensplanungEinplanung';
  import type { Platz } from '../../lib/essensplanungEinplanung';
  import { mahlzeitOrt } from '../../lib/essensplanungOrt';

  /** Where a dish is planned: „Eingeplant: Tag 1, Mittagessen ×0,5, …“. */

  interface Props {
    plaetze: Platz[];
  }
  let { plaetze }: Props = $props();

  const text = $derived(
    plaetze
      .map(({ mahlzeit, einplanung }) =>
        [mahlzeitOrt(mahlzeit), faktorText(einplanung.faktor)].filter(Boolean).join(' ')
      )
      .join(', ')
  );
</script>

<p class="text-sm text-neutral-700">
  {#if plaetze.length}Eingeplant: {text}{:else}Noch nicht eingeplant.{/if}
</p>
