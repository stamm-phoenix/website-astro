import { expect, test } from 'bun:test';
import { routeAccess, STAFF_ROLE } from '../src/lib/server/access';
import { routes, responseHeaders } from '../src/lib/server/static';
import { contentType, matchRoute, resolveBuilt } from '../../web/scripts/built-site';

for (const rule of routes.routes ?? []) {
  const path = rule.route.replaceAll('*', 'sample').replace(/\{.*\}/, 'woff2');
  test(`container honours ${rule.route}`, () => {
    expect(matchRoute(routes, path)).toEqual(rule);
    expect(responseHeaders(path)).toEqual({ ...routes.globalHeaders, ...rule.headers });
    if (rule.allowedRoles) expect(rule.allowedRoles).toEqual([STAFF_ROLE]);
    for (const method of ['GET', 'POST']) {
      expect(routeAccess(method, path)).toBe(rule.allowedRoles ? 'staff' : 'public');
    }
    const result = resolveBuilt(routes, path, () => true);
    if (rule.redirect) expect(result).toMatchObject({ kind: 'redirect', location: rule.redirect });
    if (rule.rewrite) expect(result).toMatchObject({ kind: 'file', file: rule.rewrite.slice(1) });
    if (rule.statusCode) expect(result.status).toBe(rule.statusCode);
  });
}
for (const [extension, mime] of Object.entries(routes.mimeTypes ?? {})) {
  test(`container serves ${extension}`, () =>
    expect(contentType(routes, `asset${extension}`)).toBe(mime));
}
