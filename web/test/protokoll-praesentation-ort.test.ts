import assert from 'node:assert/strict';
import test from 'node:test';
import { neuerInhalt } from '../../api/lib/protokoll-editor-inhalt.ts';
import { parseProtokollMarkdown } from '../src/lib/protokollMarkdown.ts';
import { schreibOrt } from '../src/lib/protokollPraesentationOrt.ts';
import type { ProtokollInhalt } from '../../api/lib/protokoll-editor-model.ts';

function mitText(text: string): ProtokollInhalt {
  const inhalt = neuerInhalt(() => 'p1');
  inhalt.punkte[0].id = 'a';
  inhalt.punkte[0].text = text;
  return inhalt;
}

test('the writing place is where the changed stretch ends', () => {
  const lang = 'x'.repeat(90);
  assert.equal(schreibOrt(mitText(lang), mitText(`${lang}abcdefghij`), 'a'), 1);
  assert.equal(schreibOrt(mitText(`${lang}!`), mitText(`${lang}ab!`), 'a')?.toFixed(2), '0.99');
  assert.equal(schreibOrt(mitText('AB'), mitText('AXB'), 'a'), 2 / 3);
});

test('link addresses and marks are not counted, only the text on screen', () => {
  const kopf =
    '[Webseite](https://example.org/eine/sehr/lange/adresse/die-nicht-zu-sehen-ist) und **fett**';
  const sichtbar = 'Webseite und fett'.length;
  const ort = schreibOrt(mitText(kopf), mitText(`${kopf} Ende`), 'a');
  assert.equal(ort, 1);
  const mitte = schreibOrt(
    mitText(`${kopf} Ende`),
    mitText(`${kopf} Ende ${'x'.repeat(sichtbar)}`),
    'a'
  );
  assert.equal(mitte, 1);
  const vorne = schreibOrt(mitText(`${kopf}\n\nRest`), mitText(`${kopf} neu\n\nRest`), 'a');
  assert.equal(
    vorne?.toFixed(2),
    ('Webseite und fett neu'.length / 'Webseite und fett neu\nRest'.length).toFixed(2)
  );
});

test('a deleted line among equal lines lands on the first gap', () => {
  const zeilen = (n: number): string => Array.from({ length: n }, () => 'gleich').join('\n\n');
  const ort = schreibOrt(mitText(zeilen(4)), mitText(zeilen(3)), 'a');
  assert.equal(ort, 1);
  assert.equal(schreibOrt(mitText('eins\n\nzwei\n\ndrei'), mitText('eins\n\ndrei'), 'a'), 5 / 9);
});

test('splitting a paragraph is a change, although the words stay the same', () => {
  const ort = schreibOrt(mitText('eins zwei'), mitText('eins\n\nzwei'), 'a');
  assert.ok(ort !== null);
});

test('no place without a text change or for an unknown item', () => {
  assert.equal(schreibOrt(mitText('gleich'), mitText('gleich'), 'a'), null);
  assert.equal(schreibOrt(mitText('a'), mitText('b'), 'fehlt'), null);
});

test('an empty list item written as &nbsp; is empty too', () => {
  const [liste] = parseProtokollMarkdown('- &nbsp;\n- zwei');
  assert.equal(liste.type, 'list');
  assert.deepEqual(
    liste.type === 'list'
      ? liste.items.map((item) => (item.blocks[0] as { children: unknown[] }).children.length)
      : [],
    [0, 1]
  );
});

test('a line of only &nbsp; inside a paragraph shows nothing', () => {
  const [absatz] = parseProtokollMarkdown('eins\n&nbsp;\nzwei');
  assert.deepEqual(absatz.type === 'paragraph' ? absatz.children.map((node) => node.type) : [], [
    'text',
    'br',
    'br',
    'text',
  ]);
});

test('an empty line written as &nbsp; is an empty paragraph', () => {
  const blocks = parseProtokollMarkdown('eins\n\n&nbsp;\n\nzwei');
  assert.deepEqual(
    blocks.map((block) => (block.type === 'paragraph' ? block.children.length : -1)),
    [1, 0, 1]
  );
});
