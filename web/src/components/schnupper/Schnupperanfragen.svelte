<script lang="ts">
  import { listenFilter } from '../../lib/listenFilter';
  import { onMount, tick } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import Aktionsraster from '../ui/Aktionsraster.svelte';
  import FilterReset from '../ui/FilterReset.svelte';
  import FilterTabs from '../ui/FilterTabs.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import ReloadButton from '../pflege/ReloadButton.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import { errorMessage, sendApi } from '../../lib/api';
  import { confirmAction } from '../../lib/confirm';
  import { schnupperPflege } from '../../lib/schnupperStore.svelte';
  import {
    SCHNUPPER_STATUS_LABELS,
    SCHNUPPER_STATUS_TONES,
    SCHNUPPER_STUFE_LABELS,
    eingangText,
    filterSchnupper,
    kindText,
    terminText,
  } from '../../lib/schnupper';
  import type {
    SchnupperAntwortErgebnis,
    SchnupperFilter,
    StaffSchnupperAnfrage,
  } from '../../lib/schnupper';
  import SchnupperAntwortDialog from './SchnupperAntwortDialog.svelte';

  /**
   * Schnupperstunden-Anfragen (#139): families ask on /mitmachen, Leitende confirm a date or
   * cancel; the family gets each answer by mail.
   */
  const store = schnupperPflege.state;
  let filter = $state<SchnupperFilter>('offen');
  let suche = $state('');
  let suchfeld = $state<HTMLInputElement>();
  let message = $state<string | null>(null);
  let messageKind = $state<'success' | 'warning'>('success');
  let antworten = $state<{ anfrage: StaffSchnupperAnfrage; art: 'bestaetigen' | 'absagen' } | null>(
    null
  );

  const alle = $derived(store.data ?? []);
  const suchbegriff = $derived(suche.trim().toLocaleLowerCase('de'));
  const passt = $derived(listenFilter(suche));
  const passende = $derived(alle.filter((a) => passt(`${a.kindVorname} ${a.name} ${a.email}`)));
  const treffer = $derived(filterSchnupper(passende, filter));
  const anzahl = (status: SchnupperFilter): number => filterSchnupper(passende, status).length;
  const OPTIONEN = $derived([
    { value: 'offen' as const, label: 'Offen', count: anzahl('offen') },
    { value: 'bestaetigt' as const, label: 'Bestätigt', count: anzahl('bestaetigt') },
    { value: 'abgesagt' as const, label: 'Abgesagt', count: anzahl('abgesagt') },
    { value: 'alle' as const, label: 'Alle', count: passende.length },
  ]);

  onMount(() => {
    // New requests arrive any time, and the list survives a page change: always ask again
    void schnupperPflege.load({ force: true });
  });

  async function show(text: string, kind: 'success' | 'warning' = 'success'): Promise<void> {
    // The same text again must show again, so the notice is cleared first
    message = null;
    await tick();
    messageKind = kind;
    message = text;
  }

  /** The current version of a request, `null` when it was deleted, `undefined` when loading failed. */
  async function reloadAnfrage(id: number): Promise<StaffSchnupperAnfrage | null | undefined> {
    await schnupperPflege.load({ force: true });
    // A failed load keeps the old data, which must not pass for the current version
    if (store.error) return undefined;
    return store.data?.find((a) => a.id === id) ?? null;
  }

  async function done(ergebnis: SchnupperAntwortErgebnis | null, text: string): Promise<void> {
    antworten = null;
    // The saved answer is shown at once, also if loading the list fails afterwards
    if (ergebnis && store.data) {
      schnupperPflege.set(
        store.data.map((a) => (a.id === ergebnis.anfrage.id ? ergebnis.anfrage : a))
      );
    }
    await show(
      text,
      ergebnis && (!ergebnis.mailSent || ergebnis.ueberholt) ? 'warning' : 'success'
    );
    await schnupperPflege.load({ force: true });
  }

  async function loeschen(anfrage: StaffSchnupperAnfrage): Promise<void> {
    const ok = await confirmAction({
      title: `Anfrage von ${anfrage.name} löschen?`,
      message: 'Die Familie bekommt keine E-Mail. Das lässt sich nicht rückgängig machen.',
    });
    if (!ok) return;
    try {
      await sendApi('DELETE', `/intern/pflege/schnupperanfragen/${anfrage.id}`, undefined, {
        etag: anfrage.etag,
      });
      // Gone at once, also if loading the list fails afterwards
      if (store.data) schnupperPflege.set(store.data.filter((a) => a.id !== anfrage.id));
      await show(`Anfrage von ${anfrage.name} gelöscht.`);
    } catch (error: unknown) {
      await show(
        errorMessage(
          error,
          'Die Anfrage wurde nicht gelöscht. Lade die Seite neu und versuch es noch einmal.'
        ),
        'warning'
      );
    }
    await schnupperPflege.load({ force: true });
  }
</script>

<div class="space-y-6">
  {#if store.data && alle.length > 0}
    <form
      class="max-w-xl space-y-3"
      role="search"
      aria-label="Anfragen durchsuchen"
      onsubmit={(event) => event.preventDefault()}
    >
      <label class="block text-sm">
        <span class="form-label">Anfrage suchen</span>
        <input
          type="search"
          class="form-input"
          placeholder="Name oder E-Mail-Adresse"
          bind:value={suche}
          bind:this={suchfeld}
        />
      </label>
      <FilterReset
        active={Boolean(suchbegriff)}
        input={suchfeld}
        count={treffer.length}
        onreset={() => {
          suche = '';
          filter = 'offen';
        }}
      />
    </form>
  {/if}
  <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <FilterTabs
      label="Anfragen"
      options={OPTIONEN}
      value={filter}
      onselect={(value) => (filter = value)}
      countNouns={['Anfrage', 'Anfragen']}
    />
    <ReloadButton resource={schnupperPflege} />
  </div>

  <StatusNotice {message} kind={messageKind} popup />

  <LoadState
    data={store.data}
    loading={store.loading}
    error={store.error}
    loadingText="Anfragen werden geladen …"
    onretry={() => void schnupperPflege.load({ force: true })}
    isEmpty={() => treffer.length === 0}
  >
    {#snippet empty()}
      <div class="space-y-3 border-t border-neutral-200 pt-5">
        <p role="status">
          {suchbegriff
            ? passende.length > 0
              ? 'In dieser Ansicht passt keine Anfrage zur Suche.'
              : 'Keine Anfrage passt zur Suche.'
            : filter === 'offen'
              ? 'Keine offenen Anfragen.'
              : filter === 'alle'
                ? 'Noch keine Anfragen.'
                : `Keine Anfragen mit dem Stand „${SCHNUPPER_STATUS_LABELS[filter]}“.`}
        </p>
        {#if suchbegriff && passende.length > 0}
          <ActionButton
            type="button"
            onclick={() => {
              filter = 'alle';
              suchfeld?.focus();
            }}
          >
            Alle Treffer anzeigen
          </ActionButton>
        {/if}
      </div>
    {/snippet}
    <ul class="divide-y divide-neutral-200 border-y border-neutral-200">
      {#each treffer as anfrage (anfrage.id)}
        <li class="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
          <div class="min-w-0 space-y-1">
            <p class="font-semibold text-brand-900 [overflow-wrap:anywhere]">
              {kindText(anfrage)}{anfrage.status === 'bestaetigt'
                ? ` · ${SCHNUPPER_STUFE_LABELS[anfrage.stufe]}`
                : ''}
            </p>
            <StatusLabel
              label={SCHNUPPER_STATUS_LABELS[anfrage.status]}
              tone={SCHNUPPER_STATUS_TONES[anfrage.status]}
              dot
            />
            {#if anfrage.termin}
              <p class="text-neutral-900">
                <span class="font-semibold">{terminText(anfrage.termin)}</span>{anfrage.termin.ort
                  ? ` · ${anfrage.termin.ort}`
                  : ''}
              </p>
            {/if}
            <p class="text-neutral-900 [overflow-wrap:anywhere]">
              <span class="text-neutral-700">Wunschzeit:</span>
              {anfrage.wunschzeit}
            </p>
            <p class="[overflow-wrap:anywhere]">
              <span class="text-neutral-700">Kontakt:</span>
              {anfrage.name}
            </p>
            <p class="flex flex-wrap gap-x-4 [overflow-wrap:anywhere]">
              <a
                class="text-link inline-flex min-h-11 items-center"
                href={`mailto:${anfrage.email}`}
              >
                {anfrage.email}
              </a>
              {#if anfrage.telefon}
                <a
                  class="text-link inline-flex min-h-11 items-center"
                  href={`tel:${anfrage.telefon.replace(/[^\d+]/g, '')}`}
                >
                  {anfrage.telefon}
                </a>
              {/if}
            </p>
            {#if anfrage.nachricht}
              <p class="whitespace-pre-line text-sm text-neutral-900 [overflow-wrap:anywhere]">
                {anfrage.nachricht}
              </p>
            {/if}
            {#if anfrage.antwort}
              <p class="whitespace-pre-line text-sm text-neutral-900 [overflow-wrap:anywhere]">
                <span class="text-neutral-700">Nachricht an die Familie:</span>
                {anfrage.antwort}
              </p>
            {/if}
            {#if anfrage.antwortMail === false}
              <p class="text-sm text-danger" role="status">
                Die letzte E-Mail an {anfrage.name} wurde nicht gesendet. Schreib bitte selbst an {anfrage.email}.
              </p>
            {:else if anfrage.antwortMail === null && anfrage.status !== 'offen'}
              <p class="text-sm text-danger" role="status">
                Ob die letzte E-Mail an {anfrage.name} angekommen ist, ist unklar. Schreib bitte selbst
                an {anfrage.email}.
              </p>
            {/if}
            <p class="text-sm text-neutral-700">Eingegangen am {eingangText(anfrage.createdAt)}</p>
          </div>
          <Aktionsraster class="w-full sm:w-96 sm:shrink-0">
            <ActionButton
              variant={anfrage.status === 'offen' ? 'primary' : 'secondary'}
              class={anfrage.status !== 'abgesagt' ? 'col-span-2' : ''}
              type="button"
              aria-label={`${anfrage.termin ? 'Neuen Termin schicken' : 'Termin bestätigen'}: ${anfrage.name}`}
              onclick={() => (antworten = { anfrage, art: 'bestaetigen' })}
            >
              {anfrage.termin ? 'Neuer Termin' : 'Termin bestätigen'}
            </ActionButton>
            {#if anfrage.status !== 'abgesagt'}
              <ActionButton
                variant="secondary"
                type="button"
                aria-label={`Absagen: ${anfrage.name}`}
                onclick={() => (antworten = { anfrage, art: 'absagen' })}
              >
                Absagen
              </ActionButton>
            {/if}
            <ActionButton
              variant="danger"
              type="button"
              aria-label={`Löschen: Anfrage von ${anfrage.name}`}
              onclick={() => void loeschen(anfrage)}
            >
              Löschen
            </ActionButton>
          </Aktionsraster>
        </li>
      {/each}
    </ul>
  </LoadState>
</div>

{#if antworten}
  {#key `${antworten.anfrage.id}:${antworten.art}`}
    <SchnupperAntwortDialog
      anfrage={antworten.anfrage}
      art={antworten.art}
      onreload={reloadAnfrage}
      ondone={done}
      onclose={() => (antworten = null)}
    />
  {/key}
{/if}
