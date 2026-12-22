import { z } from 'zod';
import { getClient } from './token';
import { getErrorStatus } from './response-utils';
import {
  assertExternalWritesAllowed,
  assertProductionIntegrationReadsAllowed,
} from './external-write-policy';

/**
 * Shared building blocks of the Graph access of the module „E-Mail“ (`postfach-graph.ts`,
 * `postfach-anhaenge.ts`): the seam for the tests, the paths, the immutable IDs and the readers of
 * collections. All IDs are immutable IDs (`Prefer: IdType="ImmutableId"`), so a message keeps its
 * ID when someone moves it in Outlook.
 */

export const TIMEOUT_MS = 10_000;

export const IMMUTABLE = 'IdType="ImmutableId"';

/** Graph refused the mailbox: the app may not read it, or it does not exist. */
export class PostfachZugriffError extends Error {
  constructor(public readonly address: string) {
    super(`Graph refused the mailbox ${address}.`);
    this.name = 'PostfachZugriffError';
  }
}

/** Graph refused a change of the mailbox: the app may read it, but not change it. */
export class PostfachSchreibError extends Error {
  constructor(public readonly address: string) {
    super(`Graph refused to change the mailbox ${address}.`);
    this.name = 'PostfachSchreibError';
  }
}

/** A message changed between reading and changing it, e.g. in Outlook. */
export class NachrichtGeaendertError extends Error {
  constructor() {
    super('A message changed since it was read.');
    this.name = 'NachrichtGeaendertError';
  }
}

/** The attachment cannot be downloaded here (too large, or an attached item instead of a file). */
export class AnhangNichtLadbarError extends Error {
  constructor() {
    super('The attachment cannot be downloaded through the API.');
    this.name = 'AnhangNichtLadbarError';
  }
}

/** One read of a batch. */
export interface GraphAnfrage {
  path: string;
  query: Record<string, string>;
  prefer: string[];
}

/** The answer to one read of a batch; `status` as Graph gives it for this read alone. */
export interface GraphAntwort {
  status: number;
  body: unknown;
}

const batchSchema = z.object({
  responses: z.array(z.object({ id: z.string(), status: z.number(), body: z.unknown() })),
});

/** The address of a read inside a batch, relative to the version of Graph. */
function batchUrl({ path, query }: GraphAnfrage): string {
  const werte = Object.entries(query).map(([name, wert]) => `${name}=${encodeURIComponent(wert)}`);
  return werte.length ? `${path}?${werte.join('&')}` : path;
}

/** Graph requests of this module; a seam for the tests. */
export const postfachGraph = {
  /**
   * Several reads in one request, at most 20. Exchange allows four requests at the same time per
   * mailbox and refuses more; Graph sends at most four of a batch at a time, so a batch never
   * runs into that limit by itself.
   */
  async batch(anfragen: readonly GraphAnfrage[]): Promise<GraphAntwort[]> {
    assertProductionIntegrationReadsAllowed('Exchange mailbox');
    const antwort: unknown = await getClient()
      .api('/$batch')
      .option('signal', AbortSignal.timeout(TIMEOUT_MS))
      .post({
        requests: anfragen.map((anfrage, index) => ({
          id: String(index),
          method: 'GET',
          url: batchUrl(anfrage),
          headers: { Prefer: anfrage.prefer.join(', ') },
        })),
      });
    const { responses } = batchSchema.parse(antwort);
    const nachId = new Map(responses.map((response) => [response.id, response]));
    // One that is missing counts as failed for now, like a 503
    return anfragen.map((_, index) => {
      const response = nachId.get(String(index));
      return { status: response?.status ?? 503, body: response?.body };
    });
  },
  async get(path: string, query: Record<string, string>, prefer: string[]): Promise<unknown> {
    assertProductionIntegrationReadsAllowed('Exchange mailbox');
    return getClient()
      .api(path)
      .query(query)
      .header('Prefer', prefer.join(', '))
      .option('signal', AbortSignal.timeout(TIMEOUT_MS))
      .get();
  },
  /** The next page of a collection, from its `@odata.nextLink`. */
  async next(url: string, prefer: string[]): Promise<unknown> {
    assertProductionIntegrationReadsAllowed('Exchange mailbox');
    return getClient()
      .api(url)
      .header('Prefer', prefer.join(', '))
      .option('signal', AbortSignal.timeout(TIMEOUT_MS))
      .get();
  },
  async post(path: string, body: unknown): Promise<unknown> {
    assertExternalWritesAllowed('Exchange mailbox');
    return getClient().api(path).option('signal', AbortSignal.timeout(TIMEOUT_MS)).post(body);
  },
  /**
   * Changes a message; the path holds its immutable ID. With `etag` Exchange refuses the change
   * (412) when the message changed since it was read.
   */
  async patch(path: string, body: unknown, etag?: string): Promise<unknown> {
    assertExternalWritesAllowed('Exchange mailbox');
    const request = getClient()
      .api(path)
      .header('Prefer', IMMUTABLE)
      .option('signal', AbortSignal.timeout(TIMEOUT_MS));
    if (etag) request.header('If-Match', etag);
    return request.patch(body);
  },
  /**
   * Moves a message into a folder (a well-known name such as `archive`); with `ImmutableId` it
   * keeps its ID. With `etag` Exchange refuses it when the message changed since it was read.
   */
  async move(path: string, destinationId: string, etag?: string): Promise<unknown> {
    assertExternalWritesAllowed('Exchange mailbox');
    const request = getClient()
      .api(`${path}/move`)
      .header('Prefer', IMMUTABLE)
      .option('signal', AbortSignal.timeout(TIMEOUT_MS));
    if (etag) request.header('If-Match', etag);
    return request.post({ destinationId });
  },
};

export function mailboxPath(address: string): string {
  return `/users/${encodeURIComponent(address)}`;
}

/** Graph refused one read of a batch; `statusCode` like the errors of single requests. */
class GraphAntwortError extends Error {
  constructor(public readonly statusCode: number) {
    super(`Graph answered ${statusCode}.`);
    this.name = 'GraphAntwortError';
  }
}

/**
 * Reads several things of a mailbox with one request; each settles on its own. What Graph could
 * not answer just now (throttled, unavailable) is asked again alone, where the client waits as
 * long as Graph says; everything, if Graph refuses the batch itself.
 */
export async function leseZusammen(
  anfragen: readonly GraphAnfrage[]
): Promise<PromiseSettledResult<unknown>[]> {
  const antworten = await postfachGraph.batch(anfragen).catch((error: unknown) => {
    // Not when Graph is slow or down: asking again would only double the wait
    const status = getErrorStatus(error);
    const abgelehnt = status !== undefined && status >= 400 && status < 500 && status !== 429;
    if (!abgelehnt && !(error instanceof z.ZodError)) throw error;
    console.error(
      `[postfach] Graph lehnt die gemeinsame Anfrage ab (${status ?? 'Antwort unklar'})`
    );
    return anfragen.map((): GraphAntwort => ({ status: 503, body: undefined }));
  });
  return Promise.allSettled(
    antworten.map(async ({ status, body }, index) => {
      if (status >= 200 && status < 300) return body;
      if (status !== 429 && status < 500) throw new GraphAntwortError(status);
      const { path, query, prefer } = anfragen[index];
      return postfachGraph.get(path, query, prefer);
    })
  );
}

/** Maps a refusal of Graph (403, 404) to `PostfachZugriffError`; other errors pass. */
export async function guarded<T>(address: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error: unknown) {
    const status = getErrorStatus(error);
    if (status === 401 || status === 403 || status === 404) throw new PostfachZugriffError(address);
    throw error;
  }
}

export const text = z.string().catch('');

export const collectionSchema = z.object({
  value: z.array(z.unknown()),
  '@odata.nextLink': z.string().optional(),
});

/**
 * A continuation must stay on Graph and continue the same kind of collection (`/messages`,
 * `/attachments`). Graph may write the mailbox differently in it (e.g. by ID), so the whole path
 * is not compared.
 */
export function nextLinkOf(response: unknown, path: string): string | null {
  const parsed = collectionSchema.safeParse(response);
  const next = parsed.success ? parsed.data['@odata.nextLink'] : undefined;
  if (!next) return null;
  const url = new URL(next);
  const sammlung = path.slice(path.lastIndexOf('/'));
  if (url.origin !== 'https://graph.microsoft.com' || !url.pathname.endsWith(sammlung))
    throw new Error('Invalid Graph continuation');
  return next;
}

/** Entries that do not parse are skipped, so one odd message does not hide the mailbox. */
export function readCollection<S extends z.ZodType>(schema: S, response: unknown): z.output<S>[] {
  const parsed = collectionSchema.safeParse(response);
  if (!parsed.success) throw new Error('Invalid Graph message collection');
  return parsed.data.value.flatMap((item) => {
    const entry = schema.safeParse(item);
    return entry.success ? [entry.data] : [];
  });
}
