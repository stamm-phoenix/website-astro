/**
 * The pages of the Leitendenbereich that already live in this app, with what StaffLayout.astro
 * of website-astro took as props. Title, heading and intro still come from the registry of
 * website-astro (`STAFF_MODULES`, `STAFF_SUBPAGES` in lib/staffModules.ts).
 * Only the Nikolausdienst still opens on the website (lib/staffLinks.ts).
 */
export interface StaffPageOptions {
  /** Who renders the h1: `page` shows heading and intro, `sr-only` a heading for screen readers, `none` leaves it to the content. */
  header: 'page' | 'sr-only' | 'none';
  /** Less space below the intro, for modules whose content must start high up on a phone. */
  compact?: boolean;
  /**
   * The server renders the page with its data (`server/initialAnswers.ts`), so its content must
   * not read `window` before it is mounted.
   */
  initialData?: boolean;
  /** Only the content, without header, menu and footer, for views shown in a window of their own. */
  bare?: boolean;
  /** Off for modules that say themselves what works without a connection. */
  offlineNotice?: boolean;
  /** What the notice without a connection says instead, for modules that keep working offline. */
  offlineText?: string;
}

export const MOVED_PAGES: Record<string, StaffPageOptions> = {
  '/leitendenbereich': { header: 'none', initialData: true },
  '/leitendenbereich/aufgaben': { header: 'none', compact: true, initialData: true },
  '/leitendenbereich/aufgaben/projekte': { header: 'page', compact: true, initialData: true },
  '/leitendenbereich/aufgaben/vorlagen': { header: 'page', compact: true, initialData: true },
  '/leitendenbereich/aufgaben/vorschlaege': { header: 'page', compact: true, initialData: true },
  '/leitendenbereich/protokolle': { header: 'page', initialData: true },
  '/leitendenbereich/protokolle/protokoll': { header: 'sr-only', offlineNotice: false },
  '/leitendenbereich/protokolle/praesentation': { header: 'sr-only', bare: true },
  '/leitendenbereich/abstimmungen': { header: 'none', initialData: true },
  '/leitendenbereich/abstimmungen/abstimmung': { header: 'none', initialData: true },
  '/leitendenbereich/personen': { header: 'page', initialData: true },
  '/leitendenbereich/email': { header: 'page', compact: true, initialData: true },
  '/leitendenbereich/anwesenheit': { header: 'page', initialData: true },
  '/leitendenbereich/mitglieder': { header: 'page', initialData: true },
  '/leitendenbereich/nami-abgleich': { header: 'page', initialData: true },
  '/leitendenbereich/schnupperanfragen': { header: 'page', initialData: true },
  '/leitendenbereich/aktionen': { header: 'page', initialData: true },
  '/leitendenbereich/aktionen/aktion': { header: 'none', initialData: true },
  '/leitendenbereich/aktionen/fahrten': { header: 'none', initialData: true },
  '/leitendenbereich/fotos': { header: 'page', compact: true },
  '/leitendenbereich/reisetagebuch': { header: 'page', initialData: true },
  '/leitendenbereich/reisetagebuch/tagebuch': { header: 'none', initialData: true },
  '/leitendenbereich/reisetagebuch/praesentation': {
    header: 'sr-only',
    bare: true,
    initialData: true,
  },
  '/leitendenbereich/wieder-angemeldet': { header: 'page' },
  '/leitendenbereich/essensplanungen': { header: 'page', initialData: true },
  '/leitendenbereich/essensplanung-steuerung': { header: 'page', initialData: true },
  '/leitendenbereich/essensplanung-zutaten': { header: 'page', initialData: true },
  '/leitendenbereich/belege': { header: 'none', initialData: true },
  '/leitendenbereich/eigenbeleg': { header: 'page' },
  '/leitendenbereich/abrechnung': { header: 'page', initialData: true },
  '/leitendenbereich/abrechnung/detail': {
    header: 'none',
    offlineText:
      'Deine Eingaben bleiben auf dieser offenen Seite stehen. Neue Daten laden erst wieder, wenn du online bist.',
  },
  '/leitendenbereich/beitraege': { header: 'page', initialData: true },
  '/leitendenbereich/kostenstellen': { header: 'page', initialData: true },
  '/leitendenbereich/sammelbestellungen': { header: 'none', initialData: true },
  '/leitendenbereich/sammelbestellungen/detail': { header: 'none', initialData: true },
  '/leitendenbereich/inventur': { header: 'page', initialData: true },
  '/leitendenbereich/redaktion': { header: 'page', initialData: true },
  '/leitendenbereich/gruppenstunden': { header: 'none', initialData: true },
  '/leitendenbereich/gruppenstunden-hinweise': { header: 'none', initialData: true },
  '/leitendenbereich/leitende': { header: 'page', initialData: true },
  '/leitendenbereich/downloads': { header: 'page', initialData: true },
  '/leitendenbereich/problemmeldungen': { header: 'page', initialData: true },
  '/leitendenbereich/fragen-und-antworten': { header: 'page', initialData: true },
  '/leitendenbereich/qr-code': { header: 'page' },
  '/leitendenbereich/blog': { header: 'page', initialData: true },
  '/leitendenbereich/blog/beitrag': { header: 'none' },
};

export interface DetailPage {
  /** The list page; the ID is the one path segment below it. */
  parent: string;
  /** The path of the detail page in the registry of website-astro and in `MOVED_PAGES`. */
  page: string;
}

/**
 * Detail pages whose URL carries the ID in the path, e.g. `/leitendenbereich/abrechnung/evt_…`:
 * on the website a rewrite in staticwebapp.config.json served the page registered as `page`
 * for every path below `parent`; here they are routes with a parameter (`[id]`).
 */
export const DETAIL_PAGES: DetailPage[] = [
  { parent: '/leitendenbereich/abrechnung', page: '/leitendenbereich/abrechnung/detail' },
  {
    parent: '/leitendenbereich/sammelbestellungen',
    page: '/leitendenbereich/sammelbestellungen/detail',
  },
];

/** The path without a trailing slash, as the registry of website-astro writes it. */
export function staffPath(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

/**
 * The path of the registry (`MOVED_PAGES`, `staffPage` of website-astro) for `pathname`: the
 * registered detail page for a path with an ID, otherwise the path itself.
 */
export function staffRegistryPath(pathname: string): string {
  const normalizedPath = staffPath(pathname);
  const path =
    normalizedPath === '/leitendenbereich/neuigkeiten' ? '/leitendenbereich' : normalizedPath;
  const detail = DETAIL_PAGES.find(({ parent }) => {
    const rest = path.startsWith(`${parent}/`) ? path.slice(parent.length + 1) : '';
    return rest !== '' && !rest.includes('/');
  });
  return detail?.page ?? path;
}
