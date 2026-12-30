/**
 * The query of the page that opens. The server passes the one it renders for; the browser reads
 * its own, which a page may have changed without a navigation (`history.replaceState`).
 */
export function pageSearch(rendered: string | undefined): URLSearchParams {
  return new URLSearchParams(typeof window === 'undefined' ? rendered : window.location.search);
}

/** `?id=` as the positive number of a saved entry, otherwise `null`. */
export function pageId(rendered: string | undefined): number | null {
  const value = Number(pageSearch(rendered).get('id'));
  return Number.isInteger(value) && value > 0 ? value : null;
}
