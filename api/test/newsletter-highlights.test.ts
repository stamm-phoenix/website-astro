import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveHighlights } from '../lib/newsletter-highlights';

const sources = [{ text: 'Original', href: '/leitendenbereich/belege' }];
test('only the referenced change can supply a newsletter link', () => {
  const result = resolveHighlights(
    { highlights: [{ source: 0, text: 'Belege einreichen.', href: 'https://example.org' }] },
    sources
  );
  assert.deepEqual(result, [{ text: 'Belege einreichen.', href: '/leitendenbereich/belege' }]);
});
test('rejects unknown sources and model-generated URLs', () => {
  for (const highlights of [
    [],
    [{ source: 0, text: 'Erster Satz. Zweiter Satz.' }],
    [{ source: 1, text: 'Falsch.' }],
    [{ source: 0, text: 'https://example.org' }],
  ])
    assert.throws(() => resolveHighlights({ highlights }, sources));
});

test('the number of genuine highlights is not capped', () => {
  const highlights = Array.from({ length: 8 }, (_, i) => ({ source: 0, text: `Änderung ${i}.` }));
  assert.equal(resolveHighlights({ highlights }, sources).length, 8);
});
