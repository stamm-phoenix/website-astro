/**
 * The live build (`bun run build:live`) renders pages per request. Its content comes from the API
 * in the same process, which the server (`app/src/lib/server/livePages.ts`) provides here.
 */
export const LIVE_PAGES = process.env.LIVE_PAGES === '1';

/** An answer of the API. */
export interface SourceResponse {
  status: number;
  contentType: string;
  body: Uint8Array;
}

type LiveSource = (path: string) => Promise<SourceResponse>;

// On globalThis, because the server and the live build are separate bundles
const KEY = Symbol.for('stamm-phoenix.live-content');
const registry = globalThis as { [KEY]?: LiveSource };

export function provideLiveSource(source: LiveSource): void {
  registry[KEY] = source;
}

export function fetchFromServer(path: string): Promise<SourceResponse> {
  return registry[KEY]?.(path) ?? Promise.reject(new Error('The server provides no content'));
}
