<script lang="ts">
  import { onMount, tick } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import Aktionsraster from '../ui/Aktionsraster.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import MehrAktionen, { type MehrAktion } from '../ui/MehrAktionen.svelte';
  import ReloadAction from '../ui/ReloadAction.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import TagebuchDialog from './TagebuchDialog.svelte';
  import TagebuchLoeschen from './TagebuchLoeschen.svelte';
  import BeitragDialog from './BeitragDialog.svelte';
  import PersonenDialog from './PersonenDialog.svelte';
  import ReiseKarte from './ReiseKarte.svelte';
  import ReiseZeitstrahl from './ReiseZeitstrahl.svelte';
  import ReiseUebersicht from './ReiseUebersicht.svelte';
  import { reiseTagebuch, reiseTagebuecher } from '../../lib/reisetagebuchStore.svelte';
  import { kartenPunkte } from '../../lib/reisetagebuch';
  import { errorMessage, fetchApi, sendApi } from '../../lib/api';
  import type { ReiseStreckenVerlauf } from '../../../../api/lib/reisetagebuch-karte';
  import { staffResonanz } from '../../lib/reisetagebuchResonanz';
  import {
    ExportZuGross,
    exportiereReisetagebuch,
    planeReiseExport,
  } from '../../lib/reiseExportZip';
  import { MAX_ZIP_BYTES } from '../../lib/fotoZip';

  /** „1,2 GB“, „340 MB“ */
  function groesseText(bytes: number): string {
    return bytes >= 1024 ** 3
      ? `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} GB`
      : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
  }
  import { confirmAction } from '../../lib/confirm';
  import {
    REISE_ROLLE_NAMEN,
    darfSchreiben,
    darfVerwalten,
    type ReiseBeitrag,
    type ReiseTagebuch,
  } from '../../../../api/lib/reisetagebuch-model';

  const store = reiseTagebuch.state;
  let id = $state<number | null>(null);
  let message = $state<string | null>(null);
  let messageKind = $state<'success' | 'error'>('success');
  let bearbeiten = $state(false);
  let loeschen = $state(false);
  /** The people dialog, opened at the requests of guests or at the top. */
  let personen = $state<'alle' | 'anfragen' | null>(null);
  /** The post being written: `null` for a new one; `undefined` while no dialog is open. */
  let beitrag = $state<ReiseBeitrag | null | undefined>(undefined);

  const data = $derived(store.data && store.data.id === id ? store.data : null);
  const punkte = $derived(data ? kartenPunkte(data.beitraege) : []);
  const anfragen = $derived(data?.gaeste.filter((g) => g.status === 'angefragt').length ?? 0);

  onMount(() => {
    const value = Number(new URLSearchParams(window.location.search).get('id'));
    id = Number.isInteger(value) && value > 0 ? value : null;
    if (id !== null) void reiseTagebuch.load({ param: id, visit: true });
  });

  async function load(): Promise<void> {
    if (id !== null) await reiseTagebuch.load({ param: id, force: true });
  }

  function zeige(tagebuch: ReiseTagebuch, text: string): void {
    reiseTagebuch.set(tagebuch);
    reiseTagebuecher.invalidate();
    messageKind = 'success';
    message = text;
  }

  async function verlassen(tagebuch: ReiseTagebuch): Promise<void> {
    const eigene = tagebuch.personen.find((p) => p.login === tagebuch.login);
    if (!eigene) return;
    const ok = await confirmAction({
      title: `Reisetagebuch „${tagebuch.titel}“ verlassen?`,
      message: 'Du siehst das Reisetagebuch danach nicht mehr, bis dich jemand wieder einlädt.',
      confirmLabel: 'Verlassen',
    });
    if (!ok) return;
    try {
      await sendApi('DELETE', `/intern/reisetagebuch/${tagebuch.id}/personen/${eigene.id}`);
      reiseTagebuecher.invalidate();
      window.location.href = '/leitendenbereich/reisetagebuch';
    } catch (error) {
      messageKind = 'error';
      message = errorMessage(
        error,
        'Du hast das Reisetagebuch nicht verlassen. Lade die Seite neu und versuche es noch einmal.'
      );
    }
  }

  /** The share of the export downloaded, while it runs. */
  let exportAnteil = $state<number | null>(null);

  async function exportieren(tagebuch: ReiseTagebuch): Promise<void> {
    const abbruch = new AbortController();
    exportAnteil = 0;
    message = null;
    try {
      const plan = await planeReiseExport(tagebuch.id);
      let mitVideos = true;
      if (plan.bytes > MAX_ZIP_BYTES) {
        mitVideos = await confirmAction({
          title: 'Ohne Videos herunterladen?',
          message: `Mit den Videos wäre das ZIP ${groesseText(plan.bytes)} groß, mehr als ein Gerät auf einmal packen kann. Ohne Videos sind es ${groesseText(plan.bytesOhneVideos)}.`,
          confirmLabel: 'Ohne Videos',
          tone: 'neutral',
        }).then((ok) => {
          if (!ok) throw new Error('abgebrochen');
          return false;
        });
      }
      await exportiereReisetagebuch(
        tagebuch,
        plan,
        mitVideos,
        (a) => (exportAnteil = a),
        abbruch.signal
      );
      messageKind = 'success';
      message = 'ZIP heruntergeladen.';
    } catch (error) {
      if (error instanceof Error && error.message === 'abgebrochen') return;
      messageKind = 'error';
      message =
        error instanceof ExportZuGross
          ? `Auch ohne Videos ist das ZIP ${groesseText(error.bytes)} groß. Lade die Fotos in Teilen in den Beiträgen herunter oder schreib an admin@stamm-phoenix.de.`
          : errorMessage(
              error,
              'Das ZIP wurde nicht erstellt. Prüf deine Verbindung und versuche es noch einmal.'
            );
    } finally {
      exportAnteil = null;
    }
  }

  function mehr(tagebuch: ReiseTagebuch): MehrAktion[] {
    const aktionen: MehrAktion[] = [
      {
        label: 'Als ZIP herunterladen',
        disabled: exportAnteil !== null,
        onclick: () => void exportieren(tagebuch),
      },
    ];
    if (darfVerwalten(tagebuch.rolle)) {
      aktionen.push({ label: 'Titel und Beschreibung ändern', onclick: () => (bearbeiten = true) });
    }
    aktionen.push({
      label: 'Reisetagebuch verlassen',
      variant: 'danger',
      onclick: () => void verlassen(tagebuch),
    });
    if (darfVerwalten(tagebuch.rolle)) {
      aktionen.push({
        label: 'Reisetagebuch löschen',
        variant: 'danger',
        onclick: () => (loeschen = true),
      });
    }
    return aktionen;
  }
</script>

{#if id === null}
  <p class="py-4 text-neutral-800">
    Dieses Reisetagebuch gibt es nicht.
    <a class="text-link underline" href="/leitendenbereich/reisetagebuch">
      Zu deinen Reisetagebüchern
    </a>
  </p>
{:else}
  <LoadState
    {data}
    loading={store.loading}
    error={store.errorCode === 'NOT_FOUND'
      ? 'Dieses Reisetagebuch gibt es nicht, oder du hast keinen Zugang. Frag die Person, die es angelegt hat.'
      : store.error}
    loadingText="Reisetagebuch wird geladen …"
    onretry={() => void load()}
  >
    {#snippet children(tagebuch)}
      <div class="space-y-8">
        <section
          class="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-6"
          aria-labelledby="reise-heading"
        >
          <div class="min-w-0 max-w-3xl">
            <h1
              id="reise-heading"
              class="font-serif text-3xl font-semibold text-brand-900 [overflow-wrap:anywhere] md:text-4xl"
            >
              {tagebuch.titel}
            </h1>
            <p class="mt-2 text-sm">
              <StatusLabel label={REISE_ROLLE_NAMEN[tagebuch.rolle]} />
            </p>
            <ReiseUebersicht {tagebuch} />
            {#if tagebuch.beschreibung}
              <p class="mt-3 whitespace-pre-line text-neutral-800 [overflow-wrap:anywhere]">
                {tagebuch.beschreibung}
              </p>
            {/if}
          </div>
          <div class="w-full space-y-2 sm:w-auto sm:min-w-80">
            <Aktionsraster>
              {#if darfSchreiben(tagebuch.rolle)}
                <ActionButton variant="primary" class="col-span-2" onclick={() => (beitrag = null)}>
                  Beitrag schreiben
                </ActionButton>
              {/if}
              <ActionButton variant="secondary" onclick={() => (personen = 'alle')}>
                Personen ({tagebuch.personen.length +
                  tagebuch.gaeste.filter((g) => g.status === 'freigegeben').length})
              </ActionButton>
              <ActionButton
                variant="secondary"
                onclick={() =>
                  (window.location.href = `/leitendenbereich/reisetagebuch/praesentation?id=${tagebuch.id}`)}
              >
                Präsentation
              </ActionButton>
              <MehrAktionen
                aktionen={mehr(tagebuch)}
                title="Weitere Aktionen zum Reisetagebuch"
                bezug={tagebuch.titel}
              />
            </Aktionsraster>
            <!-- Right under the buttons that cause it, not below the block where a phone hides it -->
            <StatusNotice {message} kind={messageKind} popup />
            <ReloadAction
              disabled={store.loading}
              aria-busy={store.loading}
              loadedAt={store.loadedAt}
              onclick={() => void load()}
            >
              Neu laden
            </ReloadAction>
            {#if exportAnteil !== null}
              <p class="text-sm text-neutral-800" role="status">
                ZIP wird erstellt … {Math.round(exportAnteil * 100)} %
              </p>
            {/if}
            {#if darfVerwalten(tagebuch.rolle) && anfragen > 0}
              <button
                type="button"
                class="text-link min-h-11 font-medium underline"
                onclick={() => (personen = 'anfragen')}
              >
                {anfragen === 1 ? '1 Anfrage von Gästen' : `${anfragen} Anfragen von Gästen`} ansehen
              </button>
            {/if}
          </div>
        </section>

        {#if punkte.length > 0}
          <section aria-labelledby="reise-karte">
            <h2
              id="reise-karte"
              class="mb-3 border-b border-neutral-300 pb-2 font-serif text-xl font-semibold text-brand-900"
            >
              Karte
            </h2>
            <ReiseKarte
              beitraege={tagebuch.beitraege}
              ladeStrecken={async () =>
                (
                  await fetchApi<{ strecken: ReiseStreckenVerlauf[] }>(
                    `/intern/reisetagebuch/${tagebuch.id}/strecken`
                  )
                ).strecken}
            />
          </section>
        {/if}

        <section aria-labelledby="reise-zeitstrahl">
          <h2
            id="reise-zeitstrahl"
            class="mb-3 border-b border-neutral-300 pb-2 font-serif text-xl font-semibold text-brand-900"
          >
            Zeitstrahl
          </h2>
          {#if tagebuch.beitraege.length === 0}
            <p class="surface-muted rounded-lg p-6 text-neutral-800">
              {darfSchreiben(tagebuch.rolle)
                ? 'Noch keine Beiträge. Schreib den ersten mit „Beitrag schreiben“.'
                : 'Noch keine Beiträge.'}
            </p>
          {:else}
            <ReiseZeitstrahl
              {tagebuch}
              onedit={(b) => (beitrag = b)}
              resonanz={staffResonanz(tagebuch.id, (neu) => reiseTagebuch.set(neu))}
            />
          {/if}
        </section>
      </div>

      <BeitragDialog
        {tagebuch}
        {beitrag}
        onclose={() => (beitrag = undefined)}
        onsaved={(neu, text) => {
          beitrag = undefined;
          zeige(neu, text);
        }}
      />
      <PersonenDialog
        open={personen !== null}
        fokusAnfragen={personen === 'anfragen'}
        {tagebuch}
        onclose={() => (personen = null)}
        onchanged={(neu, text) => zeige(neu, text)}
      />
      <TagebuchDialog
        open={bearbeiten}
        {tagebuch}
        onclose={() => (bearbeiten = false)}
        onsaved={(_id, neu) => {
          bearbeiten = false;
          if (neu) zeige(neu, 'Reisetagebuch gespeichert.');
        }}
      />
      {#if darfVerwalten(tagebuch.rolle)}
        <TagebuchLoeschen
          open={loeschen}
          {tagebuch}
          onclose={() => (loeschen = false)}
          ondeleted={async () => {
            loeschen = false;
            reiseTagebuecher.invalidate();
            await tick();
            window.location.href = '/leitendenbereich/reisetagebuch?geloescht=1';
          }}
        />
      {/if}
    {/snippet}
  </LoadState>
{/if}
