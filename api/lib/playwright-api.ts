import type { HttpResponseInit } from '@azure/functions';
import { CONFIG } from './config';
import { EnvironmentVariable, getEnvironment } from './environment';
import { categoryListSchema, errorDetailSchema } from './playwright-api-schema';
import { errorResponse } from './response-utils';
import type { Kostenstelle } from './kostenstellen-model';
export type { Kostenstelle } from './kostenstellen-model';

/**
 * The client of the Playwright API and its reads. They always ask the service, as a check before
 * a financial write needs it; pages read the copies in `campflow-copies.ts`. The writes are in
 * `playwright-writes.ts`, because they have to forget those copies.
 */

/** Stays below the HTTP limit of the Functions; an export takes about five seconds. */
export const REQUEST_TIMEOUT_MS = 40_000;

/** One row of CampFlow's report „Einzelnachweise“ (Kasse → Auswertungen). */
export interface Einzelnachweis {
  receiptNumber: string | null;
  type: string | null;
  description: string | null;
  costUnit: string | null;
  category: string | null;
  paidBy: string | null;
  date: string | null;
  currency: string | null;
  amount: number;
  /** Income is positive, expenses are negative. */
  amountEur: number;
  unassignedAmount: number;
  unassignedAmountEur: number;
}

export interface EinzelnachweiseResponse {
  costUnit: { id: string; name: string };
  entries: Einzelnachweis[];
  /** When the report was exported from CampFlow (ISO 8601); the API serves it from a cache. */
  exportedAt?: string;
}

export class PlaywrightApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** The API's own explanation (`error` of its JSON body), e.g. which Kategorie is missing. */
    public detail = ''
  ) {
    super(message);
    this.name = 'PlaywrightApiError';
  }
}

/** The `error` text of a failed response of the Playwright API, if it sent one. */
async function errorDetail(response: Response): Promise<string> {
  try {
    const body = errorDetailSchema.safeParse(await response.json());
    return body.success ? body.data.error : '';
  } catch {
    return '';
  }
}

async function send<T>(
  path: string,
  query: Record<string, string>,
  accept: string,
  read: (response: Response) => Promise<T>,
  options: { method?: 'PUT' | 'POST'; body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
  const url = new URL(path, CONFIG.playwrightApi.url);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  // Read outside the try block: a missing key is a configuration error, not an outage
  const apiKey = getEnvironment(EnvironmentVariable.PLAYWRIGHT_API_KEY);

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: options.method,
      redirect: 'error',
      headers: {
        'x-api-key': apiKey,
        Accept: accept,
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
    });
    if (!response.ok) {
      throw new PlaywrightApiError(
        response.status,
        `Playwright API request ${url.pathname} failed: ${response.status} ${response.statusText}`,
        await errorDetail(response)
      );
    }
    return await read(response);
  } catch (error: unknown) {
    if (error instanceof PlaywrightApiError) throw error;
    // Timeouts and network errors look like an unavailable upstream to the caller
    throw new PlaywrightApiError(504, `Playwright API request ${url.pathname} failed: ${error}`);
  }
}

/** Sends a JSON request to the Playwright API; the answer is not checked. */
export function playwrightRequest<T>(
  path: string,
  query: Record<string, string> = {},
  options: { method?: 'PUT' | 'POST'; body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
  return send(
    path,
    query,
    'application/json',
    async (response) => (await response.json()) as T,
    options
  );
}

/** One page of a receipt as PNG, as CampFlow shows it in its preview. */
export interface BelegBild {
  png: Uint8Array<ArrayBuffer>;
  /** Number of pages of the receipt. */
  pages: number;
}

/** A page (from 1) of the receipt with the given number (`receiptNumber` of the Einzelnachweise). */
export function getBelegBild(nummer: string, page: number): Promise<BelegBild> {
  return send(
    `/campflow/belege/${encodeURIComponent(nummer)}/bild`,
    { page: String(page) },
    'image/png',
    async (response) => ({
      png: new Uint8Array(await response.arrayBuffer()),
      pages: Math.max(1, Number(response.headers.get('x-campflow-pages')) || 1),
    })
  );
}

/**
 * The small preview of a receipt as CampFlow's list shows it, by number or, not booked yet, by
 * its ID (`rcp_…`). The Playwright API keeps it once fetched.
 */
export function getBelegVorschau(nummer: string): Promise<Uint8Array> {
  return send(
    `/campflow/belege/${encodeURIComponent(nummer)}/vorschau`,
    {},
    'image/png',
    async (response) => new Uint8Array(await response.arrayBuffer())
  );
}

/**
 * All income and expenses of a Kostenstelle, by its name or `cun_…` ID. The Playwright API keeps the last export; `refresh`
 * makes it export them from CampFlow again (a few seconds).
 */
export async function getEinzelnachweise(
  costUnit: string,
  { refresh = false }: { refresh?: boolean } = {}
): Promise<EinzelnachweiseResponse> {
  return playwrightRequest<EinzelnachweiseResponse>('/campflow/einzelnachweise', {
    costUnit,
    ...(refresh ? { refresh: 'true' } : {}),
  });
}

/**
 * All Sammlungen and Beiträge of CampFlow's page „Beiträge“, unchecked (see `readBeitraege`).
 * The Playwright API keeps the last result; `refresh` makes it read CampFlow again (about ten
 * seconds).
 */
export function getBeitraege({ refresh = false }: { refresh?: boolean } = {}): Promise<unknown> {
  return playwrightRequest<unknown>('/campflow/beitraege', refresh ? { refresh: 'true' } : {});
}

/**
 * The persons of a CampFlow event (`evt_…`) with their Beiträge, unchecked (see
 * `readAktionBeitraege`). The Playwright API keeps the last result per event; `refresh` makes it
 * read CampFlow again (a few seconds).
 */
export function getAktionBeitraege(
  eventId: string,
  { refresh = false }: { refresh?: boolean } = {}
): Promise<unknown> {
  return playwrightRequest<unknown>(
    `/campflow/aktionen/${encodeURIComponent(eventId)}/beitraege`,
    refresh ? { refresh: 'true' } : {}
  );
}

/**
 * All receipts of CampFlow's page „Belege“ with booking and payment state, unchecked (see
 * `readCampflowBelege`). The Playwright API keeps the last result until `refresh` or an upload.
 */
export function getCampflowBelege({
  refresh = false,
}: { refresh?: boolean } = {}): Promise<unknown> {
  return playwrightRequest<unknown>('/campflow/belege', refresh ? { refresh: 'true' } : {});
}

/**
 * All Kostenstellen of the workspace with their Kategorien, archived ones included. The
 * Playwright API keeps the last list; `refresh` makes it read CampFlow again.
 */
export async function getKostenstellen({
  refresh = false,
  signal,
}: { refresh?: boolean; signal?: AbortSignal } = {}): Promise<Kostenstelle[]> {
  const response = await playwrightRequest<{
    data: { id: string; name: string; archived?: boolean; categories?: unknown }[];
  }>('/campflow/kostenstellen', refresh ? { refresh: 'true' } : {}, { signal });
  return response.data.map(({ id, name, archived, categories }) => ({
    id,
    name,
    archived: archived === true,
    categories: categoryListSchema.parse(categories),
  }));
}

/**
 * Income and expenses of every Kostenstelle and its Kategorien, only the sums, unchecked (see
 * `readKostenstellenSummen`). The Playwright API keeps the last export; `refresh` makes it export
 * CampFlow's report again (a few seconds).
 */
export function getKostenstellenSummen({
  refresh = false,
}: { refresh?: boolean } = {}): Promise<unknown> {
  return playwrightRequest<unknown>(
    '/campflow/kostenstellen/summen',
    refresh ? { refresh: 'true' } : {}
  );
}

/** Maps errors of the Playwright API to API responses; other errors are rethrown. */
export function playwrightErrorResponse(
  error: unknown,
  costUnit?: string,
  notFound?: HttpResponseInit
): HttpResponseInit {
  if (!(error instanceof PlaywrightApiError)) throw error;

  switch (error.status) {
    case 404:
      if (notFound) return notFound;
      return errorResponse(
        404,
        'KOSTENSTELLE_NOT_FOUND',
        costUnit
          ? `Die Kostenstelle „${costUnit}“ gibt es in CampFlow nicht.`
          : 'Diese Kostenstelle gibt es in CampFlow nicht.'
      );
    case 401:
    case 403:
      return errorResponse(
        502,
        'PLAYWRIGHT_API_FORBIDDEN',
        'Der Zugriff auf die CampFlow-Auswertungen wurde verweigert. Bitte prüfe den API-Key.'
      );
    case 503:
      return errorResponse(
        502,
        'EINZELNACHWEISE_UNAVAILABLE',
        'Für die CampFlow-Auswertungen ist kein CampFlow-Login eingerichtet.'
      );
    default:
      return errorResponse(
        502,
        'EINZELNACHWEISE_UNAVAILABLE',
        'Die Einzelnachweise konnten nicht aus CampFlow geladen werden. Bitte versuche es später erneut.'
      );
  }
}
