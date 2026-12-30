import { findPostfach, postfachRoles } from '../../../api/lib/postfach-liste';
import { comesWithPage } from './earlyRequests';
import { postfachAusAdresse } from './postfaecher';

/**
 * What each page of the Leitendenbereich loads as soon as it opens. The app starts these
 * requests from the HTML, before its code has arrived (`earlyRequests.ts`), and loads the data
 * when a link to the page is about to be followed (`staffPageLoaders.ts`).
 *
 * Only what the page asks for on every opening belongs here. What depends on other data or on a
 * choice made on the page stays out. Keep the file free of stores: the server renders from it.
 */
export interface StaffRequest {
  source: StaffSource;
  /** What the source is loaded for, e.g. the ID of an Aktion; empty for a list. */
  param: string;
  url: string;
  /** Whether the page takes an outdated answer first (`STALE_OK_HEADER`), as every resource does. */
  staleOk: boolean;
  /** Only while the address has no fragment, which the server never sees. */
  withoutHash: boolean;
}

/** The parts of an address a page reads; a `URL` as well as the read-only one of SvelteKit. */
export interface PageAddress {
  readonly pathname: string;
  readonly search: string;
  readonly searchParams: Pick<URLSearchParams, 'get' | 'has'>;
}

interface Source {
  url: (param: string) => string;
  /** Asked with `fetchApi`, which wants the current answer. */
  current?: true;
  /**
   * Not asked for a link that is only pointed at: the server writes something along the way, or
   * CampFlow is read for each entry of a list. The click still starts it.
   */
  onlyOnOpen?: true;
  withoutHash?: true;
  /** One of these roles is needed, otherwise the API answers 403. */
  roles?: (param: string) => readonly string[];
}

const LEITUNG = (): readonly string[] => ['team_admin', 'team_vorstand'];
const KASSE = (): readonly string[] => ['team_kasse', 'team_vorstand'];
/** Everyone who can open the Leitendenbereich has it. */
const STAFF_ROLES = ['team_leitende'];

const api = (endpoint: string) => (): string => `/api${endpoint}`;
const id = (prefix: string, suffix = '') => {
  return (param: string): string => `/api${prefix}${encodeURIComponent(param)}${suffix}`;
};

const SOURCES = {
  anmeldung: { url: () => '/.auth/me', current: true },
  nikolausStatus: { url: api('/intern/nikolaus/status') },
  favoriten: { url: api('/intern/favoriten'), current: true },
  zuletzt: { url: api('/intern/zuletzt'), current: true },
  haeufig: { url: api('/intern/haeufig') },
  ich: { url: api('/intern/ich'), current: true },
  einstellungen: { url: api('/intern/einstellungen'), current: true },
  aufgaben: { url: api('/intern/pflege/aufgaben') },
  aufgabenBenutzer: { url: api('/intern/pflege/aufgaben/benutzer') },
  protokolle: { url: api('/intern/pflege/protokolle') },
  aufgabenProtokolle: { url: api('/intern/pflege/protokolle') },
  protokollEditor: { url: api('/intern/protokoll-editor') },
  protokollPersonen: { url: api('/intern/protokoll-editor-personen') },
  protokollAufgaben: { url: api('/intern/protokoll-editor-aufgaben') },
  protokollInhalt: { url: id('/intern/protokoll-editor/'), current: true },
  abstimmungen: { url: api('/intern/pflege/abstimmungen') },
  abstimmung: { url: id('/intern/pflege/abstimmungen/') },
  personen: { url: api('/intern/pflege/personen') },
  postfachStart: { url: api('/intern/postfach') },
  postfach: {
    url: id('/intern/postfach/'),
    roles: (param) => {
      const postfach = findPostfach(param);
      return postfach ? postfachRoles(postfach) : [];
    },
  },
  // Removes the names of Termine past the retention period along the way
  anwesenheit: { url: api('/intern/anwesenheit'), onlyOnOpen: true },
  mitglieder: { url: api('/intern/mitglieder') },
  namiAbgleich: { url: api('/intern/nami-abgleich'), roles: LEITUNG },
  // Deletes requests past their retention along the way
  schnupperanfragen: { url: api('/intern/pflege/schnupperanfragen'), onlyOnOpen: true },
  aktionen: { url: api('/intern/aktionen') },
  aktion: { url: id('/intern/aktionen/') },
  aktionBeitraege: { url: id('/intern/aktionen/', '/beitraege'), onlyOnOpen: true },
  aktionenKalender: { url: api('/intern/pflege/aktionen') },
  fotos: { url: () => '/api/intern/fotos/ordner?pfad=', withoutHash: true },
  reisetagebuecher: { url: api('/intern/reisetagebuch') },
  reisetagebuch: { url: id('/intern/reisetagebuch/') },
  // Creates the link of a Planung that has none yet
  essensplanungMeine: { url: api('/intern/essensplanung/meine'), onlyOnOpen: true },
  essensplanungSteuerung: { url: api('/intern/essensplanung/steuerung'), roles: LEITUNG },
  belege: { url: api('/intern/pflege/belege') },
  belegeCampflow: { url: api('/intern/pflege/belege/campflow') },
  belegeRolle: { url: api('/intern/pflege/belege/rolle') },
  vorstand: { url: api('/vorstand') },
  abrechnung: {
    url: (param) => {
      const [event, kostenstelle] = param.split('|');
      const query = kostenstelle ? `?kostenstelle=${encodeURIComponent(kostenstelle)}` : '';
      return `/api/intern/abrechnung/${encodeURIComponent(event)}${query}`;
    },
    onlyOnOpen: true,
  },
  abrechnungEingaben: { url: id('/intern/abrechnung/', '/eingaben'), current: true },
  beitraege: { url: api('/intern/beitraege') },
  beitraegeMeine: { url: api('/intern/beitraege/meine') },
  kostenstellen: { url: api('/intern/kostenstellen/summen'), roles: KASSE },
  sammelbestellungen: { url: api('/intern/pflege/sammelbestellungen') },
  sammelbestellung: { url: id('/intern/pflege/sammelbestellungen/'), current: true },
  inventur: { url: api('/intern/pflege/inventur') },
  redaktion: { url: api('/intern/pflege/content-review') },
  gruppenstunden: { url: api('/intern/pflege/gruppenstunden') },
  leitende: { url: api('/intern/pflege/leitende') },
  downloads: { url: api('/intern/pflege/downloads') },
  // Deletes reports past their retention along the way
  problemmeldungen: { url: api('/intern/pflege/problemmeldungen'), onlyOnOpen: true },
  fragen: { url: api('/intern/pflege/qa') },
  blog: { url: api('/intern/pflege/blog') },
  blogBeitrag: { url: id('/intern/pflege/blog/'), current: true },
} satisfies Record<string, Source>;

export type StaffSource = keyof typeof SOURCES;

/** A source, or a source with what it is loaded for. */
type Load = StaffSource | [source: StaffSource, param: string];

/** Header, menu and bar around every page that is not bare. */
const SHELL: Load[] = ['anmeldung', 'nikolausStatus', 'favoriten'];

/** `?id=` if it looks like the IDs of the page, otherwise nothing is asked ahead. */
function mitId(url: PageAddress, pattern: RegExp, loads: (value: string) => Load[]): Load[] {
  const value = url.searchParams.get('id') ?? '';
  return pattern.test(value) ? loads(value) : [];
}
const NUMBER = /^[1-9]\d*$/;
const EVENT = /^evt_[A-Za-z0-9]+$/;
const lastSegment = (url: PageAddress): string =>
  url.pathname.replace(/\/+$/, '').split('/').pop() ?? '';

/** By the path of the registry (`STAFF_MODULES`, `STAFF_SUBPAGES`). */
const PAGES: Record<string, Load[] | ((url: PageAddress) => Load[])> = {
  '/leitendenbereich': [
    'aufgaben',
    'aufgabenBenutzer',
    'zuletzt',
    'haeufig',
    'ich',
    'postfachStart',
    'aktionen',
    'belege',
    'belegeCampflow',
    'beitraegeMeine',
    'essensplanungMeine',
  ],
  // An old link with a Protokoll moves on to the Vorschläge
  '/leitendenbereich/aufgaben': (url) =>
    url.searchParams.has('protokoll') ? [] : ['aufgaben', 'aufgabenBenutzer'],
  '/leitendenbereich/aufgaben/projekte': ['aufgaben', 'aktionen'],
  '/leitendenbereich/aufgaben/vorlagen': ['aufgaben', 'aufgabenBenutzer'],
  '/leitendenbereich/aufgaben/vorschlaege': ['aufgaben', 'aufgabenBenutzer', 'aufgabenProtokolle'],
  '/leitendenbereich/protokolle': ['protokollEditor', 'protokolle'],
  // The minutes themselves are asked with the token of the tab, which only the page knows
  '/leitendenbereich/protokolle/protokoll': (url) =>
    mitId(url, NUMBER, () => ['protokollPersonen', 'protokollAufgaben', 'einstellungen']),
  '/leitendenbereich/protokolle/praesentation': (url) =>
    mitId(url, NUMBER, (value) => [['protokollInhalt', value]]),
  '/leitendenbereich/abstimmungen': ['abstimmungen'],
  '/leitendenbereich/abstimmungen/abstimmung': (url) =>
    mitId(url, NUMBER, (value) => [['abstimmung', value]]),
  '/leitendenbereich/personen': ['personen'],
  '/leitendenbereich/email': (url) => [['postfach', postfachAusAdresse(url.search)]],
  '/leitendenbereich/anwesenheit': ['anwesenheit'],
  '/leitendenbereich/mitglieder': ['mitglieder', 'ich'],
  '/leitendenbereich/nami-abgleich': ['namiAbgleich'],
  '/leitendenbereich/schnupperanfragen': ['schnupperanfragen'],
  '/leitendenbereich/aktionen': ['aktionen', 'aktionenKalender'],
  '/leitendenbereich/aktionen/aktion': (url) =>
    mitId(url, EVENT, (value) => [
      ['aktion', value],
      ['aktionBeitraege', value],
      'aktionenKalender',
      'ich',
    ]),
  '/leitendenbereich/aktionen/fahrten': (url) =>
    url.searchParams.get('id')
      ? mitId(url, EVENT, (value) => [['aktion', value], 'ich'])
      : ['aktionen'],
  '/leitendenbereich/fotos': ['fotos'],
  '/leitendenbereich/reisetagebuch': ['reisetagebuecher'],
  '/leitendenbereich/reisetagebuch/tagebuch': (url) =>
    mitId(url, NUMBER, (value) => [['reisetagebuch', value]]),
  '/leitendenbereich/reisetagebuch/praesentation': (url) =>
    mitId(url, NUMBER, (value) => [['reisetagebuch', value]]),
  '/leitendenbereich/wieder-angemeldet': [],
  '/leitendenbereich/essensplanungen': ['essensplanungMeine'],
  '/leitendenbereich/essensplanung-steuerung': ['essensplanungSteuerung'],
  '/leitendenbereich/essensplanung-zutaten': ['essensplanungSteuerung'],
  '/leitendenbereich/belege': ['belege', 'belegeCampflow', 'belegeRolle', 'ich'],
  '/leitendenbereich/eigenbeleg': ['vorstand'],
  // Old links with an Aktion or an ID in the query move on to the detail page
  '/leitendenbereich/abrechnung': (url) => (url.searchParams.has('aktion') ? [] : ['aktionen']),
  '/leitendenbereich/abrechnung/detail': (url) => {
    const event = lastSegment(url);
    const kostenstelle = url.searchParams.get('kostenstelle')?.trim() ?? '';
    if (!EVENT.test(event)) return [];
    return [['abrechnung', `${event}|${kostenstelle}`], ['abrechnungEingaben', event], 'ich'];
  },
  '/leitendenbereich/beitraege': ['beitraege', 'ich'],
  '/leitendenbereich/kostenstellen': ['kostenstellen'],
  '/leitendenbereich/sammelbestellungen': (url) =>
    url.searchParams.has('id') ? [] : ['sammelbestellungen'],
  '/leitendenbereich/sammelbestellungen/detail': (url) =>
    NUMBER.test(lastSegment(url)) ? [['sammelbestellung', lastSegment(url)]] : [],
  '/leitendenbereich/inventur': ['inventur'],
  '/leitendenbereich/redaktion': ['redaktion'],
  '/leitendenbereich/gruppenstunden': ['gruppenstunden'],
  '/leitendenbereich/gruppenstunden-hinweise': ['gruppenstunden'],
  '/leitendenbereich/leitende': ['leitende'],
  '/leitendenbereich/downloads': ['downloads'],
  '/leitendenbereich/problemmeldungen': ['problemmeldungen'],
  '/leitendenbereich/fragen-und-antworten': ['fragen'],
  '/leitendenbereich/qr-code': [],
  '/leitendenbereich/blog': ['blog'],
  '/leitendenbereich/blog/beitrag': (url) =>
    mitId(url, /^[\w-]+$/, (value) => [['blogBeitrag', value]]),
};

/** The pages with an entry, for the test against the pages of the app. */
export const STAFF_REQUEST_PAGES = Object.keys(PAGES);

export interface StaffRequestOptions {
  /** Without header, menu and bar, which load data of their own. */
  bare?: boolean;
  /** The roles of the person; without them, what only some teams may see is left out. */
  roles?: readonly string[];
  /** The link is only pointed at, so nothing may be asked that changes or costs something. */
  pointedAt?: boolean;
}

/**
 * What a page being rendered still has to ask for itself: without the answers the server puts
 * into its HTML or sends after it. Everywhere else it is the same as `allPageRequests`.
 */
export function staffPageRequests(...page: Parameters<typeof allPageRequests>): StaffRequest[] {
  return allPageRequests(...page).filter(({ url }) => !comesWithPage(url));
}

/** Everything the page `path` of the registry asks for when it opens under `url`. */
export function allPageRequests(
  path: string,
  url: PageAddress,
  { bare = false, roles = STAFF_ROLES, pointedAt = false }: StaffRequestOptions = {}
): StaffRequest[] {
  const page = Object.hasOwn(PAGES, path) ? PAGES[path] : undefined;
  if (!page) return [];
  const loads = [...(bare ? [] : SHELL), ...(typeof page === 'function' ? page(url) : page)];
  return loads.flatMap((load) => {
    const [name, param] = typeof load === 'string' ? [load, ''] : load;
    const source: Source = SOURCES[name];
    if (source.roles && !source.roles(param).some((role) => roles.includes(role))) return [];
    if (pointedAt && source.onlyOnOpen) return [];
    return [
      {
        source: name,
        param,
        url: source.url(param),
        staleOk: !source.current,
        withoutHash: source.withoutHash === true,
      },
    ];
  });
}
