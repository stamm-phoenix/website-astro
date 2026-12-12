<script lang="ts">
  import { onMount } from 'svelte';
  import AltchaWidget from '../AltchaWidget.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import FormField from '../pflege/FormField.svelte';
  import { ApiError, errorMessage, postApi } from '../../lib/api';
  import type { ReiseAnfrageErgebnis } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    /** The secret of the invitation link. */
    link: string;
  }
  let { link }: Props = $props();

  const MAIL = 'kontakt@stamm-phoenix.de';
  let titel = $state<string | null>(null);
  let ladeFehler = $state<string | null>(null);
  let name = $state('');
  let email = $state('');
  let website = $state('');
  let fehler = $state<Record<string, string>>({});
  let formFehler = $state<string | null>(null);
  let sendet = $state(false);
  let ergebnis = $state<ReiseAnfrageErgebnis | null>(null);
  let altchaWidget = $state<AltchaWidget | null>(null);

  onMount(() => {
    postApi<{ titel: string }>('/reisetagebuch/link', { link }, { saves: false })
      .then((antwort) => (titel = antwort.titel))
      .catch((e: unknown) => {
        ladeFehler = errorMessage(
          e,
          'Das Reisetagebuch konnte nicht geladen werden. Prüf deine Internetverbindung und lade die Seite neu.'
        );
      });
  });

  async function senden(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const eigene: Record<string, string> = {};
    if (!name.trim()) eigene.name = 'Bitte gib deinen Namen ein.';
    if (!/^\S+@\S+\.\S+$/.test(email.trim()))
      eigene.email = 'Bitte gib eine gültige E-Mail-Adresse ein.';
    fehler = eigene;
    if (Object.keys(eigene).length > 0) return;
    formFehler = null;
    sendet = true;
    try {
      const altcha = (await altchaWidget?.solve()) ?? null;
      if (!altcha) {
        formFehler =
          'Die Prüfung, ob du ein Mensch bist, hat nicht geklappt. Bitte setz das Häkchen und tippe noch einmal auf „Zugang anfragen“.';
        return;
      }
      ergebnis = await postApi<ReiseAnfrageErgebnis>('/reisetagebuch/anfrage', {
        link,
        name,
        email,
        website,
        altcha,
      });
    } catch (e: unknown) {
      if (e instanceof ApiError && e.fields) fehler = e.fields as Record<string, string>;
      formFehler = errorMessage(
        e,
        `Deine Anfrage wurde nicht gesendet. Deine Eingaben sind noch da. Prüf deine Internetverbindung und tippe noch einmal auf „Zugang anfragen“. Hilft das nicht, schreib uns an ${MAIL}.`
      );
    } finally {
      sendet = false;
      altchaWidget?.reset();
    }
  }
</script>

{#if ladeFehler}
  <p class="text-danger" role="alert">{ladeFehler}</p>
{:else if titel === null}
  <p class="text-neutral-700" role="status">Wird geladen …</p>
{:else if ergebnis}
  <section
    class="max-w-xl border-l-4 border-success bg-success-soft px-4 py-3 text-neutral-900"
    role="status"
    aria-labelledby="reise-anfrage-ergebnis"
  >
    <h2 id="reise-anfrage-ergebnis" class="font-serif text-lg font-semibold">
      {ergebnis.status === 'freigegeben' ? 'Link verschickt' : 'Anfrage gesendet'}
    </h2>
    {#if ergebnis.status === 'freigegeben' && ergebnis.mailGesendet}
      <p class="mt-1">
        Wir haben dir deinen persönlichen Link an {email.trim()} geschickt. Öffne die E-Mail, um das Reisetagebuch
        anzusehen. Ist sie nicht da, schau im Spam-Ordner nach; einen neuen Link schicken wir frühestens
        zehn Minuten später.
      </p>
    {:else if ergebnis.status === 'freigegeben'}
      <p class="mt-1">
        Du hast Zugang, aber die E-Mail mit deinem Link ging nicht raus. Frag noch einmal an oder
        schreib uns an {MAIL}.
      </p>
    {:else}
      <p class="mt-1">
        Sobald jemand deine Anfrage freigibt, bekommst du eine E-Mail an {email.trim()} mit deinem persönlichen
        Link. Hast du schon Zugang, schicken wir dir den Link noch einmal.
      </p>
    {/if}
  </section>
{:else}
  <form class="max-w-xl space-y-4" novalidate onsubmit={senden}>
    <h2 class="font-serif text-2xl font-semibold text-brand-900 [overflow-wrap:anywhere]">
      {titel}
    </h2>
    <p class="text-neutral-800">
      Du wurdest eingeladen, dieses Reisetagebuch anzusehen. Mit Name und E-Mail-Adresse fragst du
      Zugang an. Dein persönlicher Link kommt per E-Mail.
    </p>
    <FormField id="reise-gast-name" label="Dein Name" error={fehler.name}>
      {#snippet children(attrs)}
        <input
          {...attrs}
          class="form-input"
          autocomplete="name"
          maxlength="200"
          placeholder="z. B. Erika Muster"
          bind:value={name}
        />
      {/snippet}
    </FormField>
    <FormField id="reise-gast-email" label="Deine E-Mail-Adresse" error={fehler.email}>
      {#snippet children(attrs)}
        <input
          {...attrs}
          type="email"
          class="form-input"
          autocomplete="email"
          maxlength="254"
          placeholder="z. B. erika@example.de"
          bind:value={email}
        />
      {/snippet}
    </FormField>

    <!-- Honeypot for bots, hidden from humans and assistive technology -->
    <div class="hp" aria-hidden="true">
      <label for="reise-gast-website">Website</label>
      <input
        id="reise-gast-website"
        type="text"
        tabindex="-1"
        autocomplete="off"
        bind:value={website}
      />
    </div>

    <AltchaWidget bind:this={altchaWidget} />

    {#if formFehler}<p class="text-sm text-danger" role="alert">{formFehler}</p>{/if}
    <ActionButton type="submit" variant="primary" class="w-full sm:w-auto" disabled={sendet}>
      {sendet ? 'Wird gesendet …' : 'Zugang anfragen'}
    </ActionButton>
  </form>
{/if}

<style>
  .hp {
    position: absolute;
    left: -10000px;
    width: 1px;
    height: 1px;
    overflow: hidden;
  }
</style>
