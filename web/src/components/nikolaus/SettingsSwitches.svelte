<script lang="ts">
  import InfoHint from '../ui/InfoHint.svelte';
  import Schalter from '../ui/Schalter.svelte';

  interface Props {
    publicActive: boolean;
    staffActive: boolean;
    maintenance: boolean;
    /** Saved states; a note appears when the choice changes them. */
    savedStaffActive: boolean;
    savedMaintenance: boolean;
  }
  let {
    publicActive = $bindable(),
    staffActive = $bindable(),
    maintenance = $bindable(),
    savedStaffActive,
    savedMaintenance,
  }: Props = $props();
</script>

<section class="surface p-5 md:p-6" aria-labelledby="switches-heading">
  <h2 id="switches-heading" class="font-serif text-xl font-bold text-brand-900">Betrieb</h2>
  <div class="mt-2 divide-y divide-neutral-200">
    <div class="flex items-center gap-x-1">
      <Schalter label="Online-Anmeldung aktiv" bind:checked={publicActive} />
      <InfoHint
        label="Online-Anmeldung"
        text="Familien können auf der Website buchen und umbuchen."
      />
    </div>
    <div class="flex items-center gap-x-1">
      <Schalter label="Nikolausverwaltung aktiv" bind:checked={staffActive} />
      <InfoHint label="Nikolausverwaltung" text="Zeigt die Nikolaus-Module im Leitendenbereich." />
    </div>
    <div class="flex items-center gap-x-1">
      <Schalter label="Wartungsmodus" bind:checked={maintenance} />
      <InfoHint
        label="Wartungsmodus"
        text="Sperrt alle Änderungen (Familien und Leitende). Nur bei Störungen."
      />
    </div>
  </div>
  {#if !staffActive && savedStaffActive}
    <p class="mt-4 text-sm text-warning">
      Nach dem Speichern verschwinden Anmeldungen, Dispo, Route und Helfende für alle.
    </p>
  {/if}
  {#if maintenance && !savedMaintenance}
    <p class="mt-4 border-l-2 border-warning py-1 pl-3 text-sm text-warning">
      Nach dem Speichern werden alle Änderungen abgelehnt, bis der Wartungsmodus wieder aus ist.
    </p>
  {/if}
</section>
