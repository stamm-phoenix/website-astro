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

test('no place without a text change or for an unknown item', () => {
  assert.equal(schreibOrt(mitText('gleich'), mitText('gleich'), 'a'), null);
  assert.equal(schreibOrt(mitText('a'), mitText('b'), 'fehlt'), null);
});

test('an empty line written as &nbsp; is an empty paragraph', () => {
  const blocks = parseProtokollMarkdown('eins\n\n&nbsp;\n\nzwei');
  assert.deepEqual(
    blocks.map((block) => (block.type === 'paragraph' ? block.children.length : -1)),
    [1, 0, 1]
  );
});
