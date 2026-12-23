<script lang="ts">
  import Listensuche from '../ui/Listensuche.svelte';
  import { listenFilter } from '../../lib/listenFilter';
  import { onMount, type Snippet } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { navigate } from 'astro:transitions/client';
  import ReloadAction from '../ui/ReloadAction.svelte';
  import LoadState from '../ui/LoadState.svelte';
  import MessageText from '../ui/MessageText.svelte';
  import KonversationListe from './KonversationListe.svelte';
  import PostfachFilterLeiste from './PostfachFilterLeiste.svelte';
  import KonversationAnsicht from './KonversationAnsicht.svelte';
  import MehrfachAktionen from './MehrfachAktionen.svelte';
  import { errorMessage } from '../../lib/api';
  import { platzNachUnten } from '../../lib/platzNachUnten';
  import {
    ladeNachKonflikt,
    ladePostfach,
    neuLaden,
    postfachListe,
  } from '../../lib/postfachStore.svelte';
  import {
    FILTER_START,
    filterAktiv,
    filterAnzahl,
    filterKonversationen,
    konversationAusHash,
    konversationHash,
    type PostfachFilter,
  } from '../../lib/postfachAnsicht';
  import { postfachOutlookUrl } from '../../../../api/lib/postfach-liste';
  let suche = $state('');
  const passt = $derived(listenFilter(suche));

  /**
   * The page of a shared mailbox: the conversations of the inbox on the left, the open one on
   * the right, each scrolling on its own so filters, actions and mail stay in view; on a phone
   * and a tablet one after the other, scrolling with the page. The open conversation sits in the address
   * (`#konversation=`), so links from the note mails and the start page open it directly.
   */
  interface Props {
    postfach: string;
    address: string;
    /** The choice of the mailbox above the list; hidden with it while a mail is open on a phone. */
    auswahl?: Snippet;
  }
  let { postfach, address, auswahl }: Props = $props();

  const store = postfachListe.state;
  let filter = $state<PostfachFilter>({ ...FILTER_START });
  /** Conversations chosen for the actions on several at once. */
  const ausgewaehlt = new SvelteSet<string>();
  /** While the chosen ones are saved, the choice stays as it is. */
  let mehrfachBusy = $state(false);
  let aktiv = $state<string | null>(null);
  /** Counts „Neu laden“, so the open conversation is read again too. */
  let neuladen = $state(0);
  let busy = $state(false);
  let meldung = $state<string | null>(null);
  let fehler = $state<string | null>(null);

  const daten = $derived(store.data?.postfach.id === postfach ? store.data : null);
  const ich = $derived(daten?.ich ?? '');
  const gefunden = $derived(
    (daten?.konversationen ?? []).filter((z) =>
      passt(`${z.betreff} ${z.von.name} ${z.von.adresse}`)
    )
  );
  const zeilen = $derived(filterKonversationen(gefunden, filter, ich));
  const anzahl = $derived(filterAnzahl(gefunden, filter, ich));
  /** Empty list: nothing in the inbox, or nothing that fits the filters. */
  const leer = $derived(
    !daten?.konversationen.length
      ? 'Im Posteingang liegt keine E-Mail.'
      : suche.trim() && !gefunden.length
        ? daten.begrenzt
          ? 'Durchsuche ältere E-Mails in Outlook.'
          : 'Kein passender Betreff oder Absender.'
        : daten.begrenzt
          ? 'Unter den neuesten 100 E-Mails passt keine zu den Filtern. Ältere siehst du in Outlook.'
          : 'Keine E-Mail passt zu den Filtern.'
  );
  /** The chosen ones still in the mailbox, in the order of the list. */
  const gewaehlteZeilen = $derived(
    (daten?.konversationen ?? []).filter((zeile) => ausgewaehlt.has(zeile.id))
  );
  const hiddenCount = $derived(
    gewaehlteZeilen.length - zeilen.filter((z) => ausgewaehlt.has(z.id)).length
  );
  const alleSichtbarenGewaehlt = $derived(
    zeilen.length > 0 && zeilen.every((zeile) => ausgewaehlt.has(zeile.id))
  );

  function waehle(id: string, gewaehlt: boolean): void {
    if (gewaehlt) ausgewaehlt.add(id);
    else ausgewaehlt.delete(id);
  }

  function alleSichtbaren(gewaehlt: boolean): void {
    for (const zeile of zeilen) {
      if (gewaehlt) ausgewaehlt.add(zeile.id);
      else ausgewaehlt.delete(zeile.id);
    }
  }

  function mehrfachFertig(offenGeblieben: string[]): void {
    // The open conversation shows the new state too
    if (aktiv && gewaehlteZeilen.some((zeile) => zeile.id === aktiv)) neuladen++;
    ausgewaehlt.clear();
    for (const id of offenGeblieben) ausgewaehlt.add(id);
    // Who changed what meanwhile shows after reading the list again
    if (offenGeblieben.length) void ladeNachKonflikt(postfach);
  }

  const outlook = $derived(daten?.postfach.outlookUrl ?? postfachOutlookUrl(address));

  /** The conversation was opened from the list on this page, so „back“ leads to the list. */
  let vonListe = false;

  function ausAdresse(): void {
    aktiv = konversationAusHash(window.location.hash);
    if (aktiv === null) vonListe = false;
  }

  // The client router of Astro does not report changes of the hash to the page
  function oeffnen(id: string): void {
    if (id === aktiv) return;
    // Through the router, so its history stays intact: going back then only changes the hash
    // instead of rendering the page anew (which would drop the chosen filter)
    void navigate(konversationHash(id), { history: aktiv === null ? 'push' : 'replace' });
    if (aktiv === null) vonListe = true;
    aktiv = id;
  }

  onMount(() => {
    ausAdresse();
    void ladePostfach(postfach);
    window.addEventListener('popstate', ausAdresse);
    window.addEventListener('hashchange', ausAdresse);
    return () => {
      window.removeEventListener('popstate', ausAdresse);
      window.removeEventListener('hashchange', ausAdresse);
    };
  });

  function zurListe(): void {
    if (vonListe) {
      history.back();
      return;
    }
    history.replaceState(history.state, '', window.location.pathname + window.location.search);
    aktiv = null;
  }

  async function aktualisieren(): Promise<void> {
    busy = true;
    meldung = null;
    fehler = null;
    try {
      await neuLaden(postfach);
      neuladen++;
      meldung = 'Neu geladen.';
    } catch (error: unknown) {
      fehler = errorMessage(
        error,
        'Das Postfach konnte nicht neu geladen werden. Prüfe deine Internetverbindung.'
      );
    } finally {
      busy = false;
    }
  }
</script>

<div class="space-y-3">
  <!-- One row on a wide screen, so more of the list fits below -->
  <div class="flex flex-wrap items-center gap-x-6 gap-y-3" class:max-xl:hidden={aktiv}>
    {#if auswahl}<div class="empty:hidden max-xl:w-full">{@render auswahl()}</div>{/if}
    <div class="flex flex-wrap items-center gap-2">
      <a
        class="text-link inline-flex min-h-11 items-center gap-1 text-sm font-semibold"
        href={outlook}
        target="_blank"
        rel="noopener noreferrer"
      >
        Postfach in Outlook öffnen<span aria-hidden="true">↗</span><span class="sr-only">
          (öffnet neues Fenster)
        </span>
      </a>
      <ReloadAction disabled={busy} aria-busy={busy} onclick={aktualisieren} />
      {#if meldung}<span role="status" class="text-sm text-success">{meldung}</span>{/if}
      {#if fehler}<span role="alert" class="text-sm text-danger">
          <MessageText text={fehler} />
        </span>{/if}
    </div>
  </div>

  <LoadState
    data={daten}
    loading={store.loading}
    error={store.error}
    loadingText="E-Mails werden geladen …"
    onretry={() => void ladePostfach(postfach)}
  >
    <div class="spalten" class:mit-auswahl={gewaehlteZeilen.length > 0} {@attach platzNachUnten}>
      <section
        aria-label="Posteingang"
        class="posteingang surface min-w-0"
        class:max-xl:hidden={aktiv}
      >
        <PostfachFilterLeiste bind:filter {anzahl}>
          {#snippet vorne()}
            <Listensuche
              label="Posteingang durchsuchen"
              placeholder="Betreff, Name oder Adresse"
              bind:suche
              count={zeilen.length}
            />
          {/snippet}
        </PostfachFilterLeiste>
        <div class="liste min-w-0">
          {#if zeilen.length}
            <label
              class="flex min-h-11 cursor-pointer items-center gap-3 border-b border-neutral-200 px-3 text-sm text-brand-900"
            >
              <input
                type="checkbox"
                class="size-5 cursor-pointer accent-brand-900"
                checked={alleSichtbarenGewaehlt}
                disabled={mehrfachBusy}
                indeterminate={!alleSichtbarenGewaehlt &&
                  zeilen.some((zeile) => ausgewaehlt.has(zeile.id))}
                onchange={(event) => alleSichtbaren(event.currentTarget.checked)}
              />
              {zeilen.length === 1 ? 'Diese E-Mail auswählen' : `Alle ${zeilen.length} auswählen`}
            </label>
          {/if}
          {#if hiddenCount > 0}
            <p role="status" class="px-3 py-2 text-sm font-semibold text-warning">
              {hiddenCount}
              {hiddenCount === 1 ? 'ausgewählte E-Mail ist' : 'ausgewählte E-Mails sind'} ausgeblendet.
            </p>
          {/if}
          <MehrfachAktionen
            bind:busy={mehrfachBusy}
            {postfach}
            zeilen={gewaehlteZeilen}
            {ich}
            onfertig={mehrfachFertig}
            onaufheben={() => ausgewaehlt.clear()}
          />
          <div class="rollt min-w-0">
            <KonversationListe
              {ausgewaehlt}
              auswahlGesperrt={mehrfachBusy}
              onwaehle={waehle}
              {zeilen}
              {ich}
              {aktiv}
              {leer}
              onzuruecksetzen={filterAktiv(filter)
                ? () => (filter = { ...FILTER_START })
                : undefined}
              onoeffnen={oeffnen}
            />
            {#if daten?.begrenzt}
              <!-- The list reads the newest messages only; nothing older is hidden silently -->
              <p class="border-t border-neutral-200 p-3 text-sm text-neutral-700">
                Hier stehen die neuesten 100 E-Mails.
                <a class="text-link" href={outlook} target="_blank" rel="noopener noreferrer">
                  Ältere in Outlook ansehen<span aria-hidden="true">↗</span>
                </a>
              </p>
            {/if}
          </div>
        </div>
      </section>

      <section
        aria-label="Gewählte E-Mail"
        class="vorschau rollt min-w-0"
        class:max-xl:hidden={!aktiv}
      >
        {#if aktiv}
          <KonversationAnsicht
            {postfach}
            outlookPostfach={outlook}
            konversation={aktiv}
            {neuladen}
            {ich}
            onzurueck={zurListe}
            onkonflikt={() => void ladeNachKonflikt(postfach)}
          />
        {:else}
          <p class="surface-muted p-6 text-center text-neutral-700">Wähle links eine E-Mail aus.</p>
        {/if}
      </section>
    </div>
  </LoadState>
</div>

<style>
  /* Side by side the columns end at the lower edge of the window and scroll on their own */
  @media screen and (min-width: 80rem) {
    .spalten {
      display: grid;
      grid-template-columns: minmax(18rem, 26rem) minmax(0, 1fr);
      grid-template-rows: auto 1fr;
      gap: 0.75rem 1rem;
      min-height: calc(100dvh - var(--oben, 20rem) - 1rem);
    }
    /* The filters span both columns, so the list below gets the height */
    .posteingang {
      display: contents;
    }
    .posteingang > :global(:first-child) {
      grid-column: 1 / -1;
    }
    .liste {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--color-neutral-200);
      border-radius: 0.375rem;
      background: var(--color-surface);
    }
    /* Its content does not count for the height of the columns. On a low window the least height
       holds and the page scrolls the little that is missing. */
    .rollt {
      flex: 1;
      contain: size;
      /* Holds the hidden labels of the list, which would otherwise lengthen the page */
      position: relative;
      min-height: 14rem;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    /* Too low for the columns, or for the actions on the chosen mails above the list: at its end
       a column hands the scrolling on to the page */
    @media (max-height: 43rem) {
      .rollt {
        overscroll-behavior: auto;
      }
    }
    @media (max-height: 56rem) {
      .spalten.mit-auswahl .rollt {
        overscroll-behavior: auto;
      }
    }
    /* Room for the focus ring of the buttons, which the scrolling would cut off */
    .vorschau {
      margin: -0.25rem;
      padding: 0.25rem;
    }
  }
</style>
