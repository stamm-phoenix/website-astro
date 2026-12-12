/** The links of the guests of the Reisetagebuch, tested in `test/reisetagebuch-gast.test.ts`. */

export type GastLink = { art: 'einladung'; link: string } | { art: 'persoenlich'; token: string };

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Reads `#link=<secret>` (the invitation to ask for access) or `#t=<secret>` (the personal
 * link from the mail); anything else, e.g. `#main` of the skip link, is no link.
 */
export function leseGastLink(hash: string): GastLink | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const link = params.get('link');
  if (link && TOKEN.test(link)) return { art: 'einladung', link };
  const token = params.get('t');
  if (token && TOKEN.test(token)) return { art: 'persoenlich', token };
  return null;
}
