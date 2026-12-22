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
  for (const [name, value] of [
    ['AZURE_OPENAI_API_KEY', 'azure-key'],
    ['OPENAI_API_KEY', 'openai-key'],
  ] as const) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const calls: { url: string; headers: Headers }[] = [];
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, init: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init.headers) });
    requests.push(String(init.body));
    const content = JSON.stringify({
      highlights: [{ source: 0, text: 'Du kannst Belege teilen.' }],
    });
    return Response.json({ choices: [{ message: { content } }] });
  });
  const entries = [{ title: 'Belege', changes: sources }];
  await summarize(entries, ['Build beschleunigt']);
  const mail = await summarize(entries);
  await summarize(entries, []);
  // The release uses OpenAI, also without technical changes. The newsletter stays on Azure.
  for (const index of [0, 2]) {
    assert.equal(calls[index]!.url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(calls[index]!.headers.get('authorization'), 'Bearer openai-key');
    assert.equal(calls[index]!.headers.get('api-key'), null);
    assert.match(requests[index]!, /"model":"gpt-6\.3-astra"/);
  }
  assert.match(calls[1]!.url, /^https:\/\/website-astro-openai\.openai\.azure\.com\//);
  assert.equal(calls[1]!.headers.get('api-key'), 'azure-key');
  assert.equal(calls[1]!.headers.get('authorization'), null);
  assert.match(requests[0]!, /Build beschleunigt/);
  assert.doesNotMatch(requests[0]!, /minItems|maxItems/);
  assert.doesNotMatch(requests[1]!, /Build beschleunigt|leitendenbereich\/belege/);
  assert.equal(mail[0]?.href, sources[0]?.href);
});
