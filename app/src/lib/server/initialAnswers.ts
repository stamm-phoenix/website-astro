/**
 * Asks the API for what a page of the Leitendenbereich shows first and puts it into the HTML,
 * rendered and as JSON for the stores in the browser (`web/src/lib/initialAnswers.ts`).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestEvent } from '@sveltejs/kit';
import { DOMParser } from 'linkedom';
import { STALE_HEADER, STALE_OK_HEADER } from '../../../../api/lib/external-copy-headers';
import type { ClientPrincipal } from '../../../../api/lib/staff-principal-model';
import { INITIAL_ANSWERS_ID, provideInitialAnswers } from '../../../../web/src/lib/initialAnswers';
import type { InitialAnswer, InitialAnswers } from '../../../../web/src/lib/initialAnswers';
import {
  awaitLateAnswers,
  deliverLateAnswer,
  provideLateAnswers,
  scriptJson,
} from '../../../../web/src/lib/lateAnswers';
import { TIMEOUT_MS } from '../../../../web/src/lib/apiTimeout';
import { setServerHtmlParser } from '../../../../web/src/lib/html';
import { staffPageRequests } from '../../../../web/src/lib/staffPageRequests';
import type { StaffRequest } from '../../../../web/src/lib/staffPageRequests';
import { MOVED_PAGES, staffRegistryPath } from '../staffPages';

/**
 * The HTML waits this long at most; what is missing by then follows in the same response. On a
 * slow phone the app starts seconds after the HTML, so data in it shows far earlier than data
 * that follows: with 400 ms for each answer the page is worth more than an early placeholder.
 */
export const WAIT_MS = 600;
/** A longer answer would hold up the first view, so it follows after it. */
const MAX_CHARS = 400_000;

/** An answer the HTML does not wait for; `undefined` when the page has to ask itself. */
interface LateAnswer {
  url: string;
  staleOk: boolean;
  answer: Promise<InitialAnswer | undefined>;
}

/** What one request for a page asked the API; it belongs to this request alone. */
export interface InitialLoad {
  /** Known when the page is rendered. */
  answers: InitialAnswers;
  late: LateAnswer[];
}

const rendering = new AsyncLocalStorage<InitialLoad>();
provideInitialAnswers(() => rendering.getStore()?.answers);
provideLateAnswers((url) => !!rendering.getStore()?.late.some((late) => late.url === url));
// The sanitizers of the answers shown as HTML need one, as in the build (`content.ts`)
setServerHtmlParser(new DOMParser() as unknown as globalThis.DOMParser);

/** Asks one address for the person whose page is rendered. */
export type Ask = (url: string, headers: Record<string, string>) => Promise<Response>;

/**
 * What the server asks ahead: everything the page asks for when it opens. For a page the browser
 * only loads on suspicion, nothing that writes along the way or costs CampFlow requests.
 */
export function initialRequests(event: RequestEvent, roles: readonly string[]): StaffRequest[] {
  const path = staffRegistryPath(event.url.pathname);
  const page = MOVED_PAGES[path];
  if (event.request.method !== 'GET' || !event.route.id || !page?.initialData) return [];
  const pointedAt = event.request.headers.get('sec-purpose')?.includes('prefetch') === true;
  return staffPageRequests(path, event.url, { roles, bare: page.bare, pointedAt });
}

interface Arrived {
  answer: InitialAnswer;
  long: boolean;
}

async function answerOf({ url, staleOk }: StaffRequest, ask: Ask): Promise<Arrived | undefined> {
  const response = await ask(url, staleOk ? { [STALE_OK_HEADER]: '1' } : {});
  if (response.status !== 200) return undefined;
  if (!response.headers.get('content-type')?.includes('json')) return undefined;
  const text = await response.text();
  return {
    answer: {
      data: JSON.parse(text) as unknown,
      outdated: response.headers.get(STALE_HEADER) === '1',
    },
    long: text.length > MAX_CHARS,
  };
}

/** Asks everything once and waits up to `waitMs`; a failed request is left to the browser. */
export async function loadInitialAnswers(
  requests: readonly StaffRequest[],
  principal: ClientPrincipal,
  ask: Ask,
  waitMs = WAIT_MS
): Promise<InitialLoad> {
  const arrived = new Map<string, Arrived | undefined>();
  const running = requests.map((request) => ({
    ...request,
    // `/.auth/me` answers with the login this request already has
    result:
      request.source === 'anmeldung'
        ? Promise.resolve({
            answer: { data: { clientPrincipal: principal }, outdated: false },
            long: false,
          })
        : answerOf(request, ask).catch(() => undefined),
  }));
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise((resolve) => (timer = setTimeout(resolve, waitMs)));
  const all = running.map(async ({ url, result }) => arrived.set(url, await result));
  await Promise.race([Promise.all(all), limit]);
  clearTimeout(timer);

  const load: InitialLoad = { answers: {}, late: [] };
  for (const { url, staleOk, result } of running) {
    const known = arrived.get(url);
    if (known && !known.long) load.answers[url] = known.answer;
    else if (known || !arrived.has(url))
      load.late.push({ url, staleOk, answer: result.then((late) => late?.answer) });
  }
  return load;
}

/** Before the script that starts the app, so the rendered page is read and shown first. */
const APP_START = /<script(?: nonce="([^"]*)")?>(?=\s*\{\s*(?:const |let |var )?__sveltekit_)/;

function scriptElement(code: string, nonce: string | undefined): string {
  return `<script${nonce ? ` nonce="${nonce}"` : ''}>${code}</` + 'script>';
}

/** Runs `render` with the answers; everything it calls sees them, and no other request does. */
export function renderWith<T>(load: InitialLoad, render: () => T): T {
  return rendering.run(load, render);
}

type RenderPage = (
  transformPageChunk: (input: { html: string }) => string
) => Response | Promise<Response>;

/** The page with its answers: the known ones in the HTML, the late ones after it. */
export async function respondWith(load: InitialLoad, render: RenderPage): Promise<Response> {
  let started = false;
  let nonce: string | undefined;
  const response = await renderWith(load, () =>
    render(({ html }) =>
      // A function, because `$` in the data has a meaning in a replacement text
      html.replace(APP_START, (start: string, ofPage: string | undefined) => {
        started = true;
        nonce = ofPage;
        const data = `<script type="application/json" id="${INITIAL_ANSWERS_ID}">${scriptJson(load.answers)}</script>`;
        const waiting = load.late.length ? scriptElement(awaitLateAnswers(load.late), nonce) : '';
        return data + waiting + start;
      })
    )
  );
  if (!started || !load.late.length || !response.body) return response;
  const headers = new Headers(response.headers);
  // Both describe the HTML without what follows
  headers.delete('etag');
  headers.delete('content-length');
  const body = withLateAnswers(response.body, load.late, nonce);
  return new Response(body, { status: response.status, headers });
}

function withLateAnswers(
  html: ReadableStream<Uint8Array>,
  late: readonly LateAnswer[],
  nonce: string | undefined
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const reader = html.getReader();
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  const close = (): void => {
    closed = true;
    clearTimeout(timer);
  };
  return new ReadableStream({
    async start(controller) {
      try {
        for (let part = await reader.read(); !part.done; part = await reader.read())
          if (!closed) controller.enqueue(part.value);
        const all = late.map(async ({ url, answer }) => {
          const code = deliverLateAnswer(url, await answer);
          if (!closed) controller.enqueue(encoder.encode(scriptElement(code, nonce)));
        });
        // The page gives a request up after the same time
        const limit = new Promise((resolve) => (timer = setTimeout(resolve, TIMEOUT_MS.read)));
        if (!closed) await Promise.race([Promise.all(all), limit]);
        if (!closed) controller.close();
      } catch (error: unknown) {
        if (!closed) controller.error(error);
      } finally {
        close();
      }
    },
    // The person left the page
    async cancel(reason) {
      close();
      await reader.cancel(reason).catch(() => undefined);
    },
  });
}
