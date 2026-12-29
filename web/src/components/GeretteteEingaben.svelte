<script lang="ts">
  import ActionButton from './ui/ActionButton.svelte';
  import { confirmAction } from '../lib/confirm';
  import { awaitRescueAccount, hasLegacyRescue, RESCUE_EVENT } from '../lib/geretteteEingaben';
  import { rescueNoticeOnPage } from '../lib/rettungsSpeicher';

  /** Title of the form whose input waits since a new login in the iPhone app. */
  let notice = $state<ReturnType<typeof rescueNoticeOnPage>>(null);
  let legacy = $state(false);
  let authUnavailable = $state(false);

  $effect(() => {
    const update = (): void => {
      notice = rescueNoticeOnPage(Date.now());
      legacy = hasLegacyRescue(Date.now());
    };
    update();
    let active = true;
    void awaitRescueAccount().then((verified) => {
      if (active) authUnavailable = !verified;
    });
    window.addEventListener(RESCUE_EVENT, update);
    return () => {
      active = false;
      window.removeEventListener(RESCUE_EVENT, update);
    };
  });

  async function forget(): Promise<void> {
    const copy = notice;
    if (!copy) return;
    const confirmed = await confirmAction({
      title: 'Gesicherte Eingaben löschen?',
      message: `Die Eingaben für „${copy.dialog}“ von vor der neuen Anmeldung löschen? Danach sind sie weg.`,
      confirmLabel: 'Eingaben löschen',
    });
    if (confirmed) copy.dismiss();
  }
</script>

{#if notice}
  <section aria-labelledby="gerettete-eingaben" class="surface mb-4 space-y-2 p-4">
    <h2 id="gerettete-eingaben" class="font-serif text-lg text-brand-900">
      Deine Eingaben sind gesichert
    </h2>
    <p class="text-neutral-800">
      Öffne „{notice.dialog}“ noch einmal. Das Formular setzt deine Eingaben von vor der neuen
      Anmeldung dann selbst ein. Sie bleiben höchstens eine Stunde in diesem Fenster.
    </p>
    <ActionButton onclick={forget}>Gesicherte Eingaben löschen</ActionButton>
  </section>
{/if}

{#if legacy}
  <p role="status" class="surface mb-4 p-4 text-neutral-800">
    Gesicherte Eingaben aus der vorherigen Version bleiben bis zum Ablauf in diesem Fenster. Zum
    Wiederherstellen braucht die App eine Kontozuordnung.
  </p>
{:else if authUnavailable && !notice}
  <p role="status" class="surface mb-4 p-4 text-neutral-800">
    Die Anmeldung konnte nicht geprüft werden. Die gesicherten Eingaben bleiben in diesem Fenster.
    Lade die Seite erneut, sobald die Verbindung wieder da ist.
  </p>
{/if}
