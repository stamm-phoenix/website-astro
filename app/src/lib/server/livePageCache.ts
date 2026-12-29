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

export interface LivePageAnswer {
  page: RenderedPage;
  /** How much longer the page counts as current, in ms; 0 for a copy that only stands in */
  freshFor: number;
}

interface Entry {
  page: RenderedPage;
  generation: number;
  renderedAt: number;
}

interface Pending {
  generation: number;
  result: Promise<void>;
}

export interface LivePageCacheOptions {
  /** Status and HTML of a page; anything but 200 counts as a failure */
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
/** After a failure nobody waits for the next attempt at that page. */
export const RETRY_MS = 15_000;
const WAIT_MS = 2_500;

/** The result, or `undefined` if it takes longer than a visitor should wait. */
export async function inTime<T>(result: Promise<T>, waitMs = WAIT_MS): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), waitMs);
  });
  const first = await Promise.race([result, timeout]);
  clearTimeout(timer);
  return first;
}

/**
 * The last rendering of each page. `invalidate` makes the next visitor wait for a new one; it only
 * reaches this replica. Posts, which must disappear everywhere at once, are in `livePosts.ts`.
 */
export class LivePageCache {
  private readonly entries = new Map<string, Entry>();
  private readonly pending = new Map<string, Pending>();
  private readonly failedAt = new Map<string, number>();
  private generation = 0;
  private readonly now: () => number;

  constructor(private readonly options: LivePageCacheOptions) {
    this.now = options.now ?? Date.now;
  }

  invalidate(): void {
    this.generation++;
    this.failedAt.clear();
  }

  /** `undefined`: the page could not be rendered in time and there is no copy of it. */
  async get(path: string): Promise<LivePageAnswer | undefined> {
    const age = this.ageOf(path);
    if (age >= FRESH_MS && !this.isFailing(path)) {
      const refresh = this.refresh(path);
      if (age >= STALE_MS) await inTime(refresh, this.options.waitMs);
    }
    const page = this.entries.get(path)?.page;
    return page && { page, freshFor: Math.max(0, FRESH_MS - this.ageOf(path)) };
  }

  private ageOf(path: string): number {
    const entry = this.entries.get(path);
    return entry?.generation === this.generation ? this.now() - entry.renderedAt : Infinity;
  }

  private isFailing(path: string): boolean {
    return this.now() - (this.failedAt.get(path) ?? -Infinity) < RETRY_MS;
  }

  private refresh(path: string): Promise<void> {
    const { generation } = this;
    const running = this.pending.get(path);
    if (running?.generation === generation) return running.result;
    const result = this.renderEntry(path, generation).finally(() => {
      if (this.pending.get(path)?.result === result) this.pending.delete(path);
    });
    this.pending.set(path, { generation, result });
    return result;
  }

  private async renderEntry(path: string, generation: number): Promise<void> {
    // What the page shows was read after this moment, however long the rendering takes
    const renderedAt = this.now();
    const page = await this.render(path);
    // Something changed meanwhile: this result could bring back what was just removed
    if (generation !== this.generation) {
      if (this.entries.get(path)?.generation !== this.generation) await this.refresh(path);
    } else if (page) {
      this.failedAt.delete(path);
      this.entries.set(path, { page, generation, renderedAt });
    } else this.failedAt.set(path, this.now());
  }

  private async render(path: string): Promise<RenderedPage | undefined> {
    try {
      const { status, body } = await this.options.render(path);
      if (status !== 200) throw new Error(`Rendering answered with ${status}`);
      return { body, etag: etagOf(body) };
    } catch (error) {
      this.options.onError?.(error);
      return undefined;
    }
  }
}
