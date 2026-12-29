import {
  ABRECHNUNG_STORAGE_PREFIX,
  FAHRT_OWNER_KEY,
  FAHRT_STORAGE_KEY,
  LEGACY_RESCUE_KEY,
  RESCUE_KEY,
  RESCUE_PREFIX,
  ROUTE_SHELL_CACHE,
} from './staffStorageKeys';

// Local data of the Leitendenbereich expires on every site visit, even outside its pages. The
// check for the entries is cheap; the code that decides what has expired is loaded only when
// an entry exists, so visitors of the public site do not download it.
// Offline (e.g. the saved Nikolaus route) the module may not be loadable. Nothing is lost: an
// expired route is refused when it is read, and the next visit with a connection deletes it.
function runExpiry(name: 'expireStoredRoute' | 'expireStoredAbrechnungen'): void {
  void import('./staffStorageExpiry').then(
    (expiry) => expiry[name](),
    () => undefined
  );
}
function hasStoredAbrechnung(): boolean {
  for (let index = 0; index < localStorage.length; index++) {
    if (localStorage.key(index)?.startsWith(ABRECHNUNG_STORAGE_PREFIX)) return true;
  }
  return false;
}
function expireStoredRoute(): void {
  try {
    if (localStorage.getItem(FAHRT_STORAGE_KEY) === null) return;
  } catch {
    return; // Storage unavailable: nothing is kept that could expire
  }
  runExpiry('expireStoredRoute');
}
function expireStoredAbrechnungen(): void {
  try {
    if (!hasStoredAbrechnung()) return;
  } catch {
    return; // Storage unavailable: nothing is kept that could expire
  }
  runExpiry('expireStoredAbrechnungen');
}

// The logout leaves the page at once, so the local data goes before anything is loaded.
function clearOnLogout(event: MouseEvent): void {
  if (
    event.target instanceof Element &&
    event.target.closest('a[href="/logout"], a[href^="/.auth/logout"]')
  ) {
    try {
      localStorage.removeItem(FAHRT_STORAGE_KEY);
      sessionStorage.removeItem(FAHRT_OWNER_KEY);
      sessionStorage.removeItem(RESCUE_KEY);
      sessionStorage.removeItem(LEGACY_RESCUE_KEY);
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith(RESCUE_PREFIX)) sessionStorage.removeItem(key);
      }
      if ('caches' in window) void caches.delete(ROUTE_SHELL_CACHE);
    } catch {
      /* Storage unavailable. */
    }
  }
}

export function watchStaffStorage(): () => void {
  expireStoredRoute();
  expireStoredAbrechnungen();
  document.addEventListener('astro:page-load', expireStoredRoute);
  document.addEventListener('click', clearOnLogout);
  return () => {
    document.removeEventListener('astro:page-load', expireStoredRoute);
    document.removeEventListener('click', clearOnLogout);
  };
}
