<script lang="ts">
  import { scrollBehavior } from '../../lib/motion';
  import MessageText from '../ui/MessageText.svelte';
  import { onMount, tick } from 'svelte';
  import ProtokollAnsicht from './ProtokollAnsicht.svelte';
  import { errorMessage, fetchApi } from '../../lib/api';
  import { LIVE_SICHERHEIT_MS, liveVerbindung } from '../../lib/live';
  import { NeuesteAntwort } from '../../lib/neuesteAntwort';
  import { changedPunkte, formatTime, praesentationChannel } from '../../lib/protokollEditor';
  import { ortRechteck, schreibOrt } from '../../lib/protokollPraesentationOrt';
  import type { PraesentationMessage, ProtokollStand } from '../../lib/protokollEditor';
  import type {
    ProtokollEditorDetail,
    ProtokollLiveResponse,
  } from '../../../../api/lib/protokoll-editor-model';

  /**
   * The minutes for the TV and the screen share in Teams, in a window of their own: only the
   * text, large and calm, without any editing. The writing tab of the same browser sends every
   * change at once (`BroadcastChannel`); otherwise the window learns of changes like the read
   * view, from the live connection or by asking every few seconds. Each change scrolls to the
   * item being written.
   */

  const POLL_MS = 5000;
  /** After a change from the writing tab, the server is behind for a moment; ignore it then. */
  const DIRECT_MS = 15_000;

  let id = $state<number | null>(null);
  let etag = '';
  let stand = $state.raw<ProtokollStand | null>(null);
  let active = $state<string | null>(null);
  let changed = $state.raw<Set<string>>(new Set());
  let updatedAt = $state<string | null>(null);
  let writer = $state<string | null>(null);
  let loadError = $state<string | null>(null);
  let lastDirect = 0;
  const antworten = new NeuesteAntwort();
  /** The last check failed, and the live connection reports each change only once. */
  let missed = false;
  let vollbild = $state(false);
  let changedTimer: ReturnType<typeof setTimeout> | undefined;

  /** Shows a new version, lights up what changed and scrolls to where it happened. */
  async function show(next: ProtokollStand, nextActive: string | null): Promise<void> {
    const previous = stand;
    const diff = previous ? changedPunkte(previous.inhalt, next.inhalt) : new Set<string>();
    const sameContent = previous !== null && JSON.stringify(previous) === JSON.stringify(next);
    stand = next;
    updatedAt = new Date().toISOString();
    const moved = nextActive !== active;
    active = nextActive;
    if (diff.size > 0) {
      changed = diff;
      clearTimeout(changedTimer);
      changedTimer = setTimeout(() => (changed = new Set()), 2000);
    }
    if (sameContent && !moved) return;
    const target =
      (nextActive && (diff.has(nextActive) || moved) ? nextActive : null) ?? [...diff][0];
    if (!target) return;
    const ort = previous ? schreibOrt(previous.inhalt, next.inhalt, target) : null;
    await tick();
    const element = document.getElementById(`praesentation-${target}`);
    // A long text keeps the place being written in the middle, not the middle of the whole item
    const text = ort === null ? null : element?.querySelector(':scope > .punkt-inhalt > .lesetext');
    const rect = text && ort !== null ? ortRechteck(text, ort) : null;
    if (rect) {
      const top = window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2;
      window.scrollTo({ top: Math.max(0, top), behavior: scrollBehavior() });
    } else {
      element?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    }
  }

  /** Whether the writing tab of this browser sent a version a moment ago. */
  function directRecently(): boolean {
    return lastDirect > 0 && Date.now() - lastDirect < DIRECT_MS;
  }

  function fromDetail(detail: ProtokollEditorDetail): ProtokollStand {
    return { title: detail.title, date: detail.date, inhalt: detail.inhalt };
  }

  async function load(): Promise<void> {
    if (id === null) return;
    const aktuell = antworten.sende();
    try {
      // Only reads: no tab token, so the window never counts as the writing tab
      const detail = await fetchApi<ProtokollEditorDetail>(`/intern/protokoll-editor/${id}`);
      // The live connection and the regular check may have loaded a newer version meanwhile
      if (!aktuell()) return;
      missed = false;
      loadError = null;
      writer = detail.sperre && !detail.sperre.expired ? detail.sperre.name : null;
      document.title = `${detail.title} – Präsentation`;
      // The writing tab may have answered first; its version is newer than the server's. The
      // version stays unknown, so the next check brings the server's version once it counts
      if (directRecently()) return;
      etag = detail.etag;
      await show(fromDetail(detail), writer ? (detail.sperre?.aktiverPunkt ?? null) : null);
    } catch (error: unknown) {
      if (stand) return;
      loadError = errorMessage(
        error,
        'Das Protokoll konnte nicht geladen werden. Prüfe deine Internetverbindung.'
      );
    }
  }

  async function poll(): Promise<void> {
    if (id === null || document.visibilityState !== 'visible') return;
    if (!stand) {
      // The first load failed (e.g. a short network error): try again, the window has no reload
      await load();
      return;
    }
    const aktuell = antworten.sende();
    try {
      const live = await fetchApi<ProtokollLiveResponse>(
        `/intern/protokoll-editor/${id}/live?etag=${encodeURIComponent(etag)}`
      );
      if (!aktuell()) return;
      missed = false;
      writer = live.sperre && !live.sperre.expired ? live.sperre.name : null;
      // Keep the old version while ignoring the server, so its newer version comes again
      if (directRecently()) return;
      etag = live.etag;
      const nextActive = writer ? (live.sperre?.aktiverPunkt ?? null) : null;
      if (live.protokoll) await show(fromDetail(live.protokoll), nextActive);
      else if (nextActive !== active) await show(stand, nextActive);
    } catch {
      // The next check tries again
      missed = true;
    }
  }

  const statusLine = $derived(
    [
      writer ? `${writer} schreibt` : '',
      updatedAt ? `Live, zuletzt ${formatTime(updatedAt)}` : 'Live',
    ]
      .filter(Boolean)
      .join(' · ')
  );

  const punktIds = $derived(
    (stand?.inhalt.punkte ?? []).flatMap((punkt) => [
      punkt.id,
      ...punkt.unterpunkte.map((sub) => sub.id),
    ])
  );

  /** The item the last ‹ or › went to; a short text cannot scroll every item to the top. */
  let aktuell = -1;

  /** Goes to the previous or next item, counted from the last jump while that item is in view. */
  function geheZuPunkt(delta: -1 | 1): void {
    const elements = punktIds
      .map((punktId) => document.getElementById(`praesentation-${punktId}`))
      .filter((element): element is HTMLElement => element !== null);
    if (elements.length === 0) return;
    const sichtbar = (element: HTMLElement | undefined): boolean => {
      const rect = element?.getBoundingClientRect();
      return rect !== undefined && rect.bottom > 0 && rect.top < window.innerHeight;
    };
    let current = aktuell;
    if (!sichtbar(elements[current])) {
      // Scrolled by hand: the last item whose title is at the place a jump scrolls to (or above)
      current = -1;
      elements.forEach((element, at) => {
        const margin = parseFloat(getComputedStyle(element).scrollMarginTop) || 0;
        if (element.getBoundingClientRect().top <= margin + 2) current = at;
      });
    }
    aktuell = Math.min(Math.max(current + delta, 0), elements.length - 1);
    elements[aktuell].scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  }

  async function vollbildUmschalten(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Some phones (iPhone) have no full screen for pages; the view still works
    }
  }

  onMount(() => {
    const vollbildGeaendert = (): void => {
      vollbild = document.fullscreenElement !== null;
    };
    document.addEventListener('fullscreenchange', vollbildGeaendert);
    const parsed = Number(new URL(window.location.href).searchParams.get('id'));
    if (!Number.isInteger(parsed) || parsed <= 0) {
      loadError = 'Kein Protokoll ausgewählt.';
      return;
    }
    id = parsed;
    void load();

    const channel = praesentationChannel(parsed);
    channel?.addEventListener('message', (event: MessageEvent<PraesentationMessage>) => {
      const message = event.data;
      if (message?.type === 'stand') {
        lastDirect = Date.now();
        loadError = null;
        void show(
          { title: message.title, date: message.date, inhalt: message.inhalt },
          message.aktiverPunkt
        );
      } else if (message?.type === 'ende') {
        lastDirect = 0;
        // The last server event may have arrived while the writing tab had priority.
        missed = true;
        void check();
      }
    });
    // A writing tab of this browser answers with its current version
    const hallo: PraesentationMessage = { type: 'hallo' };
    channel?.postMessage(hallo);

    let live = false;
    let lastPoll = Date.now();
    const check = (): Promise<void> => {
      lastPoll = Date.now();
      return poll();
    };
    const timer = setInterval(() => {
      // While the server is ignored, its newer version is not reported again
      const slow = live && !missed && stand !== null && !lastDirect;
      if (!slow || Date.now() - lastPoll >= LIVE_SICHERHEIT_MS) void check();
    }, POLL_MS);
    const stopLive =
      id === null
        ? undefined
        : liveVerbindung({
            endpoint: `/intern/protokoll-editor/${id}/ereignisse`,
            geaendert: check,
            verbunden: (steht) => (live = steht),
          });
    return () => {
      clearInterval(timer);
      stopLive?.();
      document.removeEventListener('fullscreenchange', vollbildGeaendert);
      clearTimeout(changedTimer);
      channel?.close();
    };
  });
</script>

<div class="leiste">
  <a
    href={id === null
      ? '/leitendenbereich/protokolle'
      : `/leitendenbereich/protokolle/protokoll?id=${id}`}
    class="inline-flex min-h-11 items-center underline"
  >
    Zurück
  </a>
  <p class="min-w-0 text-sm text-neutral-700" aria-live="polite">{statusLine}</p>
  {#if punktIds.length > 1}
    <div class="flex" role="group" aria-label="Tagesordnungspunkt wechseln">
      <button
        type="button"
        class="min-h-11 min-w-11 text-2xl"
        aria-label="Voriger Punkt"
        onclick={() => geheZuPunkt(-1)}
      >
        ‹
      </button>
      <button
        type="button"
        class="min-h-11 min-w-11 text-2xl"
        aria-label="Nächster Punkt"
        onclick={() => geheZuPunkt(1)}
      >
        ›
      </button>
    </div>
  {/if}
  <button type="button" class="min-h-11 underline" onclick={() => void vollbildUmschalten()}>
    {vollbild ? 'Vollbild beenden' : 'Vollbild'}
  </button>
</div>

<div class="praesentation">
  {#if !stand && loadError}
    <p class="text-danger" role="alert">
      <MessageText text={loadError} />
      {#if id !== null}Es wird gleich erneut versucht.{/if}
    </p>
    <a href="/leitendenbereich/protokolle" class="text-link inline-flex min-h-11 items-center">
      Zur Protokollübersicht
    </a>
  {:else if !stand}
    <p role="status" aria-live="polite" class="text-neutral-700">Protokoll wird geladen …</p>
  {:else}
    <ProtokollAnsicht
      title={stand.title}
      date={stand.date}
      inhalt={stand.inhalt}
      {changed}
      {active}
      idPrefix="praesentation"
      gross
    />
  {/if}
</div>

<style>
  .praesentation {
    display: flex;
    justify-content: center;
    padding: 1.5rem 3rem 50vh;
  }
  .leiste {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem 1rem;
    padding: 0 1rem;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-neutral-200);
  }
  @media (max-width: 40rem) {
    .praesentation {
      padding: 1.5rem 1rem 50vh;
    }
  }
</style>
