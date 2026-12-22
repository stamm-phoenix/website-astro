import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveHighlights, summarize } from '../lib/newsletter-highlights';

const sources = [{ text: 'Original', href: '/leitendenbereich/belege' }];
test('only the referenced change can supply a newsletter link', () => {
  const result = resolveHighlights(
    { highlights: [{ source: 0, text: 'Belege einreichen.', href: 'https://example.org' }] },
    sources
  );
  assert.deepEqual(result, [{ text: 'Belege einreichen.', href: '/leitendenbereich/belege' }]);
});
test('a highlight title loses its final period and must not contain Markdown', () => {
  const highlights = [{ source: 0, title: 'Belege teilen.', text: 'Du kannst Belege teilen.' }];
  assert.equal(resolveHighlights({ highlights }, sources)[0]?.title, 'Belege teilen');
  highlights[0]!.title = '**Belege**';
  assert.throws(() => resolveHighlights({ highlights }, sources));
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

test('the model gets technical changes only for the release, links stay local', async (t) => {
  const previous = process.env.AZURE_OPENAI_API_KEY;
  process.env.AZURE_OPENAI_API_KEY = 'test-key';
  t.after(() => {
    if (previous === undefined) delete process.env.AZURE_OPENAI_API_KEY;
    else process.env.AZURE_OPENAI_API_KEY = previous;
  });
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    requests.push(String(init.body));
    const content = JSON.stringify({
      highlights: [{ source: 0, text: 'Du kannst Belege teilen.' }],
    });
    return Response.json({ choices: [{ message: { content } }] });
  });
  const entries = [{ title: 'Belege', changes: sources }];
  await summarize(entries, ['Build beschleunigt']);
  const mail = await summarize(entries);
  assert.match(requests[0]!, /Build beschleunigt/);
  assert.doesNotMatch(requests[0]!, /minItems|maxItems/);
  assert.doesNotMatch(requests[1]!, /Build beschleunigt|leitendenbereich\/belege/);
  assert.equal(mail[0]?.href, sources[0]?.href);
});
