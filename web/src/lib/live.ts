/**
 * Live connection to the server (Server-Sent Events, `api/lib/live-stream.ts`). It only says that
 * something changed; the page then loads the data as usual. While there is no connection, the page
 * asks regularly on its own, so a proxy or a server without live connections costs only speed.
 *
 * `EventSource` cannot send headers, which carry the token of a Planung, and hides the status of a
 * refusal, so this reads the stream of a normal request.
 */
import { API_BASE } from './apiRequest';
import { systemClock, type Clock } from './clock';

/** How often a page still asks on its own while the live connection works. */
export const LIVE_SICHERHEIT_MS = 60_000;
/** Without the first event in this time, something on the way holds the answer back. */
export const LIVE_BEGINN_MS = 10_000;
/** The server sends something at least every 25 seconds. */
export const LIVE_STILLE_MS = 60_000;
/** Waits before the next attempt after a failure; the last one repeats. */
export const LIVE_NEU_MS: readonly number[] = [2000, 5000, 15_000, 60_000];
/** The next attempt after a refusal (no access, no live connections here). */
export const LIVE_ABGELEHNT_MS = 300_000;
/** A planned end is followed by a new connection within this time. */
const LIVE_WECHSEL_MS = 1000;

export interface LiveOptionen {
  /** Below `/api`, without a token: addresses end up in logs. */
  endpoint: string;
  headers?: Record<string, string>;
  /**
   * There is a version the page may not know: after connecting and after every change. Never runs
   * twice at the same time; changes during a run lead to one more.
   */
  geaendert(stand: string | null): Promise<void> | void;
  /** The connection began to work or failed; until the first call it counts as failed. */
  verbunden?(steht: boolean): void;
  clock?: Clock;
  /** Seams for the tests. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  sichtbarkeit?: { sichtbar(): boolean; beiWechsel(callback: () => void): () => void };
}

export type LiveVerbindung = (optionen: LiveOptionen) => () => void;

export interface LiveEreignis {
  name: string;
  data: string;
}

/** Splits the received text into its complete events and the beginning of the next one. */
export function leseEreignisse(text: string): { ereignisse: LiveEreignis[]; rest: string } {
  const bloecke = text.split('\n\n');
  const rest = bloecke.pop() ?? '';
  const ereignisse = bloecke.flatMap((block) => {
    const felder = new Map(
      block.split('\n').map((zeile) => {
        const [feld, ...wert] = zeile.split(': ');
        return [feld, wert.join(': ')] as const;
      })
    );
    const name = felder.get('event');
    // A block without a name is only the pulse (a comment)
    return name ? [{ name, data: felder.get('data') ?? '' }] : [];
  });
  return { ereignisse, rest };
}

const seite: NonNullable<LiveOptionen['sichtbarkeit']> = {
  sichtbar: () => document.visibilityState === 'visible',
  beiWechsel: (callback) => {
    document.addEventListener('visibilitychange', callback);
    // Back from a dead spot: connect now instead of after the pause of the last failure
    window.addEventListener('online', callback);
    return () => {
      document.removeEventListener('visibilitychange', callback);
      window.removeEventListener('online', callback);
    };
  },
};

class Abgelehnt extends Error {}

function leseStand(data: string): string | null {
  const stand: unknown = JSON.parse(data);
  return typeof stand === 'string' ? stand : null;
}

/** Keeps a connection while the page is visible, until the returned function is called. */
export const liveVerbindung: LiveVerbindung = (optionen) => {
  const clock = optionen.clock ?? systemClock;
  const hole = optionen.fetch ?? ((url, init) => fetch(url, init));
  const { sichtbar, beiWechsel } = optionen.sichtbarkeit ?? seite;

  let beendet = false;
  let aktiv: AbortController | null = null;
  let stoppeWarten: (() => void) | null = null;
  let fehler = 0;
  let steht = false;
  /** The last version reported; `undefined` when the page may have missed one. */
  let bekannt: string | null | undefined;
  let laeuft = false;
  let nochmal = false;

  function setzeSteht(next: boolean): void {
    if (steht === next) return;
    steht = next;
    optionen.verbunden?.(next);
  }

  async function melde(stand: string | null): Promise<void> {
    if (stand === bekannt) return;
    bekannt = stand;
    if (laeuft) {
      nochmal = true;
      return;
    }
    laeuft = true;
    try {
      do {
        nochmal = false;
        await optionen.geaendert(bekannt ?? null);
      } while (nochmal && !beendet);
    } catch {
      // The page shows its own errors; its regular check tries again
    } finally {
      laeuft = false;
    }
  }

  function warte(ms: number): void {
    stoppeWarten?.();
    stoppeWarten = clock.later(() => {
      stoppeWarten = null;
      void verbinde();
    }, ms);
  }

  /** Reads until the server ends the connection as planned; every other end throws. */
  async function lies(controller: AbortController): Promise<void> {
    const wache = { stoppe: clock.later(() => controller.abort(), LIVE_BEGINN_MS) };
    try {
      const response = await hole(`${API_BASE}${optionen.endpoint}`, {
        headers: { ...optionen.headers, Accept: 'text/event-stream' },
        cache: 'no-store',
        // An expired login must not lead to the login page of Microsoft
        redirect: 'manual',
        signal: controller.signal,
      });
      const istStream = response.headers.get('content-type')?.startsWith('text/event-stream');
      if (!response.ok || !istStream || !response.body) {
        void response.body?.cancel().catch(() => undefined);
        if (response.status >= 500) throw new Error('Live connection failed');
        throw new Abgelehnt();
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done || controller.signal.aborted) throw new Error('Live connection lost');
        const { ereignisse, rest } = leseEreignisse(text + decoder.decode(value, { stream: true }));
        text = rest;
        for (const { name, data } of ereignisse) {
          if (name === 'ende') {
            controller.abort();
            return;
          }
          if (name !== 'stand') continue;
          fehler = 0;
          setzeSteht(true);
          void melde(leseStand(data));
        }
        // Until the first event the short limit stays, whatever else arrives
        if (!steht) continue;
        wache.stoppe();
        wache.stoppe = clock.later(() => controller.abort(), LIVE_STILLE_MS);
      }
    } finally {
      wache.stoppe();
    }
  }

  async function verbinde(): Promise<void> {
    if (beendet || aktiv || !sichtbar()) return;
    const controller = new AbortController();
    aktiv = controller;
    try {
      await lies(controller);
      if (aktiv === controller) warte(Math.random() * LIVE_WECHSEL_MS);
    } catch (error: unknown) {
      if (aktiv !== controller) return;
      controller.abort();
      verloren();
      const abgelehnt = error instanceof Abgelehnt;
      const pause = LIVE_NEU_MS[Math.min(fehler, LIVE_NEU_MS.length - 1)];
      fehler += 1;
      // Spread out, so the pages do not all come back at once after a failure of the server
      warte(abgelehnt ? LIVE_ABGELEHNT_MS : pause * (0.75 + Math.random() / 2));
    } finally {
      if (aktiv === controller) aktiv = null;
    }
  }

  function verloren(): void {
    bekannt = undefined;
    setzeSteht(false);
  }

  function trenne(): void {
    stoppeWarten?.();
    stoppeWarten = null;
    const controller = aktiv;
    aktiv = null;
    controller?.abort();
  }

  const stoppeSichtbarkeit = beiWechsel(() => {
    trenne();
    if (sichtbar()) {
      fehler = 0;
      void verbinde();
    } else {
      // A hidden page needs no updates and must not keep the phone or the server awake
      verloren();
    }
  });
  void verbinde();

  return () => {
    beendet = true;
    stoppeSichtbarkeit();
    trenne();
  };
};
