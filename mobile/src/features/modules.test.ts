import { expect, test } from 'bun:test';
import groups from '../modules/generated/links.json';
import { events } from './events';
import { money } from './money';
import { hasScreen, modules, preloadFeatures } from './modules';
import { office } from './office';
import { people } from './people';
import { supplies } from './supplies';

const slugs = groups.flatMap(({ modules }) => modules.map(({ href }) => href.split('/leitendenbereich/')[1]));

test('every web module maps to exactly one native destination', () => {
  expect([...Object.keys(modules('user', 'staff')), 'aufgaben', 'qr-code'].sort()).toEqual(slugs.sort());
  expect(slugs.filter(hasScreen).sort()).toEqual(['aufgaben', 'qr-code']);
});

test('the slugs known before loading match what each area supplies', () => {
  const supplied = { ...events('user'), ...money('user'), ...office('user', 'staff'), ...people('user'), ...supplies('user') };
  expect(Object.keys(modules('user', 'staff'))).toEqual(Object.keys(supplied));
});

test('preloads one area at a time and continues after a failed one', async () => {
  const order: string[] = [];
  await new Promise<void>((done) => {
    preloadFeatures([
      async () => { order.push('first'); throw new Error(); },
      async () => { order.push('second'); done(); },
    ]);
    expect(order).toEqual([]);
  });
  expect(order).toEqual(['first', 'second']);
});
