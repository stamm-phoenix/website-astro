import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

const LEGACY_API = path('../../api/');

/**
 * The folder of the website's API bundle: `__dirname` of its code (see `transform`) and the
 * place of the PDF worker (vite.worker.config.ts).
 */
export const LEGACY_API_BUNDLE = `${LEGACY_API}dist/bundle`;

/** Stand-in for `@azure/functions` (resolve.alias in vite.config.ts). */
export const FUNCTIONS_SHIM = path('../src/lib/server/functions/shim.ts');

/** Lets the code of the submodule run in SvelteKit, see AGENTS.md „Shared code“. */
export function legacyCode(): Plugin {
  return {
    name: 'legacy-code',
    enforce: 'pre',
    transform(code, id) {
      // The API is CommonJS for the Functions host; its few file paths start at `__dirname`
      if (!id.startsWith(LEGACY_API) || !code.includes('__dirname')) return;
      return { code: code.replace(/\b__dirname\b/g, 'globalThis.__legacyApiDir'), map: null };
    },
  };
}
