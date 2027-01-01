import { expect, test } from 'bun:test';
import groups from '../modules/generated/links.json';
import { modules } from './modules';

test('every web module maps to exactly one native destination', () => {
  const slugs = groups.flatMap(({ modules }) => modules.map(({ href }) => href.split('/leitendenbereich/')[1]));
  expect([...Object.keys(modules('user', 'staff')), 'aufgaben', 'qr-code'].sort()).toEqual(slugs.sort());
});
