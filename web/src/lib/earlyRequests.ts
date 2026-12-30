import { STALE_HEADER, STALE_OK_HEADER } from '../../../api/lib/external-copy-headers';
import { dropInitialAnswers, initialAnswer, takeInitialAnswer } from './initialAnswers';
import { arrivesLate, scriptJson } from './lateAnswers';
import type { StaffRequest } from './staffPageRequests';

/**
 * Answers a page asked for before its code arrived: a small script in the head of the HTML
 * starts the requests (`earlyRequestScript`), and the first request of the code for the same
 * address takes the running one over (`takeEarlyAnswer`) instead of sending its own. Everything
 * after that (time limit, abort, retry, errors) is up to the caller, as for its own request.
 *
 * They live only in this page and only for its opening: dropped a few seconds after the page
 * works, with the first write and with the first navigation.
 */
interface EarlyAnswer {
  response: Promise<Response>;
  /** Whether it was asked with `STALE_OK_HEADER`. */
  staleOk: boolean;
  /** When it was asked (epoch milliseconds). */
  at: number;
  controller: AbortController;
}

declare global {
  interface Window {
    phoenixEarly?: Record<string, EarlyAnswer>;
  }
}

/** How long answers nobody took are kept once the page works. */
export const EARLY_KEEP_MS = 5000;
/** An older answer is not taken, e.g. in a tab that was asleep while its code loaded. */
const EARLY_MAX_AGE_MS = 30_000;

/** The options `apiRequest.ts` uses for a GET, so both requests are the same. */
function script(requests: string): string {
  return `(function(){var e=window.phoenixEarly={};${requests}.forEach(function(r){
if(r[2]&&location.hash.length>1)return;
var c=new AbortController(),p=fetch(r[0],{signal:c.signal,cache:'no-store',redirect:r[0].indexOf('/api/intern/')===0?'manual':'follow',headers:r[1]?{'${STALE_OK_HEADER}':'1'}:{}});
p.catch(function(){});
e[r[0]]={response:p,staleOk:!!r[1],at:Date.now(),controller:c}})})()`;
}

/** Whether the answer is in the HTML or follows in the same response, so nobody asks for it. */
export function comesWithPage(url: string): boolean {
  return initialAnswer(url) !== undefined || arrivesLate(url);
}

/** The script element for the head of the page; empty without requests. */
export function earlyRequestScript(requests: readonly StaffRequest[]): string {
  if (requests.length === 0) return '';
  const list = requests.map(({ url, staleOk, withoutHash }) => [
    url,
    staleOk ? 1 : 0,
    withoutHash ? 1 : 0,
  ]);
  // Addresses carry IDs from the address bar: none of them may end the script element
  return `<script>${script(scriptJson(list))}</` + 'script>';
}

function answers(): Record<string, EarlyAnswer> | undefined {
  return typeof window === 'undefined' ? undefined : window.phoenixEarly;
}

function drop(url: string): void {
  const all = answers();
  if (!all?.[url]) return;
  all[url].controller.abort();
  delete all[url];
}

/** Ends and forgets all early requests nobody took over. */
export function dropEarlyAnswers(): void {
  dropInitialAnswers();
  for (const url of Object.keys(answers() ?? {})) drop(url);
}

let left = 0;

/** Counts the pages left, to tell a question of the page that is left from one of the next. */
export function pagesLeft(): number {
  return left;
}

/** Late answers a load of the page took over and still waits for, by address. */
const awaited = new Map<string, AbortController>();

/**
 * Called when another page really opens (a page kept by its unsaved input stays as it is): what
 * only the old page waits for ends, so nothing is asked for it if the answer never comes. The
 * new page joins the loads of what it asks for itself (`needed`).
 */
export function leaveEarlyAnswers(needed: readonly StaffRequest[]): void {
  left++;
  for (const [url, controller] of awaited)
    if (!needed.some((request) => request.url === url)) controller.abort();
}

/** Called once the page works: what is not taken over shortly after belongs to no request. */
export function expireEarlyAnswers(): void {
  setTimeout(dropEarlyAnswers, EARLY_KEEP_MS);
}

/** Which kind of answer the headers ask for; `null` for headers no early request sends. */
function asksStaleOk(init: HeadersInit | undefined): boolean | null {
  const headers = [...new Headers(init)];
  if (headers.length === 0) return false;
  return headers.length === 1 && headers[0][0] === STALE_OK_HEADER && headers[0][1] === '1'
    ? true
    : null;
}

function fromHtml(url: string, init: RequestInit): Promise<Response> | null {
  const staleOk = asksStaleOk(init.headers);
  const known = initialAnswer(url);
  if (!known || staleOk === null || (known.outdated && !staleOk)) return null;
  const answer = takeInitialAnswer(url);
  if (!answer) return null;
  const headers: HeadersInit = answer.outdated ? { [STALE_HEADER]: '1' } : {};
  return Promise.resolve(Response.json(answer.data, { headers }));
}

/**
 * The running early request for `url`, once; `null` if there is none that was sent with the same
 * headers. Aborting `init.signal` ends it like a request of one's own. An answer that came with
 * the HTML counts like one that has just arrived.
 */
export function takeEarlyAnswer(url: string, init: RequestInit = {}): Promise<Response> | null {
  if ((init.method ?? 'GET') !== 'GET') return null;
  const early = answers()?.[url];
  if (!early) return fromHtml(url, init);
  if (asksStaleOk(init.headers) !== early.staleOk) return null;
  if (Date.now() - early.at > EARLY_MAX_AGE_MS) {
    drop(url);
    return null;
  }
  delete answers()?.[url];
  if (arrivesLate(url)) {
    const { controller } = early;
    const settled = (): void => {
      if (awaited.get(url) === controller) awaited.delete(url);
    };
    awaited.set(url, controller);
    early.response.then(settled, settled);
  }
  const { signal } = init;
  const abort = (): void => early.controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  return early.response;
}

/**
 * Counters written on every opening of a page (`recordVisit`): they change no other data, so the
 * rest of the early answers stays usable.
 */
const COUNTERS = ['/api/intern/zuletzt', '/api/intern/haeufig'];

let writes = 0;

/** Counts the writes, so an answer asked before one can be told from a later one. */
export function writesSent(): number {
  return writes;
}

/** Called when a write starts and when it ends: an answer asked before may show the old data. */
export function noteWrite(url: string): void {
  if (COUNTERS.includes(url)) {
    drop(url);
    dropInitialAnswers(url);
    return;
  }
  writes++;
  dropEarlyAnswers();
}
