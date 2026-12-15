<script lang="ts">
  import { tick } from 'svelte';
  import ModalDialog from '../ui/ModalDialog.svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import PersonSuche, { type SuchPerson } from '../ui/PersonSuche.svelte';
  import StatusLabel from '../ui/StatusLabel.svelte';
  import InfoHint from '../ui/InfoHint.svelte';
  import GaesteBereich from './GaesteBereich.svelte';
  import { errorMessage, fetchApi, sendApi } from '../../lib/api';
  import { confirmAction } from '../../lib/confirm';
  import { ROLLEN_HINWEIS } from '../../lib/reisetagebuch';
  import {
    REISE_ROLLEN,
    REISE_ROLLE_NAMEN,
    darfVerwalten,
    type ReisePerson,
    type ReiseRolle,
    type ReiseTagebuch,
  } from '../../../../api/lib/reisetagebuch-model';

  interface Props {
    open: boolean;
    /** Opened for the requests of guests: they are shown first. */
    fokusAnfragen?: boolean;
    tagebuch: ReiseTagebuch;
    onclose: () => void;
    onchanged: (tagebuch: ReiseTagebuch, text: string) => void;
  }
  let { open, fokusAnfragen = false, tagebuch, onclose, onchanged }: Props = $props();

  const verwaltet = $derived(darfVerwalten(tagebuch.rolle));
  let konten = $state<SuchPerson[] | null>(null);
  let kontenFehler = $state<string | null>(null);
  let gewaehlt = $state<SuchPerson | null>(null);
  let neueRolle = $state<ReiseRolle>('besucher');
  let busy = $state(false);
  let meldung = $state<{ text: string; fehler: boolean } | null>(null);

  const angeboten = $derived(
    (konten ?? []).filter((k) => !tagebuch.personen.some((p) => p.login === k.login))
  );

  $effect(() => {
    if (open && verwaltet && konten === null) void ladeKonten();
  });

  $effect(() => {
    if (!open || !fokusAnfragen) return;
    void tick().then(() =>
      document.getElementById('reise-anfragen')?.scrollIntoView({ block: 'start' })
    );
  });

  async function ladeKonten(): Promise<void> {
    kontenFehler = null;
    try {
      const antwort = await fetchApi<{ konten: SuchPerson[] }>(
        `/intern/reisetagebuch/${tagebuch.id}/personen`
      );
      konten = antwort.konten;
    } catch (e) {
      kontenFehler = errorMessage(
        e,
        'Die Liste der Leitenden konnte nicht geladen werden. Schließe das Fenster und öffne es noch einmal.'
      );
    }
  }

  async function aendere(
    arbeit: () => Promise<ReiseTagebuch>,
    erfolg: string,
    fehler: string
  ): Promise<boolean> {
    busy = true;
    meldung = null;
    try {
      onchanged(await arbeit(), erfolg);
      meldung = { text: erfolg, fehler: false };
      return true;
    } catch (e) {
      meldung = { text: errorMessage(e, fehler), fehler: true };
      return false;
    } finally {
      busy = false;
    }
  }

  async function einladen(): Promise<void> {
    const person = gewaehlt;
    if (!person) return;
    await aendere(
      () =>
        sendApi<ReiseTagebuch>('POST', `/intern/reisetagebuch/${tagebuch.id}/personen`, {
          login: person.login,
          name: person.name,
          rolle: neueRolle,
        }),
      `${person.name} hat jetzt Zugang als ${REISE_ROLLE_NAMEN[neueRolle]}.`,
      `${person.name} hat keinen Zugang bekommen. Versuche es noch einmal.`
    );
    if (!meldung?.fehler) gewaehlt = null;
  }

  async function rolleAendern(
    person: ReisePerson,
    rolle: ReiseRolle,
    auswahl: HTMLSelectElement
  ): Promise<void> {
    const ok = await aendere(
      () =>
        sendApi<ReiseTagebuch>(
          'PATCH',
          `/intern/reisetagebuch/${tagebuch.id}/personen/${person.id}`,
          { rolle }
        ),
      `${person.name} ist jetzt ${REISE_ROLLE_NAMEN[rolle]}.`,
      `Die Rolle von ${person.name} wurde nicht geändert. Versuche es noch einmal.`
    );
    // The role did not change, so the field shows the stored one again
    if (!ok) auswahl.value = person.rolle;
  }

  async function entfernen(person: ReisePerson): Promise<void> {
    const ok = await confirmAction({
      title: `Zugang von ${person.name} entfernen?`,
      message: `${person.name} sieht das Reisetagebuch danach nicht mehr. Die Beiträge der Person bleiben.`,
      confirmLabel: 'Zugang entfernen',
    });
    if (!ok) return;
    await aendere(
      () =>
        sendApi<ReiseTagebuch>(
          'DELETE',
          `/intern/reisetagebuch/${tagebuch.id}/personen/${person.id}`
        ),
      `${person.name} hat keinen Zugang mehr.`,
      `Der Zugang von ${person.name} wurde nicht entfernt. Versuche es noch einmal.`
    );
  }
</script>

<ModalDialog
  {open}
  title="Personen"
  size="medium"
  onclose={() => {
    meldung = null;
    gewaehlt = null;
    onclose();
  }}
>
  <div class="min-h-0 space-y-6 overflow-y-auto overscroll-contain px-5 py-4">
    <ul class="divide-y divide-neutral-200" aria-label="Personen mit Zugang">
      {#each tagebuch.personen as person (person.id)}
        <li class="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="min-w-0">
            <p class="font-medium text-neutral-900 [overflow-wrap:anywhere]">
              {person.name}{person.login === tagebuch.login ? ' (du)' : ''}
            </p>
            {#if !verwaltet || person.login === tagebuch.login}
              <StatusLabel label={REISE_ROLLE_NAMEN[person.rolle]} />
            {/if}
          </div>
          {#if verwaltet && person.login !== tagebuch.login}
            <div class="flex flex-wrap items-center gap-2">
              <label class="sr-only" for={`rolle-${person.id}`}>Rolle von {person.name}</label>
              <select
                id={`rolle-${person.id}`}
                class="form-input w-auto"
                disabled={busy}
                value={person.rolle}
                onchange={(event) =>
                  void rolleAendern(
                    person,
                    event.currentTarget.value as ReiseRolle,
                    event.currentTarget
                  )}
              >
                {#each REISE_ROLLEN as rolle (rolle)}
                  <option value={rolle}>{REISE_ROLLE_NAMEN[rolle]}</option>
                {/each}
              </select>
              <button
                type="button"
                class="min-h-11 px-2 text-danger underline"
                disabled={busy}
                onclick={() => void entfernen(person)}
              >
                Entfernen
              </button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>

    {#if meldung}
      <p class="text-sm {meldung.fehler ? 'text-danger' : 'text-neutral-800'}" role="status">
        {meldung.text}
      </p>
    {/if}

    {#if verwaltet}
      <GaesteBereich {tagebuch} {onchanged} />
    {:else if tagebuch.gaeste.length > 0}
      <section aria-labelledby="reise-gaeste-liste" class="border-t border-neutral-300 pt-4">
        <h3 id="reise-gaeste-liste" class="font-semibold text-neutral-900">
          Gäste von außerhalb ({tagebuch.gaeste.length})
        </h3>
        <p class="text-neutral-800">{tagebuch.gaeste.map((g) => g.name).join(', ')}</p>
      </section>
    {/if}

    {#if verwaltet}
      <section aria-labelledby="reise-einladen" class="space-y-3 border-t border-neutral-300 pt-4">
        <h3 id="reise-einladen" class="font-serif text-lg font-semibold text-brand-900">
          Leitende einladen
          <InfoHint label="Rollen">
            <ul class="space-y-1">
              {#each REISE_ROLLEN as rolle (rolle)}
                <li><strong>{REISE_ROLLE_NAMEN[rolle]}:</strong> {ROLLEN_HINWEIS[rolle]}</li>
              {/each}
            </ul>
          </InfoHint>
        </h3>
        {#if kontenFehler}
          <p class="text-sm text-danger">{kontenFehler}</p>
        {:else if gewaehlt}
          <p class="flex flex-wrap items-center gap-2">
            <span class="font-medium">{gewaehlt.name}</span>
            <button
              type="button"
              class="text-link min-h-11 underline"
              onclick={() => (gewaehlt = null)}
            >
              Andere Person
            </button>
          </p>
        {:else}
          <div>
            <label for="reise-person-suche" class="form-label">Person</label>
            <PersonSuche
              id="reise-person-suche"
              class="form-input"
              placeholder={konten ? 'Name eingeben' : 'Leitende werden geladen …'}
              disabled={!konten}
              options={angeboten}
              onpick={(person) => (gewaehlt = person)}
            />
          </div>
        {/if}
        <div>
          <label for="reise-neue-rolle" class="form-label">Rolle</label>
          <select id="reise-neue-rolle" class="form-input" bind:value={neueRolle}>
            {#each REISE_ROLLEN as rolle (rolle)}
              <option value={rolle}>{REISE_ROLLE_NAMEN[rolle]}</option>
            {/each}
          </select>
        </div>
        <ActionButton
          variant="primary"
          class="w-full sm:w-auto"
          disabled={!gewaehlt || busy}
          onclick={() => void einladen()}
        >
          Zugang geben
        </ActionButton>
      </section>
    {/if}
  </div>
</ModalDialog>
