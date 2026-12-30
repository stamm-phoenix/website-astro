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
import { setServerHtmlParser } from '../../../../web/src/lib/html';
import { staffPageRequests } from '../../../../web/src/lib/staffPageRequests';
import type { StaffRequest } from '../../../../web/src/lib/staffPageRequests';
import { MOVED_PAGES, staffRegistryPath } from '../staffPages';

/** The HTML waits this long at most; the browser asks for what is missing by then, as before. */
export const WAIT_MS = 250;
/** A longer answer would hold up the first view more than a request of its own. */
const MAX_CHARS = 400_000;

const rendering = new AsyncLocalStorage<InitialAnswers>();
provideInitialAnswers(() => rendering.getStore());
// The sanitizers of the answers shown as HTML need one, as in the build (`content.ts`)
setServerHtmlParser(new DOMParser() as unknown as globalThis.DOMParser);

/** Asks one address for the person whose page is rendered. */
export type Ask = (url: string, headers: Record<string, string>) => Promise<Response>;

/**
 * What the server asks ahead. Not what writes something along the way: a request still running
 * after `WAIT_MS` is sent again by the browser.
 */
export function initialRequests(event: RequestEvent, roles: readonly string[]): StaffRequest[] {
  const path = staffRegistryPath(event.url.pathname);
  if (event.request.method !== 'GET' || !event.route.id || !MOVED_PAGES[path]?.initialData)
    return [];
  return staffPageRequests(path, event.url, { roles, pointedAt: true });
}

async function answerOf(
  { url, staleOk }: StaffRequest,
  ask: Ask
): Promise<InitialAnswer | undefined> {
  const response = await ask(url, staleOk ? { [STALE_OK_HEADER]: '1' } : {});
  if (response.status !== 200) return undefined;
  if (!response.headers.get('content-type')?.includes('json')) return undefined;
  const text = await response.text();
  if (text.length > MAX_CHARS) return undefined;
  return {
    data: JSON.parse(text) as unknown,
    outdated: response.headers.get(STALE_HEADER) === '1',
  };
}

/** The answers that arrive within `waitMs`; a failed one is left to the browser. */
export async function loadInitialAnswers(
  requests: readonly StaffRequest[],
  principal: ClientPrincipal,
  ask: Ask,
  waitMs = WAIT_MS
): Promise<InitialAnswers> {
  const answers: InitialAnswers = {};
  const all = requests.map(async (request) => {
    // `/.auth/me` answers with the login this request already has
    const answer =
      request.source === 'anmeldung'
        ? { data: { clientPrincipal: principal }, outdated: false }
        : await answerOf(request, ask).catch(() => undefined);
    if (answer) answers[request.url] = answer;
  });
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise((resolve) => (timer = setTimeout(resolve, waitMs)));
  await Promise.race([Promise.all(all), limit]);
  clearTimeout(timer);
  // A copy: a late answer must not change what is being rendered
  return { ...answers };
}

/** The JSON for the browser; nothing in it may end the script element. */
export function initialAnswersElement(answers: InitialAnswers): string {
  const json = JSON.stringify(answers).replace(/</g, '\\u003c');
  return `<script type="application/json" id="${INITIAL_ANSWERS_ID}">${json}</script>`;
}

/** Before the script that starts the app, so the rendered page is read and shown first. */
const APP_START = /<script(?: nonce="[^"]*")?>(?=\s*\{\s*(?:const |let |var )?__sveltekit_)/;

export function withInitialAnswers(html: string, answers: InitialAnswers): string {
  const element = initialAnswersElement(answers);
  // A function, because `$` in the data has a meaning in a replacement text
  return html.replace(APP_START, (start) => element + start);
}

/** Runs `render` with the answers; everything it calls sees them, and no other request does. */
export function renderWith<T>(answers: InitialAnswers, render: () => T): T {
  return rendering.run(answers, render);
}
