/**
 * Keeps the open route of a Nikolaus day up to date: at once when the live connection reports a
 * change of the Dispo or of the team mates, regularly in any case, and when the page or the
 * connection comes back.
 */
import { systemClock, type Clock } from './clock';
import { liveVerbindung, type LiveVerbindung } from './live';
import { expireNikolausRoute, nikolausFahrtStore } from './nikolausFahrtStore.svelte';

/** How often the route is reloaded without a live connection. */
export const FAHRT_REFRESH_MS = 60_000;
/** The same while the live connection reports changes at once. */
export const FAHRT_LIVE_REFRESH_MS = 5 * 60_000;
const SPEICHERN_WARTEN_MS = 500;

export interface FahrtSeite {
  date: string;
  /** A visit is being saved; the route is not replaced meanwhile. */
  speichert(): boolean;
  lade(): Promise<void>;
  /** Moves the clock of the page. */
  jetzt(): void;
}

export function halteFahrtAktuell(
  seite: FahrtSeite,
  { clock = systemClock, live = liveVerbindung }: { clock?: Clock; live?: LiveVerbindung } = {}
): () => void {
  let beendet = false;
  let steht = false;
  let zuletzt = clock.now();

  async function lade(): Promise<void> {
    if (seite.speichert()) return;
    zuletzt = clock.now();
    await seite.lade();
  }

  async function geaendert(): Promise<void> {
    while (!beendet && seite.speichert()) {
      await new Promise<void>((resolve) => clock.later(resolve, SPEICHERN_WARTEN_MS));
    }
    if (!beendet) await lade();
  }

  const stoppeTimer = clock.every(() => {
    seite.jetzt();
    void expireNikolausRoute();
    const faellig =
      !steht || nikolausFahrtStore.offline || clock.now() - zuletzt >= FAHRT_LIVE_REFRESH_MS;
    if (faellig && document.visibilityState === 'visible') void lade();
  }, FAHRT_REFRESH_MS);
  const stoppeLive = live({
    endpoint: `/intern/nikolaus/fahrt/ereignisse?date=${encodeURIComponent(seite.date)}`,
    clock,
    geaendert,
    verbunden: (jetzt) => (steht = jetzt),
  });

  const onVisible = (): void => {
    if (document.visibilityState !== 'visible') return;
    seite.jetzt();
    void lade();
  };
  const onOnline = (): void => {
    seite.jetzt();
    void lade();
  };
  const onOffline = (): void => {
    nikolausFahrtStore.offline = true;
  };
  const onStorage = (): void => {
    void expireNikolausRoute();
    void lade();
  };
  window.addEventListener('offline', onOffline);
  window.addEventListener('storage', onStorage);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  return () => {
    beendet = true;
    stoppeTimer();
    stoppeLive();
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
  };
}
