import { initialAnswer } from '../../../web/src/lib/initialAnswers';
import { allPageRequests, staffPageRequests } from '../../../web/src/lib/staffPageRequests';
import type { PageAddress, StaffRequest } from '../../../web/src/lib/staffPageRequests';
import { MOVED_PAGES, staffRegistryPath } from './staffPages';

export function earlyStaffRequests(
  url: PageAddress
): Pick<StaffRequest, 'url' | 'staleOk' | 'withoutHash'>[] {
  const path = staffRegistryPath(url.pathname);
  const { bare } = MOVED_PAGES[path] ?? {};
  // A stale embedded copy is refreshed by its resource once it has been shown.
  return staffPageRequests(path, url, { bare })
    .filter((request) => !initialAnswer(request.url))
    .map(({ url, staleOk, withoutHash }) => ({ url, staleOk, withoutHash }));
}

/** Everything the page at `url` asks for when it opens, without the frame a bare page leaves out. */
export function openingRequests(url: PageAddress, roles?: readonly string[]): StaffRequest[] {
  const path = staffRegistryPath(url.pathname);
  return allPageRequests(path, url, { roles, bare: MOVED_PAGES[path]?.bare });
}
