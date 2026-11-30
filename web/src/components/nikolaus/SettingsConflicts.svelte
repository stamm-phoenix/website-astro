<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import type { ClearUp } from '../../../../api/lib/nikolaus-config';

  interface Props {
    /** Bookings and plans the settings no longer fit. */
    conflicts: string[];
    /** Whether they may be accepted with „Trotzdem speichern“. */
    acceptable: boolean;
    /** Conflicts accepted with the last save, still to be cleared up in the other modules. */
    followUp: string[];
    /** Which modules have something to do, as the server says. */
    clearUp: ClearUp;
    disabled: boolean;
    onaccept: () => void;
    /** The list of conflicts, so the form can scroll to it. */
    box?: HTMLElement | null;
  }
  let {
    conflicts,
    acceptable,
    followUp,
    clearUp,
    disabled,
    onaccept,
    box = $bindable(null),
  }: Props = $props();
</script>

{#if conflicts.length}
  <div bind:this={box} class="border-l-2 border-danger py-1 pl-3 text-sm text-danger" role="alert">
    <p class="font-semibold">Nicht gespeichert: Das passt nicht zu vorhandenen Daten.</p>
    <ul class="mt-1 list-disc pl-5">
      {#each conflicts as conflict (conflict)}
        <li>{conflict}</li>
      {/each}
    </ul>
    {#if acceptable}
      <p class="mt-1">
        Du kannst trotzdem speichern. Danach verlegst du die Anmeldungen nach Absprache mit den
        Familien und teilst Dispo und Helfende neu ein.
      </p>
      <div class="mt-3">
        <ActionButton variant="danger" type="button" {disabled} onclick={onaccept}>
          Trotzdem speichern
        </ActionButton>
      </div>
    {/if}
  </div>
{/if}

{#if followUp.length}
  <div class="border-l-2 border-warning py-1 pl-3 text-sm" role="status">
    <p class="font-semibold text-warning">Gespeichert. Das ist jetzt noch zu klären:</p>
    <ul class="mt-1 list-disc pl-5 text-neutral-900">
      {#each followUp as conflict (conflict)}
        <li>{conflict}</li>
      {/each}
    </ul>
    <ul class="mt-2 space-y-1">
      {#if clearUp.bookings}
        <li>
          <a class="font-semibold text-brand-800 underline" href="/leitendenbereich/nikolaus">
            Anmeldungen verlegen
          </a>
        </li>
      {/if}
      {#if clearUp.plans}
        <li>
          <a class="font-semibold text-brand-800 underline" href="/leitendenbereich/nikolaus-dispo">
            Dispo neu planen
          </a>
        </li>
        <li>
          <a
            class="font-semibold text-brand-800 underline"
            href="/leitendenbereich/nikolaus-helfende?ansicht=einteilung"
          >
            Helfende neu einteilen
          </a>
        </li>
      {/if}
    </ul>
  </div>
{/if}
