import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { DOMParser } from 'linkedom';
import { CSP_HEADER, type SwaConfig } from '../scripts/built-site';

// Review new inline code before allowing it. In particular, rendering fetched content must
// never grant it script permission. These are the exact bodies emitted by the locked build.
const APPROVED_HASHES = new Set([
  'lWJhqNfL69hcShw15vk0+i2a1TGvZZaUFLqFu15Rhq8=', // BaseLayout: initial theme
  'cvtKQaC6MlDxOcZzqRJbYOR6dY9abReLo6cq9j0YhGI=', // StaffLayout: initial sidebar state
  'QN1o4ZKwZgekHQ9Kbdby/FWv6y71XWNjZwmYabOEHGo=', // 404: live blog redirect
  'wp7o1psljYtfyYxeXgO7gwfzKv56kF2uwIkcn/15b2A=', // MembershipApplication: consent
  'xKBggZ2csD5Lp4tQr9izOLUTCZc1Nf4gged/rUHQ2+Y=', // Astro island runtime
  '1BvDVWLr3QCC20uHhUDi27eDFVJpk1uMQJGIWKUks2I=', // Astro client:load
  'Y8t0ntteBwH+PqGKUyjWW3CAk+BNJKSoQc0xZ68FjhM=', // Astro client:only
  '0O7iB6zr9x0r6X6eWYITC9V5q+yWCGAoFvcysBGbY9Q=', // Astro client:visible
]);

// Svelte replays load/error events that arrive before the island hydrates.
const SVELTE_EVENT_HASH = createHash('sha256').update('this.__e=event').digest('base64');

function* htmlFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(path);
    else if (entry.isFile() && entry.name.endsWith('.html')) yield path;
  }
}

/**
 * Keep one policy across the build: Astro's ClientRouter swaps in the next page's scripts
 * under the policy of the original document.
 */
export default function staticCsp(): AstroIntegration {
  let staticBuild = false;
  return {
    name: 'static-csp',
    hooks: {
      'astro:config:done': ({ config }) => {
        staticBuild = config.output === 'static';
      },
      'astro:build:done': ({ dir, logger }) => {
        if (!staticBuild) return;
        const root = fileURLToPath(dir);
        const parser = new DOMParser();
        const hashes = new Set<string>();
        for (const file of htmlFiles(root)) {
          // HTML parsing normalizes line endings before the browser hashes a script.
          const html = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
          const document = parser.parseFromString(html, 'text/html');
          for (const script of document.querySelectorAll('script:not([src])')) {
            if (script.getAttribute('type') === 'application/ld+json') continue;
            const body = script.textContent;
            if (!body) continue;
            const hash = createHash('sha256').update(body).digest('base64');
            if (!APPROVED_HASHES.has(hash)) {
              throw new Error(`Unapproved inline script in ${file} (sha256-${hash})`);
            }
            hashes.add(`'sha256-${hash}'`);
          }
        }

        const path = join(root, 'staticwebapp.config.json');
        const config = JSON.parse(readFileSync(path, 'utf8')) as SwaConfig;
        const scriptSources = [
          "'self'",
          'https://embed.campflow.de',
          'https://static.cloudflareinsights.com',
          ...[...hashes].sort(),
        ];
        config.globalHeaders = {
          ...config.globalHeaders,
          [CSP_HEADER]: [
            `script-src ${scriptSources.join(' ')}`,
            `script-src-attr 'unsafe-hashes' 'sha256-${SVELTE_EVENT_HASH}'`,
            "worker-src 'self' blob:",
            config.globalHeaders?.[CSP_HEADER],
          ]
            .filter(Boolean)
            .join('; '),
        };
        writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
        logger.info(`Allowed ${hashes.size} distinct inline script bodies.`);
      },
    },
  };
}
