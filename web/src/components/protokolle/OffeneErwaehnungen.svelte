<script lang="ts">
  import { punktNummer } from '../../lib/protokollEditor';
  import { offeneErwaehnungen } from '../../lib/protokollErwaehnung';
  import type { ProtokollPunkt } from '../../../../api/lib/protokoll-editor-model';

  interface Props {
    punkte: ProtokollPunkt[];
    /** The item the caret is in: its last name may still be typed. */
    aktiv: string | null;
  }
  let { punkte, aktiv }: Props = $props();

  /** `@Name` typed without picking a person: plain text, nobody is notified. */
  const offen = $derived(
    punkte
      .flatMap((punkt, index) => [
        { nummer: punktNummer(index), punkt },
        ...punkt.unterpunkte.map((sub, at) => ({ nummer: punktNummer(index, at), punkt: sub })),
      ])
      .flatMap(({ nummer, punkt }) =>
        offeneErwaehnungen(punkt.text, punkt.id === aktiv).map((name) => ({ nummer, name }))
      )
  );
</script>

{#if offen.length > 0}
  <div class="border-l-2 border-warning py-1 pl-4 text-sm" role="status">
    <p class="font-semibold text-warning">Niemand benachrichtigt, weil keine Person gewählt ist:</p>
    <ul class="text-neutral-800">
      {#each offen as eintrag, index (index)}
        <li>
          „@{eintrag.name}“ in Punkt {eintrag.nummer}. Lösche den Namen und wähle die Person aus der
          Liste.
        </li>
      {/each}
    </ul>
  </div>
{/if}
