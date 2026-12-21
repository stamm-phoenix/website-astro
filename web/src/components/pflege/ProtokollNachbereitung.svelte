<script lang="ts">
  import type { StaffProtokoll } from '../../../../api/lib/protokolle-model';
  import ProtokollTerminBlock from './ProtokollTerminBlock.svelte';

  interface Props {
    protokoll: StaffProtokoll;
    newestArchivId: string | null;
    recognitionConfigured: boolean;
    notify: (text: string, kind?: 'success' | 'warning' | 'error') => void;
  }

  let { protokoll, newestArchivId, recognitionConfigured, notify }: Props = $props();

  /** Minutes whose next meeting is shown: approved and sent ones, and the newest archived. */
  function showsTermin(protokoll: StaffProtokoll): boolean {
    return (
      protokoll.status === 'Freigegeben' ||
      protokoll.status === 'Verschickt' ||
      (protokoll.status === 'Archiv' &&
        (protokoll.id === newestArchivId || protokoll.termin !== null))
    );
  }
</script>

{#if showsTermin(protokoll)}
  <ProtokollTerminBlock {protokoll} {recognitionConfigured} {notify} />
  <a
    class="text-link inline-flex min-h-11 items-center text-sm"
    href="/leitendenbereich/aufgaben/vorschlaege?protokoll={encodeURIComponent(protokoll.id)}"
  >
    Aufgaben aus diesem Protokoll prüfen
  </a>
{/if}
