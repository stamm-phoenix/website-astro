<script lang="ts">
  import ActionButton from './ui/ActionButton.svelte';
  import StaffPageHead from './StaffPageHead.svelte';
  import { HELP_CONTACTS } from '../lib/helpContacts';

  /** After a new login in a window of its own: leads back to the window that waits for it. */
  let stays = $state(false);

  function close(): void {
    window.close();
    // A browser only closes windows that a page opened itself; otherwise nothing happens
    setTimeout(() => (stays = !window.closed), 300);
  }
</script>

<StaffPageHead href="/leitendenbereich/wieder-angemeldet" />
<div class="space-y-3">
  <ActionButton variant="primary" type="button" onclick={close}>Fenster schließen</ActionButton>
  {#if stays}
    <p role="status" class="text-sm text-neutral-700">
      Dieses Fenster lässt sich von hier nicht schließen. Schließe es selbst und tippe im anderen
      Fenster auf „Speichern“.
    </p>
  {/if}
  <p class="text-neutral-700">
    Klappt das Speichern trotzdem nicht, schreib an
    <a class="text-link underline" href={`mailto:${HELP_CONTACTS.technik}`}>
      {HELP_CONTACTS.technik}
    </a>.
  </p>
</div>
