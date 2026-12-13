<script lang="ts">
  import { onMount } from 'svelte';
  import ReiseKarte from './ReiseKarte.svelte';
  import ReiseZeitstrahl from './ReiseZeitstrahl.svelte';
  import ReiseUebersicht from './ReiseUebersicht.svelte';
  import { errorMessage, postApi, sendApi } from '../../lib/api';
  import { gastResonanz } from '../../lib/reisetagebuchResonanz';
  import { kartenPunkte } from '../../lib/reisetagebuch';
  import type { ReiseStreckenVerlauf } from '../../../../api/lib/reisetagebuch-karte';
  import { reiseGastFotoUrl, type ReiseGastAnsicht } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    /** The secret of the personal link. */
    token: string;
  }
  let { token }: Props = $props();

  let ansicht = $state<ReiseGastAnsicht | null>(null);
  let fehler = $state<string | null>(null);

  const tagebuch = $derived(ansicht?.tagebuch ?? null);
  const punkte = $derived(tagebuch ? kartenPunkte(tagebuch.beitraege) : []);
  const leser = $derived(
    tagebuch
      ? [...tagebuch.personen.map((p) => p.name), ...tagebuch.gaeste.map((g) => g.name)].sort(
          (a, b) => a.localeCompare(b, 'de')
        )
      : []
  );

  async function laden(): Promise<void> {
    fehler = null;
    try {
      ansicht = await postApi<ReiseGastAnsicht>(
        '/reisetagebuch/ansehen',
        { token },
        { saves: false }
      );
    } catch (e: unknown) {
      fehler = errorMessage(
        e,
        'Das Reisetagebuch konnte nicht geladen werden. Prüf deine Internetverbindung und lade die Seite neu.'
      );
    }
  }

  onMount(() => {
    void laden();
  });
</script>

{#if fehler}
  <p class="text-danger" role="alert">{fehler}</p>
{:else if !ansicht || !tagebuch}
  <p class="text-neutral-700" role="status">Reisetagebuch wird geladen …</p>
{:else}
  {@const bild = ansicht.bild}
  <div class="space-y-8">
    <section aria-labelledby="reise-gast-titel" class="border-b border-neutral-200 pb-6">
      <h2
        id="reise-gast-titel"
        class="font-serif text-3xl font-semibold text-brand-900 [overflow-wrap:anywhere]"
      >
        {tagebuch.titel}
      </h2>
      <ReiseUebersicht {tagebuch} />
      {#if tagebuch.beschreibung}
        <p class="mt-3 whitespace-pre-line text-neutral-800 [overflow-wrap:anywhere]">
          {tagebuch.beschreibung}
        </p>
      {/if}
      <details class="mt-3 text-sm text-neutral-700">
        <summary class="min-h-11 cursor-pointer py-2">
          Wer das Reisetagebuch sieht ({leser.length})
        </summary>
        <p>{leser.join(', ')}</p>
      </details>
    </section>

    {#if punkte.length > 0}
      <section aria-labelledby="reise-gast-karte">
        <h3
          id="reise-gast-karte"
          class="mb-3 border-b border-neutral-300 pb-2 font-serif text-xl font-semibold text-brand-900"
        >
          Karte
        </h3>
        <ReiseKarte
          beitraege={tagebuch.beitraege}
          kacheln={{ source: 'gast', query: `g=${encodeURIComponent(bild)}` }}
          ladeStrecken={async () =>
            (
              await postApi<{ strecken: ReiseStreckenVerlauf[] }>(
                '/reisetagebuch/strecken',
                { token },
                { saves: false }
              )
            ).strecken}
        />
      </section>
    {/if}

    <section aria-labelledby="reise-gast-zeitstrahl">
      <h3
        id="reise-gast-zeitstrahl"
        class="mb-3 border-b border-neutral-300 pb-2 font-serif text-xl font-semibold text-brand-900"
      >
        Zeitstrahl
      </h3>
      {#if tagebuch.beitraege.length === 0}
        <p class="surface-muted rounded-lg p-6 text-neutral-800">Noch keine Beiträge.</p>
      {:else}
        <ReiseZeitstrahl
          {tagebuch}
          originale={false}
          resonanz={gastResonanz(token, (neu) => (ansicht = neu))}
          fotoUrl={(fotoId, groesse) => reiseGastFotoUrl(fotoId, groesse, bild)}
          meldeGesehen={(beitraege) =>
            sendApi('POST', '/reisetagebuch/gesehen', { token, beitraege })}
        />
      {/if}
    </section>
  </div>
{/if}
