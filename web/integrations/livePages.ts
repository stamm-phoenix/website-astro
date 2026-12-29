import type { AstroIntegration } from 'astro';
import { BUILD_INFO } from '../src/lib/buildInfo';

/**
 * Builds the site as a function that renders one page per request (`bun run build:live`, into
 * `dist-live/`), next to the static build in `dist/`. The SvelteKit server calls it for the
 * public pages with content (`app/src/lib/server/livePages.ts`); nothing is prerendered here.
 */
export default function livePages(): AstroIntegration {
  return {
    name: 'live-pages',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            // Fixed at build time: the server has neither these variables nor a Git checkout
            define: {
              'process.env.LIVE_PAGES': JSON.stringify('1'),
              'process.env.BUILD_COMMIT_SHA': JSON.stringify(BUILD_INFO.commit ?? ''),
              'process.env.BUILD_TIME': JSON.stringify(BUILD_INFO.builtAt),
            },
            // The image contains the packages of app/, not those of web/
            ssr: { noExternal: true },
          },
        });
      },
      'astro:config:done': ({ setAdapter }) => {
        setAdapter({
          name: 'live-pages',
          entrypointResolution: 'auto',
          serverEntrypoint: new URL('../src/livePages.ts', import.meta.url),
          adapterFeatures: { buildOutput: 'server', middlewareMode: 'classic' },
          supportedAstroFeatures: {
            serverOutput: 'stable',
            staticOutput: 'stable',
            sharpImageService: 'stable',
          },
        });
      },
    },
  };
}
