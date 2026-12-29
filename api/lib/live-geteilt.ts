/**
 * Loads something once for everyone who asks for the same version at about the same time. After a
 * change every page with a live connection loads the same data; the access is checked before, per
 * request.
 *
 * The key must contain a version read before the load: the data is then at least as new as what
 * each caller already knows of, so sharing never shows an older state.
 */

/** Pages on a live connection ask within a moment; nobody else should find an old load here. */
const BEHALTEN_MS = 3000;
const MAX_EINTRAEGE = 20;

const geladen = new Map<string, Promise<unknown>>();

export function geteilt<T>(schluessel: string, lade: () => Promise<T>): Promise<T> {
  const vorhanden = geladen.get(schluessel);
  if (vorhanden) return vorhanden as Promise<T>;
  const neu = lade();
  geladen.set(schluessel, neu);
  const vergiss = (): void => {
    if (geladen.get(schluessel) === neu) geladen.delete(schluessel);
  };
  neu.then(() => setTimeout(vergiss, BEHALTEN_MS).unref(), vergiss);
  const aeltester = geladen.keys().next();
  if (geladen.size > MAX_EINTRAEGE && !aeltester.done) geladen.delete(aeltester.value);
  return neu;
}
