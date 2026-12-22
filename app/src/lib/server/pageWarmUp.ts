import type { ClientPrincipal } from '../../../../api/lib/staff-auth';
import { staffPageRequests, type StaffSource } from '../../../../web/src/lib/staffPageRequests';
import { staffRegistryPath } from '../staffPages';

/**
 * Starts reading what a page of the Leitendenbereich asks for a moment later, while its HTML is
 * on the way. Which page asks for what is known from `staffPageRequests.ts`; here is only which
 * of it comes from a service whose answers are kept in memory (`external-copy.ts`).
 */
export type PageWarmUp = 'mailboxes' | 'campflow';

const FROM: Partial<Record<StaffSource, PageWarmUp>> = {
  postfachStart: 'mailboxes',
  postfach: 'mailboxes',
  aktionen: 'campflow',
  aktion: 'campflow',
  aktionBeitraege: 'campflow',
  aktionenKalender: 'campflow',
  belegeCampflow: 'campflow',
  beitraege: 'campflow',
  beitraegeMeine: 'campflow',
  kostenstellen: 'campflow',
  abrechnung: 'campflow',
};

export function pageWarmUps(url: URL, roles: readonly string[]): Set<PageWarmUp> {
  const requests = staffPageRequests(staffRegistryPath(url.pathname), url, { roles });
  return new Set(requests.flatMap(({ source }) => FROM[source] ?? []));
}

async function start(warmUps: ReadonlySet<PageWarmUp>, principal: ClientPrincipal): Promise<void> {
  if (warmUps.has('mailboxes'))
    (await import('../../../../api/lib/postfach')).warmPostfaecher(principal);
  if (warmUps.has('campflow'))
    (await import('../../../../api/lib/campflow-warm')).warmCampflowCopies();
}

/** For a page the person may open; never waits and never fails. */
export function warmUpPage(url: URL, principal: ClientPrincipal): void {
  const warmUps = pageWarmUps(url, principal.userRoles);
  if (!warmUps.size) return;
  // After the HTML: the first import of the API would hold it up
  setImmediate(() => {
    start(warmUps, principal).catch((error: unknown) => {
      const name = error instanceof Error ? error.name : 'UnknownError';
      console.error(JSON.stringify({ level: 'error', event: 'page-warm-up-failed', error: name }));
    });
  });
}
