/**
 * Keeps an open Planung up to date with the changes of others: the live connection says when there
 * is something new; without one the page asks every 2.5 seconds, and with one every minute to be
 * safe. Only while the page is visible.
 */
import type { PlanungAnsicht } from '../../../api/lib/essen-planung-model';
import { ApiError } from './apiError';
import { systemClock, type Clock } from './clock';
import { TOKEN_HEADER } from './essensplanung';
import { LIVE_SICHERHEIT_MS, liveVerbindung, type LiveVerbindung } from './live';

export const PLANUNG_POLL_MS = 2500;
const POLL_MAX_MS = 30_000;

/** The page as the check sees it. */
export interface PlanungSeite {
  /** The stand of the shown view; `null` before the first one is loaded. */
  stand(): string | null;
  /** A change is being saved, whose answer brings the new view itself. */
  speichert(): boolean;
  sichtbar(): boolean;
  hole(stand: string, signal: AbortSignal): Promise<{ stand: string; ansicht?: PlanungAnsicht }>;
  zeige(ansicht: PlanungAnsicht): void;
  /** The last check failed, so the page shows no changes of others now. */
  offline(ist: boolean): void;
  /** The link stopped working; the checks end. */
  linkUngueltig(): void;
}

export interface PlanungAbgleich {
  /** Checks at once, when the page becomes visible again. */
  sofort(): void;
  stoppe(): void;
}

export function startePlanungAbgleich(
  token: string,
  seite: PlanungSeite,
  { clock = systemClock, live = liveVerbindung }: { clock?: Clock; live?: LiveVerbindung } = {}
): PlanungAbgleich {
  let beendet = false;
  let steht = false;
  let pause = PLANUNG_POLL_MS;
  let stoppeTimer: (() => void) | null = null;
  let controller: AbortController | null = null;
  let nochmal = false;

  function plane(ms: number): void {
    stoppeTimer?.();
    stoppeTimer = beendet ? null : clock.later(() => void pruefe(), ms);
  }

  async function pruefe(): Promise<void> {
    if (beendet) return;
    if (controller) {
      nochmal = true;
      return;
    }
    const stand = seite.stand();
    if (!seite.sichtbar() || stand === null || seite.speichert()) {
      plane(pause);
      return;
    }
    controller = new AbortController();
    nochmal = false;
    try {
      const neu = await seite.hole(stand, controller.signal);
      if (beendet) return;
      // An own change was answered meanwhile: this view may be older than the one shown
      if (neu.ansicht && (seite.speichert() || seite.stand() !== stand)) nochmal = true;
      else if (neu.ansicht) seite.zeige(neu.ansicht);
      pause = PLANUNG_POLL_MS;
      seite.offline(false);
    } catch (error: unknown) {
      if (beendet) return;
      if (error instanceof ApiError && error.code === 'LINK_UNGUELTIG') {
        stoppe();
        seite.linkUngueltig();
        return;
      }
      pause = Math.min(pause * 2, POLL_MAX_MS);
      // No connection or a server error: either way the page shows no changes of others now
      seite.offline(true);
    } finally {
      controller = null;
    }
    const fehlgeschlagen = pause > PLANUNG_POLL_MS;
    plane(steht && !nochmal && !fehlgeschlagen ? LIVE_SICHERHEIT_MS : pause);
  }

  const stoppeLive = live({
    endpoint: '/essensplanung/planung/ereignisse',
    headers: { [TOKEN_HEADER]: token },
    clock,
    geaendert: (stand) => {
      // The page's own changes come back as well; their answer already brought the view
      if (stand !== seite.stand()) return pruefe();
    },
    verbunden: (jetzt) => {
      steht = jetzt;
      if (!jetzt && !controller) plane(pause);
    },
  });

  function stoppe(): void {
    beendet = true;
    stoppeTimer?.();
    stoppeTimer = null;
    controller?.abort();
    stoppeLive();
  }

  plane(PLANUNG_POLL_MS);
  return {
    sofort: () => {
      pause = PLANUNG_POLL_MS;
      void pruefe();
    },
    stoppe,
  };
}
