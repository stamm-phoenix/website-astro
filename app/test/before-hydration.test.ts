import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { parseHTML } from 'linkedom';

/** Until the code of a rendered page runs, its controls must not change on their own (app.html). */

const source = (file: string): string =>
  readFileSync(join(import.meta.dir, '../src', file), 'utf8');

const { document } = parseHTML(`<html><body>
  <button id="menu"></button>
  <div class="staff-page"><form>
    <label id="label"><input id="radio" type="radio" /></label>
    <input id="checkbox" type="checkbox" /><input id="date" type="date" />
    <select id="select"></select><input id="search" type="search" />
    <button id="button"><span id="icon"></span></button><a id="link" href="/x"></a>
  </form></div></body></html>`);

type Listener = (event: object) => void;
const listeners = new Map<string, Listener>();
const script = [...parseHTML(source('app.html')).document.querySelectorAll('script')]
  .map(({ textContent }) => textContent ?? '')
  .find((code) => code.includes('data-ready'))!;
new Function('document', script)({
  documentElement: document.documentElement,
  addEventListener: (type: string, listener: Listener, capture: boolean) => {
    // Before anything the page itself listens to
    expect(capture).toBe(true);
    listeners.set(type, listener);
  },
});

function blocked(type: string, id: string, more: object = {}): boolean {
  let prevented = false;
  const target = document.getElementById(id) ?? document.querySelector(id);
  listeners.get(type)!({ target, ...more, preventDefault: () => (prevented = true) });
  return prevented;
}
const key = (id: string, pressed: string, more: object = {}): boolean =>
  blocked('keydown', id, { key: pressed, ...more });

test('keyboard and screen reader change no control before the page works', () => {
  for (const id of ['radio', 'checkbox', 'select', 'date', 'button', 'icon', 'label'])
    expect(blocked('click', id), id).toBe(true);
  for (const id of ['radio', 'checkbox', 'select', 'date'])
    for (const pressed of [' ', 'ArrowDown', '1', 'Enter'])
      expect(key(id, pressed), `${id} ${pressed}`).toBe(true);
  expect(blocked('submit', 'form')).toBe(true);
});

test('moving on, links, typing and the menu work at once', () => {
  expect(key('radio', 'Tab')).toBe(false);
  expect(key('radio', 'r', { ctrlKey: true })).toBe(false);
  expect(key('search', 'a')).toBe(false);
  expect(blocked('click', 'search')).toBe(false);
  expect(blocked('click', 'link')).toBe(false);
  expect(blocked('click', 'menu')).toBe(false);
});

test('once the layout says the page works, nothing is kept off', () => {
  expect(source('routes/leitendenbereich/+layout.svelte')).toContain(
    "onMount(() => document.documentElement.setAttribute('data-ready', ''))"
  );
  document.documentElement.setAttribute('data-ready', '');
  for (const id of ['radio', 'checkbox', 'select', 'date', 'button'])
    expect(blocked('click', id), id).toBe(false);
  expect(key('radio', ' ')).toBe(false);
  expect(blocked('submit', 'form')).toBe(false);
});
