import { STALE_HEADER, STALE_OK_HEADER } from '../../../api/lib/external-copy-headers';
import type { InitialAnswer } from './initialAnswers';

/**
 * Answers the server is still waiting for when it sends the HTML. It asks only once: the page
 * gets an early answer (`earlyRequests.ts`) for each of them that waits, and the server appends
 * the data to the same response as soon as it is there. Only what never arrives is asked again.
 */
declare global {
  interface Window {
    /** Ends the waiting for one address, without an answer by asking for it. */
    phoenixLate?: Record<string, (answer?: InitialAnswer) => void>;
  }
}

export interface LateRequest {
  url: string;
  staleOk: boolean;
}

let onServer: ((url: string) => boolean) | undefined;

/** Set once by the server: whether the page being rendered gets the answer for `url` later. */
export function provideLateAnswers(isLate: (url: string) => boolean): void {
  onServer = isLate;
}

export function arrivesLate(url: string): boolean {
  if (typeof window === 'undefined') return onServer?.(url) === true;
  return window.phoenixLate !== undefined && Object.hasOwn(window.phoenixLate, url);
}

/** For JSON inside a script: no text in it may end the element. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** Starts the waiting; stands in the HTML before the code of the app. */
export function awaitLateAnswers(requests: readonly LateRequest[]): string {
  const list = requests.map(({ url, staleOk }) => [url, staleOk ? 1 : 0]);
  // The end of the HTML without an answer, e.g. a lost connection: the page asks itself
  return `(function(){var e=window.phoenixEarly=window.phoenixEarly||{},l=window.phoenixLate={};
${scriptJson(list)}.forEach(function(r){var c=new AbortController(),s=c.signal,open=true,
p=new Promise(function(ok,no){
s.addEventListener('abort',function(){open=false;no(s.reason)});
l[r[0]]=function(a){if(!open)return;open=false;
ok(a?new Response(JSON.stringify(a.data),{headers:a.outdated?{'${STALE_HEADER}':'1'}:{}}):
fetch(r[0],{signal:s,cache:'no-store',redirect:r[0].indexOf('/api/intern/')===0?'manual':'follow',headers:r[1]?{'${STALE_OK_HEADER}':'1'}:{}}))}});
p.catch(function(){});
e[r[0]]={response:p,staleOk:!!r[1],at:Date.now(),controller:c}});
document.addEventListener('DOMContentLoaded',function(){for(var u in l)l[u]()})})()`;
}

/** Hands one answer over; without one the page asks for it. */
export function deliverLateAnswer(url: string, answer?: InitialAnswer): string {
  return `phoenixLate[${scriptJson(url)}](${answer ? scriptJson(answer) : ''})`;
}
