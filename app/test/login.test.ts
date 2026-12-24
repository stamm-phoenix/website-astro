import { expect, test } from 'bun:test';
import { routeAccess } from '../src/lib/server/access';
import { seal, unseal } from '../src/lib/server/sealed';

const SECRET = 'test-secret-test-secret-test-secret-1234';
const HOST = 'www.stamm-phoenix.de';

test('a sealed value only opens with the same secret, purpose and host, and not after it expired', () => {
  const sealed = seal({ oid: 'x' }, SECRET, 'session', HOST, 60);
  expect(unseal(sealed, SECRET, 'session', HOST)).toEqual({ oid: 'x' });
  expect(unseal(sealed, `${SECRET}!`, 'session', HOST)).toBeUndefined();
  expect(unseal(sealed, SECRET, 'login', HOST)).toBeUndefined();
  expect(unseal(sealed, SECRET, 'session', 'dev.example')).toBeUndefined();
  expect(
    unseal(seal({ oid: 'x' }, SECRET, 'session', HOST, -1), SECRET, 'session', HOST)
  ).toBeUndefined();
  const [version, iv, data, tag] = sealed.split('.');
  const flipped = `${data.slice(0, -2)}${data.at(-2) === 'A' ? 'B' : 'A'}${data.at(-1)}`;
  expect(unseal([version, iv, flipped, tag].join('.'), SECRET, 'session', HOST)).toBeUndefined();
});

test('the Leitendenbereich and its API need the team, public forms are served', () => {
  expect(routeAccess('GET', '/leitendenbereich')).toBe('staff');
  expect(routeAccess('GET', '/leitendenbereich/aufgaben')).toBe('staff');
  expect(routeAccess('POST', '/api/intern/pflege/aufgaben')).toBe('staff');
  expect(routeAccess('GET', '/api/aktionen')).toBe('public');
  expect(routeAccess('POST', '/api/kontakt')).toBe('public');
  expect(routeAccess('GET', '/leitendenbereich-app')).toBe('public');
});
