import { createHash } from 'node:crypto';

/** A rendered page, the same for every visitor. */
export interface RenderedPage {
  body: string;
  etag: string;
}

/**
 * The same for two renderings of the same content, so browsers keep their copy. Every rendering
 * gives the logo new IDs (BrandMark.astro); they mean nothing, hence a weak tag.
 */
function etagOf(body: string): string {
  const content = body.replace(/phoenix-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-/g, 'phoenix-');
  return `W/"${createHash('sha256').update(content).digest('base64url').slice(0, 22)}"`;
}

/** `gone`: the page does not exist. `undefined`: it could not be rendered in time. */
export type LivePageAnswer = RenderedPage | 'gone' | undefined;

interface Entry extends RenderedPage {
  generation: number;
  renderedAt: number;
}

interface Pending {
  generation: number;
  result: Promise<LivePageAnswer>;
}

export interface LivePageCacheOptions {
  /** Status and HTML of a page; anything but 200 and 404 counts as a failure */
  render: (path: string) => Promise<{ status: number; body: string }>;
  onError?: (error: unknown) => void;
  now?: () => number;
  /** How long a visitor waits before the last copy or the baked page answers */
  waitMs?: number;
}

/** Changes without a Pflege form, and those saved by another replica, appear after this time. */
export const FRESH_MS = 60_000;
/** Until then an older copy answers while a new one is rendered; later the visitor waits. */
const STALE_MS = 5 * 60_000;
/** After a failure nobody waits for the next attempt. */
const RETRY_MS = 15_000;

/** The last rendering of each page. `invalidate` makes the next visitor wait for a new one. */
export class LivePageCache {
  private readonly entries = new Map<string, Entry>();
  private readonly pending = new Map<string, Pending>();
  private generation = 0;
  private failedAt = -Infinity;
  private readonly now: () => number;

  constructor(private readonly options: LivePageCacheOptions) {
    this.now = options.now ?? Date.now;
  }

  invalidate(): void {
    this.generation++;
  }

  async get(path: string): Promise<LivePageAnswer> {
    const entry = this.entries.get(path);
    const age = entry?.generation === this.generation ? this.now() - entry.renderedAt : Infinity;
    if (age < FRESH_MS) return entry;
    const failing = this.now() - this.failedAt < RETRY_MS;
    if (failing && age > STALE_MS && !this.pending.has(path)) return entry;
    const refresh = this.refresh(path);
    if (age < STALE_MS) return entry;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), this.options.waitMs ?? 2_500);
    });
    const answer = await Promise.race([refresh, timeout]);
    clearTimeout(timer);
    return answer ?? this.entries.get(path);
  }

  private refresh(path: string): Promise<LivePageAnswer> {
    const { generation } = this;
    const running = this.pending.get(path);
    if (running?.generation === generation) return running.result;
    const result = this.render(path, generation).finally(() => {
      if (this.pending.get(path)?.result === result) this.pending.delete(path);
    });
    this.pending.set(path, { generation, result });
    return result;
  }

  private async render(path: string, generation: number): Promise<LivePageAnswer> {
    try {
      const { status, body } = await this.options.render(path);
      const outdated = (this.entries.get(path)?.generation ?? 0) > generation;
      if (status === 404) {
        if (!outdated) this.entries.delete(path);
        return 'gone';
      }
      if (status !== 200) throw new Error(`Rendering answered with ${status}`);
      const entry: Entry = { body, etag: etagOf(body), generation, renderedAt: this.now() };
      if (!outdated) this.entries.set(path, entry);
      return entry;
    } catch (error) {
      this.failedAt = this.now();
      this.options.onError?.(error);
      return undefined;
    }
  }
}
