// @ts-check
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import bakedContent from './integrations/bakedContent';
import livePages from './integrations/livePages';
import optimizeSvgs from './integrations/optimizeSvg';
import staticCsp from './integrations/staticCsp';

// Baked dates and times are rendered like in the browser of our visitors
process.env.TZ ??= 'Europe/Berlin';

// `bun run build:live`: a second build that renders the public pages per request
const live = process.env.LIVE_PAGES === '1';

// https://astro.build/config
export default defineConfig({
  output: live ? 'server' : 'static',
  outDir: live ? './dist-live' : './dist',
  adapter: live ? livePages() : undefined,
  redirects: { '/leitendenbereich/neuigkeiten': '/leitendenbereich' },
  // Browser tests and review captures should not run the development toolbar's audits.
  devToolbar: { enabled: process.env.MOCK_API !== '1' },
  // Fixed production address, also in previews: canonical links and the sitemap must point to the live site
  site: 'https://www.stamm-phoenix.de',
  integrations: [
    {
      name: 'local-mock-api',
      hooks: {
        'astro:server:setup': async ({ server }) => {
          // Loaded only by `dev:mock`; production builds never include demo endpoints.
          if (process.env.MOCK_API === '1') {
            const { mockApiMiddleware } = await server.ssrLoadModule('/dev/mockApi.ts');
            server.middlewares.use(mockApiMiddleware());
          }
        },
      },
    },
    {
      name: 'staff-detail-routes',
      hooks: {
        'astro:server:setup': ({ server }) => {
          // Mirror Azure's authenticated detail-page rewrite during local development.
          server.middlewares.use((request, _response, next) => {
            const url = new URL(request.url ?? '/', 'http://localhost');
            if (/^\/leitendenbereich\/sammelbestellungen\/\d+\/?$/.test(url.pathname)) {
              request.url = `/leitendenbereich/sammelbestellungen/detail${url.search}`;
            }
            if (/^\/leitendenbereich\/abrechnung\/evt_[A-Za-z0-9]+\/?$/.test(url.pathname)) {
              request.url = `/leitendenbereich/abrechnung/detail${url.search}`;
            }
            next();
          });
        },
      },
    },
    sitemap({
      filter: (page) =>
        !page.includes('/nikolaus/termin') &&
        !page.includes('/leitendenbereich') &&
        !page.includes('/mitgliederbereich') &&
        !page.includes('/abgemeldet') &&
        !page.includes('/kein-zugang') &&
        // Live view of posts without a page of their own, see 404.astro
        !page.includes('/blog/beitrag'),
    }),
    ...(live ? [] : [bakedContent()]),
    optimizeSvgs(),
    svelte(),
    staticCsp(),
  ],
  vite: {
    // Chrome 94+, Safari 15.4+, Firefox 93+: no down-leveling or polyfills for older engines.
    build: {
      target: 'es2022',
      // ClientRouter appends a data: script when its last module is inline.
      assetsInlineLimit: (file) => (/\.m?js$/.test(file) ? false : undefined),
    },
    cacheDir:
      process.env.MOCK_API === '1'
        ? `node_modules/.vite-mock${process.env.VITE_CACHE_SUFFIX ?? ''}`
        : undefined,
    plugins: [tailwindcss()],
    resolve: {
      // The demo API loads the validators of api/lib, which import zod; the CI installs only web/.
      alias: { zod: fileURLToPath(new URL('./node_modules/zod', import.meta.url)) },
    },
  },
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
});
