export const STAFF_ROLE = 'team_leitende';
export type Access = 'public' | 'staff' | 'none';

// Check exactly the segments used by the Functions adapter and the static file resolver.
export function routeAccess(_method: string, pathname: string): Access {
  if (pathname.includes('//') || /%2f|%5c/i.test(pathname)) return 'none';
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return 'none';
  }
  if (/[\\\0]/.test(path) || /(^|\/)\.{1,2}(\/|$)/.test(path)) return 'none';
  if (/^\/api\/getroles\/*$/i.test(path)) return 'none';
  if (/^\/(leitendenbereich|api\/intern)(\/|$)/i.test(path)) return 'staff';
  return 'public';
}
