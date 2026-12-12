<script lang="ts">
  import ActionButton from '../ui/ActionButton.svelte';
  import CopyCode from '../ui/CopyCode.svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import Schalter from '../ui/Schalter.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import { errorMessage, sendApi } from '../../lib/api';
  import { confirmAction } from '../../lib/confirm';
  import { formatDateTime } from '../../lib/format';
  import type { ReiseGast, ReiseTagebuch } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    tagebuch: ReiseTagebuch;
    onchanged: (tagebuch: ReiseTagebuch, text: string) => void;
  }
  let { tagebuch, onchanged }: Props = $props();

  let busy = $state(false);
  let meldung = $state<{ text: string; fehler: boolean } | null>(null);

  const gastLink = $derived(tagebuch.gastLink);
  const offen = $derived(tagebuch.gaeste.filter((g) => g.status === 'angefragt'));
  const frei = $derived(tagebuch.gaeste.filter((g) => g.status === 'freigegeben'));
  const basis = typeof window === 'undefined' ? '' : window.location.origin;

  async function aendere(
    arbeit: () => Promise<{ tagebuch: ReiseTagebuch; text: string }>,
    fehler: string
  ): Promise<void> {
    busy = true;
    meldung = null;
    try {
      const { tagebuch: neu, text } = await arbeit();
      onchanged(neu, text);
      meldung = { text, fehler: false };
    } catch (e) {
      meldung = { text: errorMessage(e, fehler), fehler: true };
    } finally {
      busy = false;
    }
  }

  function linkAendern(body: { link?: 'neu' | 'aus'; autoFreigabe?: boolean }, text: string) {
    return aendere(
      async () => ({
        tagebuch: await sendApi<ReiseTagebuch>(
          'PATCH',
          `/intern/reisetagebuch/${tagebuch.id}/gastlink`,
          body
        ),
        text,
      }),
      'Der Einladungslink wurde nicht geändert. Versuche es noch einmal.'
    );
  }

  async function neuerLink(): Promise<void> {
    const ok = await confirmAction({
      title: 'Neuen Einladungslink erstellen?',
      message:
        'Der bisherige Link funktioniert danach nicht mehr. Gäste, die schon Zugang haben, behalten ihn.',
      confirmLabel: 'Neuen Link erstellen',
      tone: 'neutral',
    });
    if (ok) await linkAendern({ link: 'neu' }, 'Neuer Einladungslink erstellt.');
  }

  async function linkAus(): Promise<void> {
    const ok = await confirmAction({
      title: 'Einladungslink abschalten?',
      message:
        'Niemand kann danach neu Zugang anfragen. Gäste, die schon Zugang haben, behalten ihn.',
      confirmLabel: 'Link abschalten',
    });
    if (ok) await linkAendern({ link: 'aus' }, 'Einladungslink abgeschaltet.');
  }

  function aktion(gast: ReiseGast, art: 'freigeben' | 'erneut-senden'): Promise<void> {
    return aendere(
      async () => {
        const antwort = await sendApi<{ tagebuch: ReiseTagebuch; mailGesendet: boolean }>(
          'POST',
          `/intern/reisetagebuch/${tagebuch.id}/gaeste/${gast.id}`,
          { aktion: art }
        );
        const erfolg =
          art === 'freigeben'
            ? `${gast.name} hat jetzt Zugang. Der Link ging per E-Mail raus.`
            : `Link an ${gast.name} verschickt.`;
        return {
          tagebuch: antwort.tagebuch,
          text: antwort.mailGesendet
            ? erfolg
            : `${art === 'freigeben' ? `${gast.name} hat jetzt Zugang, aber` : 'Der Zugang bleibt, aber'} die E-Mail ging nicht raus. Kopiere den Link und schick ihn selbst, oder versuche es später noch einmal.`,
        };
      },
      art === 'freigeben'
        ? `${gast.name} hat keinen Zugang bekommen. Versuche es noch einmal.`
        : `Der Link an ${gast.name} wurde nicht verschickt. Versuche es noch einmal.`
    );
  }

  async function entfernen(gast: ReiseGast): Promise<void> {
    const anfrage = gast.status === 'angefragt';
    const ok = await confirmAction({
      title: anfrage ? `Anfrage von ${gast.name} ablehnen?` : `Zugang von ${gast.name} entfernen?`,
      message: anfrage
        ? 'Die Person bekommt keine Nachricht darüber.'
        : 'Der persönliche Link funktioniert danach nicht mehr.',
      confirmLabel: anfrage ? 'Ablehnen' : 'Zugang entfernen',
    });
    if (!ok) return;
    await aendere(
      async () => ({
        tagebuch: (
          await sendApi<{ tagebuch: ReiseTagebuch }>(
            'DELETE',
            `/intern/reisetagebuch/${tagebuch.id}/gaeste/${gast.id}`
          )
        ).tagebuch,
        text: anfrage
          ? `Anfrage von ${gast.name} abgelehnt.`
          : `${gast.name} hat keinen Zugang mehr.`,
      }),
      'Das hat nicht geklappt. Versuche es noch einmal.'
    );
  }
</script>

<section aria-labelledby="reise-gaeste" class="space-y-4 border-t border-neutral-300 pt-4">
  <h3 id="reise-gaeste" class="font-serif text-lg font-semibold text-brand-900">
    Gäste ohne Konto
    <InfoHint
      label="Gäste ohne Konto"
      text="Wer den Einladungslink hat, fragt mit Name und E-Mail-Adresse an. Nach deiner Freigabe kommt ein persönlicher Link per E-Mail. Gäste lesen, reagieren und kommentieren; Beiträge schreiben sie nicht."
    />
  </h3>

  {#if offen.length > 0}
    <div>
      <h4 id="reise-anfragen" class="font-semibold text-neutral-900">Anfragen ({offen.length})</h4>
      <ul class="divide-y divide-neutral-200" aria-label="Offene Anfragen">
        {#each offen as gast (gast.id)}
          <li class="space-y-2 py-3">
            <p class="[overflow-wrap:anywhere]">
              <span class="font-medium">{gast.name}</span>
              <span class="block text-sm text-neutral-700">{gast.email}</span>
            </p>
            <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ActionButton
                variant="primary"
                disabled={busy}
                onclick={() => void aktion(gast, 'freigeben')}
              >
                Freigeben
              </ActionButton>
              <button
                type="button"
                class="min-h-11 text-danger underline"
                disabled={busy}
                onclick={() => void entfernen(gast)}
              >
                Ablehnen
              </button>
            </div>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if gastLink?.link}
    <CopyCode code={`${basis}${gastLink.link}`} label="Einladungslink" wrap />
    <Schalter
      label="Anfragen automatisch freigeben"
      bind:checked={
        () => gastLink?.autoFreigabe ?? false,
        (value) =>
          void linkAendern(
            { autoFreigabe: value },
            value ? 'Anfragen werden automatisch freigegeben.' : 'Anfragen gibst du selbst frei.'
          )
      }
      disabled={busy}
    />
    <div class="flex flex-wrap gap-x-4 text-sm">
      <button
        type="button"
        class="text-link min-h-11 underline"
        disabled={busy}
        onclick={neuerLink}
      >
        Neuen Link erstellen
      </button>
      <button
        type="button"
        class="min-h-11 text-danger underline"
        disabled={busy}
        onclick={linkAus}
      >
        Link abschalten
      </button>
    </div>
  {:else}
    <ActionButton
      variant="secondary"
      class="w-full sm:w-auto"
      disabled={busy}
      onclick={() => void linkAendern({ link: 'neu' }, 'Einladungslink erstellt.')}
    >
      Einladungslink erstellen
    </ActionButton>
  {/if}

  {#if meldung}
    <p class="text-sm {meldung.fehler ? 'text-danger' : 'text-neutral-800'}" role="status">
      {meldung.text}
    </p>
  {/if}

  {#if frei.length > 0}
    <div>
      <h4 class="font-semibold text-neutral-900">Gäste mit Zugang ({frei.length})</h4>
      <ul class="divide-y divide-neutral-200" aria-label="Gäste mit Zugang">
        {#each frei as gast (gast.id)}
          <li class="space-y-1 py-3">
            <p class="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
              <span class="font-medium">{gast.name}</span>
              <StatusLabel
                label={gast.zuletztDa
                  ? `Zuletzt da ${formatDateTime(gast.zuletztDa)}`
                  : 'Noch nicht geöffnet'}
              />
            </p>
            <p class="text-sm text-neutral-700 [overflow-wrap:anywhere]">{gast.email}</p>
            <div class="flex flex-wrap items-center gap-x-4">
              {#if gast.link}
                <CopyCode code={`${basis}${gast.link}`} label={`Link von ${gast.name}`} compact />
              {/if}
              <button
                type="button"
                class="text-link min-h-11 underline"
                disabled={busy}
                onclick={() => void aktion(gast, 'erneut-senden')}
              >
                Link nochmal schicken
              </button>
              <button
                type="button"
                class="min-h-11 text-danger underline"
                disabled={busy}
                onclick={() => void entfernen(gast)}
              >
                Entfernen
              </button>
            </div>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</section>
