import { expect, spyOn, test } from 'bun:test';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveAstro } from '../src/lib/server/static';

test.each(['GET', 'HEAD'])('%s checks a baked Astro asset once', async (method) => {
  const root = fs.mkdtempSync(join(tmpdir(), 'astro-static-'));
  const asset = join(root, '_astro', 'entry.js');
  const source = 'export const entry = true;';
  const stat = spyOn(fs, 'statSync');
  try {
    fs.mkdirSync(join(root, '_astro'));
    fs.writeFileSync(asset, source);
    const response = serveAstro(
      new Request('https://www.stamm-phoenix.de/_astro/entry.js', { method }),
      root
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await response.text()).toBe(method === 'GET' ? source : '');
    expect(stat.mock.calls.filter(([file]) => file === asset)).toHaveLength(1);
  } finally {
    stat.mockRestore();
    fs.rmSync(root, { force: true, recursive: true });
  }
});
