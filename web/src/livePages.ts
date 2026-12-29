import { createApp } from 'astro/app/entrypoint';

const app = createApp();

/** Entry of `dist-live/`: the page for a request, see `integrations/livePages.ts`. */
export function renderPage(request: Request): Promise<Response> {
  return app.render(request);
}
