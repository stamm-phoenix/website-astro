import { expect, test } from 'bun:test';
import { actionPage } from './actionResult';

test('a receipt preview is shown before the next refresh returns to the list', async () => {
  let reads = 0;
  const list = { title: 'Belege', rows: [] };
  const upload = { title: 'Beleg einreichen', rows: [], reload: async () => { reads++; return list; } };
  const load = actionPage(upload);
  expect(await load()).toBe(upload);
  expect(reads).toBe(0);
  expect(await load()).toBe(list);
  expect(reads).toBe(1);
});

test('static action results can be reopened without repeating the action', async () => {
  const page = { title: 'Vorschau', rows: [] };
  const load = actionPage(page);
  expect(await load()).toBe(page);
  expect(await load()).toBe(page);
});
