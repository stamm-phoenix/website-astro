<script lang="ts">
  import InfoHint from '../ui/InfoHint.svelte';

  interface Props {
    teams: string[];
    selected: string[];
    /** Phone and address were set when the dialog opened. */
    hadContactDetails: boolean;
    vorstand: string;
    ontoggle: (team: string) => void;
  }
  let { teams, selected, hadContactDetails, vorstand, ontoggle }: Props = $props();
  const isVorstand = $derived(selected.includes(vorstand));
</script>

<fieldset>
  <legend class="form-label float-left">Teams</legend>
  <InfoHint
    label="Teams"
    text="Stufen-Teams erscheinen bei den Gruppenstunden auf der Website, „Vorstand“ auf der Vorstandsseite."
    class="ml-1"
  />
  <div class="clear-left mt-1 grid grid-cols-2 gap-x-4">
    {#each teams as team (team)}
      <label class="inline-flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={selected.includes(team)} onchange={() => ontoggle(team)} />
        {team}
      </label>
    {/each}
  </div>
  {#if !isVorstand && hadContactDetails}
    <p role="note" class="mt-1 text-sm text-warning">
      Ohne das Team „{vorstand}“ werden Telefon und Adresse beim Speichern entfernt.
    </p>
  {/if}
</fieldset>
