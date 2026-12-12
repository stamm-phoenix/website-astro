import type { HttpRequest, HttpResponseInit } from '@azure/functions';
import { parseId } from './db';
import { NOT_FOUND } from './pflege-api';
import { errorResponse } from './response-utils';
import { getClaim, getPrincipalFirstName, type ClientPrincipal } from './staff-auth';
import { getTaskDirectoryUsers } from './task-directory';
import { leseMitgliedschaft, type ReiseMitgliedschaft } from './reisetagebuch-lesen';
import { ReiseRegelError } from './reisetagebuch-personen';
import type { Person } from './reisetagebuch-schreiben';
import type { ReiseRolle } from './reisetagebuch-model';

/** Shared parts of the endpoints of the Reisetagebuch. */

export const REISE_FORBIDDEN = errorResponse(
  403,
  'FORBIDDEN',
  'Das darfst du in diesem Reisetagebuch nicht. Es wurde nichts gespeichert.'
);

/** The name of the person shown to others: from the directory, else from the login. */
export async function anzeigeName(principal: ClientPrincipal): Promise<string> {
  const login = principal.userDetails.toLowerCase();
  try {
    const user = (await getTaskDirectoryUsers()).find((u) => u.login.toLowerCase() === login);
    if (user?.name) return user.name;
  } catch {
    // The directory is optional for this; the claims or the login name are enough
  }
  return getClaim(principal, ['name'])?.trim() || getPrincipalFirstName(principal);
}

export async function personVon(principal: ClientPrincipal): Promise<Person> {
  return { login: principal.userDetails.toLowerCase(), name: await anzeigeName(principal) };
}

export interface Zugang extends ReiseMitgliedschaft {
  tagebuchId: number;
  login: string;
}

/**
 * The diary of the route and the role of the person; a 404 without access, so nobody learns
 * which diaries exist.
 */
export async function zugang(
  request: HttpRequest,
  principal: ClientPrincipal
): Promise<Zugang | HttpResponseInit> {
  const tagebuchId = parseId(request.params.id ?? '');
  if (tagebuchId === undefined) return NOT_FOUND;
  const login = principal.userDetails.toLowerCase();
  const mitgliedschaft = await leseMitgliedschaft(tagebuchId, login);
  if (!mitgliedschaft) return NOT_FOUND;
  return { tagebuchId, login, ...mitgliedschaft };
}

export function istZugang(value: Zugang | HttpResponseInit): value is Zugang {
  return 'tagebuchId' in value;
}

export function hatRolle(z: Zugang, ...rollen: ReiseRolle[]): boolean {
  return rollen.includes(z.rolle);
}

/** Answers a broken rule of the diary with its message; other errors go on to the handler. */
export async function mitRegeln(work: () => Promise<HttpResponseInit>): Promise<HttpResponseInit> {
  try {
    return await work();
  } catch (error: unknown) {
    if (error instanceof ReiseRegelError) return errorResponse(409, 'RULE', error.message);
    throw error;
  }
}
